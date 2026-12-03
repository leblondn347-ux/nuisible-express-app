// Boussole : utilise le capteur d'orientation du téléphone (Android : orientation « absolue » ; iPhone : cap du compas)
import { html, useState, useEffect, useRef, Modal, ouvrir, Icon } from './ui.js';

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const NOMS = { N: 'Nord', NE: 'Nord-Est', E: 'Est', SE: 'Sud-Est', S: 'Sud', SO: 'Sud-Ouest', O: 'Ouest', NO: 'Nord-Ouest' };
export const direction = cap => POINTS[Math.round(cap / 45) % 8];

// Écoute le capteur ; renvoie { cap, etat } avec etat = 'attente' | 'ok' | 'autoriser' | 'absent'
export function useCap() {
  const [st, setSt] = useState({ cap: null, etat: 'attente' });
  const brancher = useRef(null);
  useEffect(() => {
    let fini = false, recu = false, lisse = null;
    const ecran = () => (screen.orientation?.angle ?? window.orientation ?? 0) || 0;
    const prendre = cap => {
      if (cap == null || isNaN(cap)) return;
      recu = true;
      // lissage (évite que l'aiguille tremble), en tenant compte du passage 359° -> 0°
      if (lisse == null) lisse = cap; else { let d = ((cap - lisse + 540) % 360) - 180; lisse = (lisse + d * 0.25 + 360) % 360; }
      setSt({ cap: lisse, etat: 'ok' });
    };
    const absolu = e => { if (e.alpha != null) prendre((360 - e.alpha + ecran()) % 360); };
    const ios = e => { if (e.webkitCompassHeading != null) prendre((e.webkitCompassHeading + ecran()) % 360); else if (e.absolute && e.alpha != null) prendre((360 - e.alpha + ecran()) % 360); };
    const permission = typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function';
    const ecouter = (apresDemande) => {
      removeEventListener('deviceorientationabsolute', absolu); removeEventListener('deviceorientation', ios);
      if ('ondeviceorientationabsolute' in window) addEventListener('deviceorientationabsolute', absolu);
      else addEventListener('deviceorientation', ios);
      // pas de mesure : soit il faut l'autorisation (iPhone), soit l'appareil n'a pas de boussole
      setTimeout(() => { if (!fini && !recu) setSt(s => s.etat === 'ok' ? s : { cap: null, etat: permission && !apresDemande ? 'autoriser' : 'absent' }); }, 2500);
    };
    brancher.current = async () => {
      try { if ((await DeviceOrientationEvent.requestPermission()) !== 'granted') return setSt({ cap: null, etat: 'absent' }); } catch (e) { }
      setSt({ cap: null, etat: 'attente' }); ecouter(true);
    };
    if (typeof DeviceOrientationEvent === 'undefined') setSt({ cap: null, etat: 'absent' });
    else ecouter();
    return () => { fini = true; removeEventListener('deviceorientationabsolute', absolu); removeEventListener('deviceorientation', ios); };
  }, []);
  return { ...st, autoriser: () => brancher.current?.() };
}

// Cadran : la rose tourne pour que « N » montre le nord ; le repère orange en haut = où pointe le téléphone
export function Cadran({ cap, grand }) {
  const tour = useRef({ affiche: 0 });
  // rotation cumulée pour ne pas faire un tour complet entre 359° et 0°
  if (cap != null) { const t = tour.current, cible = -cap, d = ((cible - t.affiche) % 360 + 540) % 360 - 180; t.affiche += d; }
  const graduations = Array.from({ length: 72 }, (_, i) => i * 5);
  return html`<div class=${'bs-cadran' + (grand ? ' grand' : '')} aria-hidden="true">
    <div class="bs-repere"></div>
    <svg class="bs-rose" viewBox="0 0 100 100" style=${`transform:rotate(${tour.current.affiche}deg)`}>
      ${graduations.map(a => html`<line x1="50" y1=${a % 45 === 0 ? 4 : a % 15 === 0 ? 5.5 : 6.5} x2="50" y2="9" stroke=${a === 0 ? '#E53935' : '#8E887E'} stroke-width=${a % 45 === 0 ? 1.2 : 0.5} transform=${`rotate(${a} 50 50)`} />`)}
      ${POINTS.map((p, i) => html`<text x="50" y=${p.length > 1 ? 19 : 20} text-anchor="middle" dominant-baseline="middle" font-family="Archivo, Arial" font-weight="800"
        font-size=${p.length > 1 ? 5.5 : 9} fill=${p === 'N' ? '#E53935' : p.length > 1 ? '#8E887E' : '#F3EEE3'} transform=${`rotate(${i * 45} 50 50)`}>${p}</text>`)}
      <path d="M50 26 L55 50 L50 47 L45 50 Z" fill="#E53935" /><path d="M50 74 L55 50 L50 53 L45 50 Z" fill="#8E887E" />
      <circle cx="50" cy="50" r="2.5" fill="#F3EEE3" />
    </svg></div>`;
}

const Message = ({ etat, autoriser }) => etat === 'autoriser' ? html`<button class="btn pri sm" onClick=${e => { e.stopPropagation(); autoriser(); }}>Activer la boussole</button>`
  : etat === 'absent' ? html`<span class="small muted">Pas de boussole sur cet appareil (utilise le téléphone).</span>`
  : html`<span class="small muted">Recherche du nord…</span>`;

// Petite carte pour l'écran d'accueil ; un toucher l'agrandit
export function CarteBoussole() {
  const b = useCap();
  return html`<div class="card" style="padding:12px 16px"><div class="boussole" role="button" tabindex="0" onClick=${() => ouvrir(GrandeBoussole)} aria-label="Ouvrir la boussole">
    <${Cadran} cap=${b.cap} />
    <div style="flex:1;min-width:0">
      <div class="eyebrow"><${Icon} n="compass" /> Boussole</div>
      ${b.etat === 'ok' ? html`<div class="bs-cap">${Math.round(b.cap)}° <span style="color:var(--orange)">${direction(b.cap)}</span></div>
        <div class="small muted">Le téléphone pointe vers le ${NOMS[direction(b.cap)].toLowerCase()}. Touche pour agrandir.</div>` : html`<${Message} ...${b} />`}
    </div></div></div>`;
}

export function GrandeBoussole({ fermer }) {
  const b = useCap();
  return html`<${Modal} titre="Boussole" onClose=${() => fermer()} pied=${html`<button class="btn pri" onClick=${() => fermer()}>Fermer</button>`}>
    <${Cadran} cap=${b.cap} grand />
    <div style="text-align:center">
      ${b.etat === 'ok' ? html`<div class="bs-cap" style="font-size:2.6rem">${Math.round(b.cap)}°</div><div style="font-weight:700;color:var(--orange)">${NOMS[direction(b.cap)]}</div>` : html`<${Message} ...${b} />`}
    </div>
    <p class="small muted" style="margin:0;text-align:center">Tiens le téléphone à plat, loin des objets métalliques. Si l'aiguille semble fausse, fais un « 8 » en l'air avec le téléphone pour recalibrer.</p>
  <//>`;
}
