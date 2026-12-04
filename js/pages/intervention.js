// Fiche d'intervention (un passage) : infos, constats, produits, postes, photos, délai de rentrée, fin, rapport
import { html, useState, useEffect, useRef, Icon, Presta, Statut, Chargement, Vide, useCharge, Texte, Choix, TexteListe, Champ, Pastilles, Bascule, ouvrir, Modal, erreur, toast, aller, confirmer, choisirFichier, useRefData } from '../ui.js';
import { sb, run, moi, ref, liste, prestation, produit, estAdmin, modifier, ajouter, enregistrer, envoyerFichier, urlFichier, cheminEntreprise, lire, nomTech, majCopie } from '../db.js';
import { adresseDe, valeursTexte } from '../data.js';
import { fmtDate, fmtTime, fmtDateTime, fmtDuree, telHref, smsHref, mapsHref, position, reduireImage, uuid, STATUTS, MOMENTS, DEVIS_STATUTS, VISITE_DEVIS, cls, debounce, differe } from '../util.js';
import { FenetrePlanifier } from './planning.js';
import { FormSite } from './clients.js';
import { ChoixNuisibles, produitsPour, nomProduit } from './nouvelle.js';
import { Signature } from './signature.js';
import { OngletPostes } from './postes.js';
import { OngletDelai } from './delai.js';
import { OngletRapport } from './rapport.js';
import { ListeDocuments, ajouterDocuments } from './documents.js';
import { PhotoProduit } from './produits.js';
import { retoucherFichier } from '../studio.js';
import { ChoixDuree } from '../ui.js';
import { matches, isoFrom, dayKey, timeKey } from '../util.js';

export async function chargerIntervention(id) {
  return lire('inter-' + id, async () => {
    const p = await run(sb.from('passages').select('*').eq('id', id).single());
    const [dossier, autres, produits, photos] = await Promise.all([
      run(sb.from('dossiers').select('*, dossiers_nuisibles(nuisible_id)').eq('id', p.dossier_id).single()),
      run(sb.from('passages').select('id,numero,nature,statut,debut_prevu,date_cible,depart_le,passage_precedent_id,visite_devis,historique').eq('dossier_id', p.dossier_id).is('supprime_le', null).order('numero')),
      run(sb.from('passages_produits').select('*').eq('passage_id', id).order('cree_le')),
      run(sb.from('photos').select('*').eq('passage_id', id).order('prise_le')),
    ]);
    const ids = [dossier.client_id, dossier.payeur_id].filter(Boolean);
    const [clients, site, apporter] = await Promise.all([
      run(sb.from('clients').select('*').in('id', ids)),
      dossier.site_id ? run(sb.from('sites').select('*').eq('id', dossier.site_id).single()) : null,
      run(sb.from('v_a_apporter').select('*').eq('passage_id', id)),
    ]);
    return { p, dossier, autres, produits, photos, client: clients.find(c => c.id === dossier.client_id), payeur: clients.find(c => c.id === dossier.payeur_id && c.id !== dossier.client_id), site, apporter: apporter[0] };
  });
}

export function Intervention({ id, q }) {
  useRefData();
  const [d, recharger] = useCharge(() => chargerIntervention(id), [id]);
  const [onglet, setOnglet] = useState(q.onglet || 'infos');
  const [p, setP] = useState(null);
  const att = useRef({});
  const envoi = useRef(debounce(async () => {
    const champs = att.current; att.current = {};
    if (!Object.keys(champs).length) return;
    try { await modifier('passages', id, champs); } catch (e) { erreur(e); }
  }, 900));
  useEffect(() => { if (d) setP(d.p); }, [d]);
  // Fiche affichée depuis la copie du téléphone (pas de réseau) : on recharge dès que le réseau revient
  useEffect(() => {
    if (d?.copieDu === undefined) return;
    const f = () => recharger(); addEventListener('online', f);
    const t = setInterval(() => navigator.onLine && recharger(), 30000);
    return () => { removeEventListener('online', f); clearInterval(t); };
  }, [d]);
  useEffect(() => () => envoi.current.flush?.(), []);
  if (!d || !p) return html`<${Chargement} />`;
  const { dossier, client, payeur, site, autres } = d;
  const presta = prestation(dossier.prestation_code);
  const bloque = p.verrouille && !estAdmin();
  const maj = champs => { setP(x => ({ ...x, ...champs })); Object.assign(att.current, champs); envoi.current(); };
  const majTout = async champs => { Object.assign(att.current, champs); const c = att.current; att.current = {}; setP(x => ({ ...x, ...c })); await modifier('passages', id, c); };
  const total = autres.length;
  const onglets = p.historique ? [['infos', 'Infos'], ['docs', 'Ancien rapport'], ['constats', 'Notes'], ['photos', 'Photos', d.photos.length]] : p.visite_devis ? [['infos', 'Infos'], ['constats', 'Notes de visite'], ['photos', 'Photos', d.photos.length]] : [['infos', 'Infos'], ['constats', 'Constats'], ['produits', 'Produits', d.produits.length],
    ...(presta.a_des_postes || site ? [['postes', 'Postes']] : []), ['photos', 'Photos', d.photos.length],
    ...(p.delai_rentree_requis ? [['delai', 'Délai de rentrée']] : []), ['fin', 'Fin et signature'], ['rapport', 'Rapport']];

  return html`
    <div class="ihead">
      <div><div class="eyebrow"><i>●</i> ${dossier.reference} · passage ${p.numero}/${total}${p.nature ? ' · ' + p.nature : ''}</div>
        <h1 class="ptitle" style="font-size:2.1rem"><a href=${'#/client/' + client.id} style="color:inherit;text-decoration:none">${client.nom_affiche}</a></h1>
        <div class="meta" style="margin-top:10px">${p.historique && html`<span class="pill">Passage saisi après coup</span>`}${p.visite_devis && html`<span class="pill" style=${`background:${VISITE_DEVIS.couleur};color:#fff;border-color:${VISITE_DEVIS.couleur}`}>${VISITE_DEVIS.nom}</span>`}<${Presta} code=${dossier.prestation_code} /><${Statut} s=${p.statut} />
          ${p.debut_prevu ? html`<span class="pill">${fmtDateTime(p.debut_prevu)}</span>` : p.date_cible ? html`<span class="pill warn">vers le ${fmtDate(p.date_cible)}</span>` : ''}
          ${payeur && html`<span class="pill">Facturé à ${payeur.nom_affiche}</span>`}
          ${(dossier.devis_abby || p.visite_devis) && html`<span class=${'pill ' + (DEVIS_STATUTS[dossier.devis_statut]?.[1] || '')}>${DEVIS_STATUTS[dossier.devis_statut]?.[0] || 'Devis'}</span>`}
          ${p.verrouille && html`<span class="pill">🔒 Rapport envoyé</span>`}</div></div>
      <div class="stack" style="gap:8px;align-items:flex-end"><${DebutFin} d=${d} p=${p} majTout=${majTout} bloque=${bloque} recharger=${recharger} />
        ${!bloque && html`<div class="row" style="gap:8px;flex-wrap:wrap;justify-content:flex-end">
          <button class="btn sm" onClick=${async () => { if (await ouvrir(FenetreModifierRdv, { d, p })) recharger(); }}><${Icon} n="pen" />Modifier le RDV</button>
          ${['fait', 'rapport_envoye', 'facture', 'annule'].includes(p.statut) && html`<button class="btn sm ghost" onClick=${() => rouvrir(p, recharger)}>↺ Rouvrir</button>`}</div>`}</div>
    </div>
    ${d.copieDu !== undefined && html`<div class="offline" style="border-radius:12px;margin:10px 0">Affiché sans réseau : copie gardée sur le téléphone${d.copieDu ? ' (du ' + fmtDateTime(d.copieDu) + ')' : ''}. Les derniers changements peuvent manquer : tout revient dès que le réseau est là. <button class="link" onClick=${recharger}>Réessayer</button></div>`}
    ${bloque && html`<div class="infobox">Ce rapport a été envoyé : seul l'administrateur peut le modifier.</div>`}
    <div class="tabs" role="tablist">${onglets.map(([k, l, n]) => html`<button role="tab" class=${onglet === k ? 'on' : ''} aria-selected=${onglet === k} onClick=${() => setOnglet(k)}>${l}${n ? html`<span class="n">${n}</span>` : ''}</button>`)}</div>
    <fieldset disabled=${bloque} style="border:0;padding:0;margin:0;min-width:0">
      ${onglet === 'infos' && html`<${OngletInfos} d=${d} p=${p} maj=${maj} recharger=${recharger} />`}
      ${onglet === 'constats' && html`<${OngletConstats} d=${d} p=${p} maj=${maj} recharger=${recharger} />`}
      ${onglet === 'produits' && html`<${OngletProduits} d=${d} p=${p} recharger=${recharger} />`}
      ${onglet === 'postes' && html`<${OngletPostes} d=${d} p=${p} recharger=${recharger} />`}
      ${onglet === 'photos' && html`<${OngletPhotos} key=${d.copieDu === undefined ? 'reseau' : 'copie'} d=${d} p=${p} recharger=${recharger} />`}
      ${onglet === 'delai' && html`<${OngletDelai} d=${d} p=${p} maj=${maj} majTout=${majTout} />`}
      ${onglet === 'docs' && html`<div class="card" style="margin-top:18px"><div class="ch"><h3>Ancien rapport et documents de ce passage</h3></div>
        <p class="small muted" style="margin-top:0">Ajoute ici le rapport de ce passage (PDF ou photo), depuis le téléphone, l'ordinateur ou ton Google Drive.</p>
        <${ListeDocuments} filtre=${{ passage_id: p.id }} rattachement=${{ client_id: client.id, dossier_id: dossier.id, passage_id: p.id, site_id: dossier.site_id || null }} typeDefaut="Rapport" date=${(p.depart_le || p.debut_prevu || '').slice(0, 10) || null} /></div>`}
      ${onglet === 'fin' && html`<${OngletFin} d=${d} p=${p} maj=${maj} majTout=${majTout} recharger=${recharger} allerRapport=${() => setOnglet('rapport')} />`}
    </fieldset>
    ${onglet === 'rapport' && html`<${OngletRapport} d=${d} p=${p} majTout=${majTout} recharger=${recharger} />`}`;
}

// Rouvrir une intervention terminée (ou rapport envoyé) : elle repasse « à faire » et redevient modifiable
async function rouvrir(p, recharger) {
  if (!await confirmer("Rouvrir cette intervention ? Elle repasse « à faire » et tout redevient modifiable. Les rapports déjà envoyés restent dans les documents.", { titre: "Rouvrir l'intervention", oui: 'Rouvrir' })) return;
  try { await run(sb.from('passages').update({ statut: p.debut_prevu ? 'planifie' : 'a_planifier', verrouille: false }).eq('id', p.id)); toast('Intervention rouverte'); recharger(); } catch (e) { erreur(e); }
}

// Modifier le rendez-vous : tout se change ici (date, durée, technicien, prestation, client, lieu, nature, statut)
function FenetreModifierRdv({ d, p, fermer }) {
  const { dossier } = d;
  const d0 = p.debut_prevu ? new Date(p.debut_prevu) : null;
  const [f, setF] = useState({ jour: d0 ? dayKey(d0) : (p.date_cible || ''), heure: d0 ? timeKey(d0) : '09:00',
    duree: p.debut_prevu && p.fin_prevue ? Math.round((new Date(p.fin_prevue) - d0) / 60000) : 60,
    technicien_id: p.technicien_id, prestation_code: dossier.prestation_code, nature: p.nature || '', statut: p.statut, site_id: dossier.site_id });
  const [client, setClient] = useState(d.client);
  const [sites, setSites] = useState(null);
  const [clients, setClients] = useState(null);
  const [rq, setRq] = useState('');
  const [att, setAtt] = useState(false);
  const set = k => v => setF(x => ({ ...x, [k]: v }));
  useEffect(() => { sb.from('sites').select('*').eq('client_id', client.id).is('supprime_le', null).order('principal', { ascending: false }).then(r => setSites(r.data || [])); }, [client.id]);
  const chargerClients = () => { if (!clients) sb.from('clients').select('id,nom_affiche,ville,telephone').is('supprime_le', null).order('nom_affiche').limit(5000).then(r => setClients(r.data || [])); };
  const resultats = rq.length >= 2 && clients ? clients.filter(c => matches(rq, c.nom_affiche, c.ville, c.telephone)).slice(0, 6) : [];
  const go = async () => {
    setAtt(true);
    try {
      const ch = { technicien_id: f.technicien_id || null, nature: f.nature || null, statut: f.statut };
      if (f.jour) { const deb = isoFrom(f.jour, f.heure || '09:00'); ch.debut_prevu = deb; ch.fin_prevue = new Date(new Date(deb).getTime() + f.duree * 60000).toISOString(); if (!p.date_cible) ch.date_cible = f.jour;
        if (f.statut === 'a_planifier') ch.statut = 'planifie'; }
      if (!['rapport_envoye', 'facture'].includes(ch.statut) && p.verrouille) ch.verrouille = false;
      await run(sb.from('passages').update(ch).eq('id', p.id));
      const dch = {};
      if (f.prestation_code !== dossier.prestation_code) dch.prestation_code = f.prestation_code;
      if (client.id !== dossier.client_id) dch.client_id = client.id;
      if ((f.site_id || null) !== (dossier.site_id || null) || dch.client_id) dch.site_id = f.site_id || null;
      if (Object.keys(dch).length) await run(sb.from('dossiers').update(dch).eq('id', dossier.id));
      toast('✓ Rendez-vous modifié'); fermer(true);
    } catch (e) { erreur(e); setAtt(false); }
  };
  return html`<${Modal} titre="Modifier le rendez-vous" large onClose=${() => fermer(false)} pied=${html`<button class="btn ghost" onClick=${() => fermer(false)}>Annuler</button><button class="btn pri" disabled=${att} onClick=${go}>${att ? 'Enregistrement…' : 'Enregistrer'}</button>`}>
    <div class="form">
      <${Texte} label="Jour" type="date" value=${f.jour} onInput=${set('jour')} /><${Texte} label="Heure" type="time" value=${f.heure} onInput=${set('heure')} />
      <${ChoixDuree} label="Durée prévue" value=${f.duree} onChange=${set('duree')} />
      ${ref.profils.length > 1 ? html`<${Choix} label="Technicien" value=${f.technicien_id} onChange=${set('technicien_id')} options=${ref.profils.filter(x => x.actif !== false || x.id === p.technicien_id).map(x => [x.id, nomTech(x.id)])} />` : html`<div></div>`}
    </div>
    <${Champ} label="Prestation"><div class="prest">${ref.prestations.map(x => html`<button type="button" style=${`--c:${x.couleur}`} aria-pressed=${f.prestation_code === x.code} onClick=${() => set('prestation_code')(x.code)}><span class="dot" style=${`background:${x.couleur}`}></span>${x.nom}</button>`)}</div><//>
    <${Champ} label="Client">
      <div class="selbox"><div><b>${client.nom_affiche}</b><div class="small muted">${[client.ville, client.telephone].filter(Boolean).join(' · ')}</div></div></div>
      <input class="inp" style="margin-top:8px" type="search" placeholder="Changer de client : nom, ville ou téléphone…" value=${rq} onFocus=${chargerClients} onInput=${e => { chargerClients(); setRq(e.target.value); }} />
      ${resultats.length > 0 && html`<div class="sugg">${resultats.map(c => html`<button type="button" onClick=${() => { setClient(c); set('site_id')(null); setRq(''); }}><b>${c.nom_affiche}</b> <span class="muted">${c.ville || ''}</span></button>`)}</div>`}<//>
    ${sites && sites.length > 0 && html`<${Choix} label="Adresse d'intervention" value=${f.site_id} onChange=${set('site_id')} options=${sites.map(s => [s.id, (s.nom ? s.nom + ' — ' : '') + adresseDe(s)])} />`}
    <div class="form">
      <${TexteListe} label="Nature du passage" value=${f.nature} onInput=${set('nature')} options=${liste('nature_passage')} />
      <${Choix} label="Statut" vide=${false} value=${f.statut} onChange=${set('statut')} options=${Object.entries(STATUTS).map(([k, [l]]) => [k, l])} />
    </div>
    ${p.verrouille && html`<p class="small muted" style="margin:0">Ce passage était verrouillé (rapport envoyé ou facturé). En choisissant un autre statut, il redevient modifiable.</p>`}
  <//>`;
}

// Début / fin d'intervention : on note simplement les heures (pas de compteur, pas de position GPS).
// Le rendez-vous prévu (date/heure) et l'intervention réelle (début/fin) sont bien séparés, et tout peut être annulé.
function DebutFin({ d, p, majTout, bloque, recharger }) {
  if (bloque || p.historique) return null;
  const modifRdv = async () => { if (await ouvrir(FenetreModifierRdv, { d, p })) recharger(); };
  const debut = async () => {
    if (p.debut_prevu && dayKey(p.debut_prevu) !== dayKey(new Date())
      && !await confirmer(`Cette intervention est prévue le ${fmtDate(p.debut_prevu)} à ${fmtTime(p.debut_prevu)}. La commencer maintenant quand même ?`, { titre: "Début d'intervention", oui: 'Oui, commencer' })) return;
    await majTout({ arrivee_le: new Date().toISOString() }).then(() => toast("Début d'intervention noté")).catch(erreur);
  };
  const fin = () => majTout({ depart_le: new Date().toISOString() }).then(() => toast("Fin d'intervention notée")).catch(erreur);
  const annulerDebut = async () => {
    if (!await confirmer("Annuler le début ? L'intervention redevient « pas commencée », comme avant d'appuyer sur Début.", { titre: 'Annuler le début', oui: 'Oui, annuler' })) return;
    await majTout({ arrivee_le: null, depart_le: null }).then(() => toast('Début annulé')).catch(erreur);
  };
  const reprendre = () => majTout({ depart_le: null }).then(() => toast('Fin annulée : intervention en cours')).catch(erreur);
  const heures = async () => { const ch = await ouvrir(FenetreHoraires, { p }); if (ch) await majTout(ch).then(() => toast('✓ Horaires modifiés')).catch(erreur); };
  const L = (txt, fn) => html`<button type="button" class="dflien" onClick=${fn}>${txt}</button>`;
  if (!p.arrivee_le) return html`<div class="debfin">
    <div class="ligne"><span>${p.debut_prevu ? html`Prévue le <b>${fmtDate(p.debut_prevu)}</b> à <b>${fmtTime(p.debut_prevu)}</b>` : 'Pas encore planifiée'}</span></div>
    <button class="go" onClick=${debut}><${Icon} n="play" /> Début d'intervention</button>
    <div class="liens">${L(p.debut_prevu ? "Changer la date ou l'heure du rendez-vous" : 'Planifier le rendez-vous', modifRdv)}</div></div>`;
  if (!p.depart_le) return html`<div class="debfin"><div class="ligne"><span class="pt" style="background:var(--ok)"></span><span>Commencée à <b>${fmtTime(p.arrivee_le)}</b></span></div>
    <button class="go" onClick=${fin}><${Icon} n="check" /> Fin d'intervention</button>
    <div class="liens">${L("Modifier l'heure", heures)}${L('Annuler le début', annulerDebut)}</div></div>`;
  const min = Math.max(0, Math.round((new Date(p.depart_le) - new Date(p.arrivee_le)) / 60000));
  return html`<div class="debfin"><div class="ligne"><span class="pt" style="background:var(--muted)"></span><span><b>${fmtTime(p.arrivee_le)} – ${fmtTime(p.depart_le)}</b> · ${fmtDuree(min)}</span></div>
    <div class="liens">${L('Modifier les heures', heures)}${L('Annuler la fin', reprendre)}${L('Annuler le début', annulerDebut)}</div></div>`;
}

function FenetreHoraires({ p, fermer }) {
  const jour = dayKey(p.arrivee_le || p.debut_prevu || new Date());
  const [f, setF] = useState({ debut: p.arrivee_le ? timeKey(p.arrivee_le) : '', fin: p.depart_le ? timeKey(p.depart_le) : '' });
  const [msg, setMsg] = useState('');
  const set = k => v => { setMsg(''); setF(x => ({ ...x, [k]: v })); };
  const go = () => {
    if (!f.debut && f.fin) return setMsg("Indique aussi l'heure de début.");
    const deb = f.debut ? isoFrom(jour, f.debut) : null;
    let fin = f.fin ? isoFrom(jour, f.fin) : null;
    if (deb && fin && new Date(fin) < new Date(deb)) fin = new Date(new Date(fin).getTime() + 86400000).toISOString(); // fin après minuit
    fermer({ arrivee_le: deb, depart_le: fin });
  };
  return html`<${Modal} titre="Horaires de l'intervention" onClose=${() => fermer(null)} pied=${html`<button class="btn ghost" onClick=${() => fermer(null)}>Annuler</button><button class="btn pri" onClick=${go}>Enregistrer</button>`}>
    <p class="small muted" style="margin-top:0">Intervention du ${fmtDate(jour)}. Ce sont les heures réelles de l'intervention. Pour changer le rendez-vous prévu, utilise « Modifier le RDV ».</p>
    <div class="form"><${Texte} label="Début" type="time" value=${f.debut} onInput=${set('debut')} /><${Texte} label="Fin" type="time" value=${f.fin} onInput=${set('fin')} /></div>
    ${msg && html`<p class="small" style="color:var(--bad)">${msg}</p>`}
  <//>`;
}

// ---------- Infos ----------
function OngletInfos({ d, p, maj, recharger }) {
  const { dossier, client, payeur, site, autres, apporter } = d;
  const [dos, setDos] = useState(dossier);
  const attDos = useRef({});
  const majDos = ch => { setDos(x => ({ ...x, ...ch })); Object.assign(dossier, ch); Object.assign(attDos.current, ch);
    differe('dos-' + dossier.id, () => { const c = attDos.current; attDos.current = {}; modifier('dossiers', dossier.id, c).catch(erreur); }); };
  const lieu = site || client;
  const adr = adresseDe(lieu);
  const changerLieu = async () => { if (await ouvrir(FenetreLieu, { dossier, client })) recharger(); };
  const replanifier = async () => { if (await ouvrir(FenetreModifierRdv, { d, p })) recharger(); };
  const ajouterPassage = async () => {
    try {
      const n = await run(sb.from('passages').insert({ dossier_id: dossier.id, nature: 'Contrôle', statut: 'a_planifier', technicien_id: p.technicien_id, cree_par: moi.profil?.id }).select().single());
      if (await ouvrir(FenetrePlanifier, { p: { ...n, client: client.nom_affiche } })) toast('Passage ajouté');
      aller('intervention/' + n.id);
    } catch (e) { erreur(e); }
  };
  // Passage déjà fait avant (antidaté), avec son ancien rapport
  const ajouterAncien = async () => {
    const n = await ouvrir(FenetreAncienPassage, { dossier, client, p });
    if (n) { toast('Passage enregistré'); recharger(); }
  };
  const annulerPassage = async () => {
    if (!await confirmer('Annuler ce rendez-vous ? Il reste visible dans le dossier avec le statut « Annulé ».', { titre: 'Annuler le passage', oui: 'Annuler le passage', danger: true })) return;
    try { await run(sb.from('passages').update({ statut: 'annule' }).eq('id', p.id)); toast('Passage annulé'); recharger(); } catch (e) { erreur(e); }
  };
  const supprimerDossier = async () => {
    if (!await confirmer(`Supprimer toute l'intervention (dossier ${dossier.reference}, ${autres.length} passage(s)) ? Elle disparaîtra du planning et des listes.`, { titre: "Supprimer l'intervention", oui: 'Supprimer', danger: true })) return;
    try {
      const t = new Date().toISOString();
      await run(sb.from('passages').update({ supprime_le: t }).eq('dossier_id', dossier.id));
      await run(sb.from('dossiers').update({ supprime_le: t }).eq('id', dossier.id));
      toast('Intervention supprimée'); aller('planning');
    } catch (e) { erreur(e); }
  };
  const gcal = () => {
    if (!p.debut_prevu) return toast("Planifie d'abord le rendez-vous.", true);
    const f = x => new Date(x).toISOString().replace(/[-:]|\.\d{3}/g, '');
    const fin = p.fin_prevue || new Date(new Date(p.debut_prevu).getTime() + 3600000).toISOString();
    window.open(`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(prestation(dossier.prestation_code).nom + ' · ' + client.nom_affiche)}&dates=${f(p.debut_prevu)}/${f(fin)}&location=${encodeURIComponent(adr)}&details=${encodeURIComponent('Dossier ' + dossier.reference + (client.telephone ? '\nTél. ' + client.telephone : '') + '\n' + location.href)}`, '_blank');
  };
  const mat = apporter ? [apporter.postes_a_reappater && `${apporter.postes_a_reappater} poste(s) à réappâter (TC ${apporter.postes_tc}, PC ${apporter.postes_pc})`,
    apporter.postes_a_remplacer && `${apporter.postes_a_remplacer} poste(s) à remplacer`, apporter.produit].filter(Boolean) : [];
  const prevus = (p.details?.produits_prevus || []).map(produit).filter(Boolean);
  return html`<div class="grid2" style="margin-top:18px">
    <div class="stack">
      ${p.visite_devis && html`<${CarteVisiteDevis} p=${p} dos=${dos} majDos=${majDos} autres=${autres} client=${client} recharger=${recharger} />`}
      <div class="card"><div class="ch"><h3>Client et lieu</h3>
        <div class="row">${client.telephone && html`<a class="iconbtn" href=${telHref(client.telephone)} aria-label="Appeler"><${Icon} n="phone" /></a><a class="iconbtn" href=${smsHref(client.telephone)} aria-label="SMS"><${Icon} n="sms" /></a>`}
          <a class="iconbtn" href=${mapsHref(adr, lieu?.latitude, lieu?.longitude)} target="_blank" aria-label="Itinéraire"><${Icon} n="pin" /></a></div></div>
        <div class="kv">
          <div><label>Client</label><p><a href=${'#/client/' + client.id}>${client.nom_affiche}</a></p></div>
          <div><label>Téléphone</label><p>${client.telephone || '—'}</p></div>
          <div style="grid-column:1/-1"><label>Adresse d'intervention</label><p>${site?.nom ? html`<b>${site.nom}</b><br />` : ''}${adr || '—'}</p>
            <button class="link small" onClick=${changerLieu}>Changer l'adresse d'intervention</button></div>
          ${site?.acces && html`<div><label>Accès</label><p>${site.acces}</p></div>`}
          ${site?.contact_sur_place && html`<div><label>Contact sur place</label><p>${site.contact_sur_place} ${site.telephone_sur_place || ''}</p></div>`}
          ${payeur && html`<div><label>Facturé à</label><p><a href=${'#/client/' + payeur.id}>${payeur.nom_affiche}</a></p></div>`}
          ${client.remarques && html`<div style="grid-column:1/-1"><label>Remarques</label><p style="white-space:pre-wrap">${client.remarques}</p></div>`}
        </div></div>
      <div class="card"><div class="ch"><h3>Dossier</h3></div><div class="form">
        <${Texte} label="Référence dossier" value=${dos.reference} onInput=${v => majDos({ reference: v })} />
        <${Texte} label="N° ordre de service" value=${dos.ordre_service} onInput=${v => majDos({ ordre_service: v || null })} />
        <${Texte} label="N° devis Abby" value=${dos.devis_abby} onInput=${v => majDos({ devis_abby: v || null })} />
        <${Choix} label="Statut du devis" vide=${false} value=${dos.devis_statut || 'en_cours'} onChange=${v => majDos({ devis_statut: v || 'en_cours' })} options=${Object.entries(DEVIS_STATUTS).map(([k, [l]]) => [k, l.replace('Devis ', '')])} />
        <${Texte} label="Montant HT (€)" type="number" step="0.01" value=${dos.montant_ht} onInput=${v => majDos({ montant_ht: v === '' ? null : +String(v).replace(',', '.') })} hint="Pour info : la facture reste dans Abby" />
        <${Texte} label="N° facture Abby (ce passage)" value=${p.facture_abby} onInput=${v => maj({ facture_abby: v || null })} hint="Le passage passe en « Facturée »." />
        <${Texte} label="Objet / demande du client" full rows="2" value=${dos.titre} onInput=${v => majDos({ titre: v || null })} />
      </div></div>
    </div>
    <div class="stack">
      <div class="card"><div class="ch"><h3>Rendez-vous</h3><div class="row"><button class="btn sm ghost" onClick=${gcal}>Google Agenda</button><button class="btn sm pri" onClick=${replanifier}><${Icon} n="pen" />Modifier le rendez-vous</button></div></div>
        <div class="kv" style="margin-bottom:14px"><div><label>Date</label><p>${p.debut_prevu ? fmtDateTime(p.debut_prevu) : 'À planifier'}</p></div>
          <div><label>Durée sur place</label><p>${p.duree_minutes != null ? fmtDuree(p.duree_minutes) : '—'}</p></div>
          ${p.confirmation_envoyee_le && html`<div><label>Confirmation</label><p>${p.confirmation_canal === 'sms' ? 'SMS' : 'E-mail'} le ${fmtDate(p.confirmation_envoyee_le)}</p></div>`}
          ${ref.profils.length > 1 && !estAdmin() && html`<div><label>Technicien</label><p>${nomTech(p.technicien_id)}</p></div>`}</div>
        <div class="form">
          ${ref.profils.length > 1 && estAdmin() && html`<${Choix} label="Technicien" value=${p.technicien_id} onChange=${v => maj({ technicien_id: v || null })} options=${ref.profils.filter(x => x.actif !== false || x.id === p.technicien_id).map(x => [x.id, nomTech(x.id)])} />`}
          <${TexteListe} label="Nature du passage" value=${p.nature} onInput=${v => maj({ nature: v || null })} options=${liste('nature_passage')} />
          <${Choix} label="Statut" vide=${false} value=${p.statut} onChange=${v => maj({ statut: v })} options=${Object.entries(STATUTS).map(([k, [l]]) => [k, l])} />
          <${Texte} label="Matériel à prévoir" full value=${p.materiel_a_prevoir} onInput=${v => maj({ materiel_a_prevoir: v || null })} />
        </div>
        ${(mat.length > 0 || prevus.length > 0) && html`<div class="band" style="margin-top:14px;padding:12px 16px"><div class="t">À apporter</div><ul>${mat.map(m => html`<li>${m}</li>`)}${prevus.map(x => html`<li>${nomProduit(x)}</li>`)}</ul></div>`}
      </div>
      <div class="card"><div class="ch"><h3>Suivi du dossier</h3><div class="row" style="gap:12px;flex-wrap:wrap;justify-content:flex-end"><button class="link" onClick=${ajouterAncien}>+ Passage déjà fait</button><button class="link" onClick=${ajouterPassage}>+ Ajouter un passage</button></div></div>
        <div class="steps">${autres.map(x => html`<a class=${cls('step', ['fait', 'rapport_envoye', 'facture'].includes(x.statut) ? 'done' : x.id === p.id ? 'now' : '')} href=${'#/intervention/' + x.id} style=${x.id === p.id ? 'font-weight:700' : ''}>
          <i>${x.numero}</i><div><b class="small">${x.nature || 'Passage ' + x.numero}</b><div class="small muted">${x.depart_le || x.debut_prevu ? fmtDate(x.depart_le || x.debut_prevu) : x.date_cible ? 'vers le ' + fmtDate(x.date_cible) : 'à planifier'}</div></div><${Statut} s=${x.statut} /></a>`)}</div></div>
      <div class="row" style="flex-wrap:wrap;gap:8px">
        ${!['annule', 'rapport_envoye', 'facture'].includes(p.statut) && html`<button class="btn sm ghost" onClick=${annulerPassage}>Annuler ce passage</button>`}
        ${estAdmin() && html`<button class="btn sm danger" onClick=${supprimerDossier}><${Icon} n="trash" />Supprimer l'intervention</button>`}</div>
    </div></div>`;
}

// Remet les n° de passage dans l'ordre des dates (passage 1, 2, 3…)
export async function renumeroter(dossierId) {
  const l = await run(sb.from('passages').select('id,numero,depart_le,debut_prevu,date_cible,cree_le').eq('dossier_id', dossierId).is('supprime_le', null));
  const t = x => x.depart_le || x.debut_prevu || x.date_cible || x.cree_le;
  l.sort((a, b) => String(t(a)).localeCompare(String(t(b))));
  for (const [k, x] of l.entries()) if (x.numero !== k + 1) await sb.from('passages').update({ numero: k + 1 }).eq('id', x.id);
}

// Passage déjà fait (date passée) : date, nature, notes et ancien rapport
function FenetreAncienPassage({ dossier, client, p, fermer }) {
  const [f, setF] = useState({ jour: '', heure: '09:00', nature: '', constats: '', statut: 'fait', facture_abby: '' });
  const [fichiers, setFichiers] = useState([]);
  const [att, setAtt] = useState(false);
  const set = k => v => setF(x => ({ ...x, [k]: v }));
  const go = async () => {
    if (!f.jour) return toast('Indique la date du passage.', true);
    setAtt(true);
    try {
      const deb = new Date(f.jour + 'T' + (f.heure || '09:00')).toISOString(), fin = new Date(new Date(deb).getTime() + 3600000).toISOString();
      const n = await run(sb.from('passages').insert({ dossier_id: dossier.id, historique: true, statut: 'fait', nature: f.nature || null, date_cible: f.jour, debut_prevu: deb, fin_prevue: fin,
        arrivee_le: deb, depart_le: fin, constats: f.constats || null, technicien_id: p.technicien_id || moi.profil?.id, cree_par: moi.profil?.id }).select().single());
      if (fichiers.length) await ajouterDocuments(fichiers, { client_id: client.id, dossier_id: dossier.id, passage_id: n.id, site_id: dossier.site_id || null }, 'Rapport', f.jour);
      if (f.facture_abby) await run(sb.from('passages').update({ facture_abby: f.facture_abby }).eq('id', n.id));
      await renumeroter(dossier.id);
      fermer(n);
    } catch (e) { erreur(e); setAtt(false); }
  };
  const choisir = async () => { const l = await choisirFichier({ multiple: true, accept: 'application/pdf,image/*' }); if (l.length) setFichiers(x => [...x, ...l]); };
  return html`<${Modal} titre="Passage déjà fait" onClose=${() => fermer(null)} pied=${html`<button class="btn ghost" onClick=${() => fermer(null)}>Annuler</button><button class="btn pri" disabled=${att} onClick=${go}>${att ? 'Enregistrement…' : 'Enregistrer'}</button>`}>
    <p class="small muted" style="margin-top:0">Pour noter un passage fait avant (par exemple le 1er et le 2e passage d'un client que tu reprends). Il se range tout seul dans l'ordre des dates, sans rappel ni SMS.</p>
    <div class="form">
      <${Texte} label="Date du passage *" type="date" value=${f.jour} onInput=${set('jour')} /><${Texte} label="Heure" type="time" value=${f.heure} onInput=${set('heure')} />
      <${TexteListe} label="Nature du passage" value=${f.nature} onInput=${set('nature')} options=${liste('nature_passage')} placeholder="Pose, contrôle, bilan…" />
      <${Texte} label="N° facture Abby" value=${f.facture_abby} onInput=${set('facture_abby')} hint="Si ce passage est déjà facturé" />
      <${Texte} label="Notes (ce qui a été fait)" full rows="3" value=${f.constats} onInput=${set('constats')} />
    </div>
    <div style="margin-top:12px"><div class="fl">Ancien rapport</div>
      ${fichiers.map(x => html`<div class="small">📄 ${x.name}</div>`)}
      <button type="button" class="btn sm ghost" style="margin-top:6px" onClick=${choisir}><${Icon} n="plus" />Joindre le rapport (PDF ou photo)</button>
      <p class="small muted">Tu pourras aussi l'ajouter plus tard, ou le reprendre depuis ton Google Drive, dans l'onglet « Ancien rapport » du passage.</p></div>
  <//>`;
}

// Visite pour devis : visite → devis → intervention
function CarteVisiteDevis({ p, dos, majDos, autres, client, recharger }) {
  const [att, setAtt] = useState(false);
  const faite = ['fait', 'rapport_envoye', 'facture'].includes(p.statut);
  const inters = autres.filter(x => !x.visite_devis && x.statut !== 'annule');
  const visiteFaite = async () => {
    try {
      await run(sb.from('passages').update({ statut: 'fait', arrivee_le: p.arrivee_le || p.debut_prevu || new Date().toISOString(), depart_le: p.depart_le || new Date().toISOString() }).eq('id', p.id));
      toast('Visite faite : il reste à faire le devis'); recharger();
    } catch (e) { erreur(e); }
  };
  const planifierInter = async () => {
    setAtt(true);
    try {
      const n = await run(sb.from('passages').insert({ dossier_id: p.dossier_id, visite_devis: false, statut: 'a_planifier', technicien_id: p.technicien_id, materiel_a_prevoir: p.materiel_a_prevoir,
        details: p.details?.produits_prevus ? { produits_prevus: p.details.produits_prevus } : {}, cree_par: moi.profil?.id }).select().single());
      await run(sb.from('dossiers').update({ statut: 'en_cours' }).eq('id', p.dossier_id));
      await ouvrir(FenetrePlanifier, { p: { ...n, client: client.nom_affiche } });
      toast('Intervention créée'); aller('intervention/' + n.id);
    } catch (e) { erreur(e); setAtt(false); }
  };
  const statut = dos.devis_statut || 'en_cours';
  return html`<div class="card" style=${`border-left:4px solid ${VISITE_DEVIS.couleur}`}><div class="ch"><h3>Visite pour devis</h3></div>
    <div class="steps">
      <div class=${cls('step', faite ? 'done' : 'now')}><i>1</i><div><b class="small">Visite sur place</b><div class="small muted">${faite ? 'Faite' + (p.depart_le ? ' le ' + fmtDate(p.depart_le) : '') : p.debut_prevu ? 'Prévue le ' + fmtDateTime(p.debut_prevu) : 'À planifier'}</div></div>
        ${!faite && html`<button class="btn sm pri" onClick=${visiteFaite}><${Icon} n="check" />Visite faite</button>`}</div>
      <div class=${cls('step', statut !== 'en_cours' ? 'done' : faite ? 'now' : '')}><i>2</i><div style="flex:1"><b class="small">Devis</b><div class="small muted">Fais le devis dans Abby puis note ici son numéro, son montant et la réponse du client.</div>
        <div class="chips" style="margin-top:8px">${Object.entries(DEVIS_STATUTS).map(([k, [l]]) => html`<button aria-pressed=${statut === k} onClick=${() => majDos({ devis_statut: k })}>${l.replace('Devis ', '')}</button>`)}</div></div></div>
      <div class=${cls('step', inters.length ? 'done' : statut === 'accepte' ? 'now' : '')}><i>3</i><div style="flex:1"><b class="small">Intervention</b>
        <div class="small muted">${inters.length ? inters.length + ' intervention(s) dans ce dossier' : statut === 'refuse' ? 'Devis refusé : pas d’intervention.' : 'Une fois le devis accepté, planifie l’intervention.'}</div>
        ${inters.map(x => html`<div><a class="small" href=${'#/intervention/' + x.id}>${x.nature || 'Intervention'} · ${x.debut_prevu ? fmtDateTime(x.debut_prevu) : 'à planifier'}</a></div>`)}
        ${statut === 'accepte' && html`<button class="btn sm pri" style="margin-top:8px" disabled=${att} onClick=${planifierInter}><${Icon} n="cal" />Planifier l'intervention</button>`}</div></div>
    </div></div>`;
}

// Adresse d'intervention du dossier : un des lieux du client, ou une nouvelle adresse (différente du siège)
function FenetreLieu({ dossier, client, fermer }) {
  const [sites, setSites] = useState(null);
  const [sel, setSel] = useState(dossier.site_id);
  useEffect(() => { sb.from('sites').select('*').eq('client_id', client.id).is('supprime_le', null).order('principal', { ascending: false }).then(r => setSites(r.data || [])); }, []);
  const nouveau = async () => { const s = await ouvrir(FormSite, { client }); if (s?.id) { setSites(x => [...x, s]); setSel(s.id); } };
  const go = async () => {
    try { await modifier('dossiers', dossier.id, { site_id: sel || null }); toast("Adresse d'intervention changée"); fermer(true); } catch (e) { erreur(e); }
  };
  return html`<${Modal} titre="Adresse d'intervention" onClose=${() => fermer(null)} pied=${html`<button class="btn ghost" onClick=${() => fermer(null)}>Annuler</button><button class="btn pri" onClick=${go}>Enregistrer</button>`}>
    ${!sites ? html`<${Chargement} />` : html`<div class="stack">
      <div class="opts">${sites.map(s => html`<label class="opt"><input type="radio" name="lieu" checked=${sel === s.id} onChange=${() => setSel(s.id)} /><span><b>${s.nom || 'Lieu'}</b> <span class="muted small">${adresseDe(s)}</span></span></label>`)}
        ${sites.length === 0 && html`<p class="small muted">Aucun lieu enregistré : l'adresse de la fiche client est utilisée.</p>`}</div>
      <button class="btn ghost" style="align-self:flex-start" onClick=${nouveau}><${Icon} n="plus" />Nouvelle adresse d'intervention</button>
      <p class="small muted" style="margin:0">La nouvelle adresse est ajoutée aux lieux du client (le siège ne change pas).</p></div>`}<//>`;
}

// ---------- Constats ----------
function OngletConstats({ d, p, maj, recharger }) {
  const { dossier } = d;
  const presta = prestation(dossier.prestation_code);
  const [nuis, setNuis] = useState((dossier.dossiers_nuisibles || []).map(x => x.nuisible_id));
  const det = p.details || {};
  const setDet = (k, v) => maj({ details: { ...det, [k]: v } });
  const changerNuis = async v => {
    const aj = v.filter(x => !nuis.includes(x)), en = nuis.filter(x => !v.includes(x));
    setNuis(v);
    try {
      if (aj.length) await run(sb.from('dossiers_nuisibles').insert(aj.map(n => ({ dossier_id: dossier.id, nuisible_id: n }))));
      for (const n of en) await run(sb.from('dossiers_nuisibles').delete().eq('dossier_id', dossier.id).eq('nuisible_id', n));
      dossier.dossiers_nuisibles = v.map(n => ({ nuisible_id: n }));
    } catch (e) { erreur(e); }
  };
  return html`<div class="grid2e" style="margin-top:18px">
    <div class="card stack"><h3>Nuisibles</h3>
      <${Champ} label="Nuisible(s) ciblé(s)"><${ChoixNuisibles} presta=${dossier.prestation_code} valeurs=${nuis} onChange=${changerNuis} /><//>
      <${Texte} label="Nuisible constaté sur place" value=${p.nuisible_constate} onInput=${v => maj({ nuisible_constate: v || null })} />
      <${Champ} label="Niveau d'infestation"><${Pastilles} multi=${false} couleur=${presta.couleur} valeurs=${p.niveau_infestation} onChange=${v => maj({ niveau_infestation: v })} options=${liste('niveau_infestation')} /><//>
      <${Texte} label="Zones touchées / traitées" rows="2" value=${p.zones_touchees} onInput=${v => maj({ zones_touchees: v || null })} placeholder="ex. cuisine, cave, local poubelles" />
    </div>
    <div class="card stack"><h3>Constats</h3>
      <${Texte} label="Observations" rows="5" value=${p.constats} onInput=${v => maj({ constats: v || null })} placeholder="Traces, déjections, points d'entrée, hygiène…" />
      ${dossier.prestation_code === 'travaux_hauteur' && html`<div class="form">
        <${Choix} label="Matériel" value=${det.type_nacelle} onChange=${v => setDet('type_nacelle', v)} options=${liste('type_nacelle')} />
        <${Texte} label="Hauteur de travail (m)" type="number" value=${det.hauteur_m} onInput=${v => setDet('hauteur_m', v)} />
        <${Choix} label="Nature des travaux" value=${det.nature_travaux} onChange=${v => setDet('nature_travaux', v)} options=${liste('nature_travaux_hauteur')} />
        <${Texte} label="Quantité réalisée" value=${det.quantite} onInput=${v => setDet('quantite', v)} placeholder="ex. 25 m de pics, 80 m²" />
        <div class="full"><${Bascule} on=${det.balisage} onChange=${v => setDet('balisage', v)} label="Balisage / périmètre de sécurité installé" /></div>
        <div class="full"><${Bascule} on=${det.epi} onChange=${v => setDet('epi', v)} label="Harnais et EPI vérifiés" /></div></div>`}
      ${dossier.prestation_code === 'depigeonnage' && html`<div class="form">
        <${Champ} label="Dispositif(s) posé(s)" full><${Pastilles} couleur=${presta.couleur} valeurs=${det.dispositifs || []} onChange=${v => setDet('dispositifs', v)} options=${liste('dispositif_depigeonnage')} /><//>
        <${Texte} label="Mètres posés" type="number" value=${det.metres_poses} onInput=${v => setDet('metres_poses', v)} />
        <${Texte} label="Zones équipées" value=${det.zones} onInput=${v => setDet('zones', v)} placeholder="rebords, corniches…" /></div>`}
      ${dossier.prestation_code === 'travaux_divers' && html`<div class="form">
        <${Choix} label="Nature des travaux" value=${det.nature_travaux} onChange=${v => setDet('nature_travaux', v)} options=${liste('nature_travaux_divers')} />
        <${Texte} label="Surface / quantité" value=${det.quantite} onInput=${v => setDet('quantite', v)} placeholder="ex. 120 m²" />
        <${Texte} label="Matériel utilisé" full value=${det.materiel} onInput=${v => setDet('materiel', v)} placeholder="nettoyeur haute pression, produit…" /></div>`}
    </div></div>`;
}

// ---------- Produits utilisés ----------
function OngletProduits({ d, p, recharger }) {
  const nuis = (d.dossier.dossiers_nuisibles || []).map(x => x.nuisible_id);
  const proposes = produitsPour(nuis);
  const prevus = p.details?.produits_prevus || [];
  const [lignes, setLignes] = useState(d.produits);
  const [ouverte, setOuverte] = useState(null);
  const [choisir, setChoisir] = useState(d.produits.length === 0);
  const [tous, setTous] = useState(!proposes.length);
  const [rq, setRq] = useState('');
  const ajouterProduit = async pid => {
    const pr = produit(pid); if (!pr) return;
    const row = { passage_id: p.id, produit_id: pid, numero_amm: pr.numero_amm, unite: pr.unite || null, nuisible_id: nuis[0] || null };
    try { const r = await ajouter('passages_produits', row); setLignes(l => [...l, r]); d.produits.push(r); setOuverte(r.id); setChoisir(false); setRq(''); } catch (e) { erreur(e); }
  };
  const majLigne = (l, ch) => { Object.assign(l, ch); setLignes(x => [...x]); differe('pp-' + l.id, () => enregistrer('passages_produits', { ...l }).catch(erreur)); };
  const retirer = async l => {
    if (!(await confirmer(`Retirer ${nomProduit(produit(l.produit_id)) || 'ce produit'} de l'intervention ?`))) return;
    try { await run(sb.from('passages_produits').delete().eq('id', l.id)); setLignes(x => x.filter(y => y !== l)); d.produits.splice(d.produits.indexOf(l), 1); } catch (e) { erreur(e); }
  };
  const base = tous ? ref.produits.filter(x => x.actif) : proposes;
  const tuiles = [...prevus.map(produit).filter(Boolean).filter(x => !base.includes(x)), ...base]
    .filter(x => !rq || matches(rq, x.nom, x.nom_usuel, x.numero_amm));
  const resume = l => [l.numero_lot && 'Lot ' + l.numero_lot, l.quantite != null && l.quantite !== '' && `${l.quantite} ${l.unite || ''}`.trim(), l.methode, l.zone].filter(Boolean).join(' · ');
  return html`<div class="stack" style="margin-top:18px">
    <div class="card"><div class="ch"><h3>Produits utilisés</h3><span class="small muted">Inscrits au registre des biocides avec n° AMM et lot</span></div>
      ${lignes.length === 0 && !choisir && html`<${Vide}>Aucun produit noté pour ce passage.<//>`}
      ${lignes.map(l => { const pr = produit(l.produit_id) || {}; const ouv = ouverte === l.id; return html`
        <div class="ligne-prod"><${PhotoProduit} p=${pr} />
          <div style="min-width:0"><b>${nomProduit(pr)}</b><div class="small muted">${resume(l) || (pr.numero_amm ? 'AMM ' + pr.numero_amm : 'Touche « Modifier » pour indiquer le lot et la quantité')}</div></div>
          <div class="row" style="gap:6px"><button class="btn sm ghost" onClick=${() => setOuverte(ouv ? null : l.id)}><${Icon} n="pen" />${ouv ? 'Fermer' : 'Modifier'}</button>
            <button class="iconbtn" onClick=${() => retirer(l)} aria-label="Retirer"><${Icon} n="trash" /></button></div></div>
        ${ouv && html`<div class="form" style="padding:4px 0 16px">
            <${Texte} label="N° AMM" value=${l.numero_amm} onInput=${v => majLigne(l, { numero_amm: v || null })} />
            <${Texte} label="N° de lot" value=${l.numero_lot} onInput=${v => majLigne(l, { numero_lot: v || null })} />
            <${Texte} label="Quantité" type="number" step="any" value=${l.quantite} onInput=${v => majLigne(l, { quantite: v === '' ? null : +v })} />
            <${TexteListe} label="Unité" value=${l.unite} onInput=${v => majLigne(l, { unite: v || null })} options=${['g', 'kg', 'mL', 'L', 'bloc(s)', 'sachet(s)', 'cartouche(s)', 'dose(s)']} />
            <${TexteListe} label="Mode d'application" value=${l.methode} onInput=${v => majLigne(l, { methode: v || null })} options=${liste('mode_application')} />
            <${Texte} label="Zone" value=${l.zone} onInput=${v => majLigne(l, { zone: v || null })} />
            ${(pr.liens?.fds_edialux_url || pr.liens?.fds_url || pr.fds_document_id) && html`<a class="link small" href=${'#/produits?id=' + pr.id}>Voir la fiche produit</a>`}
          </div>`}`; })}
      ${!choisir ? html`<button class="btn pri" style="margin-top:16px" onClick=${() => setChoisir(true)}><${Icon} n="plus" />Ajouter un produit</button>` : html`
        <div class="stack" style="margin-top:18px;gap:12px">
          <div class="row between"><b>Choisis le produit</b>${lignes.length > 0 && html`<button class="link small" onClick=${() => setChoisir(false)}>Fermer</button>`}</div>
          <input class="inp" type="search" placeholder="Chercher un produit…" value=${rq} onInput=${e => { setRq(e.target.value); if (e.target.value) setTous(true); }} />
          ${proposes.length > 0 && html`<div class="chips"><button aria-pressed=${!tous} onClick=${() => setTous(false)}>Proposés pour ces nuisibles</button><button aria-pressed=${tous} onClick=${() => setTous(true)}>Tous mes produits</button></div>`}
          ${tuiles.length === 0 ? html`<p class="small muted">Aucun produit trouvé.</p>` : html`<div class="tuiles-prod">${tuiles.map(x => html`<button class="tuile-prod" onClick=${() => ajouterProduit(x.id)}>
            <${PhotoProduit} p=${x} /><b>${nomProduit(x)}</b><small>${[x.type_biocide, x.numero_amm].filter(Boolean).join(' · ') || ' '}</small></button>`)}</div>`}
          <p class="small muted" style="margin:0">Pour ajouter la photo d'un produit : menu Produits, touche le produit, puis « Ajouter une photo ».</p>
        </div>`}
    </div></div>`;
}

// ---------- Photos ----------
function OngletPhotos({ d, p, recharger }) {
  const [photos, setPhotos] = useState(d.photos);
  const [moment, setMoment] = useState(prestation(d.dossier.prestation_code).photos_avant_apres ? 'avant' : 'pendant');
  const [urls, setUrls] = useState({});
  const [voir, setVoir] = useState(null);
  useEffect(() => { photos.forEach(ph => !urls[ph.id] && urlFichier('photos', ph.chemin).then(u => setUrls(x => ({ ...x, [ph.id]: u })))); }, [photos]);
  const prendre = async (camera) => {
    const fichiers = await choisirFichier({ accept: 'image/*', multiple: !camera, capture: camera ? 'environment' : undefined });
    if (!fichiers.length) return;
    const pos = await position(4000);
    for (const f of fichiers) {
      try {
        const blob = await reduireImage(f);
        const pid = uuid(), chemin = cheminEntreprise('passages', p.id, pid + '.jpg');
        await envoyerFichier('photos', chemin, blob, 'image/jpeg');
        const row = await ajouter('photos', { id: pid, passage_id: p.id, chemin, moment, prise_le: new Date(f.lastModified || Date.now()).toISOString(), latitude: pos?.lat ?? null, longitude: pos?.lng ?? null, ordre: photos.length, cree_par: moi.profil?.id });
        setUrls(x => ({ ...x, [pid]: URL.createObjectURL(blob) }));
        setPhotos(x => [...x, row]); d.photos.push(row); majCopie('inter-' + p.id, d);
      } catch (e) { erreur(e); }
    }
    toast(fichiers.length > 1 ? `${fichiers.length} photos ajoutées` : 'Photo ajoutée');
  };
  // Studio : croix numérotées, flèches, texte, recadrage… (l'original est gardé pour pouvoir retoucher encore)
  const [annot, setAnnot] = useState(false);
  const annoter = async ph => {
    try {
      const r = await retoucherFichier({ bucket: 'photos', chemin: ph.chemin, retouche: ph.retouche, titre: ph.legende || 'Photo' });
      if (!r) return;
      setAnnot(true);
      const chemin = cheminEntreprise('passages', p.id, ph.id + '-annotee-' + Date.now() + '.jpg');
      await envoyerFichier('photos', chemin, r.blob, 'image/jpeg');
      await modifier('photos', ph.id, { chemin, retouche: r.retouche });
      Object.assign(ph, { chemin, retouche: r.retouche }); majCopie('inter-' + p.id, d);
      setUrls(x => ({ ...x, [ph.id]: URL.createObjectURL(r.blob) })); setPhotos(x => [...x]);
      toast('Photo annotée enregistrée');
    } catch (e) { erreur(e); }
    setAnnot(false);
  };
  const majPhoto = (ph, ch) => { Object.assign(ph, ch); setPhotos(x => [...x]); differe('ph-' + ph.id, () => modifier('photos', ph.id, { legende: ph.legende, moment: ph.moment, dans_rapport: ph.dans_rapport }).catch(erreur)); };
  const groupes = Object.keys(MOMENTS).filter(m => photos.some(ph => ph.moment === m));
  return html`<div class="stack" style="margin-top:18px">
    <div class="card"><div class="ch"><h3>Photos</h3><div class="row"><span class="small muted">Moment :</span><${Pastilles} multi=${false} valeurs=${moment} onChange=${v => v && setMoment(v)} options=${['avant', 'pendant', 'apres'].map(k => [k, MOMENTS[k]])} /></div></div>
      <div class="photos">
        <button class="ph add" onClick=${() => prendre(true)}><span><${Icon} n="cam" /><br />Prendre une photo</span></button>
        <button class="ph add" onClick=${() => prendre(false)}><span><${Icon} n="up" /><br />Depuis la galerie</span></button>
      </div>
      ${groupes.map(g => html`<div style="margin-top:16px"><div class="fl">${MOMENTS[g]}</div><div class="photos">
        ${photos.filter(ph => ph.moment === g).map(ph => html`<button class="ph" onClick=${() => setVoir(ph)}>${urls[ph.id] && html`<img src=${urls[ph.id]} alt=${ph.legende || 'photo'} loading="lazy" />`}
          <span>${fmtDateTime(ph.prise_le)}${ph.legende ? ' · ' + ph.legende : ''}${!ph.dans_rapport ? ' · hors rapport' : ''}</span></button>`)}</div></div>`)}
    </div>
    ${voir && html`<${Modal} titre="Photo" onClose=${() => setVoir(null)} large pied=${html`<button class="btn pri" onClick=${() => setVoir(null)}>Fermer</button>`}>
      ${urls[voir.id] && html`<img src=${urls[voir.id]} style="border-radius:12px;max-height:60vh;object-fit:contain;background:#000" />`}
      <button class="btn pri" disabled=${!!annot} onClick=${() => annoter(voir)}><${Icon} n="pen" />${annot ? 'Enregistrement…' : 'Annoter / recadrer / pivoter'}</button>
      <div class="form">
        <${Texte} label="Légende" value=${voir.legende} onInput=${v => majPhoto(voir, { legende: v || null })} placeholder="ex. trou sous la porte du local" />
        <${Choix} label="Moment" vide=${false} value=${voir.moment} onChange=${v => majPhoto(voir, { moment: v })} options=${Object.entries(MOMENTS)} />
      </div>
      <${Bascule} on=${voir.dans_rapport} onChange=${v => majPhoto(voir, { dans_rapport: v })} label="Mettre dans le rapport PDF" />
      ${voir.latitude && html`<a class="small" href=${mapsHref('', voir.latitude, voir.longitude)} target="_blank">Voir l'endroit de la photo sur la carte</a>`}
    <//>`}
  </div>`;
}

// ---------- Fin d'intervention et signatures ----------
function OngletFin({ d, p, maj, majTout, recharger, allerRapport }) {
  const { dossier, client } = d;
  const modelesReco = Object.values(ref.modeles).filter(m => m.code.startsWith('recommandation'));
  const signer = qui => async blob => {
    try {
      const chemin = cheminEntreprise('passages', p.id, `${qui}-${Date.now()}.png`);
      await envoyerFichier('signatures', chemin, blob, 'image/png');
      await majTout(qui === 'client' ? { signature_client_chemin: chemin, signe_le: new Date().toISOString() } : { signature_technicien_chemin: chemin });
      if (qui === 'technicien' && !moi.profil.signature_chemin) { await modifier('profils', moi.profil.id, { signature_chemin: chemin }); moi.profil.signature_chemin = chemin; }
      toast('Signature enregistrée');
    } catch (e) { erreur(e); }
  };
  useEffect(() => { if (!p.signature_technicien_chemin && moi.profil?.signature_chemin && !p.verrouille) majTout({ signature_technicien_chemin: moi.profil.signature_chemin }).catch(() => { }); }, []);
  const terminer = async () => {
    const ch = { statut: p.a_repasser ? 'a_repasser' : 'fait' };
    if (!p.arrivee_le) ch.arrivee_le = p.debut_prevu || new Date().toISOString();
    if (!p.depart_le) ch.depart_le = new Date().toISOString();
    try { await majTout(ch); toast(p.a_repasser ? 'Intervention terminée : un nouveau passage est à planifier' : 'Intervention terminée'); allerRapport(); } catch (e) { erreur(e); }
  };
  const fini = ['fait', 'rapport_envoye', 'facture', 'a_repasser'].includes(p.statut);
  return html`<div class="grid2e" style="margin-top:18px">
    <div class="stack">
      <div class="card stack"><h3>Conclusion</h3>
        <${Champ} label="Recommandations au client">
          <textarea class="inp" rows="4" value=${p.recommandations || ''} onInput=${e => maj({ recommandations: e.target.value || null })} placeholder="ex. Reboucher le passage sous la porte, fermer le local poubelles…"></textarea>
          ${modelesReco.length > 0 && html`<div class="row" style="margin-top:6px">${modelesReco.map(m => html`<button class="btn sm ghost" onClick=${() => maj({ recommandations: [p.recommandations, m.contenu].filter(Boolean).join('\n') })}>+ ${m.titre}</button>`)}</div>`}<//>
        <${Texte} label="Conclusion de l'intervention" rows="3" value=${p.conclusion} onInput=${v => maj({ conclusion: v || null })} placeholder="ex. Traitement réalisé, infestation en régression…" />
        <${Bascule} on=${p.a_repasser} onChange=${v => maj({ a_repasser: v })} label="À repasser" aide="Un nouveau passage sera créé (à planifier) en terminant." />
        <${Texte} label="À prévoir au prochain passage" rows="2" value=${p.a_prevoir_prochain} onInput=${v => maj({ a_prevoir_prochain: v || null })} placeholder="produit, nombre de postes, matériel…" />
        <${Choix} label="Produit à utiliser au prochain passage" value=${p.details?.prochain_produit_id} onChange=${v => maj({ details: { ...p.details, prochain_produit_id: v } })} options=${ref.produits.filter(x => x.actif).map(x => [x.id, nomProduit(x)])} />
        <${Bascule} on=${p.client_absent} onChange=${v => maj({ client_absent: v })} label="Client absent (avis de passage)" aide="Le rapport devient un avis de passage à envoyer au client." />
        ${['desinsectisation', 'desinfection'].includes(dossier.prestation_code) && html`<${Bascule} on=${p.delai_rentree_requis} onChange=${v => maj({ delai_rentree_requis: v })} label="Fiche délai de rentrée" aide="Ajoute l'onglet « Délai de rentrée » à faire signer." />`}
      </div>
    </div>
    <div class="stack">
      ${!p.client_absent && html`<div class="card stack"><h3>Signature du client</h3>
        <div class="form"><${Texte} label="Nom du signataire" value=${p.signataire_nom ?? (client.type === 'particulier' ? client.nom_affiche : client.contact_nom) ?? ''} onInput=${v => maj({ signataire_nom: v })} />
          <${TexteListe} label="Qualité" value=${p.signataire_qualite} onInput=${v => maj({ signataire_qualite: v || null })} options=${['Client', 'Occupant', 'Gardien', 'Gérant', 'Responsable', 'Employé']} /></div>
        <${Signature} chemin=${p.signature_client_chemin} onSigne=${signer('client')} disabled=${p.verrouille && !estAdmin()} />
        ${p.signe_le && html`<p class="small muted" style="margin:0">Signé le ${fmtDateTime(p.signe_le)}</p>`}</div>`}
      <div class="card stack"><h3>Signature du technicien</h3>
        <${Signature} chemin=${p.signature_technicien_chemin} onSigne=${signer('technicien')} label="Ta signature (gardée pour les prochains rapports)" disabled=${p.verrouille && !estAdmin()} /></div>
      <button class="btn pri block" onClick=${terminer}><${Icon} n="check" />${fini ? 'Enregistrer et voir le rapport' : 'Terminer l’intervention'}</button>
    </div></div>`;
}
