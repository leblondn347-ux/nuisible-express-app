// Retour de la fenêtre Google : transmet l'autorisation à l'appli puis se ferme
(function () {
  var p = new URLSearchParams(location.hash.slice(1) || location.search.slice(1));
  var r = { state: p.get('state'), access_token: p.get('access_token'), expires_in: p.get('expires_in'), scope: p.get('scope'), error: p.get('error') };
  history.replaceState(null, '', location.pathname); // l'autorisation ne reste pas dans l'historique
  try {
    localStorage.setItem('ne34-google-jeton-retour', JSON.stringify(r));
    if (r.access_token) localStorage.setItem('ne34-google-jeton', JSON.stringify({ token: r.access_token, scope: r.scope || '', expire: Date.now() + (+r.expires_in || 3600) * 1000 }));
  } catch (e) { /* stockage indisponible */ }
  document.getElementById('m').textContent = r.error ? 'Connexion refusée. Tu peux fermer cette fenêtre.' : 'Connecté à Google. Tu peux fermer cette fenêtre.';
  if (window.opener) setTimeout(function () { window.close(); }, 300);
  else setTimeout(function () { location.replace('./#/clients'); }, 800);
})();
