// Plateforme (propriétaire de l'appli seul) : entreprises clientes, création, blocage, consultation en lecture seule
import { html, useState, Icon, Titre, Chargement, Vide, useCharge, Texte, erreur, toast, confirmer, ouvrir, Modal } from '../ui.js';
import { sb, run, estProprietaire, enConsultation, consulter, moi } from '../db.js';
import { fmtDate, fmtDateTime, plural } from '../util.js';

const lienAppli = () => location.origin + location.pathname;
const messageAcces = (nom, email) => `Bonjour,

Voici ton accès à l'application de gestion des interventions pour ${nom}.

1. Ouvre ce lien sur ton téléphone ou ton ordinateur : ${lienAppli()}
2. Clique sur « Créer mon compte ».
3. Tape exactement cette adresse e-mail : ${email}
   Choisis un mot de passe (8 caractères minimum). Laisse la case « Code d'accès » vide.
4. Ouvre l'e-mail de confirmation reçu et clique sur le lien, puis connecte-toi.

Tu es administrateur de ton entreprise. Dans « Réglages », tu peux mettre ton logo, tes coordonnées, ton n° Certibiocide, et créer un code d'accès pour chacun de tes salariés (onglet « Équipe »).
Sur téléphone, tu peux installer l'appli sur l'écran d'accueil depuis Réglages > Sauvegarde et outils.`;

async function partager(texte) {
  if (navigator.share) { try { await navigator.share({ text: texte }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(texte); toast('Message copié : colle-le dans un e-mail ou un SMS'); } catch (e) { toast('Copie impossible : sélectionne le texte à la main', true); }
}

function FenetreMessage({ fermer, nom, email }) {
  const texte = messageAcces(nom, email);
  return html`<${Modal} titre="Message à lui envoyer" onClose=${() => fermer()} large pied=${html`
    <a class="btn" href=${'mailto:' + encodeURIComponent(email) + '?subject=' + encodeURIComponent('Ton accès à l\'appli des interventions') + '&body=' + encodeURIComponent(texte)}><${Icon} n="mail" />Ouvrir dans ma messagerie</a>
    <button class="btn pri" onClick=${() => partager(texte)}><${Icon} n="copy" />Copier / partager</button>`}>
    <p class="small muted" style="margin-top:0">Envoie ce message au patron de l'entreprise. Il doit créer son compte avec l'adresse <b>${email}</b>.</p>
    <textarea class="inp" rows="16" readonly value=${texte}></textarea>
  <//>`;
}
const montrerMessage = (nom, email) => ouvrir(FenetreMessage, { nom, email });

function FenetreCreer({ fermer }) {
  const [f, setF] = useState({ nom: '', email: '', siret: '', certibiocide: '', ville: '', telephone: '' });
  const [att, setAtt] = useState(false);
  const set = k => v => setF({ ...f, [k]: v });
  const creer = async () => {
    if (!f.nom.trim() || !f.email.trim()) return toast("Le nom de l'entreprise et l'e-mail du patron sont obligatoires.", true);
    setAtt(true);
    try {
      await run(sb.rpc('plateforme_creer_entreprise', { p_nom: f.nom, p_email: f.email, p_siret: f.siret, p_certibiocide: f.certibiocide, p_ville: f.ville, p_telephone: f.telephone }));
      fermer(f);
    } catch (e) { erreur(e); setAtt(false); }
  };
  return html`<${Modal} titre="Nouvelle entreprise" onClose=${() => fermer(null)} pied=${html`
    <button class="btn ghost" onClick=${() => fermer(null)}>Annuler</button>
    <button class="btn pri" disabled=${att} onClick=${creer}>${att ? 'Création…' : 'Créer l\'entreprise'}</button>`}>
    <div class="form">
      <${Texte} label="Nom de l'entreprise *" value=${f.nom} onInput=${set('nom')} full placeholder="ex. Dératisation du Sud" />
      <${Texte} label="E-mail du patron *" type="email" value=${f.email} onInput=${set('email')} full hint="Il créera son compte avec cette adresse et deviendra administrateur de son entreprise." />
      <${Texte} label="Ville" value=${f.ville} onInput=${set('ville')} />
      <${Texte} label="Téléphone" value=${f.telephone} onInput=${set('telephone')} />
      <${Texte} label="SIRET" value=${f.siret} onInput=${set('siret')} />
      <${Texte} label="N° Certibiocide" value=${f.certibiocide} onInput=${set('certibiocide')} />
    </div>
    <p class="small muted">Son appli démarre avec tes listes, tes textes types (à son nom) et ta liste de produits AMM. Toutes les fonctions sont ouvertes. Ses clients et interventions restent séparés des tiens.</p>
  <//>`;
}

export function Plateforme() {
  const [d, recharger] = useCharge(async () => estProprietaire() ? run(sb.rpc('plateforme_entreprises')) : null);
  if (!estProprietaire()) return html`<${Vide}>Page réservée au propriétaire de l'appli.<//>`;
  if (d === undefined) return html`<${Chargement} />`;
  const creer = async () => { const f = await ouvrir(FenetreCreer); if (f) { recharger(); toast('Entreprise créée'); montrerMessage(f.nom.trim(), f.email.trim().toLowerCase()); } };
  const bloquer = async (e, b) => {
    if (b && !await confirmer(`Bloquer « ${e.nom} » ? Plus personne de cette entreprise ne pourra ouvrir l'appli. Ses données restent gardées et tu pourras réactiver quand tu veux.`, { titre: 'Bloquer l\'entreprise', oui: 'Bloquer', danger: true })) return;
    try { await run(sb.rpc('plateforme_bloquer', { p_entreprise: e.id, p_bloquer: b })); toast(b ? 'Entreprise bloquée' : 'Entreprise réactivée'); recharger(); } catch (er) { erreur(er); }
  };
  const inviter = async e => {
    const email = prompt('E-mail du nouvel administrateur de « ' + e.nom + ' » :'); if (!email) return;
    try { await run(sb.rpc('plateforme_inviter', { p_entreprise: e.id, p_email: email })); recharger(); montrerMessage(e.nom, email.trim().toLowerCase()); } catch (er) { erreur(er); }
  };
  const voir = e => consulter(e.id).catch(erreur);
  const liste = d || [];
  return html`<div class="stack">
    <${Titre} sur="Propriétaire de l'appli" em="entreprises" actions=${html`<button class="btn pri" onClick=${creer}><${Icon} n="plus" sw="2.2" />Nouvelle entreprise</button>`}>Mes<//>
    ${enConsultation() && html`<div class="infobox">Tu consultes actuellement <b>${moi.plateforme.consultee_nom}</b>. <button class="link" onClick=${() => consulter(null).catch(erreur)}>Revenir à mon entreprise</button></div>`}
    <div class="infobox small">« Consulter » t'affiche l'appli d'une entreprise comme la voit son patron, en <b>lecture seule</b>. Rien n'apparaît chez elle : tu n'es pas dans son équipe et elle ne reçoit aucune notification. Pense à prévoir dans tes conditions d'utilisation que l'éditeur peut accéder aux données pour la maintenance et le support.</div>
    ${liste.map(e => html`<div class="card">
      <div class="ch"><h3>${e.nom}${e.la_mienne ? ' (mon entreprise)' : ''}</h3>
        ${e.bloquee_le ? html`<span class="pill bad">Bloquée depuis le ${fmtDate(e.bloquee_le)}</span>` : html`<span class="pill ok">Active</span>`}</div>
      <div class="small muted">${[e.ville, e.telephone, e.siret && 'SIRET ' + e.siret].filter(Boolean).join(' · ') || '—'}</div>
      <div class="small" style="margin-top:6px">${plural(e.comptes, 'compte')} · ${plural(e.interventions, 'intervention')}${e.derniere_activite ? ' · dernière activité le ' + fmtDateTime(e.derniere_activite) : ''} · créée le ${fmtDate(e.cree_le)}</div>
      ${e.admins && html`<div class="small">Administrateur : ${e.admins}</div>`}
      ${e.invitations && html`<div class="small" style="color:var(--warn)">En attente d'inscription : ${e.invitations}</div>`}
      ${!e.la_mienne && html`<div class="row" style="gap:8px;flex-wrap:wrap;margin-top:10px">
        <button class="btn pri" onClick=${() => voir(e)}><${Icon} n="eye" />Consulter</button>
        ${e.invitations && html`<button class="btn" onClick=${() => montrerMessage(e.nom, e.invitations.split(', ')[0])}><${Icon} n="send" />Message d'accès</button>`}
        <button class="btn" onClick=${() => inviter(e)}><${Icon} n="plus" />Inviter un administrateur</button>
        ${e.bloquee_le ? html`<button class="btn" onClick=${() => bloquer(e, false)}><${Icon} n="check" />Réactiver</button>`
          : html`<button class="btn ghost" onClick=${() => bloquer(e, true)}><${Icon} n="stop" />Bloquer</button>`}
      </div>`}
    </div>`)}
    ${liste.length < 2 && html`<${Vide}>Pas encore d'entreprise cliente : clique sur « Nouvelle entreprise ».<//>`}
  </div>`;
}
