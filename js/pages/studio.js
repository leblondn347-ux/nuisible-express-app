// Studio : photos de plans annotées (croix numérotées, flèches, texte…), hors intervention ou avant un devis
import { html, useState, useEffect, Icon, Titre, Chargement, Vide, useCharge, Modal, ouvrir, Texte, Choix, erreur, toast, confirmer, choisirFichier } from '../ui.js';
import { sb, run, moi, ajouter, modifier, corbeille, envoyerFichier, urlFichier, blobFichier, cheminEntreprise } from '../db.js';
import { nomClient } from '../data.js';
import { tousClients } from './clients.js';
import { ouvrirStudio, retoucherFichier } from '../studio.js';
import { CarteBoussole } from '../boussole.js';
import { fmtDate, reduireImage, uuid, matches, telecharger, fileSafe } from '../util.js';

const charger = () => run(sb.from('studio').select('*').is('supprime_le', null).order('cree_le', { ascending: false }).limit(300));

// Enregistre l'image finale d'un élément du studio (nouveau fichier à chaque fois : l'ancien reste)
async function envoyerRendu(id, blob) {
  const chemin = cheminEntreprise('studio', id, 'rendu-' + Date.now() + '.jpg');
  await envoyerFichier('plans', chemin, blob, 'image/jpeg');
  return chemin;
}

// Nouvelle photo annotée : photo -> studio -> enregistrement (original + image finale)
export async function nouvellePhotoStudio({ camera, client_id = null, nom } = {}) {
  const [f] = await choisirFichier({ accept: 'image/*', capture: camera ? 'environment' : undefined });
  if (!f) return null;
  const source = await reduireImage(f, 2400, 0.88);
  const r = await ouvrirStudio({ source, titre: nom || 'Nouveau plan annoté' });
  if (!r) return null;
  const id = uuid(), original = cheminEntreprise('studio', id, 'original-' + Date.now() + '.jpg');
  await envoyerFichier('plans', original, source, 'image/jpeg');
  const image_chemin = await envoyerRendu(id, r.blob);
  return ajouter('studio', { id, type: 'photo', nom: nom || 'Plan du ' + fmtDate(new Date()), client_id, image_chemin, retouche: { ...r.retouche, original }, cree_par: moi.profil?.id });
}

export function Studio() {
  const [items, recharger] = useCharge(charger);
  const [clients] = useCharge(tousClients);
  const [q, setQ] = useState('');
  if (!items) return html`<${Chargement} />`;
  const cl = Object.fromEntries((clients || []).map(c => [c.id, c]));
  const nouveau = async camera => {
    try { const it = await nouvellePhotoStudio({ camera }); if (it) { toast('Enregistré dans le studio'); recharger(); ouvrir(FicheStudio, { it, clients, recharger }); } } catch (e) { erreur(e); }
  };
  const l = items.filter(it => matches(q, it.nom, it.notes, it.adresse, nomClient(cl[it.client_id])));
  return html`
    <${Titre} sur="Photos de plans, annotations" em="studio">Le<//>
    <div class="st-nouveau">
      <button onClick=${() => nouveau(true)}><${Icon} n="cam" />Photographier un plan<small>Plan d'évacuation, plan papier… puis croix numérotées, flèches, texte</small></button>
      <button onClick=${() => nouveau(false)}><${Icon} n="up" />Annoter une image<small>Depuis la galerie ou l'ordinateur (capture d'écran, plan reçu…)</small></button>
    </div>
    <${CarteBoussole} />
    <div class="card">
      <div class="ch"><h3>Mes plans et photos annotés</h3><span class="small muted">${items.length}</span></div>
      ${items.length > 6 && html`<input class="inp" type="search" placeholder="Rechercher un nom, un client…" value=${q} onInput=${e => setQ(e.target.value)} style="margin-bottom:12px" />`}
      ${l.length === 0 ? html`<${Vide}>${items.length ? 'Rien ne correspond.' : 'Rien pour l’instant. Photographie un plan pour commencer.'}<//>` : html`<div class="st-grille">
        ${l.map(it => html`<${Carte} it=${it} client=${cl[it.client_id]} onClick=${() => ouvrir(FicheStudio, { it, clients, recharger })} />`)}</div>`}
    </div>
    <p class="small muted">Pour annoter le plan d'un client avec ses postes : ouvre l'intervention, onglet « Postes », puis « Retoucher le plan ». Pour une photo d'intervention : onglet « Photos », touche la photo puis « Annoter ».</p>`;
}

function Carte({ it, client, onClick }) {
  const [u, setU] = useState(null);
  useEffect(() => { urlFichier('plans', it.image_chemin).then(setU); }, [it.image_chemin]);
  return html`<button class="st-carte" onClick=${onClick}>
    <div class="im">${u ? html`<img src=${u} alt=${it.nom} loading="lazy" />` : html`<${Icon} n="studio" />`}</div>
    <div class="tx"><b>${it.nom}</b><small>${[client && nomClient(client), fmtDate(it.modifie_le || it.cree_le)].filter(Boolean).join(' · ')}</small></div></button>`;
}

function FicheStudio({ fermer, it, clients, recharger }) {
  const [f, setF] = useState({ ...it });
  const [u, setU] = useState(null);
  const [att, setAtt] = useState(false);
  useEffect(() => { setU(null); urlFichier('plans', f.image_chemin).then(setU); }, [f.image_chemin]);
  const set = k => v => setF(x => ({ ...x, [k]: v }));
  const sauver = async (ch = {}) => {
    const row = { nom: f.nom || 'Sans titre', client_id: f.client_id || null, notes: f.notes || null, ...ch };
    await modifier('studio', it.id, row); Object.assign(it, row); recharger();
  };
  const retoucher = async () => {
    try {
      const r = await retoucherFichier({ bucket: 'plans', chemin: f.image_chemin, retouche: f.retouche, titre: f.nom });
      if (!r) return;
      setAtt(true);
      const image_chemin = await envoyerRendu(it.id, r.blob);
      await sauver({ image_chemin, retouche: r.retouche });
      setF(x => ({ ...x, image_chemin, retouche: r.retouche })); toast('Image enregistrée');
    } catch (e) { erreur(e); }
    setAtt(false);
  };
  const nomFichier = () => fileSafe(f.nom) + '.jpg';
  const dl = async () => { try { telecharger(await blobFichier('plans', f.image_chemin), nomFichier()); } catch (e) { erreur(e); } };
  const partager = async () => {
    try {
      const fichier = new File([await blobFichier('plans', f.image_chemin)], nomFichier(), { type: 'image/jpeg' });
      if (navigator.canShare?.({ files: [fichier] })) await navigator.share({ files: [fichier], title: f.nom });
      else { telecharger(fichier, nomFichier()); toast('Partage impossible ici : image téléchargée'); }
    } catch (e) { if (e.name !== 'AbortError') erreur(e); }
  };
  const jeter = async () => {
    if (!(await confirmer(`Supprimer « ${f.nom} » du studio ?`, { oui: 'Supprimer', danger: true }))) return;
    try { await corbeille('studio', it.id); recharger(); fermer(); } catch (e) { erreur(e); }
  };
  const fin = async () => { try { await sauver(); fermer(); } catch (e) { erreur(e); } };
  return html`<${Modal} titre=${f.nom || 'Plan'} large onClose=${fin} pied=${html`<button class="btn danger" style="margin-right:auto" onClick=${jeter}><${Icon} n="trash" /></button>
      <button class="btn ghost" onClick=${partager}><${Icon} n="share" />Partager</button><button class="btn ghost" onClick=${dl}><${Icon} n="dl" />Télécharger</button><button class="btn pri" onClick=${fin}>Fermer</button>`}>
    <div style="position:relative">${u ? html`<img src=${u} alt=${f.nom} style="width:100%;max-height:55vh;object-fit:contain;background:#000;border-radius:12px;display:block" />` : html`<${Chargement} />`}</div>
    <button class="btn pri" disabled=${att} onClick=${retoucher}><${Icon} n="pen" />${att ? 'Enregistrement…' : 'Annoter / recadrer / pivoter'}</button>
    <div class="form">
      <${Texte} label="Nom" value=${f.nom} onInput=${set('nom')} placeholder="ex. Plan RDC résidence Les Pins" />
      <${Choix} label="Client (facultatif)" value=${f.client_id} onChange=${set('client_id')} vide="— Aucun —" options=${(clients || []).map(c => [c.id, nomClient(c)])} />
      <${Texte} label="Notes" full rows="3" value=${f.notes} onInput=${set('notes')} placeholder="Accès, remarques, ce qu'il faut prévoir…" />
    </div>
  <//>`;
}
