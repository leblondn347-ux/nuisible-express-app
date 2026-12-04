// Studio photo : recadrer, pivoter et annoter une image (croix numérotées, ronds numérotés,
// flèches, texte, crayon, cadres). Tout est gardé en « calques » modifiables :
// les annotations sont enregistrées en coordonnées de l'image d'origine (retouche.objets),
// l'image d'origine n'est jamais modifiée et une image finale (JPEG) est fabriquée à l'enregistrement.
import { html, render, useState, useEffect, useRef, Icon, demander, confirmer, erreur } from './ui.js';
import { blobFichier } from './db.js';
import { cls } from './util.js';

export const COULEURS = ['#E53935', '#FB8C00', '#FDD835', '#43A047', '#1E88E5', '#8E24AA', '#111111', '#FFFFFF'];
const TAILLES = [['S', 0.6], ['M', 1], ['L', 1.6]];
const OUTILS = [
  ['main', 'Choisir', 'hand'], ['croix', 'Croix n°', 'cross'], ['rond', 'Rond n°', 'disc'], ['fleche', 'Flèche', 'arrow'],
  ['texte', 'Texte', 'text'], ['crayon', 'Crayon', 'pen'], ['cadre', 'Cadre', 'rect'], ['recadrer', 'Recadrer', 'crop'],
];
const AIDE = {
  main: 'Touche un élément pour le choisir, puis fais-le glisser. Deux doigts : zoomer / se déplacer.',
  croix: n => `Touche la photo pour poser la croix ${n}.`,
  rond: n => `Touche la photo pour poser le rond ${n}.`,
  fleche: 'Glisse le doigt du départ vers la pointe de la flèche.',
  texte: 'Touche l’endroit où écrire.',
  crayon: 'Dessine avec le doigt.',
  cadre: 'Glisse le doigt d’un coin à l’autre.',
  recadrer: 'Déplace les coins du cadre, pivote si besoin, puis « Valider ».',
};

// ---------- Géométrie : rotation par quarts de tour ----------
const tourne = (x, y, W, H, rot) => rot === 90 ? [H - y, x] : rot === 180 ? [W - x, H - y] : rot === 270 ? [y, W - x] : [x, y];
const detourne = (X, Y, W, H, rot) => rot === 90 ? [Y, H - X] : rot === 180 ? [W - X, H - Y] : rot === 270 ? [W - Y, X] : [X, Y];
const dimsTournees = (W, H, rot) => rot % 180 ? [H, W] : [W, H];
const norme = (x1, y1, x2, y2) => ({ x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) });
const rectTourne = (c, W, H, rot) => { const [a, b] = tourne(c.x, c.y, W, H, rot), [d, e] = tourne(c.x + c.w, c.y + c.h, W, H, rot); return norme(a, b, d, e); };
const rectDetourne = (r, W, H, rot) => { const [a, b] = detourne(r.x, r.y, W, H, rot), [d, e] = detourne(r.x + r.w, r.y + r.h, W, H, rot); return norme(a, b, d, e); };
// Zone visible (dans l'image tournée)
export function zoneVisible(st, W, H) {
  const [Wr, Hr] = dimsTournees(W, H, st.rot || 0);
  return st.crop ? rectTourne(st.crop, W, H, st.rot || 0) : { x: 0, y: 0, w: Wr, h: Hr };
}
// Position (en % de l'image finale) d'un point de l'image d'origine, et l'inverse : sert à garder
// les postes placés sur un plan au bon endroit quand on recadre ou pivote ce plan.
export function versPourcent(st, W, H, x, y) {
  const V = zoneVisible(st, W, H), [X, Y] = tourne(x, y, W, H, st.rot || 0);
  return [(X - V.x) / V.w * 100, (Y - V.y) / V.h * 100];
}
export function depuisPourcent(st, W, H, px, py) {
  const V = zoneVisible(st, W, H);
  return detourne(V.x + px / 100 * V.w, V.y + py / 100 * V.h, W, H, st.rot || 0);
}

const contraste = c => ['#FFFFFF', '#FDD835'].includes(c) ? '#111111' : '#FFFFFF';
const halo = c => c === '#FFFFFF' ? '#111111' : '#FFFFFF';
const police = px => `800 ${Math.max(6, px)}px Archivo, "Arial Black", Arial, sans-serif`;

// ---------- Dessin ----------
// ctx : contexte 2D ; img : image d'origine ; st : { rot, crop, objets } ; V : zone visible ;
// k : échelle ; ox, oy : décalage (écran = (X - V.x) * k + ox)
export function dessiner(ctx, img, st, V, k, ox, oy, opts = {}) {
  const W = img.width, H = img.height, rot = st.rot || 0;
  const S = (x, y) => { const [X, Y] = tourne(x, y, W, H, rot); return [(X - V.x) * k + ox, (Y - V.y) * k + oy]; };
  ctx.save();
  if (opts.clip) { ctx.beginPath(); ctx.rect(ox, oy, V.w * k, V.h * k); ctx.clip(); }
  ctx.save();
  ctx.translate(ox - V.x * k, oy - V.y * k); ctx.scale(k, k);
  if (rot === 90) { ctx.translate(H, 0); ctx.rotate(Math.PI / 2); }
  else if (rot === 180) { ctx.translate(W, H); ctx.rotate(Math.PI); }
  else if (rot === 270) { ctx.translate(0, W); ctx.rotate(-Math.PI / 2); }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0);
  ctx.restore();
  for (const o of st.objets || []) dessinerObjet(ctx, o, S, k, opts.sel === o);
  ctx.restore();
}

function trait(ctx, pts, l, c, ferme) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const [lw, col] of [[l * 1.7, halo(c)], [l, c]]) {
    ctx.beginPath(); pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    if (ferme) ctx.closePath();
    ctx.lineWidth = lw; ctx.strokeStyle = col; ctx.stroke();
  }
}
function texteHalo(ctx, t, x, y, taille, c, align = 'left') {
  ctx.font = police(taille); ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round'; ctx.lineWidth = taille * 0.28; ctx.strokeStyle = halo(c); ctx.strokeText(t, x, y);
  ctx.fillStyle = c; ctx.fillText(t, x, y);
}

// Boîte d'un objet à l'écran (pour le choisir au doigt)
function boite(ctx, o, S, k) {
  const u = o.s * k;
  if (o.t === 'croix') {
    const [x, y] = S(o.x, o.y); ctx.font = police(u * 2.3);
    const tw = ctx.measureText(String(o.n ?? '')).width;
    return { x: x - u * 1.5, y: y - u * 1.5, w: u * 3.4 + tw, h: u * 3 };
  }
  if (o.t === 'rond') { const [x, y] = S(o.x, o.y), r = rayonRond(ctx, o, u); return { x: x - r, y: y - r, w: 2 * r, h: 2 * r }; }
  if (o.t === 'texte') {
    const [x, y] = S(o.x, o.y), lignes = String(o.txt || '').split('\n'), t = u * 2.4; ctx.font = police(t);
    const w = Math.max(...lignes.map(l => ctx.measureText(l).width)); return { x: x - 4, y: y - t * 0.6, w: w + 8, h: t * 1.2 * lignes.length };
  }
  const pts = (o.t === 'crayon' ? o.pts : [[o.x1, o.y1], [o.x2, o.y2]]).map(([a, b]) => S(a, b));
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), pts };
}
const rayonRond = (ctx, o, u) => { ctx.font = police(u * 2); return Math.max(u * 1.6, ctx.measureText(String(o.n ?? '')).width / 2 + u * 0.6); };

function dessinerObjet(ctx, o, S, k, choisi) {
  const u = o.s * k, c = o.c || COULEURS[0];
  if (o.t === 'croix') {
    const [x, y] = S(o.x, o.y), d = u * 1.1;
    trait(ctx, [[x - d, y - d], [x + d, y + d]], u * 0.5, c); trait(ctx, [[x + d, y - d], [x - d, y + d]], u * 0.5, c);
    if (o.n != null && o.n !== '') texteHalo(ctx, String(o.n), x + d + u * 0.5, y, u * 2.3, c);
  } else if (o.t === 'rond') {
    const [x, y] = S(o.x, o.y), r = rayonRond(ctx, o, u);
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = c; ctx.fill();
    ctx.lineWidth = u * 0.3; ctx.strokeStyle = halo(c); ctx.stroke();
    ctx.font = police(u * 2); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = contraste(c); ctx.fillText(String(o.n ?? ''), x, y + u * 0.08);
  } else if (o.t === 'fleche') {
    const [x1, y1] = S(o.x1, o.y1), [x2, y2] = S(o.x2, o.y2), a = Math.atan2(y2 - y1, x2 - x1), t = u * 2.4;
    const p1 = [x2 - t * Math.cos(a - 0.45), y2 - t * Math.sin(a - 0.45)], p2 = [x2 - t * Math.cos(a + 0.45), y2 - t * Math.sin(a + 0.45)];
    trait(ctx, [[x1, y1], [x2 - Math.cos(a) * t * 0.5, y2 - Math.sin(a) * t * 0.5]], u * 0.5, c);
    ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(...p1); ctx.lineTo(...p2); ctx.closePath();
    ctx.lineJoin = 'round'; ctx.lineWidth = u * 0.35; ctx.strokeStyle = halo(c); ctx.stroke(); ctx.fillStyle = c; ctx.fill();
  } else if (o.t === 'texte') {
    const [x, y] = S(o.x, o.y), t = u * 2.4;
    String(o.txt || '').split('\n').forEach((l, i) => texteHalo(ctx, l, x, y + i * t * 1.2, t, c));
  } else if (o.t === 'crayon') {
    trait(ctx, o.pts.map(([a, b]) => S(a, b)), u * 0.45, c);
  } else if (o.t === 'cadre') {
    const [x1, y1] = S(o.x1, o.y1), [x2, y2] = S(o.x2, o.y2);
    trait(ctx, [[x1, y1], [x2, y1], [x2, y2], [x1, y2]], u * 0.45, c, true);
  }
  if (choisi) {
    const b = boite(ctx, o, S, k);
    ctx.save(); ctx.setLineDash([6, 5]); ctx.lineWidth = 2; ctx.strokeStyle = '#E8642C';
    ctx.strokeRect(b.x - 8, b.y - 8, b.w + 16, b.h + 16); ctx.restore();
  }
}

const distSeg = (px, py, [x1, y1], [x2, y2]) => {
  const dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l)) : 0;
  return Math.hypot(px - x1 - t * dx, py - y1 - t * dy);
};
function toucher(ctx, objets, S, k, px, py) {
  for (let i = objets.length - 1; i >= 0; i--) {
    const o = objets[i], b = boite(ctx, o, S, k);
    if (b.pts) {
      const seg = o.t === 'cadre' ? (() => { const [a, c] = b.pts; return [[a[0], a[1]], [c[0], a[1]], [c[0], c[1]], [a[0], c[1]], [a[0], a[1]]]; })() : b.pts;
      for (let j = 1; j < seg.length; j++) if (distSeg(px, py, seg[j - 1], seg[j]) < 16) return o;
      if (seg.length === 1 && Math.hypot(px - seg[0][0], py - seg[0][1]) < 16) return o;
    } else if (px > b.x - 12 && px < b.x + b.w + 12 && py > b.y - 12 && py < b.y + b.h + 12) return o;
  }
  return null;
}
const deplacerObjet = (o, dx, dy) => {
  if ('x' in o) { o.x += dx; o.y += dy; }
  if ('x1' in o) { o.x1 += dx; o.y1 += dy; o.x2 += dx; o.y2 += dy; }
  if (o.pts) o.pts = o.pts.map(([a, b]) => [a + dx, b + dy]);
};

// Image finale (JPEG) à partir de l'image d'origine et de la retouche
export async function exporter(img, st, maxCote = 2400, qualite = 0.88) {
  const V = zoneVisible(st, img.width, img.height), k = Math.min(1, maxCote / Math.max(V.w, V.h));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(V.w * k)); c.height = Math.max(1, Math.round(V.h * k));
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  dessiner(ctx, img, st, V, k, 0, 0);
  return new Promise(res => c.toBlob(res, 'image/jpeg', qualite));
}
export const chargerImage = async blob => createImageBitmap(blob, { imageOrientation: 'from-image' });

// ---------- Ouvrir le studio ----------
// source : Blob de l'image d'origine ; retouche : { rot, crop, objets } déjà faite (ou null)
// Renvoie { blob, retouche, largeur, hauteur } ou null si on ferme sans enregistrer
export function ouvrirStudio({ source, retouche, titre = 'Studio photo' }) {
  const studioEl = document.body.appendChild(document.createElement('div'));
  return new Promise(res => {
    const fermer = v => { render(null, studioEl); studioEl.remove(); document.body.style.overflow = ''; res(v); };
    document.body.style.overflow = 'hidden';
    render(html`<${Studio} source=${source} retouche=${retouche} titre=${titre} fermer=${fermer} />`, studioEl);
  });
}
// Retoucher un fichier déjà enregistré : repart toujours de l'image d'origine
export async function retoucherFichier({ bucket, chemin, retouche, titre }) {
  const original = retouche?.original || chemin;
  const source = await blobFichier(bucket, original);
  const r = await ouvrirStudio({ source, retouche, titre });
  return r && { ...r, retouche: { ...r.retouche, original } };
}

function Studio({ source, retouche, titre, fermer }) {
  const cv = useRef(null), boiteRef = useRef(null);
  const [img, setImg] = useState(null);
  const [outil, setOutil] = useState(retouche?.objets?.length ? 'main' : 'croix');
  const [couleur, setCouleur] = useState(COULEURS[0]);
  const [taille, setTaille] = useState(1);
  const [, maj] = useState(0);
  const [att, setAtt] = useState(false);
  const r = useRef({
    st: { rot: retouche?.rot || 0, crop: retouche?.crop || null, objets: structuredClone(retouche?.objets || []) },
    hist: [], futur: [], vue: { z: 1, px: 0, py: 0 }, ptrs: new Map(), geste: null, sel: null, cr: null, prochain: null,
  }).current;
  const redessiner = () => requestAnimationFrame(peindre);
  const rafraichir = () => { maj(x => x + 1); redessiner(); };

  useEffect(() => {
    chargerImage(source).then(b => { setImg(b); r.img = b; }).catch(e => { erreur(e); fermer(null); });
    const k = e => { if (document.activeElement?.closest('.modal')) return; if (e.key === 'Escape') quitter(); if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); annuler(); } if ((e.key === 'Delete' || e.key === 'Backspace') && r.sel && document.activeElement?.tagName !== 'INPUT') supprimerSel(); };
    const rs = () => redessiner();
    document.addEventListener('keydown', k); addEventListener('resize', rs);
    const ro = window.ResizeObserver && new ResizeObserver(rs); ro?.observe(boiteRef.current);
    return () => { document.removeEventListener('keydown', k); removeEventListener('resize', rs); ro?.disconnect(); };
  }, []);
  useEffect(() => {
    if (!img) return;
    if (outil === 'recadrer') { const [Wr, Hr] = dimsTournees(img.width, img.height, r.st.rot); r.cr = r.st.crop ? rectTourne(r.st.crop, img.width, img.height, r.st.rot) : { x: 0, y: 0, w: Wr, h: Hr }; r.vue = { z: 1, px: 0, py: 0 }; }
    else r.cr = null;
    if (outil !== 'main') r.sel = null;
    rafraichir();
  }, [img, outil]);

  const memo = () => { r.hist.push(JSON.stringify(r.st)); if (r.hist.length > 80) r.hist.shift(); r.futur = []; };
  const annuler = () => { if (!r.hist.length) return; r.futur.push(JSON.stringify(r.st)); r.st = JSON.parse(r.hist.pop()); r.sel = null; rafraichir(); };
  const refaire = () => { if (!r.futur.length) return; r.hist.push(JSON.stringify(r.st)); r.st = JSON.parse(r.futur.pop()); r.sel = null; rafraichir(); };
  const numeros = () => r.st.objets.filter(o => o.t === 'croix' || o.t === 'rond').map(o => parseInt(o.n, 10)).filter(n => !isNaN(n));
  const prochain = () => r.prochain ?? (Math.max(0, ...numeros()) + 1);
  const unite = () => img ? Math.max(img.width, img.height) / 80 : 10;

  // Vue : échelle et décalage pour que la zone visible tienne dans l'écran
  const geo = () => {
    const z = boiteRef.current, cw = z.clientWidth, ch = z.clientHeight;
    const V = r.cr ? { x: 0, y: 0, w: dimsTournees(img.width, img.height, r.st.rot)[0], h: dimsTournees(img.width, img.height, r.st.rot)[1] } : zoneVisible(r.st, img.width, img.height);
    const k0 = Math.min((cw - 24) / V.w, (ch - 24) / V.h), k = k0 * r.vue.z;
    return { V, k, ox: cw / 2 - V.w / 2 * k + r.vue.px, oy: ch / 2 - V.h / 2 * k + r.vue.py, cw, ch };
  };
  const Sfn = g => (x, y) => { const [X, Y] = tourne(x, y, img.width, img.height, r.st.rot); return [(X - g.V.x) * g.k + g.ox, (Y - g.V.y) * g.k + g.oy]; };
  const versTourne = (g, sx, sy) => [(sx - g.ox) / g.k + g.V.x, (sy - g.oy) / g.k + g.V.y];
  const versOrigine = (g, sx, sy) => detourne(...versTourne(g, sx, sy), img.width, img.height, r.st.rot);

  function peindre() {
    const c = cv.current; if (!c || !img) return;
    const dpr = devicePixelRatio || 1, w = boiteRef.current.clientWidth, h = boiteRef.current.clientHeight;
    c.style.width = w + 'px'; c.style.height = h + 'px';
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const g = geo();
    if (r.cr) {
      dessiner(ctx, img, { ...r.st, crop: null }, g.V, g.k, g.ox, g.oy, {});
      const a = { x: (r.cr.x - g.V.x) * g.k + g.ox, y: (r.cr.y - g.V.y) * g.k + g.oy, w: r.cr.w * g.k, h: r.cr.h * g.k };
      ctx.save(); ctx.fillStyle = '#000a'; ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.rect(a.x, a.y, a.w, a.h); ctx.fill('evenodd');
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(a.x, a.y, a.w, a.h);
      ctx.strokeStyle = '#fff6'; ctx.lineWidth = 1;
      for (const f of [1 / 3, 2 / 3]) { ctx.beginPath(); ctx.moveTo(a.x + a.w * f, a.y); ctx.lineTo(a.x + a.w * f, a.y + a.h); ctx.moveTo(a.x, a.y + a.h * f); ctx.lineTo(a.x + a.w, a.y + a.h * f); ctx.stroke(); }
      ctx.fillStyle = '#E8642C';
      for (const [x, y] of [[a.x, a.y], [a.x + a.w, a.y], [a.x, a.y + a.h], [a.x + a.w, a.y + a.h]]) { ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    } else {
      dessiner(ctx, img, r.st, g.V, g.k, g.ox, g.oy, { clip: true, sel: r.sel });
      if (r.geste?.apercu) dessinerObjet(ctx, r.geste.apercu, Sfn(g), g.k, false);
    }
  }

  // ---------- Doigts / souris ----------
  const pos = e => { const b = cv.current.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const bas = e => {
    if (!img) return;
    cv.current.setPointerCapture?.(e.pointerId);
    r.ptrs.set(e.pointerId, pos(e));
    if (r.ptrs.size === 2) { // deux doigts : zoom et déplacement
      const g = geo(), [[ax, ay], [bx, by]] = [...r.ptrs.values()], m = [(ax + bx) / 2, (ay + by) / 2];
      r.geste = { pince: true, d0: Math.hypot(bx - ax, by - ay), z0: r.vue.z, pt: versTourne(g, ...m) };
      redessiner(); return;
    }
    if (r.ptrs.size > 2) return;
    const g = geo(), [sx, sy] = pos(e), [x, y] = versOrigine(g, sx, sy), s = unite() * taille;
    if (r.cr) {
      const a = { x: (r.cr.x - g.V.x) * g.k + g.ox, y: (r.cr.y - g.V.y) * g.k + g.oy, w: r.cr.w * g.k, h: r.cr.h * g.k };
      const coins = [['nw', a.x, a.y], ['ne', a.x + a.w, a.y], ['sw', a.x, a.y + a.h], ['se', a.x + a.w, a.y + a.h]];
      const coin = coins.find(([, cx, cy]) => Math.hypot(sx - cx, sy - cy) < 30);
      r.geste = { crop: coin ? coin[0] : (sx > a.x && sx < a.x + a.w && sy > a.y && sy < a.y + a.h ? 'move' : null), dep: versTourne(g, sx, sy), cr0: { ...r.cr } };
      return;
    }
    if (outil === 'main') {
      const o = toucher(cv.current.getContext('2d'), r.st.objets, Sfn(g), g.k, sx, sy);
      r.sel = o; if (o) { memo(); r.geste = { bouge: o, dep: [x, y], rien: true }; } else r.geste = { pan: [sx, sy], p0: { ...r.vue } };
      rafraichir(); return;
    }
    if (outil === 'croix' || outil === 'rond') {
      memo(); const n = prochain(); r.st.objets.push({ t: outil, x, y, n: String(n), c: couleur, s }); r.prochain = null;
      rafraichir(); return;
    }
    if (outil === 'texte') {
      r.geste = null;
      demander('Texte à écrire sur la photo', { titre: 'Texte', oui: 'Ajouter', dessus: true, multi: true }).then(t => { if (t && t.trim()) { memo(); const o = { t: 'texte', x, y, txt: t.trim(), c: couleur, s }; r.st.objets.push(o); setOutil('main'); r.sel = o; rafraichir(); } });
      return;
    }
    if (outil === 'crayon') r.geste = { apercu: { t: 'crayon', pts: [[x, y]], c: couleur, s } };
    if (outil === 'fleche' || outil === 'cadre') r.geste = { apercu: { t: outil, x1: x, y1: y, x2: x, y2: y, c: couleur, s } };
    redessiner();
  };
  const bouge = e => {
    if (!r.ptrs.has(e.pointerId) || !img) return;
    r.ptrs.set(e.pointerId, pos(e));
    const G = r.geste; if (!G) return;
    const g = geo(), [sx, sy] = pos(e);
    if (G.pince && r.ptrs.size >= 2) {
      const [[ax, ay], [bx, by]] = [...r.ptrs.values()], m = [(ax + bx) / 2, (ay + by) / 2];
      r.vue.z = Math.max(1, Math.min(10, G.z0 * Math.hypot(bx - ax, by - ay) / (G.d0 || 1)));
      recentrer(G.pt, m); redessiner(); return;
    }
    if (G.pince) return;
    if (G.crop) {
      const [X, Y] = versTourne(g, sx, sy), [Wr, Hr] = dimsTournees(img.width, img.height, r.st.rot), c0 = G.cr0, mn = Math.max(Wr, Hr) / 20;
      let { x, y, w, h } = c0; const x2 = x + w, y2 = y + h;
      const cl = (v, a, b) => Math.max(a, Math.min(b, v));
      if (G.crop === 'move') { x = cl(c0.x + X - G.dep[0], 0, Wr - w); y = cl(c0.y + Y - G.dep[1], 0, Hr - h); }
      else {
        const nx = G.crop.includes('w') ? cl(X, 0, x2 - mn) : x, ny = G.crop.includes('n') ? cl(Y, 0, y2 - mn) : y;
        const nx2 = G.crop.includes('e') ? cl(X, x + mn, Wr) : x2, ny2 = G.crop.includes('s') ? cl(Y, y + mn, Hr) : y2;
        x = nx; y = ny; w = nx2 - nx; h = ny2 - ny;
      }
      r.cr = { x, y, w, h }; redessiner(); return;
    }
    if (G.pan) { r.vue.px = G.p0.px + sx - G.pan[0]; r.vue.py = G.p0.py + sy - G.pan[1]; redessiner(); return; }
    const [x, y] = versOrigine(g, sx, sy);
    if (G.bouge) { deplacerObjet(G.bouge, x - G.dep[0], y - G.dep[1]); G.dep = [x, y]; G.rien = false; redessiner(); return; }
    if (G.apercu?.t === 'crayon') G.apercu.pts.push([x, y]);
    else if (G.apercu) { G.apercu.x2 = x; G.apercu.y2 = y; }
    redessiner();
  };
  const haut = e => {
    r.ptrs.delete(e.pointerId);
    const G = r.geste;
    if (G?.pince) { if (r.ptrs.size === 0) r.geste = null; return; }
    if (G?.apercu) {
      const o = G.apercu, g = img && geo(); const k = g?.k || 1;
      const assez = o.t === 'crayon' ? o.pts.length > 1 : Math.hypot((o.x2 - o.x1) * k, (o.y2 - o.y1) * k) > 12;
      if (assez) { memo(); r.st.objets.push(o); }
    }
    if (G?.bouge && G.rien) r.hist.pop();
    r.geste = null; rafraichir();
  };
  const recentrer = (pt, [mx, my]) => {
    const g0 = geo(); // avec le nouveau zoom, le point pt (image tournée) doit rester sous les doigts
    r.vue.px += mx - ((pt[0] - g0.V.x) * g0.k + g0.ox); r.vue.py += my - ((pt[1] - g0.V.y) * g0.k + g0.oy);
  };
  const molette = e => {
    if (!img) return; e.preventDefault();
    const g = geo(), m = pos(e), pt = versTourne(g, ...m);
    r.vue.z = Math.max(1, Math.min(10, r.vue.z * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    if (r.vue.z === 1) { r.vue.px = 0; r.vue.py = 0; } else recentrer(pt, m);
    redessiner();
  };
  useEffect(() => { const c = cv.current; c.addEventListener('wheel', molette, { passive: false }); return () => c.removeEventListener('wheel', molette); });

  // ---------- Actions ----------
  const pivoter = sens => {
    memo(); r.st.rot = (r.st.rot + (sens > 0 ? 90 : 270)) % 360;
    if (r.cr) { const [Wr, Hr] = dimsTournees(img.width, img.height, r.st.rot); r.cr = { x: 0, y: 0, w: Wr, h: Hr }; r.st.crop = null; }
    r.vue = { z: 1, px: 0, py: 0 }; rafraichir();
  };
  const validerCadre = () => {
    const [Wr, Hr] = dimsTournees(img.width, img.height, r.st.rot), c = r.cr;
    memo();
    r.st.crop = (c.x < 1 && c.y < 1 && c.w > Wr - 2 && c.h > Hr - 2) ? null : rectDetourne(c, img.width, img.height, r.st.rot);
    r.vue = { z: 1, px: 0, py: 0 }; setOutil('main');
  };
  const supprimerSel = () => { if (!r.sel) return; memo(); r.st.objets = r.st.objets.filter(o => o !== r.sel); r.sel = null; rafraichir(); };
  const majSel = ch => { if (!r.sel) return; memo(); Object.assign(r.sel, ch); rafraichir(); };
  const choisirCouleur = c => { setCouleur(c); if (r.sel) majSel({ c }); };
  const choisirTaille = t => { setTaille(t); if (r.sel) majSel({ s: unite() * t }); };
  const quitter = async () => {
    if (r.hist.length && !(await confirmer('Fermer sans enregistrer les changements ?', { oui: 'Fermer sans enregistrer', danger: true, dessus: true }))) return;
    fermer(null);
  };
  const enregistrer = async () => {
    if (!img) return;
    setAtt(true);
    try {
      const blob = await exporter(img, r.st);
      const V = zoneVisible(r.st, img.width, img.height);
      fermer({ blob, retouche: { rot: r.st.rot, crop: r.st.crop, objets: r.st.objets, largeur: img.width, hauteur: img.height }, largeur: V.w, hauteur: V.h });
    } catch (e) { erreur(e); setAtt(false); }
  };

  const sel = r.sel, aide = AIDE[outil], n = prochain();
  return html`<div class="studio" role="dialog" aria-modal="true" aria-label=${titre}>
    <div class="st-haut">
      <button class="st-b" onClick=${quitter} aria-label="Fermer"><${Icon} n="x" sw="2.2" /></button>
      <b class="st-titre">${titre}</b>
      <button class="st-b" onClick=${annuler} disabled=${!r.hist.length} aria-label="Annuler"><${Icon} n="undo" sw="2" /></button>
      <button class="st-b" onClick=${refaire} disabled=${!r.futur.length} aria-label="Rétablir"><${Icon} n="redo" sw="2" /></button>
      <button class="btn pri sm" onClick=${enregistrer} disabled=${att || !img || outil === 'recadrer'}>${att ? 'Enregistrement…' : 'Enregistrer'}</button>
    </div>
    <div class="st-zone" ref=${boiteRef}>
      <canvas ref=${cv} class=${cls('st-cv', outil === 'main' ? 'prendre' : 'vise')} onPointerDown=${bas} onPointerMove=${bouge} onPointerUp=${haut} onPointerCancel=${haut}></canvas>
      ${!img && html`<div class="spin" style="position:absolute;inset:0;margin:auto"></div>`}
      ${r.vue.z > 1 && html`<button class="st-zoom" onClick=${() => { r.vue = { z: 1, px: 0, py: 0 }; rafraichir(); }}>Voir tout</button>`}
    </div>
    <div class="st-bas">
      <div class="st-aide">${typeof aide === 'function' ? aide(n) : aide}</div>
      ${outil === 'recadrer' ? html`<div class="st-opts">
          <button class="st-chip" onClick=${() => pivoter(-1)}><${Icon} n="rotl" />Pivoter</button>
          <button class="st-chip" onClick=${() => pivoter(1)}><${Icon} n="rotr" />Pivoter</button>
          <button class="st-chip" onClick=${() => { const [Wr, Hr] = dimsTournees(img.width, img.height, r.st.rot); r.cr = { x: 0, y: 0, w: Wr, h: Hr }; redessiner(); }}>Toute l'image</button>
          <button class="btn pri sm" style="margin-left:auto" onClick=${validerCadre}><${Icon} n="check" />Valider</button>
        </div>`
      : sel ? html`<div class="st-opts">
          ${(sel.t === 'croix' || sel.t === 'rond') && html`<label class="st-num">N°<input value=${sel.n} onInput=${e => { sel.n = e.target.value; redessiner(); }} onFocus=${memo} inputmode="numeric" /></label>`}
          ${sel.t === 'texte' && html`<button class="st-chip" onClick=${async () => { const t = await demander('Texte', { titre: 'Modifier le texte', valeur: sel.txt, dessus: true, multi: true }); if (t != null && t.trim()) majSel({ txt: t.trim() }); }}><${Icon} n="pen" />Texte</button>`}
          <${Couleurs} c=${sel.c} onChange=${choisirCouleur} />
          <button class="st-chip dan" onClick=${supprimerSel}><${Icon} n="trash" />Supprimer</button>
          <button class="st-chip" onClick=${() => { r.sel = null; rafraichir(); }}>OK</button>
        </div>`
      : html`<div class="st-opts">
          <${Couleurs} c=${couleur} onChange=${choisirCouleur} />
          <div class="st-tailles">${TAILLES.map(([l, v]) => html`<button aria-pressed=${taille === v} onClick=${() => choisirTaille(v)}>${l}</button>`)}</div>
          ${(outil === 'croix' || outil === 'rond') && html`<label class="st-num">Prochain n°<input value=${n} onInput=${e => { const v = parseInt(e.target.value, 10); r.prochain = isNaN(v) ? null : v; maj(x => x + 1); }} inputmode="numeric" /></label>`}
        </div>`}
      <div class="st-outils">${OUTILS.map(([k, l, i]) => html`<button aria-pressed=${outil === k} onClick=${() => setOutil(k)}><${Icon} n=${i} /><span>${l}</span></button>`)}</div>
    </div>
  </div>`;
}

const Couleurs = ({ c, onChange }) => html`<div class="st-couleurs">${COULEURS.map(x => html`<button style=${`background:${x}`} aria-pressed=${c === x} aria-label=${'Couleur ' + x} onClick=${() => onChange(x)}></button>`)}</div>`;
