// Plans & satellite : vue satellite d'une adresse (photos aériennes IGN, gratuites), mesure de longueurs,
// périmètres et surfaces, points numérotés. Sert à pré-calculer les métrés avant un devis.
import { html, render, useState, useEffect, useRef, Icon, demander, confirmer, erreur, toast } from './ui.js';
import { chercherAdresse, position, debounce, cls } from './util.js';
import { COULEURS } from './studio.js';

// ---------- Leaflet (chargé seulement quand on ouvre la carte) ----------
let chargement;
function chargerLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  return chargement ||= new Promise((ok, ko) => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/leaflet.css'; document.head.appendChild(l);
    const s = document.createElement('script'); s.src = 'js/vendor/leaflet.js'; s.onload = () => ok(window.L); s.onerror = () => { chargement = null; ko(new Error('Carte indisponible (pas de réseau ?)')); };
    document.head.appendChild(s);
  });
}
const IGN = (couche, format = 'image/jpeg', style = 'normal') =>
  `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${couche}&STYLE=${encodeURIComponent(style)}&TILEMATRIXSET=PM&FORMAT=${encodeURIComponent(format)}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
const FONDS = {
  satellite: ['Satellite', () => window.L.tileLayer(IGN('ORTHOIMAGERY.ORTHOPHOTOS'), { maxZoom: 22, maxNativeZoom: 19, crossOrigin: 'anonymous', attribution: '© IGN' })],
  plan: ['Plan', () => window.L.tileLayer(IGN('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', 'image/png'), { maxZoom: 22, maxNativeZoom: 19, crossOrigin: 'anonymous', attribution: '© IGN' })],
};
const cadastre = () => window.L.tileLayer(IGN('CADASTRALPARCELS.PARCELLAIRE_EXPRESS', 'image/png', 'PCI vecteur'), { maxZoom: 22, maxNativeZoom: 19, crossOrigin: 'anonymous', opacity: 0.9 });

// ---------- Calculs (sur la sphère terrestre) ----------
const R = 6378137, rad = d => d * Math.PI / 180;
export function distance([a, b], [c, d]) {
  const dLat = rad(c - a), dLng = rad(d - b);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const longueur = (pts, ferme) => pts.reduce((s, p, i) => i ? s + distance(pts[i - 1], p) : s, 0) + (ferme && pts.length > 2 ? distance(pts.at(-1), pts[0]) : 0);
export function surface(pts) {
  if (pts.length < 3) return 0;
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p1 = pts[i], p2 = pts[(i + 1) % pts.length]; a += rad(p2[1] - p1[1]) * (2 + Math.sin(rad(p1[0])) + Math.sin(rad(p2[0]))); }
  return Math.abs(a * R * R / 2);
}
const nf = (v, d = 1) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmtM = m => m >= 1000 ? nf(m / 1000, 2) + ' km' : nf(m) + ' m';
export const fmtM2 = m => nf(m) + ' m²';
const TYPES = { ligne: ['Longueur', 'ruler'], surface: ['Surface', 'rect'], point: ['Point n°', 'disc'] };
export function resume(formes) {
  const l = formes.filter(f => f.type === 'ligne'), s = formes.filter(f => f.type === 'surface');
  return {
    lignes: l.map(f => ({ nom: f.nom, m: longueur(f.pts) })),
    surfaces: s.map(f => ({ nom: f.nom, m2: surface(f.pts), perimetre: longueur(f.pts, true) })),
    total_lineaire: l.reduce((a, f) => a + longueur(f.pts), 0),
    total_surface: s.reduce((a, f) => a + surface(f.pts), 0),
    total_perimetre: s.reduce((a, f) => a + longueur(f.pts, true), 0),
    points: formes.filter(f => f.type === 'point').length,
  };
}
// Texte des métrés, prêt à coller dans un devis
export function texteMetres(formes, adresse) {
  const r = resume(formes), L = [];
  if (adresse) L.push('Adresse : ' + adresse);
  r.lignes.forEach(x => L.push(`${x.nom} : ${fmtM(x.m)}`));
  r.surfaces.forEach(x => L.push(`${x.nom} : ${fmtM2(x.m2)} (périmètre ${fmtM(x.perimetre)})`));
  if (r.lignes.length > 1) L.push(`Total longueurs : ${fmtM(r.total_lineaire)}`);
  if (r.surfaces.length > 1) L.push(`Total surfaces : ${fmtM2(r.total_surface)} (périmètres ${fmtM(r.total_perimetre)})`);
  if (r.points) L.push(`${r.points} point(s) numéroté(s)`);
  return L.join('\n');
}

// ---------- Ouvrir la carte ----------
// etude : { adresse, latitude, longitude, zoom, mesures: { formes, fond, cadastre } } ou rien
// Renvoie { blob (image de la vue) | null, adresse, latitude, longitude, zoom, mesures } ou null
export function ouvrirSatellite({ etude = {}, titre = 'Plans & satellite' } = {}) {
  const el = document.body.appendChild(document.createElement('div'));
  return new Promise(res => {
    const fermer = v => { render(null, el); el.remove(); document.body.style.overflow = ''; res(v); };
    document.body.style.overflow = 'hidden';
    render(html`<${Carte} etude=${etude} titre=${titre} fermer=${fermer} />`, el);
  });
}

function Carte({ etude, titre, fermer }) {
  const div = useRef(null);
  const r = useRef({ formes: structuredClone(etude.mesures?.formes || []), en_cours: null, modif: false }).current;
  const [, maj] = useState(0);
  const rafraichir = () => maj(x => x + 1);
  const [outil, setOutil] = useState('main');
  const [couleur, setCouleur] = useState(COULEURS[2]);
  const [fond, setFond] = useState(etude.mesures?.fond || 'satellite');
  const [cad, setCad] = useState(!!etude.mesures?.cadastre);
  const [q, setQ] = useState(etude.adresse || '');
  const [props, setProps] = useState([]);
  const [adresse, setAdresse] = useState(etude.adresse || '');
  const [pret, setPret] = useState(false);
  const [att, setAtt] = useState(false);
  const [liste, setListe] = useState(false);

  // ----- Carte -----
  useEffect(() => {
    let carte;
    chargerLeaflet().then(L => {
      carte = L.map(div.current, { zoomControl: false, attributionControl: true, maxZoom: 22, zoomSnap: 0.5, tap: true });
      L.control.zoom({ position: 'topright', zoomInTitle: 'Zoomer', zoomOutTitle: 'Dézoomer' }).addTo(carte);
      L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(carte);
      carte.attributionControl.setPrefix(false);
      r.L = L; r.carte = carte; r.calque = L.layerGroup().addTo(carte);
      if (etude.latitude) carte.setView([etude.latitude, etude.longitude], +etude.zoom || 19);
      else if (r.formes.length) carte.fitBounds(r.formes.flatMap(f => f.pts), { maxZoom: 19 });
      else carte.setView([43.6108, 3.8767], 13); // Montpellier
      carte.on('click', e => clic(e.latlng));
      // la zone de la carte change de taille (liste des mesures, clavier…) : Leaflet doit le savoir
      r.ro = window.ResizeObserver && new ResizeObserver(() => carte.invalidateSize({ pan: false })); r.ro?.observe(div.current);
      setPret(true);
    }).catch(e => { erreur(e); });
    return () => { r.ro?.disconnect(); carte?.remove(); };
  }, []);
  useEffect(() => {
    if (!pret) return;
    r.fond?.remove(); r.fond = FONDS[fond][1]().addTo(r.carte); r.fond.bringToBack();
  }, [pret, fond]);
  useEffect(() => {
    if (!pret) return;
    r.cad?.remove(); r.cad = cad ? cadastre().addTo(r.carte) : null;
  }, [pret, cad]);
  useEffect(() => { if (pret) dessinerFormes(); });

  // ----- Adresse -----
  const chercher = useRef(debounce(async v => setProps(await chercherAdresse(v)), 350)).current;
  const aller = (lat, lng, label) => { r.carte?.setView([lat, lng], 20); if (label) { setAdresse(label); setQ(label); } setProps([]); r.modif = true; };
  const ici = async () => {
    const p = await position(8000);
    if (!p) return toast('Position introuvable (autorise la localisation)', true);
    r.carte?.setView([p.lat, p.lng], 20);
  };

  // ----- Dessin -----
  const prochainN = () => Math.max(0, ...r.formes.filter(f => f.type === 'point').map(f => parseInt(f.n, 10) || 0)) + 1;
  function clic(ll) {
    const o = r.outil; const pt = [+ll.lat.toFixed(7), +ll.lng.toFixed(7)];
    if (o === 'point') { const n = prochainN(); r.formes.push({ type: 'point', nom: 'Point ' + n, n: String(n), pts: [pt], couleur: r.couleur }); r.modif = true; rafraichir(); return; }
    if (o === 'ligne' || o === 'surface') {
      if (!r.en_cours) {
        const nb = r.formes.filter(f => f.type === o).length + 1;
        r.en_cours = { type: o, nom: (o === 'ligne' ? 'Longueur ' : 'Surface ') + nb, pts: [], couleur: r.couleur };
        r.formes.push(r.en_cours);
      }
      r.en_cours.pts.push(pt); r.modif = true; rafraichir();
    }
  }
  r.outil = outil; r.couleur = couleur;
  const terminer = () => {
    const f = r.en_cours; r.en_cours = null;
    if (f && (f.pts.length < 2 || (f.type === 'surface' && f.pts.length < 3))) { r.formes = r.formes.filter(x => x !== f); toast(f.type === 'surface' ? 'Une surface demande au moins 3 points' : 'Une longueur demande au moins 2 points', true); }
    rafraichir();
  };
  const retirerPoint = () => { const f = r.en_cours; if (!f) return; f.pts.pop(); if (!f.pts.length) { r.formes = r.formes.filter(x => x !== f); r.en_cours = null; } rafraichir(); };
  const choisirOutil = o => { if (r.en_cours) terminer(); setOutil(o); };

  function dessinerFormes() {
    const L = r.L, g = r.calque; g.clearLayers();
    const z = r.carte.getZoom();
    r.formes.forEach(f => {
      const c = f.couleur || COULEURS[2], enCours = f === r.en_cours;
      if (f.type === 'point') {
        const m = L.marker(f.pts[0], { draggable: true, icon: L.divIcon({ className: 'sat-pt', html: `<span style="background:${c};color:${['#FFFFFF', '#FDD835'].includes(c) ? '#111' : '#fff'}">${esc(f.n)}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] }) });
        m.on('dragend', e => { const p = e.target.getLatLng(); f.pts[0] = [+p.lat.toFixed(7), +p.lng.toFixed(7)]; r.modif = true; rafraichir(); });
        g.addLayer(m); return;
      }
      const ferme = f.type === 'surface' && !enCours;
      const forme = ferme ? L.polygon(f.pts, { color: c, weight: 3, fillOpacity: 0.18 }) : L.polyline(f.pts, { color: c, weight: 3, dashArray: enCours ? '6 6' : null });
      g.addLayer(forme);
      // longueur de chaque côté
      const segs = f.pts.map((p, i) => i ? [f.pts[i - 1], p] : null).filter(Boolean);
      if (ferme && f.pts.length > 2) segs.push([f.pts.at(-1), f.pts[0]]);
      if (z >= 17) segs.forEach(([a, b]) => { const d = distance(a, b); if (d > 0.3) g.addLayer(L.tooltip({ permanent: true, direction: 'center', className: 'sat-lbl' }).setLatLng([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]).setContent(fmtM(d))); });
      if (ferme) g.addLayer(L.tooltip({ permanent: true, direction: 'center', className: 'sat-lbl gros' }).setLatLng(forme.getBounds().getCenter()).setContent(esc(f.nom) + '<br>' + fmtM2(surface(f.pts))));
      // sommets déplaçables
      f.pts.forEach((p, i) => {
        const m = L.marker(p, { draggable: true, icon: L.divIcon({ className: 'sat-som', iconSize: [18, 18], iconAnchor: [9, 9], html: `<span style="border-color:${c}"></span>` }) });
        m.on('drag', e => { const q2 = e.target.getLatLng(); f.pts[i] = [+q2.lat.toFixed(7), +q2.lng.toFixed(7)]; forme.setLatLngs(f.pts); });
        m.on('dragend', () => { r.modif = true; rafraichir(); });
        g.addLayer(m);
      });
    });
  }
  // la carte change de zoom : les étiquettes s'affichent ou non
  useEffect(() => { if (!pret) return; const f = () => dessinerFormes(); r.carte.on('zoomend', f); return () => r.carte.off('zoomend', f); }, [pret]);

  const renommer = async f => { const n = await demander('Nom de la mesure', { titre: 'Renommer', valeur: f.nom, dessus: true }); if (n?.trim()) { f.nom = n.trim(); r.modif = true; rafraichir(); } };
  const supprimer = f => { r.formes = r.formes.filter(x => x !== f); if (r.en_cours === f) r.en_cours = null; r.modif = true; rafraichir(); };
  const centrer = f => r.carte.fitBounds(r.L.latLngBounds(f.pts), { maxZoom: 20, padding: [40, 40] });
  const copier = async () => { const t = texteMetres(r.formes, adresse); try { await navigator.clipboard.writeText(t); toast('Métrés copiés : colle-les dans ton devis'); } catch (e) { await demander('Copie ce texte', { titre: 'Métrés', valeur: t, dessus: true, multi: true }); } };

  const quitter = async () => {
    if (r.modif && !(await confirmer('Fermer sans enregistrer ?', { oui: 'Fermer sans enregistrer', danger: true, dessus: true }))) return;
    fermer(null);
  };
  const enregistrer = async () => {
    if (r.en_cours) terminer();
    setAtt(true);
    let blob = null;
    try { blob = await photographier(r); } catch (e) { console.warn(e); }
    const c = r.carte.getCenter();
    fermer({ blob, adresse: adresse || null, latitude: c.lat, longitude: c.lng, zoom: r.carte.getZoom(), mesures: { formes: r.formes, fond, cadastre: cad, resume: resume(r.formes) } });
  };

  const rs = resume(r.formes), f = r.en_cours;
  const AIDE = { main: 'Glisse pour te déplacer, pince pour zoomer. Choisis un outil pour mesurer.', ligne: 'Touche la carte point par point le long de ce que tu mesures.', surface: 'Touche chaque coin de la zone, puis « Terminer ».', point: 'Touche la carte pour poser un point numéroté.' };
  return html`<div class="studio sat" role="dialog" aria-modal="true" aria-label=${titre}>
    <div class="st-haut">
      <button class="st-b" onClick=${quitter} aria-label="Fermer"><${Icon} n="x" sw="2.2" /></button>
      <b class="st-titre">${titre}</b>
      <button class="btn pri sm" onClick=${enregistrer} disabled=${att || !pret}>${att ? 'Enregistrement…' : 'Enregistrer'}</button>
    </div>
    <div class="sat-cherche">
      <input class="inp" type="search" placeholder="Adresse du chantier…" value=${q} onInput=${e => { setQ(e.target.value); chercher(e.target.value); }} />
      <button class="st-b" onClick=${ici} aria-label="Ma position" title="Ma position"><${Icon} n="live" /></button>
      ${props.length > 0 && html`<div class="sat-props">${props.map(p => html`<button onClick=${() => aller(p.lat, p.lng, p.label)}>${p.label}</button>`)}</div>`}
    </div>
    <div class="st-zone">
      <div ref=${div} class=${cls('sat-carte', outil !== 'main' && 'vise')}></div>
      ${!pret && html`<div class="spin" style="position:absolute;inset:0;margin:auto"></div>`}
      <div class="sat-couches">
        ${Object.entries(FONDS).map(([k, [l]]) => html`<button aria-pressed=${fond === k} onClick=${() => setFond(k)}>${l}</button>`)}
        <button aria-pressed=${cad} onClick=${() => setCad(!cad)}>Cadastre</button>
      </div>
    </div>
    <div class="st-bas">
      ${f ? html`<div class="st-opts">
          <b>${f.nom} : ${f.type === 'surface' ? (f.pts.length > 2 ? fmtM2(surface(f.pts)) : f.pts.length + ' point(s)') : fmtM(longueur(f.pts))}</b>
          <button class="st-chip" onClick=${retirerPoint}><${Icon} n="undo" />Point</button>
          <button class="btn pri sm" onClick=${terminer}><${Icon} n="check" />Terminer</button>
        </div>`
      : html`<div class="st-aide">${AIDE[outil]}</div>`}
      ${outil !== 'main' && !f && html`<div class="st-opts"><div class="st-couleurs">${COULEURS.map(x => html`<button style=${`background:${x}`} aria-pressed=${couleur === x} aria-label=${'Couleur ' + x} onClick=${() => setCouleur(x)}></button>`)}</div></div>`}
      ${r.formes.length > 0 && html`<div class="sat-liste">
        <button class="sat-tot" onClick=${() => setListe(!liste)}>
          <span>${rs.lignes.length ? 'Longueurs ' + fmtM(rs.total_lineaire) : ''}${rs.lignes.length && rs.surfaces.length ? ' · ' : ''}${rs.surfaces.length ? 'Surfaces ' + fmtM2(rs.total_surface) : ''}${!rs.lignes.length && !rs.surfaces.length ? rs.points + ' point(s)' : ''}</span>
          <span class="small muted">${liste ? 'Masquer' : 'Détail'} (${r.formes.length})</span></button>
        ${liste && html`<div class="sat-lignes">${r.formes.map(x => html`<div class="sat-li">
          <span class="dot" style=${`background:${x.couleur}`}></span>
          <button class="link" style="color:inherit;text-align:left;flex:1;min-width:0" onClick=${() => centrer(x)}>${x.nom}</button>
          <b class="small">${x.type === 'point' ? '' : x.type === 'surface' ? fmtM2(surface(x.pts)) + ' · ' + fmtM(longueur(x.pts, true)) : fmtM(longueur(x.pts))}</b>
          <button class="st-b petit" onClick=${() => renommer(x)} aria-label="Renommer"><${Icon} n="pen" /></button>
          <button class="st-b petit" onClick=${() => supprimer(x)} aria-label="Supprimer"><${Icon} n="trash" /></button></div>`)}
          <button class="st-chip" style="align-self:flex-start" onClick=${copier}><${Icon} n="copy" />Copier les métrés pour le devis</button></div>`}
      </div>`}
      <div class="st-outils" style="grid-template-columns:repeat(4,1fr)">
        ${[['main', 'Déplacer', 'hand'], ['ligne', ...TYPES.ligne], ['surface', ...TYPES.surface], ['point', ...TYPES.point]].map(([k, l, i]) => html`<button aria-pressed=${outil === k} onClick=${() => choisirOutil(k)}><${Icon} n=${i} /><span>${l}</span></button>`)}
      </div>
    </div>
  </div>`;
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Image de la vue (fond de carte + tracés + mesures) pour le dossier et le devis
async function photographier(r) {
  const carte = r.carte, box = carte.getContainer(), B = box.getBoundingClientRect(), k = 2;
  const c = document.createElement('canvas'); c.width = Math.round(B.width * k); c.height = Math.round(B.height * k);
  const ctx = c.getContext('2d'); ctx.scale(k, k); ctx.fillStyle = '#222'; ctx.fillRect(0, 0, B.width, B.height);
  for (const im of box.querySelectorAll('img.leaflet-tile-loaded')) {
    const b = im.getBoundingClientRect(), op = +getComputedStyle(im.closest('.leaflet-layer') || im).opacity || 1;
    ctx.globalAlpha = op; ctx.drawImage(im, b.left - B.left, b.top - B.top, b.width, b.height); ctx.globalAlpha = 1;
  }
  const P = ll => { const p = carte.latLngToContainerPoint(ll); return [p.x, p.y]; };
  const etiquette = (t, x, y, gros) => {
    ctx.font = `800 ${gros ? 15 : 12}px Archivo, Arial`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    t.split('\n').forEach((l, i, a) => { const yy = y + (i - (a.length - 1) / 2) * (gros ? 18 : 14); const w = ctx.measureText(l).width + 10;
      ctx.fillStyle = '#000000b0'; ctx.fillRect(x - w / 2, yy - (gros ? 10 : 8), w, gros ? 20 : 16); ctx.fillStyle = '#fff'; ctx.fillText(l, x, yy); });
  };
  for (const f of r.formes) {
    const c2 = f.couleur || COULEURS[2], pts = f.pts.map(P);
    if (f.type === 'point') {
      const [x, y] = pts[0]; ctx.beginPath(); ctx.arc(x, y, 13, 0, Math.PI * 2); ctx.fillStyle = c2; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.fillStyle = ['#FFFFFF', '#FDD835'].includes(c2) ? '#111' : '#fff'; ctx.font = '800 13px Archivo, Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(f.n, x, y + 1);
      continue;
    }
    ctx.beginPath(); pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    if (f.type === 'surface') { ctx.closePath(); ctx.fillStyle = c2 + '33'; ctx.fill(); }
    ctx.lineWidth = 3; ctx.strokeStyle = c2; ctx.lineJoin = 'round'; ctx.stroke();
    const segs = pts.map((p, i) => i ? [i - 1, i] : null).filter(Boolean); if (f.type === 'surface' && pts.length > 2) segs.push([pts.length - 1, 0]);
    segs.forEach(([a, b]) => { const d = distance(f.pts[a], f.pts[b]); if (d > 0.3) etiquette(fmtM(d), (pts[a][0] + pts[b][0]) / 2, (pts[a][1] + pts[b][1]) / 2); });
    if (f.type === 'surface') { const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length; etiquette(f.nom + '\n' + fmtM2(surface(f.pts)), cx, cy, true); }
  }
  ctx.font = '600 10px Arial'; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillStyle = '#fff'; ctx.fillText('© IGN', B.width - 6, B.height - 4);
  return new Promise((ok, ko) => { try { c.toBlob(b => b ? ok(b) : ko(new Error('image')), 'image/jpeg', 0.88); } catch (e) { ko(e); } });
}
