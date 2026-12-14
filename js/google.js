// Connexion au compte Google de l'utilisateur (Contacts et Drive), directement depuis le navigateur.
// Une fenêtre Google s'ouvre, l'utilisateur accepte, et l'appli reçoit une autorisation valable 1 heure.
// Rien n'est stocké sur un serveur : l'autorisation reste dans ce navigateur.
import { GOOGLE_CLIENT_ID, MAISON } from './config.js';
import { moi } from './db.js';

export const SCOPE_CONTACTS = 'https://www.googleapis.com/auth/contacts.readonly';
export const SCOPE_DRIVE = 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file';
const CLE = 'ne34-google-jeton';

export const googlePret = () => !!GOOGLE_CLIENT_ID;

function jetonEnregistre(scope) {
  try {
    const j = JSON.parse(localStorage.getItem(CLE) || 'null');
    if (j && j.expire > Date.now() + 60000 && scope.split(' ').every(s => (j.scope || '').includes(s))) return j.token;
  } catch { /* stockage indisponible */ }
  return null;
}

// Ouvre la fenêtre Google et attend l'autorisation (page google-auth.html qui la renvoie ici)
export function connecterGoogle(scope) {
  const deja = jetonEnregistre(scope);
  if (deja) return Promise.resolve(deja);
  if (!GOOGLE_CLIENT_ID) return Promise.reject(new Error("La connexion Google n'est pas encore réglée (identifiant Google manquant)."));
  const etat = Math.random().toString(36).slice(2);
  const retour = new URL('google-auth.html', location.href.split('#')[0]).href;
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID, redirect_uri: retour, response_type: 'token', scope, state: etat,
    include_granted_scopes: 'true', prompt: 'select_account',
  });
  try { localStorage.removeItem(CLE + '-retour'); } catch { /* rien */ }
  const fen = window.open(url, 'google', 'width=520,height=680');
  if (!fen) location.href = url; // fenêtres bloquées (téléphone) : on passe par la page entière
  return new Promise((ok, ko) => {
    const debut = Date.now();
    const t = setInterval(() => {
      let r = null;
      try { r = JSON.parse(localStorage.getItem(CLE + '-retour') || 'null'); } catch { /* rien */ }
      if (r && r.state === etat) {
        clearInterval(t);
        try { localStorage.removeItem(CLE + '-retour'); } catch { /* rien */ }
        if (r.error) return ko(new Error(r.error === 'access_denied' ? 'Connexion Google refusée.' : 'Google a répondu : ' + r.error));
        try { localStorage.setItem(CLE, JSON.stringify({ token: r.access_token, scope: r.scope || scope, expire: Date.now() + (+r.expires_in || 3600) * 1000 })); } catch { /* rien */ }
        return ok(r.access_token);
      }
      if (Date.now() - debut > 5 * 60000) { clearInterval(t); ko(new Error('La fenêtre Google a été fermée sans autorisation.')); }
    }, 400);
  });
}

export function oublierGoogle() { try { localStorage.removeItem(CLE); } catch { /* rien */ } }

async function appel(token, url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { Authorization: 'Bearer ' + token, ...(opts.headers || {}) } });
  if (r.status === 401) { oublierGoogle(); throw new Error('Connexion Google expirée : relance l’action pour te reconnecter.'); }
  if (!r.ok) throw new Error('Google : ' + ((await r.json().catch(() => null))?.error?.message || r.status));
  return r;
}

// ---------- Contacts ----------
export async function lireContactsGoogle() {
  const token = await connecterGoogle(SCOPE_CONTACTS);
  const out = []; let page = '';
  do {
    const u = 'https://people.googleapis.com/v1/people/me/connections?' + new URLSearchParams({
      personFields: 'names,phoneNumbers,emailAddresses,addresses,biographies,organizations', pageSize: '1000', sortOrder: 'FIRST_NAME_ASCENDING', ...(page ? { pageToken: page } : {}) });
    const j = await (await appel(token, u)).json();
    out.push(...(j.connections || []));
    page = j.nextPageToken || '';
  } while (page);
  return out.map(p => {
    const n = p.names?.[0] || {}, a = p.addresses?.[0] || {}, org = p.organizations?.[0] || {};
    const tels = (p.phoneNumbers || []).map(t => t.value).filter(Boolean);
    return {
      google_contact_id: p.resourceName, affiche: n.displayName || org.name || tels[0] || '(sans nom)',
      nom: n.familyName || '', prenom: n.givenName || '', raison_sociale: org.name || '',
      telephone: tels[0] || '', telephone_2: tels[1] || '', email: p.emailAddresses?.[0]?.value || '',
      adresse: a.streetAddress || (a.formattedValue || '').split('\n')[0] || '', code_postal: a.postalCode || '', ville: a.city || '',
      remarques: p.biographies?.[0]?.value || '',
    };
  });
}

// ---------- Drive ----------
export async function chercherDrive(texte) {
  const token = await connecterGoogle(SCOPE_DRIVE);
  const q = ["trashed = false", "mimeType != 'application/vnd.google-apps.folder'"];
  if (texte) q.push(`name contains '${texte.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`);
  const u = 'https://www.googleapis.com/drive/v3/files?' + new URLSearchParams({
    q: q.join(' and '), pageSize: '100', orderBy: 'modifiedTime desc', fields: 'files(id,name,mimeType,size,modifiedTime)' });
  return (await (await appel(token, u)).json()).files || [];
}

// Télécharge un fichier du Drive (les Google Docs/Sheets sont convertis en PDF)
export async function telechargerDrive(f) {
  const token = await connecterGoogle(SCOPE_DRIVE);
  const gdoc = f.mimeType.startsWith('application/vnd.google-apps.');
  const u = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}` + (gdoc ? '/export?mimeType=application%2Fpdf' : '?alt=media');
  const b = await (await appel(token, u)).blob();
  const nom = gdoc && !/\.pdf$/i.test(f.name) ? f.name + '.pdf' : f.name;
  return new File([b], nom, { type: gdoc ? 'application/pdf' : f.mimeType || b.type });
}

// Range l'appli dans un dossier « Nuisible Express 34 (appli) » de Mon Drive
async function dossierAppli(token) {
  const e = moi.entreprise || {};
  const nom = (e.id && e.id !== MAISON && e.demo_de !== MAISON ? e.nom : 'Nuisible Express 34') + ' (appli)';
  const u = 'https://www.googleapis.com/drive/v3/files?' + new URLSearchParams({
    q: `name = '${nom}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`, fields: 'files(id)' });
  const l = (await (await appel(token, u)).json()).files || [];
  if (l[0]) return l[0].id;
  const r = await appel(token, 'https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nom, mimeType: 'application/vnd.google-apps.folder' }) });
  return (await r.json()).id;
}

export async function envoyerDrive(blob, nom) {
  const token = await connecterGoogle(SCOPE_DRIVE);
  const parent = await dossierAppli(token);
  const fd = new FormData();
  fd.append('metadata', new Blob([JSON.stringify({ name: nom, parents: [parent] })], { type: 'application/json' }));
  fd.append('file', blob, nom);
  const r = await appel(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', { method: 'POST', body: fd });
  return r.json();
}
