// Documents (tout fichier) et rapports PDF classés par nom, date, n° de facture
import { html, useState, useEffect, Icon, Titre, Chargement, Vide, useCharge, Modal, ouvrir, Texte, Choix, Champ, Pastilles, erreur, toast, confirmer, demander, choisirFichier } from '../ui.js';
import { sb, run, moi, liste, estAdmin, envoyerFichier, cheminEntreprise, urlFichier, blobFichier, ajouter, modifier, lire } from '../db.js';
import { fmtDate, fmtTaille, extOf, matches, uuid, dayKey, fileSafe, telecharger, cls } from '../util.js';
import { googlePret, chercherDrive, telechargerDrive, envoyerDrive } from '../google.js';
import { rapportsAEnvoyer, lireFiltreTech, filtrerTech } from '../data.js';
import { FiltreTech } from './planning.js';

export const TYPES_RAPPORT = ['Rapport', 'Avis de passage', 'Fiche délai de rentrée'];
const icone = d => { const e = extOf(d.nom) || extOf(d.chemin); return /jpe?g|png|webp|heic/.test(e) ? ['IMG', 'img'] : [e ? e.toUpperCase().slice(0, 4) : 'DOC', '']; };

export async function ouvrirDoc(d) { const u = await urlFichier('documents', d.chemin); if (u) window.open(u, '_blank'); else toast("Impossible d'ouvrir le fichier.", true); }
export async function telechargerDoc(d) { try { telecharger(await blobFichier('documents', d.chemin), d.nom.includes('.') ? d.nom : d.nom + '.' + extOf(d.chemin)); } catch (e) { erreur(e); } }

export async function ajouterDocuments(fichiers, ratt = {}, type = 'Autre', date = null) {
  const out = [];
  for (const f of fichiers) {
    const id = uuid(), chemin = cheminEntreprise('documents', ratt.client_id || 'entreprise', `${dayKey(new Date())}-${fileSafe(f.name.replace(/\.[^.]+$/, ''))}-${id.slice(0, 6)}.${extOf(f.name) || 'bin'}`);
    await envoyerFichier('documents', chemin, f);
    out.push(await ajouter('documents', { id, type_document: type, nom: f.name, chemin, type_mime: f.type || null, taille_octets: f.size, date_document: date || dayKey(new Date()), cree_par: moi.profil?.id, ...ratt }));
  }
  return out;
}
// ---------- Google Drive : envoyer un document, ou en reprendre depuis le Drive ----------
async function versDrive(d) {
  try {
    toast('Envoi vers Google Drive…');
    const nom = d.nom.includes('.') ? d.nom : d.nom + '.' + extOf(d.chemin);
    await envoyerDrive(await blobFichier('documents', d.chemin), nom);
    toast('Envoyé dans ton Drive, dossier « Nuisible Express 34 (appli) »');
  } catch (e) { erreur(e); }
}
function ChoixDrive({ fermer }) {
  const [qq, setQ] = useState('');
  const [l, setL] = useState(null);
  const [sel, setSel] = useState([]);
  const [att, setAtt] = useState(false);
  const [msg, setMsg] = useState(null);
  const cherche = async () => { setMsg(null); setAtt(true); try { setL(await chercherDrive(qq.trim())); setSel([]); } catch (e) { setMsg(e.message || String(e)); } setAtt(false); };
  useEffect(() => { cherche(); }, []);
  const go = async () => {
    setAtt(true);
    try { const out = []; for (const f of l.filter(x => sel.includes(x.id))) out.push(await telechargerDrive(f)); fermer(out); }
    catch (e) { erreur(e); setAtt(false); }
  };
  return html`<${Modal} titre="Choisir dans Google Drive" onClose=${() => fermer([])} large pied=${html`<button class="btn ghost" onClick=${() => fermer([])}>Annuler</button><button class="btn pri" disabled=${!sel.length || att} onClick=${go}>${att && sel.length ? 'Récupération…' : `Ajouter ${sel.length} fichier(s)`}</button>`}>
    <div class="stack" style="gap:10px">
      <form class="row" onSubmit=${e => { e.preventDefault(); cherche(); }}><input class="inp" type="search" placeholder="Nom du fichier (ex. D-2026-0054, Benmussa…)" value=${qq} onInput=${e => setQ(e.target.value)} style="flex:1;min-width:180px" /><button class="btn" disabled=${att}>Rechercher</button></form>
      ${msg && html`<div class="err">${msg}</div>`}
      ${!l ? html`<${Chargement} />` : l.length === 0 ? html`<${Vide}>Aucun fichier trouvé.<//>` : html`<div style="max-height:50vh;overflow:auto">${l.map(f => html`<label class="check" style="margin-bottom:6px"><input type="checkbox" checked=${sel.includes(f.id)} onChange=${() => setSel(sel.includes(f.id) ? sel.filter(x => x !== f.id) : [...sel, f.id])} />
        <div><b>${f.name}</b><div class="small muted">${[fmtDate(f.modifiedTime), f.size && fmtTaille(+f.size)].filter(Boolean).join(' · ')}</div></div></label>`)}</div>`}
    </div><//>`;
}
export const choisirDansDrive = () => ouvrir(ChoixDrive, {});

// Choisir des documents déjà enregistrés dans l'appli (Documents, dossiers FDS…)
function ChoixAppli({ fermer, exclure = [] }) {
  const [qq, setQ] = useState('');
  const [sel, setSel] = useState([]);
  const [docs, setDocs] = useState(null);
  const [dossiers, setDossiers] = useState([]);
  useEffect(() => { Promise.all([chargerTous(null), chargerDossiers().catch(() => [])]).then(([d, ds]) => { setDocs(d); setDossiers(ds); }).catch(erreur); }, []);
  const nomDos = id => dossiers.find(x => x.id === id)?.nom;
  const vus = new Set(exclure);
  const l = (docs || []).filter(d => !vus.has(d.chemin) && (!qq || matches(qq, d.nom, d.type_document, d.client?.nom_affiche, nomDos(d.rangement_id)))).slice(0, 200);
  return html`<${Modal} titre="Choisir dans l'appli" onClose=${() => fermer([])} large pied=${html`<button class="btn ghost" onClick=${() => fermer([])}>Annuler</button><button class="btn pri" disabled=${!sel.length} onClick=${() => fermer((docs || []).filter(d => sel.includes(d.id)))}>Joindre ${sel.length} document(s)</button>`}>
    <div class="stack" style="gap:10px">
      <input class="inp" type="search" placeholder="Rechercher (nom, FDS, client…)" value=${qq} onInput=${e => setQ(e.target.value)} />
      ${!docs ? html`<${Chargement} />` : l.length === 0 ? html`<${Vide}>Aucun document trouvé.<//>` : html`<div style="max-height:55vh;overflow:auto">${l.map(d => html`<label class="check" style="margin-bottom:6px"><input type="checkbox" checked=${sel.includes(d.id)} onChange=${() => setSel(sel.includes(d.id) ? sel.filter(x => x !== d.id) : [...sel, d.id])} />
        <div style="min-width:0"><b>${d.nom}</b><div class="small muted">${[nomDos(d.rangement_id) && '📁 ' + nomDos(d.rangement_id), d.type_document, d.client?.nom_affiche, fmtDate(d.date_document)].filter(Boolean).join(' · ')}</div></div></label>`)}</div>`}
    </div><//>`;
}
// Rattache des documents existants (même fichier, nouvelle fiche liée au passage / client)
export async function joindreExistants(liste, ratt = {}) {
  for (const d of liste) await ajouter('documents', { type_document: d.type_document || 'Autre', nom: d.nom, chemin: d.chemin, type_mime: d.type_mime, taille_octets: d.taille_octets, date_document: d.date_document || dayKey(new Date()), cree_par: moi.profil?.id, ...ratt });
}

async function renommer(d) {
  const n = await demander('Nouveau nom du document', { titre: 'Renommer', valeur: d.nom });
  if (!n || n === d.nom) return false;
  await modifier('documents', d.id, { nom: n }); d.nom = n; return true;
}
async function supprimerDoc(d) {
  if (!(await confirmer(`Supprimer « ${d.nom} » ? Il ne sera plus visible (une copie reste en sauvegarde).`, { danger: true, oui: 'Supprimer' }))) return false;
  await modifier('documents', d.id, { supprime_le: new Date().toISOString() }); return true;
}

function LigneDoc({ d, maj, client, dossier, deplacer, sel, onSel }) {
  const [ic, c] = icone(d);
  return html`<div class=${cls('drow', onSel && 'avecsel')}>${onSel && html`<input type="checkbox" class="selbox" checked=${sel} onChange=${onSel} aria-label=${'Sélectionner ' + d.nom} />`}<div class=${cls('dic', c)}>${ic}</div>
    <div style="min-width:0"><span class="dn">${d.nom}</span><span class="small muted">${[dossier && '📁 ' + dossier, /^https?:/.test(d.chemin || '') && 'Google Drive', d.type_document, fmtDate(d.date_document), d.numero_facture && 'Facture ' + d.numero_facture, client, fmtTaille(d.taille_octets)].filter(Boolean).join(' · ')}</span></div>
    <div class="dacts"><button class="btn sm ghost" onClick=${() => ouvrirDoc(d)}>Ouvrir</button><button class="iconbtn" onClick=${() => telechargerDoc(d)} aria-label="Télécharger"><${Icon} n="dl" /></button>
      ${googlePret() && html`<button class="iconbtn" title="Envoyer vers Google Drive" onClick=${() => versDrive(d)} aria-label="Envoyer vers Google Drive"><${Icon} n="up" /></button>`}
      ${estAdmin() && html`${deplacer && html`<button class="iconbtn" title="Ranger dans un dossier" onClick=${() => deplacer([d])} aria-label="Ranger dans un dossier"><${Icon} n="move" /></button>`}
        <button class="iconbtn" onClick=${async () => { try { if (await renommer(d)) maj(); } catch (e) { erreur(e); } }} aria-label="Renommer"><${Icon} n="pen" /></button>
        <button class="iconbtn" onClick=${async () => { try { if (await supprimerDoc(d)) maj(); } catch (e) { erreur(e); } }} aria-label="Supprimer"><${Icon} n="trash" /></button>`}</div></div>`;
}

// Bloc documents d'une fiche (client…)
export function ListeDocuments({ filtre, rattachement, typeDefaut = 'Autre', date = null, onDocs }) {
  const [docs, recharger] = useCharge(() => {
    let r = sb.from('documents').select('*').is('supprime_le', null).order('date_document', { ascending: false }).order('cree_le', { ascending: false });
    Object.entries(filtre).forEach(([k, v]) => (r = r.eq(k, v)));
    return lire('docs-' + JSON.stringify(filtre), () => run(r));
  }, [JSON.stringify(filtre)]);
  const [type, setType] = useState(typeDefaut);
  const [att, setAtt] = useState(false);
  useEffect(() => { if (docs) onDocs?.(docs); }, [docs]);
  const ajout = async () => {
    const f = await choisirFichier({ multiple: true }); if (!f.length) return;
    setAtt(true);
    try { await ajouterDocuments(f, rattachement, type, date); toast(`${f.length} document(s) ajouté(s)`); recharger(); } catch (e) { erreur(e); }
    setAtt(false);
  };
  const ajoutAppli = async () => {
    const f = await ouvrir(ChoixAppli, { exclure: (docs || []).map(d => d.chemin) }); if (!f?.length) return;
    setAtt(true);
    try { await joindreExistants(f, rattachement); toast(`${f.length} document(s) joint(s)`); recharger(); } catch (e) { erreur(e); }
    setAtt(false);
  };
  const ajoutDrive = async () => {
    const f = await choisirDansDrive(); if (!f?.length) return;
    setAtt(true);
    try { await ajouterDocuments(f, rattachement, type, date); toast(`${f.length} document(s) ajouté(s) depuis le Drive`); recharger(); } catch (e) { erreur(e); }
    setAtt(false);
  };
  const zip = async () => {
    if (!docs?.length) return;
    setAtt(true);
    try {
      if (!window.JSZip) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'js/vendor/jszip.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
      const z = new window.JSZip(), noms = new Set();
      for (const d of docs.filter(x => !/^https?:/.test(x.chemin || ''))) { let n = d.nom.includes('.') ? d.nom : d.nom + '.' + extOf(d.chemin); while (noms.has(n)) n = '_' + n; noms.add(n); z.file(`${d.type_document || 'Autre'}/${n.replace(/[\\/:*?"<>|]/g, '-')}`, await blobFichier('documents', d.chemin)); }
      telecharger(await z.generateAsync({ type: 'blob' }), 'Dossier-client.zip');
    } catch (e) { erreur(e); }
    setAtt(false);
  };
  return html`<div class="stack" style="gap:10px">
    <div class="row"><select class="inp" style="max-width:220px" value=${type} onChange=${e => setType(e.target.value)} aria-label="Type de document">${[...new Set([...(liste('type_document').length ? liste('type_document') : ['Autre']), type])].map(t => html`<option selected=${t === type}>${t}</option>`)}</select>
      <button class="btn sm" disabled=${att} onClick=${ajout}><${Icon} n="up" />${att ? 'Envoi…' : 'Depuis le téléphone / l’ordi'}</button>
      <button class="btn sm ghost" disabled=${att} onClick=${ajoutAppli}><${Icon} n="clip" />Depuis l'appli</button>
      ${googlePret() && html`<button class="btn sm ghost" disabled=${att} onClick=${ajoutDrive}><${Icon} n="up" />Depuis Google Drive</button>`}
      ${docs?.length > 1 && html`<button class="btn sm ghost" disabled=${att} onClick=${zip}><${Icon} n="dl" />Tout télécharger (.zip)</button>`}</div>
    ${!docs ? html`<${Chargement} />` : docs.length === 0 ? html`<${Vide}>Aucun document.<//>` : html`<div class="doclist">${docs.map(d => html`<${LigneDoc} d=${d} maj=${recharger} />`)}</div>`}
  </div>`;
}

const chargerTous = types => lire('docs-' + (types ? 'rapports' : 'tous'), () => {
  let r = sb.from('documents').select('*, client:clients(nom_affiche)').is('supprime_le', null).order('date_document', { ascending: false }).limit(2000);
  if (types) r = r.in('type_document', types);
  return run(r);
});

// Interventions terminées dont le rapport reste à envoyer (même liste que la tuile de l'accueil)
function AEnvoyer() {
  const [l] = useCharge(() => rapportsAEnvoyer());
  const [qui, setQui] = useState(lireFiltreTech());
  if (!l) return html`<${Chargement} />`;
  const v = filtrerTech(l, qui);
  return html`<${FiltreTech} valeur=${qui} onChange=${setQui} />
    <div class="card" style="padding:8px 12px;margin-bottom:18px"><div class="ch"><h3>À envoyer (${v.length})</h3></div>
    ${v.length === 0 ? html`<${Vide}>Aucun rapport en attente. 👍<//>` : html`<div class="tblwrap"><table class="tbl resp">
      <thead><tr><th>Date</th><th>Client</th><th class="hm">Prestation</th><th></th></tr></thead><tbody>
      ${v.map(p => html`<tr><td class="num">${fmtDate(p.debut_prevu || p.date_cible)}</td>
        <td><b>${p.client}</b><div class="small muted">${p.reference} · passage ${p.numero}</div></td>
        <td class="hm"><span class="dot" style=${`background:${p.couleur}`}></span> ${p.prestation}</td>
        <td style="text-align:right"><a class="btn sm pri" href=${'#/intervention/' + p.passage_id + '?onglet=rapport'}><${Icon} n="send" />Envoyer</a></td></tr>`)}
      </tbody></table></div>`}</div>`;
}

export function Rapports() {
  const [docs, recharger] = useCharge(() => chargerTous(TYPES_RAPPORT));
  const [qq, setQ] = useState('');
  const [tri, setTri] = useState({ k: 'date_document', s: -1 });
  if (!docs) return html`<${Chargement} />`;
  const l = docs.filter(d => matches(qq, d.nom, d.client?.nom_affiche, d.numero_facture)).sort((a, b) => ((a[tri.k] || '') > (b[tri.k] || '') ? 1 : -1) * tri.s);
  const th = (k, t) => html`<th><button class=${tri.k === k ? 'on' : ''} onClick=${() => setTri({ k, s: tri.k === k ? -tri.s : 1 })}>${t} ${tri.k === k ? (tri.s > 0 ? '▲' : '▼') : ''}</button></th>`;
  const majFacture = async d => {
    const n = await demander('N° de facture Abby', { titre: 'N° de facture', valeur: d.numero_facture || '' });
    if (n == null) return;
    try { await modifier('documents', d.id, { numero_facture: n || null }); recharger(); } catch (e) { erreur(e); }
  };
  return html`
    <${Titre} sur=${`${docs.length} document(s)`} em="PDF">Rapports<//>
    <${AEnvoyer} />
    <h3 style="margin:0 0 10px">Déjà envoyés</h3>
    <div class="search"><input class="inp" type="search" placeholder="Nom du client, n° de facture…" value=${qq} onInput=${e => setQ(e.target.value)} /></div>
    <div class="card" style="padding:8px 12px">${l.length === 0 ? html`<${Vide}>Aucun rapport. Ils apparaissent ici dès qu'un rapport est envoyé.<//>` : html`<div class="tblwrap"><table class="tbl resp">
      <thead><tr>${th('nom', 'Nom')}${th('date_document', 'Date')}${th('numero_facture', 'N° facture')}<th></th></tr></thead><tbody>
      ${l.map(d => html`<tr><td><b class="dn">${d.nom}</b><span class="small muted">${d.type_document}${d.client ? ' · ' + d.client.nom_affiche : ''}</span></td>
        <td class="num">${fmtDate(d.date_document)}</td>
        <td>${estAdmin() ? html`<button class="link" onClick=${() => majFacture(d)}>${d.numero_facture || '+ ajouter'}</button>` : d.numero_facture || '—'}</td>
        <td style="text-align:right;white-space:nowrap"><button class="btn sm ghost" onClick=${() => ouvrirDoc(d)}>Ouvrir</button>
          ${estAdmin() && html` <button class="iconbtn" onClick=${async () => { try { if (await renommer(d)) recharger(); } catch (e) { erreur(e); } }} aria-label="Renommer"><${Icon} n="pen" /></button>`}</td></tr>`)}
      </tbody></table></div>`}</div>`;
}

// ---------- Dossiers de rangement (comme Google Drive) ----------
const chargerDossiers = () => lire('dossiers-docs', () => run(sb.from('dossiers_documents').select('id, nom, parent_id').is('supprime_le', null)));
const parNom = (a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true });
// Liste à plat de l'arborescence, avec le niveau (pour l'indentation)
function arbre(dossiers, parent = null, niv = 0) {
  return dossiers.filter(x => (x.parent_id || null) === parent).sort(parNom).flatMap(x => [{ ...x, niv }, ...arbre(dossiers, x.id, niv + 1)]);
}
const descendants = (dossiers, id) => [id, ...dossiers.filter(x => x.parent_id === id).flatMap(x => descendants(dossiers, x.id))];
// Chemin d'un dossier : [racine…, dossier]
function chemin(dossiers, id) {
  const out = []; let x = dossiers.find(y => y.id === id);
  while (x && out.length < 30) { out.unshift(x); x = dossiers.find(y => y.id === x.parent_id); }
  return out;
}

// Fenêtre « Ranger dans… » : renvoie { id } (null = Mes documents) ou undefined si annulé
function ChoixDossier({ fermer, dossiers, titre, exclure = [], actuel = null }) {
  const [v, setV] = useState(actuel);
  const [l, setL] = useState(dossiers);
  const nouveau = async () => {
    const n = (await demander('Nom du nouveau dossier', { titre: 'Nouveau dossier' }))?.trim(); if (!n) return;
    try { const r = await ajouter('dossiers_documents', { nom: n, parent_id: v, cree_par: moi.profil?.id }); setL([...l, r]); setV(r.id); } catch (e) { erreur(e); }
  };
  return html`<${Modal} titre=${titre} onClose=${() => fermer()} pied=${html`<button class="btn ghost" onClick=${() => fermer()}>Annuler</button><button class="btn pri" onClick=${() => fermer({ id: v, dossiers: l })}>Ranger ici</button>`}>
    <div class="arbre" style="max-height:55vh;overflow:auto">
      <button class=${v === null ? 'on' : ''} onClick=${() => setV(null)}><${Icon} n="clip" /><b>Mes documents</b><span class="small muted">(hors dossier)</span></button>
      ${arbre(l).map(x => html`<button class=${v === x.id ? 'on' : ''} disabled=${exclure.includes(x.id)} style=${`padding-left:${10 + x.niv * 22}px`} onClick=${() => setV(x.id)}><${Icon} n="folder" />${x.nom}</button>`)}
    </div>
    <button class="btn sm ghost" style="margin-top:6px" onClick=${nouveau}><${Icon} n="plus" />Nouveau dossier ici</button>
  <//>`;
}

export function Documents({ q = {} }) {
  const [docs, rechargerDocs] = useCharge(() => chargerTous(null));
  const [dossiers, rechargerDossiers] = useCharge(() => chargerDossiers());
  const [qq, setQ] = useState('');
  const [type, setType] = useState('');
  const [att, setAtt] = useState(false);
  const [typeAjout, setTypeAjout] = useState('Autre');
  const [sel, setSel] = useState(null); // null = pas en mode sélection, sinon liste d'id
  if (!docs || !dossiers) return html`<${Chargement} />`;
  const recharger = () => { rechargerDocs(); rechargerDossiers(); };
  const ici = dossiers.some(x => x.id === q.dossier) ? q.dossier : null;
  const cheminIci = ici ? chemin(dossiers, ici) : [];
  const dossierCourant = cheminIci[cheminIci.length - 1];
  const nomDossier = id => dossiers.find(x => x.id === id)?.nom;
  const aller = id => { location.hash = '#/documents' + (id ? '?dossier=' + id : ''); };
  const recherche = !!(qq.trim() || type);
  const types = [...new Set(docs.map(d => d.type_document))];
  const sousDossiers = recherche ? [] : dossiers.filter(x => (x.parent_id || null) === ici).sort(parNom);
  const l = recherche
    ? docs.filter(d => (!type || d.type_document === type) && matches(qq, d.nom, d.client?.nom_affiche, d.numero_facture, d.type_document, nomDossier(d.rangement_id)))
    : docs.filter(d => (d.rangement_id || null) === ici);
  const compte = id => { const ids = descendants(dossiers, id); return docs.filter(d => ids.includes(d.rangement_id)).length; };

  const ajout = async fichiers => {
    if (!fichiers?.length) return;
    setAtt(true);
    try { await ajouterDocuments(fichiers, ici ? { rangement_id: ici } : {}, typeAjout); toast(`${fichiers.length} document(s) ajouté(s)${dossierCourant ? ' dans « ' + dossierCourant.nom + ' »' : ''}`); recharger(); } catch (e) { erreur(e); }
    setAtt(false);
  };
  const nouveauDossier = async () => {
    const n = (await demander(ici ? `Nom du sous-dossier (dans « ${dossierCourant.nom} »)` : 'Nom du dossier', { titre: 'Nouveau dossier' }))?.trim(); if (!n) return;
    try { await ajouter('dossiers_documents', { nom: n, parent_id: ici, cree_par: moi.profil?.id }); toast(`Dossier « ${n} » créé`); recharger(); } catch (e) { erreur(e); }
  };
  const renommerDossier = async x => {
    const n = (await demander('Nouveau nom du dossier', { titre: 'Renommer le dossier', valeur: x.nom }))?.trim(); if (!n || n === x.nom) return;
    try { await modifier('dossiers_documents', x.id, { nom: n }); recharger(); } catch (e) { erreur(e); }
  };
  const deplacerDossier = async x => {
    const r = await ouvrir(ChoixDossier, { dossiers, titre: `Déplacer le dossier « ${x.nom} »`, exclure: descendants(dossiers, x.id), actuel: x.parent_id || null });
    if (!r || r.id === (x.parent_id || null)) { if (r) recharger(); return; }
    try { await modifier('dossiers_documents', x.id, { parent_id: r.id }); toast('Dossier déplacé'); recharger(); } catch (e) { erreur(e); }
  };
  const supprimerDossier = async x => {
    const n = compte(x.id), parent = nomDossier(x.parent_id) || 'Mes documents';
    if (!(await confirmer(`Supprimer le dossier « ${x.nom} » ?${n ? ` Ses ${n} document(s) et sous-dossiers ne sont pas supprimés : ils remontent dans « ${parent} ».` : ''}`, { danger: true, oui: 'Supprimer le dossier' }))) return;
    try {
      for (const d of docs.filter(d => d.rangement_id === x.id)) await modifier('documents', d.id, { rangement_id: x.parent_id || null });
      for (const s of dossiers.filter(s => s.parent_id === x.id)) await modifier('dossiers_documents', s.id, { parent_id: x.parent_id || null });
      await modifier('dossiers_documents', x.id, { supprime_le: new Date().toISOString() });
      toast('Dossier supprimé'); if (ici === x.id) aller(x.parent_id); else recharger();
    } catch (e) { erreur(e); }
  };
  const deplacer = async liste => {
    const r = await ouvrir(ChoixDossier, { dossiers, titre: liste.length > 1 ? `Ranger ${liste.length} documents dans…` : `Ranger « ${liste[0].nom} » dans…`, actuel: liste.length === 1 ? liste[0].rangement_id || null : ici });
    if (!r) return;
    try {
      for (const d of liste) if ((d.rangement_id || null) !== r.id) await modifier('documents', d.id, { rangement_id: r.id });
      toast(`${liste.length > 1 ? liste.length + ' documents rangés' : 'Document rangé'} dans « ${r.id ? (r.dossiers.find(x => x.id === r.id)?.nom) : 'Mes documents'} »`);
      setSel(null); recharger();
    } catch (e) { erreur(e); }
  };
  const basculer = id => setSel(sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id]);

  return html`
    <${Titre} sur="Tous les fichiers" em="documents">Mes<//>
    <div class="grid2">
      <div class="stack">
        <div class="search"><input class="inp" type="search" placeholder="Rechercher dans tous les dossiers…" value=${qq} onInput=${e => setQ(e.target.value)} />
          <${Pastilles} multi=${false} valeurs=${type} onChange=${v => setType(v || '')} options=${types} /></div>
        ${!recherche && html`<div class="row" style="justify-content:space-between;align-items:center;gap:8px">
          <nav class="crumbs" aria-label="Emplacement">${ici ? html`<a href="#/documents">Mes documents</a>` : html`<b>Mes documents</b>`}
            ${cheminIci.map((x, i) => html`<span class="muted">›</span>${i < cheminIci.length - 1 ? html`<a href=${'#/documents?dossier=' + x.id}>${x.nom}</a>` : html`<b>📁 ${x.nom}</b>`}`)}</nav>
          ${estAdmin() && html`<div class="row" style="gap:6px">
            ${dossierCourant && html`<button class="iconbtn" title="Renommer ce dossier" aria-label="Renommer ce dossier" onClick=${() => renommerDossier(dossierCourant)}><${Icon} n="pen" /></button>
              <button class="iconbtn" title="Déplacer ce dossier" aria-label="Déplacer ce dossier" onClick=${() => deplacerDossier(dossierCourant)}><${Icon} n="move" /></button>
              <button class="iconbtn" title="Supprimer ce dossier" aria-label="Supprimer ce dossier" onClick=${() => supprimerDossier(dossierCourant)}><${Icon} n="trash" /></button>`}
            <button class="btn sm" onClick=${nouveauDossier}><${Icon} n="folder" />+ ${ici ? 'Sous-dossier' : 'Nouveau dossier'}</button></div>`}
        </div>`}
        ${estAdmin() && l.length > 0 && html`<div class="row" style="gap:6px">${sel === null
          ? html`<button class="btn sm ghost" onClick=${() => setSel([])}><${Icon} n="check" />Sélectionner pour ranger</button>`
          : html`<button class="btn sm ghost" onClick=${() => setSel(sel.length === l.length ? [] : l.map(d => d.id))}>${sel.length === l.length ? 'Aucun' : 'Tous'}</button>
            <button class="btn sm pri" disabled=${!sel.length} onClick=${() => deplacer(l.filter(d => sel.includes(d.id)))}><${Icon} n="move" />Ranger ${sel.length} document(s) dans…</button>
            <button class="btn sm ghost" onClick=${() => setSel(null)}>Annuler</button>`}</div>`}
        <div class="card">${sousDossiers.length === 0 && l.length === 0 ? html`<${Vide}>${recherche ? 'Aucun document trouvé.' : ici ? 'Ce dossier est vide. Ajoute des fichiers à droite (ou en bas sur téléphone), ou range ici des documents existants.' : 'Aucun document.'}<//>` : html`<div class="doclist">
          ${sousDossiers.map(x => html`<div class="drow"><a class="dic dos" href=${'#/documents?dossier=' + x.id} aria-hidden="true" tabindex="-1"><${Icon} n="folder" /></a>
            <a href=${'#/documents?dossier=' + x.id} style="min-width:0;color:inherit;text-decoration:none"><span class="dn">${x.nom}</span><span class="small muted">Dossier · ${compte(x.id)} document(s)${dossiers.some(s => s.parent_id === x.id) ? ' · contient des sous-dossiers' : ''}</span></a>
            <div class="dacts"><a class="btn sm ghost" href=${'#/documents?dossier=' + x.id}>Ouvrir</a>
              ${estAdmin() && html`<button class="iconbtn" onClick=${() => renommerDossier(x)} aria-label="Renommer le dossier"><${Icon} n="pen" /></button>
                <button class="iconbtn" onClick=${() => deplacerDossier(x)} aria-label="Déplacer le dossier"><${Icon} n="move" /></button>
                <button class="iconbtn" onClick=${() => supprimerDossier(x)} aria-label="Supprimer le dossier"><${Icon} n="trash" /></button>`}</div></div>`)}
          ${l.map(d => html`<${LigneDoc} d=${d} maj=${recharger} client=${d.client?.nom_affiche} dossier=${recherche && nomDossier(d.rangement_id)} deplacer=${deplacer}
            sel=${sel?.includes(d.id)} onSel=${sel !== null && (() => basculer(d.id))} />`)}</div>`}</div>
      </div>
      <div class="card stack"><h3>Ajouter${dossierCourant ? html` dans « ${dossierCourant.nom} »` : ''}</h3>
        <${Choix} label="Type de document" vide=${false} value=${typeAjout} onChange=${setTypeAjout} options=${liste('type_document').length ? liste('type_document') : ['Autre']} />
        <button class="drop" disabled=${att} onClick=${async () => ajout(await choisirFichier({ multiple: true }))}
          onDragOver=${e => e.preventDefault()} onDrop=${e => { e.preventDefault(); ajout([...e.dataTransfer.files]); }}>
          <${Icon} n="up" /><b>${att ? 'Envoi en cours…' : 'Choisir ou glisser des fichiers'}</b><span class="small muted">${dossierCourant ? `Les fichiers iront dans le dossier « ${dossierCourant.nom} ».` : 'Assurance, Certibiocide, modèles, contrats… Pour un client, passe par sa fiche.'}</span></button>
        ${googlePret() && html`<button class="btn ghost" disabled=${att} onClick=${async () => ajout(await choisirDansDrive())}><${Icon} n="up" />Depuis Google Drive</button>`}
      </div></div>`;
}
