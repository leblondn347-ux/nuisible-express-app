// Postes d'appâtage : plan (plan d'évacuation ou vue aérienne), relevés TC / PC / NC, état, appâts
import { html, useState, useEffect, useRef, Icon, Chargement, Vide, Modal, ouvrir, Texte, Choix, TexteListe, Champ, Pastilles, Bascule, erreur, toast, confirmer, choisirFichier } from '../ui.js';
import { sb, run, moi, ref, liste, produit, modifier, ajouter, ajouterPlusieurs, supprimer, envoyerFichier, urlFichier, cheminEntreprise } from '../db.js';
import { adresseDe } from '../data.js';
import { retoucherFichier, versPourcent, depuisPourcent } from '../studio.js';
import { nomProduit } from './nouvelle.js';
import { ETATS_POSTE, CATEGORIES_POSTE, fmtDate, reduireImage, uuid, cls, today, differe } from '../util.js';

const nonToxique = pr => /placebo|non toxique/i.test(pr?.nom || '');
const appats = () => ref.produits.filter(p => p.actif && ((p.types_tp || []).includes('TP14') || /TP14|rodenticide|raticide/i.test(p.type_biocide || '') || /placebo|non toxique/i.test(p.nom)));

export function OngletPostes({ d, p }) {
  const [site, setSite] = useState(d.site);
  const [plans, setPlans] = useState(null);
  const [postes, setPostes] = useState([]);
  const [rel, setRel] = useState({});
  const [planId, setPlanId] = useState(null);
  const [mode, setMode] = useState(null);
  const [sel, setSel] = useState(null);
  const [img, setImg] = useState(null);
  const [filtre, setFiltre] = useState('tous');
  const [retouche, setRetouche] = useState(false);

  const charger = async () => {
    if (!site) return setPlans([]);
    const [pl, po] = await Promise.all([
      run(sb.from('plans').select('*').eq('site_id', site.id).is('supprime_le', null).order('ordre')),
      run(sb.from('postes').select('*').eq('site_id', site.id).is('supprime_le', null).eq('actif', true).order('numero')),
    ]);
    let rv = await run(sb.from('releves_postes').select('*, releves_produits(*)').eq('passage_id', p.id));
    if (!rv.length && po.length && !p.verrouille) {
      await run(sb.rpc('preparer_releves', { p_passage: p.id }));
      rv = await run(sb.from('releves_postes').select('*, releves_produits(*)').eq('passage_id', p.id));
    }
    setPlans(pl); setPostes(po); setRel(Object.fromEntries(rv.map(r => [r.poste_id, r])));
    setPlanId(x => x || pl[0]?.id || null);
  };
  useEffect(() => { charger().catch(erreur); }, [site?.id]);
  const plan = (plans || []).find(x => x.id === planId);
  useEffect(() => { setImg(null); if (plan?.image_chemin) urlFichier('plans', plan.image_chemin).then(setImg); }, [plan?.image_chemin]);

  const creerSite = async () => {
    try {
      const c = d.client;
      const s = await run(sb.from('sites').insert({ client_id: c.id, nom: 'Adresse principale', adresse: c.adresse || 'Adresse à préciser', code_postal: c.code_postal, ville: c.ville, latitude: c.latitude, longitude: c.longitude, principal: true }).select().single());
      await run(sb.from('dossiers').update({ site_id: s.id }).eq('id', d.dossier.id));
      d.site = s; d.dossier.site_id = s.id; setSite(s);
    } catch (e) { erreur(e); }
  };
  if (!site) return html`<div class="card" style="margin-top:18px"><${Vide}>Les postes sont rattachés à un lieu. Ce dossier n'a pas encore de lieu.<br />
    <button class="btn pri" style="margin-top:12px" onClick=${creerSite}>Utiliser l'adresse du client (${adresseDe(d.client) || 'à préciser'})</button><//></div>`;
  if (!plans) return html`<${Chargement} />`;

  // ----- Relevés -----
  const majReleve = async (po, ch) => {
    const r = rel[po.id];
    try {
      if (r) { Object.assign(r, ch); setRel(x => ({ ...x })); await modifier('releves_postes', r.id, ch); return r; }
      const n = await ajouter('releves_postes', { passage_id: p.id, poste_id: po.id, etat: 'en_place', type_appatage: 'biocide', ...ch });
      n.releves_produits = []; setRel(x => ({ ...x, [po.id]: n })); return n;
    } catch (e) { erreur(e); }
  };
  // Appâts du poste (un poste peut en avoir plusieurs) : i = rang de l'appât
  const majAppat = async (po, i, ch) => {
    const r = rel[po.id] || await majReleve(po, {});
    if (!r) return;
    r.releves_produits ||= [];
    const rp = r.releves_produits[i];
    if (ch.produit_id !== undefined) { const pr = produit(ch.produit_id); ch.numero_amm = pr?.numero_amm || null; ch.unite = pr?.unite || rp?.unite || null; }
    try {
      if (rp) { Object.assign(rp, ch); setRel(x => ({ ...x })); differe('rp-' + rp.id, () => modifier('releves_produits', rp.id, { produit_id: rp.produit_id, numero_amm: rp.numero_amm, numero_lot: rp.numero_lot, quantite: rp.quantite, unite: rp.unite }).catch(erreur)); }
      else { const n = await ajouter('releves_produits', { releve_id: r.id, ...ch }); r.releves_produits.push(n); setRel(x => ({ ...x })); }
    } catch (e) { erreur(e); }
  };
  const ajoutAppat = async po => {
    const r = rel[po.id] || await majReleve(po, {});
    if (!r) return;
    try { const n = await ajouter('releves_produits', { releve_id: r.id }); r.releves_produits = [...(r.releves_produits || []), n]; setRel(x => ({ ...x })); } catch (e) { erreur(e); }
  };
  const retirerAppat = async (po, i) => {
    const r = rel[po.id], rp = r?.releves_produits?.[i];
    if (!rp) return;
    r.releves_produits = r.releves_produits.filter((_, k) => k !== i); setRel(x => ({ ...x }));
    try { await supprimer('releves_produits', { id: rp.id }); } catch (e) { erreur(e); }
  };

  // ----- Pose de plusieurs postes d'un coup -----
  const poserPlusieurs = async () => {
    const r = await ouvrir(FormPlusieurs, { site, passage: p, debut: prochainNumero(), prec: postes.at(-1), liste_appats, liberer });
    if (!r) return;
    setPostes(l => [...l, ...r.postes]); setRel(m => ({ ...m, ...r.rel })); setFiltre('tous');
    toast(`${r.postes.length} postes ajoutés`);
  };

  // ----- Postes et plan -----
  const prochainNumero = () => Math.max(0, ...postes.map(x => x.numero)) + 1;
  // Les postes retirés gardaient leur numéro : on le leur enlève (numéro négatif, nom « Ancien poste N »)
  // pour pouvoir reprendre la numérotation à 1. Leur historique est conservé.
  const liberer = async nums => {
    const tous = await run(sb.from('postes').select('id,numero,nom,actif,supprime_le').eq('site_id', site.id));
    const pris = new Set(tous.map(x => x.numero));
    for (const x of tous.filter(x => nums.includes(x.numero) && (!x.actif || x.supprime_le))) {
      let n = -x.numero; while (pris.has(n)) n -= 1000;
      pris.add(n);
      await run(sb.from('postes').update({ numero: n, nom: x.nom || 'Ancien poste ' + x.numero }).eq('id', x.id));
    }
  };
  const nouveauPoste = async (x, y) => {
    try {
      const prec = postes.at(-1);
      const num = prochainNumero();
      try { await liberer([num]); } catch (e) { }
      const po = await ajouter('postes', { site_id: site.id, plan_id: x != null ? planId : null, numero: num, position_x: x ?? null, position_y: y ?? null,
        categorie: prec?.categorie || 'rongeurs', type_poste: prec?.type_poste || null, produit_habituel_id: prec?.produit_habituel_id || null, date_pose: today() });
      po.nom = 'Poste ' + po.numero;
      setPostes(l => [...l, po]); setSel(po.id);
      const r = await ajouter('releves_postes', { passage_id: p.id, poste_id: po.id, etat: 'en_place', type_appatage: 'biocide' });
      r.releves_produits = [];
      if (po.produit_habituel_id) { const pr = produit(po.produit_habituel_id); r.releves_produits = [await ajouter('releves_produits', { releve_id: r.id, produit_id: pr.id, numero_amm: pr.numero_amm, unite: pr.unite })]; }
      setRel(m => ({ ...m, [po.id]: r }));
      toast(`Poste ${po.numero} ajouté`);
    } catch (e) { erreur(e); }
  };
  const clicPlan = e => {
    if (!mode) return;
    const b = e.currentTarget.getBoundingClientRect();
    const x = +((e.clientX - b.left) / b.width * 100).toFixed(2), y = +((e.clientY - b.top) / b.height * 100).toFixed(2);
    if (mode === 'ajout') nouveauPoste(x, y);
    if (mode === 'deplacer' && sel) {
      setPostes(l => l.map(po => po.id === sel ? { ...po, position_x: x, position_y: y, plan_id: planId } : po));
      modifier('postes', sel, { position_x: x, position_y: y, plan_id: planId }).catch(erreur); setMode(null); toast('Poste déplacé');
    }
  };
  // Studio : recadrer, pivoter, annoter le plan. Les postes déjà placés suivent le recadrage / la rotation.
  const retoucherPlan = async () => {
    try {
      const r = await retoucherFichier({ bucket: 'plans', chemin: plan.image_chemin, retouche: plan.retouche, titre: plan.nom });
      if (!r) return;
      setRetouche(true);
      const W = r.retouche.largeur, H = r.retouche.hauteur, ancien = plan.retouche || { rot: 0, crop: null };
      const chemin = cheminEntreprise('sites', site.id, plan.id + '-' + Date.now() + '.jpg');
      await envoyerFichier('plans', chemin, r.blob, 'image/jpeg');
      await modifier('plans', plan.id, { image_chemin: chemin, retouche: r.retouche });
      let hors = 0;
      const maj = [];
      for (const po of postes.filter(x => x.plan_id === plan.id && x.position_x != null)) {
        const [x, y] = depuisPourcent(ancien, W, H, +po.position_x, +po.position_y);
        let [nx, ny] = versPourcent(r.retouche, W, H, x, y);
        nx = +nx.toFixed(2); ny = +ny.toFixed(2);
        const dehors = nx < 0 || nx > 100 || ny < 0 || ny > 100;
        if (dehors) hors++;
        const ch = dehors ? { position_x: null, position_y: null } : { position_x: nx, position_y: ny };
        if (ch.position_x !== +po.position_x || ch.position_y !== +po.position_y) { maj.push([po.id, ch]); await modifier('postes', po.id, ch); }
      }
      setPostes(l => l.map(po => { const m = maj.find(([id]) => id === po.id); return m ? { ...po, ...m[1] } : po; }));
      setPlans(l => l.map(x => x.id === plan.id ? { ...x, image_chemin: chemin, retouche: r.retouche } : x));
      toast(hors ? `Plan enregistré. ${hors} poste(s) hors du cadre : à replacer.` : 'Plan enregistré');
    } catch (e) { erreur(e); }
    setRetouche(false);
  };
  const ajoutPlan = async () => { const r = await ouvrir(FormPlan, { site, ordre: plans.length }); if (r) { setPlans(l => [...l, r]); setPlanId(r.id); } };
  const modifPoste = async po => { const r = await ouvrir(FormPoste, { po }); if (r === 'retire') { setPostes(l => l.filter(x => x.id !== po.id)); } else if (r) setPostes(l => l.map(x => x.id === r.id ? r : x)); };
  const histo = po => ouvrir(Historique, { po });

  const rs = postes.map(po => rel[po.id]).filter(Boolean);
  const nb = v => rs.filter(r => r.consommation === v).length;
  const nbE = v => rs.filter(r => r.etat === v).length;
  const visibles = postes.filter(po => filtre === 'tous' || (filtre === 'plan' && po.plan_id === planId) || (filtre === 'arelever' && !rel[po.id]?.consommation && !['casse', 'absent'].includes(rel[po.id]?.etat)));
  const liste_appats = appats().length ? appats() : ref.produits.filter(x => x.actif);
  const clsMk = po => cls('mk', po.categorie === 'insectes' && 'ins', po.categorie === 'controle' && 'ctl', ['casse', 'absent'].includes(rel[po.id]?.etat) && 'bad', sel === po.id && 'sel');

  return html`<div class="stack" style="margin-top:18px">
    <div class="card" style="padding:14px 18px"><div class="row between">
      <div class="row small"><b>${postes.length} poste(s)</b>
        <span class="pill bad">TC ${nb('TC')}</span><span class="pill warn">PC ${nb('PC')}</span><span class="pill ok">NC ${nb('NC')}</span>
        ${nbE('casse') > 0 && html`<span class="pill bad">${nbE('casse')} cassé(s)</span>`}${nbE('absent') > 0 && html`<span class="pill bad">${nbE('absent')} absent(s)</span>`}
        ${postes.length - rs.filter(r => r.consommation || ['casse', 'absent'].includes(r.etat)).length > 0 && html`<span class="pill">${postes.length - rs.filter(r => r.consommation || ['casse', 'absent'].includes(r.etat)).length} à relever</span>`}</div>
      <span class="small muted">${site.nom || ''} · ${adresseDe(site)}</span></div></div>
    <div class="postes">
      <div class="card stack">
        <div class="ch" style="margin:0"><h3>Plan</h3><div class="row">
          ${plans.length > 1 && html`<${Pastilles} multi=${false} valeurs=${planId} onChange=${v => v && setPlanId(v)} options=${plans.map(x => [x.id, x.nom])} />`}
          <button class="link" onClick=${ajoutPlan}>+ Plan</button></div></div>
        ${plan ? html`<div class=${cls('planbox', mode && 'adding')}>
            <div class="pl" onClick=${clicPlan}>
              ${img ? html`<img src=${img} alt=${plan.nom} draggable="false" />` : html`<div class="noimg">${plan.image_chemin ? 'Chargement du plan…' : 'Pas d’image pour ce plan'}</div>`}
              ${postes.filter(po => po.plan_id === plan.id && po.position_x != null).map(po => html`<button class=${clsMk(po)} style=${`left:${po.position_x}%;top:${po.position_y}%`}
                onClick=${e => { if (!mode) { e.stopPropagation(); setSel(po.id); document.getElementById('poste-' + po.id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }} aria-label=${'Poste ' + po.numero}>${po.numero}</button>`)}
            </div></div>
          <div class="row">
            <button class=${cls('btn sm', mode === 'ajout' ? 'pri' : 'ghost')} onClick=${() => setMode(mode === 'ajout' ? null : 'ajout')}><${Icon} n="plus" />${mode === 'ajout' ? 'Touche le plan pour placer (terminer)' : 'Placer des postes'}</button>
            ${plan.image_chemin && html`<button class="btn sm ghost" disabled=${retouche} onClick=${retoucherPlan}><${Icon} n="pen" />${retouche ? 'Enregistrement…' : 'Retoucher le plan'}</button>`}
            ${sel && html`<button class=${cls('btn sm', mode === 'deplacer' ? 'pri' : 'ghost')} onClick=${() => setMode(mode === 'deplacer' ? null : 'deplacer')}>${mode === 'deplacer' ? 'Touche le nouvel endroit' : `Déplacer le poste ${postes.find(x => x.id === sel)?.numero}`}</button>`}
          </div>`
        : html`<${Vide}>Ajoute un plan : photo du plan d'évacuation, ou capture de la vue satellite pour un jardin.<br /><button class="btn pri sm" style="margin-top:10px" onClick=${ajoutPlan}><${Icon} n="plus" />Ajouter un plan</button><//>`}
      </div>
      <div class="card">
        <div class="ch"><h3>Relevés</h3><div class="row">
          <${Pastilles} multi=${false} valeurs=${filtre} onChange=${v => setFiltre(v || 'tous')} options=${[['tous', 'Tous'], ['arelever', 'À relever'], ...(plan ? [['plan', 'Ce plan']] : [])]} />
          <button class="btn sm" onClick=${() => nouveauPoste()}><${Icon} n="plus" />Poste</button>
          <button class="btn sm pri" onClick=${poserPlusieurs}><${Icon} n="plus" />Plusieurs</button></div></div>
        ${visibles.length === 0 ? html`<${Vide}>${postes.length ? 'Tous les postes sont relevés. 👍' : html`Aucun poste. Place-les sur le plan ou ajoute-les ici.<br /><button class="btn pri" style="margin-top:12px" onClick=${poserPlusieurs}><${Icon} n="plus" />Poser plusieurs postes d'un coup</button>`}<//>` : visibles.map(po => {
          const r = rel[po.id] || {}, rps = r.releves_produits?.length ? r.releves_produits : [{}];
          return html`<div class=${cls('prow', sel === po.id && 'sel')} id=${'poste-' + po.id}>
            <button class="n" onClick=${() => setSel(po.id)} style=${po.categorie !== 'rongeurs' ? `background:${po.categorie === 'insectes' ? '#3F9B5A' : '#3B7DD8'};color:#fff` : ''}>${po.numero}</button>
            <div style="min-width:0"><div class="l">${po.emplacement || po.nom || 'Poste ' + po.numero}</div><div class="s">${[CATEGORIES_POSTE[po.categorie], po.type_poste].filter(Boolean).join(' · ')}</div></div>
            <div class="cs">${['TC', 'PC', 'NC'].map(v => html`<button data-v=${v} aria-pressed=${r.consommation === v} onClick=${() => majReleve(po, { consommation: r.consommation === v ? null : v })} title=${{ TC: 'Totalement consommé', PC: 'Partiellement consommé', NC: 'Non consommé' }[v]}>${v}</button>`)}</div>
            <div class="x"><div class="etat">${ETATS_POSTE.map(([k, l]) => html`<button class=${['casse', 'absent'].includes(k) ? 'b' : ''} aria-pressed=${(r.etat || 'en_place') === k} onClick=${() => majReleve(po, { etat: k })}>${l}</button>`)}</div></div>
            ${rps.map((rp, i) => html`<div class="x">
              <select value=${rp.produit_id || ''} onChange=${e => majAppat(po, i, { produit_id: e.target.value || null })} aria-label="Appât" style="flex:1 1 160px">
                <option value="">Appât…</option>${liste_appats.map(x => html`<option value=${x.id} selected=${rp.produit_id === x.id}>${nomProduit(x)}</option>`)}</select>
              <input value=${rp.numero_amm || ''} placeholder="N° AMM" onInput=${e => majAppat(po, i, { numero_amm: e.target.value || null })} style="width:130px" aria-label="N° AMM" />
              <input type="number" step="any" inputmode="decimal" value=${rp.quantite ?? ''} placeholder=${rp.unite ? 'Qté (' + rp.unite + ')' : 'Qté'} onInput=${e => majAppat(po, i, { quantite: e.target.value === '' ? null : +e.target.value })} style="width:80px" aria-label="Quantité" />
              ${i > 0 ? html`<button class="btn sm ghost" onClick=${() => retirerAppat(po, i)} aria-label="Retirer cet appât"><${Icon} n="x" /></button>`
                : html`<select value=${r.type_appatage || 'biocide'} onChange=${e => majReleve(po, { type_appatage: e.target.value })} aria-label="Type d'appâtage"><option value="biocide">Biocide</option><option value="non_toxique">Non toxique</option></select>`}
              ${i === rps.length - 1 && rp.produit_id && html`<button class="link small" onClick=${() => ajoutAppat(po)}>+ Autre appât</button>`}
            </div>`)}
            <div class="x"><input value=${r.commentaire || ''} placeholder="Commentaire (traces, accès…)" onInput=${e => { r.commentaire = e.target.value; setRel(x => ({ ...x })); differe('rc-' + po.id, () => majReleve(po, { commentaire: r.commentaire || null })); }} style="flex:1" />
              <button class="btn sm ghost" onClick=${() => histo(po)}>Historique</button><button class="btn sm ghost" onClick=${() => modifPoste(po)}><${Icon} n="pen" /></button></div>
          </div>`;
        })}
      </div>
    </div></div>`;
}

// Pose de plusieurs postes : nombre, numéros à la suite, un ou plusieurs appâts (tous les postes ou par plages)
function FormPlusieurs({ fermer, site, passage, debut, prec, liste_appats, liberer }) {
  const [nb, setNb] = useState(10);
  const [categorie, setCategorie] = useState(prec?.categorie || 'rongeurs');
  const [typePoste, setTypePoste] = useState(prec?.type_poste || '');
  const [lignes, setLignes] = useState([{ produit_id: prec?.produit_habituel_id || '', quantite: '', tous: true, sel: [] }]);
  const [att, setAtt] = useState(false);
  const n = Math.max(0, Math.min(300, Math.floor(+nb) || 0)), fin = debut + n - 1;
  const nums = Array.from({ length: n }, (_, k) => debut + k);
  // Chaque appât a ses postes cochés un par un (ou « tous »)
  const coche = (l, num) => l.tous || l.sel.includes(num);
  const majL = (i, ch) => setLignes(ls => ls.map((l, k) => k === i ? { ...l, ...ch } : l));
  const basculer = (i, num) => setLignes(ls => ls.map((l, k) => {
    if (k !== i) return l;
    const sel = l.tous ? nums : l.sel;
    return { ...l, tous: false, sel: sel.includes(num) ? sel.filter(x => x !== num) : [...sel, num] };
  }));
  const reste = (ls, i) => nums.filter(num => !ls.some((l, k) => k !== i && coche(l, num)));
  const pourPoste = num => lignes.filter(l => l.produit_id && coche(l, num));
  const sans = nums.filter(num => !pourPoste(num).length).length;

  const go = async () => {
    if (!n) return toast('Indique le nombre de postes', true);
    setAtt(true);
    try {
      await liberer(nums);
      const pos = nums.map(num => ({ site_id: site.id, plan_id: null, numero: num, categorie, type_poste: typePoste || null, produit_habituel_id: pourPoste(num)[0]?.produit_id || null, date_pose: passage.debut_prevu?.slice(0, 10) || today() }));
      await ajouterPlusieurs('postes', pos);
      const rvs = pos.map(po => { const ls = pourPoste(po.numero); return { passage_id: passage.id, poste_id: po.id, etat: 'en_place', type_appatage: ls.length && ls.every(l => nonToxique(produit(l.produit_id))) ? 'non_toxique' : 'biocide' }; });
      await ajouterPlusieurs('releves_postes', rvs);
      const rps = [];
      rvs.forEach((rv, k) => { rv.releves_produits = pourPoste(pos[k].numero).map(l => { const pr = produit(l.produit_id); const x = { releve_id: rv.id, produit_id: pr.id, numero_amm: pr.numero_amm || null, unite: pr.unite || null, quantite: l.quantite === '' ? null : +l.quantite }; rps.push(x); return x; }); });
      await ajouterPlusieurs('releves_produits', rps);
      pos.forEach(po => { po.nom = 'Poste ' + po.numero; po.actif = true; });
      fermer({ postes: pos, rel: Object.fromEntries(rvs.map(rv => [rv.poste_id, rv])) });
    } catch (e) { erreur(e); setAtt(false); }
  };
  return html`<${Modal} titre="Poser plusieurs postes" onClose=${() => fermer(null)} pied=${html`<button class="btn ghost" onClick=${() => fermer(null)}>Annuler</button>
      <button class="btn pri" disabled=${att || !n} onClick=${go}>${att ? 'Création…' : `Créer ${n} poste${n > 1 ? 's' : ''}`}</button>`}>
    <div class="form">
      <${Texte} label="Nombre de postes" type="number" min="1" max="300" inputmode="numeric" value=${nb} onInput=${setNb} hint=${n ? `Numérotés de ${debut} à ${fin}` : ''} />
      <${Choix} label="Catégorie" vide=${false} value=${categorie} onChange=${setCategorie} options=${Object.entries(CATEGORIES_POSTE)} />
      <${TexteListe} label="Type de poste (facultatif)" full value=${typePoste} onInput=${setTypePoste} options=${liste('type_poste')} placeholder="ex. boîte sécurisée" />
    </div>
    <div>
      <label class="fl">Appâts</label>
      <div class="stack" style="gap:10px">
        ${lignes.map((l, i) => { const pr = produit(l.produit_id); return html`<div class="lot">
          <div class="row" style="gap:6px;flex-wrap:nowrap">
            <select class="inp" style="flex:1;min-width:0" value=${l.produit_id} onChange=${e => majL(i, { produit_id: e.target.value })} aria-label="Appât">
              <option value="">Choisir l'appât…</option>${liste_appats.map(x => html`<option value=${x.id} selected=${l.produit_id === x.id}>${nomProduit(x)}</option>`)}</select>
            ${lignes.length > 1 && html`<button class="iconbtn" onClick=${() => setLignes(ls => ls.filter((_, k) => k !== i))} aria-label="Retirer"><${Icon} n="x" /></button>`}
          </div>
          ${pr && html`<div class="small muted" style="margin:4px 2px 0">${pr.numero_amm ? (/^AMM/i.test(pr.numero_amm) ? '' : 'N° AMM ') + pr.numero_amm : 'Pas de n° AMM sur la fiche produit'}</div>`}
          <div class="row small" style="gap:6px;margin-top:8px;align-items:center">
            <input class="inp" style="width:84px" type="number" step="any" inputmode="decimal" placeholder="Qté" value=${l.quantite} onInput=${e => majL(i, { quantite: e.target.value })} aria-label="Quantité par poste" />
            <span>${pr?.unite || ''} par poste</span>
          </div>
          <div class="row small" style="gap:6px;margin-top:10px;align-items:center;flex-wrap:wrap">
            <b>Postes : ${nums.filter(num => coche(l, num)).length} coché(s)</b>
            <span class="chips" style="margin-left:auto">
              <button type="button" aria-pressed=${l.tous} onClick=${() => majL(i, { tous: true, sel: [] })}>Tous</button>
              <button type="button" onClick=${() => majL(i, { tous: false, sel: [] })}>Aucun</button>
              ${lignes.length > 1 && html`<button type="button" onClick=${() => setLignes(ls => ls.map((x, k) => k === i ? { ...x, tous: false, sel: reste(ls, i) } : x))}>Le reste</button>`}
            </span>
          </div>
          <div class="numgrid">${nums.map(num => html`<button type="button" aria-pressed=${coche(l, num)} onClick=${() => basculer(i, num)} aria-label=${'Poste ' + num}>${num}</button>`)}</div>
          </div>`; })}
        <button class="btn sm ghost" style="align-self:flex-start" onClick=${() => setLignes(ls => [...ls, { produit_id: '', quantite: '', tous: false, sel: reste(ls, -1) }])}><${Icon} n="plus" />Autre appât</button>
      </div>
      <div class="infobox small" style="margin-top:10px">Touche les numéros des postes qui reçoivent cet appât. Un poste coché pour deux appâts reçoit les deux.${sans ? html`<br /><b>${sans} poste(s) sans appât</b> : tu pourras le choisir ensuite.` : ''}</div>
    </div>
    <p class="small muted" style="margin:0">Ensuite, tu peux retoucher chaque poste ou le placer sur le plan (touche le numéro puis « Déplacer »).</p>
  <//>`;
}

function FormPlan({ fermer, site, ordre, plan }) {
  const [f, setF] = useState(plan ? { ...plan } : { nom: ordre ? 'Niveau ' + (ordre + 1) : 'Plan principal', type: 'plan_evacuation' });
  const [fichier, setFichier] = useState(null);
  const [att, setAtt] = useState(false);
  const sat = site.latitude ? `https://www.google.com/maps/@${site.latitude},${site.longitude},80m/data=!3m1!1e3` : `https://www.google.com/maps/search/${encodeURIComponent(adresseDe(site))}`;
  const go = async () => {
    setAtt(true);
    try {
      const id = plan?.id || uuid();
      let image_chemin = plan?.image_chemin || null;
      if (fichier) { const b = await reduireImage(fichier, 2200, 0.85); image_chemin = cheminEntreprise('sites', site.id, id + '-' + Date.now() + '.jpg'); await envoyerFichier('plans', image_chemin, b, 'image/jpeg'); }
      const row = { id, site_id: site.id, nom: f.nom || 'Plan', type: f.type, image_chemin, ordre: plan?.ordre ?? ordre, centre_latitude: site.latitude || null, centre_longitude: site.longitude || null };
      const r = plan ? (await modifier('plans', id, row), row) : await ajouter('plans', row);
      fermer(r);
    } catch (e) { erreur(e); setAtt(false); }
  };
  return html`<${Modal} titre="Plan du site" onClose=${() => fermer(null)} pied=${html`<button class="btn ghost" onClick=${() => fermer(null)}>Annuler</button><button class="btn pri" disabled=${att} onClick=${go}>Enregistrer</button>`}>
    <div class="form">
      <${Texte} label="Nom" value=${f.nom} onInput=${v => setF({ ...f, nom: v })} placeholder="Rez-de-chaussée, Sous-sol, Jardin…" />
      <${Choix} label="Type" vide=${false} value=${f.type} onChange=${v => setF({ ...f, type: v })} options=${[['plan_evacuation', "Plan d'évacuation / bâtiment"], ['vue_aerienne', 'Vue satellite (jardin, extérieur)'], ['autre', 'Autre']]} />
    </div>
    ${f.type === 'vue_aerienne' && html`<div class="infobox small">1. Ouvre la <a href=${sat} target="_blank">vue satellite de l'adresse</a>. 2. Fais une capture d'écran. 3. Choisis-la ci-dessous.</div>`}
    <button class="drop" type="button" onClick=${async () => { const [x] = await choisirFichier({ accept: 'image/*' }); if (x) setFichier(x); }}>
      <${Icon} n=${f.type === 'vue_aerienne' ? 'up' : 'cam'} /><b>${fichier ? fichier.name : 'Choisir la photo ou la capture du plan'}</b><span class="small muted">Photo du plan affiché dans le bâtiment, plan papier, capture Maps…</span></button>
  <//>`;
}

function FormPoste({ fermer, po }) {
  const [f, setF] = useState({ ...po });
  const set = k => v => setF(x => ({ ...x, [k]: v }));
  const go = async () => {
    try {
      const ch = { numero: +f.numero || po.numero, nom: f.nom || null, emplacement: f.emplacement || null, categorie: f.categorie, type_poste: f.type_poste || null, fixation: f.fixation || null,
        produit_habituel_id: f.produit_habituel_id || null, date_pose: f.date_pose || null, qr_code: f.qr_code || null };
      await run(sb.from('postes').update(ch).eq('id', po.id)); fermer({ ...po, ...ch });
    } catch (e) { erreur(e); }
  };
  const retirer = async () => {
    if (!(await confirmer(`Retirer le poste ${po.numero} du site ? Son historique est conservé.`, { oui: 'Retirer', danger: true }))) return;
    try { await modifier('postes', po.id, { actif: false, date_retrait: today() }); fermer('retire'); } catch (e) { erreur(e); }
  };
  return html`<${Modal} titre=${'Poste ' + po.numero} onClose=${() => fermer(null)} pied=${html`<button class="btn danger" onClick=${retirer} style="margin-right:auto">Retirer</button><button class="btn ghost" onClick=${() => fermer(null)}>Annuler</button><button class="btn pri" onClick=${go}>Enregistrer</button>`}>
    <div class="form">
      <${Texte} label="Numéro" type="number" value=${f.numero} onInput=${set('numero')} />
      <${Choix} label="Catégorie" vide=${false} value=${f.categorie} onChange=${set('categorie')} options=${Object.entries(CATEGORIES_POSTE)} />
      <${Texte} label="Emplacement" full value=${f.emplacement} onInput=${set('emplacement')} placeholder="ex. local poubelles, derrière la porte" />
      <${TexteListe} label="Type de poste" value=${f.type_poste} onInput=${set('type_poste')} options=${liste('type_poste')} />
      <${TexteListe} label="Fixation" value=${f.fixation} onInput=${set('fixation')} options=${liste('fixation')} />
      <${Choix} label="Appât habituel" value=${f.produit_habituel_id} onChange=${set('produit_habituel_id')} options=${ref.produits.filter(x => x.actif).map(x => [x.id, nomProduit(x)])} />
      <${Texte} label="Date de pose" type="date" value=${f.date_pose} onInput=${set('date_pose')} />
      <${Texte} label="Code QR collé sur le poste" full value=${f.qr_code} onInput=${set('qr_code')} hint="Facultatif" />
    </div><//>`;
}

function Historique({ fermer, po }) {
  const [h, setH] = useState(null);
  useEffect(() => { sb.from('v_historique_postes').select('*').eq('poste_id', po.id).order('date_passage', { ascending: false }).limit(30).then(r => setH(r.data || [])); }, []);
  const E = Object.fromEntries(ETATS_POSTE);
  return html`<${Modal} titre=${`Historique du poste ${po.numero}`} onClose=${() => fermer()}>
    <p class="small muted" style="margin:0">${po.emplacement || ''}</p>
    ${!h ? html`<${Chargement} />` : h.length === 0 ? html`<${Vide}>Aucun relevé.<//>` : html`<table class="tbl"><thead><tr><th>Date</th><th>Conso.</th><th>État</th><th>Appât</th></tr></thead><tbody>
      ${h.map(x => html`<tr><td>${fmtDate(x.date_passage)}</td><td>${x.consommation ? html`<span class=${'pill ' + { TC: 'bad', PC: 'warn', NC: 'ok' }[x.consommation]}>${x.consommation}</span>` : '—'}</td><td>${E[x.etat] || ''}</td><td class="small">${x.appats || ''}</td></tr>`)}</tbody></table>`}<//>`;
}
