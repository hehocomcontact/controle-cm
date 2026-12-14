import { CATEGORIES, CRITERIA, STATUS_LABELS } from './criteria.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (d) => (d ? new Date(d).toLocaleString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

export const POST_STATUS = { a_controler: 'À contrôler', a_corriger: 'À corriger', pret_client: 'Prêt pour client', valide: 'Validé client' };

export const PROFILE_FIELDS = [
  ['identite', 'Identité', 'Secteur, ville, positionnement, gamme de prix', 'Bistrot bistronomique, Lyon 2e, ticket moyen 35 €'],
  ['charte', 'Charte graphique', 'Couleurs (hex), polices, logo et placement, filtres, interdits', '#1E3A2F et #F2E8D5, serif élégante, logo bas droite, pas de filtre saturé'],
  ['ton', 'Ton éditorial', 'Tutoiement/vouvoiement, registre, emojis, longueur, hashtags de marque', 'Vouvoiement, chaleureux, 2 emojis max, #MaisonLumiere'],
  ['cibles', 'Cibles', 'Personas, âge, attentes', 'Couples 30-50 ans, déjeuners d\'affaires'],
  ['objectifs', 'Objectifs du moment', 'Objectifs de com du trimestre, KPI', 'Remplir les soirs de semaine, faire connaître la carte d\'hiver'],
  ['regles_visuelles', 'Règles visuelles métier', 'Ce qui doit être impeccable sur une photo', 'Tables dressées, coussins alignés, nappes sans plis, pas de client reconnaissable'],
  ['mentions', 'Mentions obligatoires', 'Légal, allergènes, alcool, promo', '« L\'abus d\'alcool est dangereux… » sur tout post vin'],
  ['interdits', 'Interdits', 'Sujets, mots ou visuels à ne jamais utiliser', 'Ne jamais montrer la terrasse vide'],
  ['references', 'Références', 'Posts modèles validés (liens), contre-exemples', ''],
  ['retours_client', 'Historique des retours client', 'Remarques récurrentes du client', '« Trop sombre », « pas de photos en contre-jour »'],
];

export function layout(title, user, body, flash) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Control</title><link rel="stylesheet" href="/style.css"></head><body>
${user ? `<header><a class="brand" href="/">Control<span>CM</span></a><nav>
<a href="/">Posts</a><a href="/clients">Fiches clients</a>${user.role === 'admin' ? '<a href="/admin/users">Équipe</a>' : ''}
<a href="/account">${esc(user.name)}</a><form method="post" action="/logout"><button class="link">Déconnexion</button></form></nav></header>` : ''}
<main>${flash ? `<div class="flash">${esc(flash)}</div>` : ''}${body}</main></body></html>`;
}

export function loginPage(error) {
  return layout('Connexion', null, `<form class="card login" method="post" action="/login">
<h1>Control<span>CM</span></h1><p class="muted">Contrôle qualité des posts avant envoi au client</p>
${error ? `<p class="error">${esc(error)}</p>` : ''}
<label>Email<input type="email" name="email" required autofocus></label>
<label>Mot de passe<input type="password" name="password" required></label>
<button>Se connecter</button></form>`);
}

export function setupPage(error) {
  return layout('Installation', null, `<form class="card login" method="post" action="/setup">
<h1>Control<span>CM</span></h1><p class="muted">Création du premier compte administrateur. Le code d'installation est affiché dans les logs du serveur (Dokploy → Logs).</p>
${error ? `<p class="error">${esc(error)}</p>` : ''}
<label>Code d'installation<input name="code" required autofocus autocomplete="off"></label>
<label>Nom<input name="name" required></label>
<label>Email<input type="email" name="email" required></label>
<label>Mot de passe (10 caractères min.)<input type="password" name="password" minlength="10" required></label>
<button>Créer le compte admin</button></form>`);
}

export const pill = (a) => (a ? `<span class="pill ${a.color}">${a.score}/100${a.blocking ? ` · ${a.blocking} bloquant${a.blocking > 1 ? 's' : ''}` : ''}</span>` : '<span class="pill none">Non analysé</span>');

export function dashboard({ user, posts, brands, brandFilter, demo, aiDemo, flash }) {
  const rows = posts.map((p) => {
    const media = JSON.parse(p.media || '[]');
    return `<tr><td>${fmtDate(p.publication_date)}</td><td>${esc(p.brand_label)}</td>
<td>${JSON.parse(p.networks || '[]').map((n) => `<span class="tag">${esc(n)}</span>`).join(' ')}</td>
<td>${media[0] ? `<img class="thumb" src="${esc(media[0])}" alt="" loading="lazy">` : '<span class="muted">—</span>'}</td>
<td class="excerpt">${esc((p.text || '').slice(0, 110))}${(p.text || '').length > 110 ? '…' : ''}</td>
<td>${pill(p.score != null ? p : null)}</td><td><span class="status ${p.status}">${POST_STATUS[p.status]}</span></td>
<td><a class="btn small" href="/posts/${encodeURIComponent(p.id)}">Ouvrir</a></td></tr>`;
  }).join('');
  return layout('Posts', user, `
${demo || aiDemo ? `<div class="banner">Mode démo : ${demo ? 'pas de clé Metricool (posts fictifs)' : ''}${demo && aiDemo ? ' · ' : ''}${aiDemo ? "pas de clé Anthropic (analyses fictives)" : ''}.</div>` : ''}
<div class="toolbar"><h1>Posts planifiés (14 prochains jours)</h1>
<form method="get" action="/"><select name="brand" onchange="this.form.submit()"><option value="">Tous mes clients</option>
${brands.map((b) => `<option value="${esc(b.blog_id)}" ${b.blog_id === brandFilter ? 'selected' : ''}>${esc(b.label)}</option>`).join('')}</select></form>
<form method="post" action="/sync"><input type="hidden" name="brand" value="${esc(brandFilter || '')}"><button class="secondary">Synchroniser Metricool</button></form>
<form method="post" action="/analyze-pending"><input type="hidden" name="brand" value="${esc(brandFilter || '')}"><button>Analyser les posts non analysés</button></form></div>
<table class="posts"><thead><tr><th>Publication</th><th>Client</th><th>Réseaux</th><th>Visuel</th><th>Texte</th><th>Contrôle</th><th>Statut</th><th></th></tr></thead>
<tbody>${rows || '<tr><td colspan="8" class="muted">Aucun post. Cliquez sur « Synchroniser Metricool ».</td></tr>'}</tbody></table>`, flash);
}

export function postPage({ user, post, brand, analysis, contestations, log, flash }) {
  const media = JSON.parse(post.media || '[]');
  const res = analysis ? JSON.parse(analysis.result) : null;
  const byId = res ? Object.fromEntries(res.criteres.map((c) => [c.id, c])) : {};
  const contestBy = {};
  for (const c of contestations) (contestBy[c.criterion] ||= []).push(c);
  const groups = Object.entries(CATEGORIES).map(([cat, { label }]) => `<h3>${esc(label)}</h3><ul class="checklist">${CRITERIA.filter((c) => c.cat === cat).map((c) => {
    const r = byId[c.id];
    return `<li class="${r ? r.status : 'none'}"><div class="crit"><b>${c.id}</b> ${esc(c.label)}${c.blocking ? ' <span class="tag warn">bloquant</span>' : ''}</div>
${r ? `<div class="verdict"><span class="st ${r.status}">${STATUS_LABELS[r.status]}</span> ${esc(r.explication)}${r.correction ? `<div class="fix">→ ${esc(r.correction)}</div>` : ''}</div>
${(contestBy[c.id] || []).map((x) => `<div class="contest">Contesté par ${esc(x.user_name)} : ${esc(x.comment)}</div>`).join('')}
${r.status !== 'ok' && r.status !== 'na' ? `<details><summary>Contester ce verdict</summary><form method="post" action="/posts/${encodeURIComponent(post.id)}/contest">
<input type="hidden" name="analysis_id" value="${analysis.id}"><input type="hidden" name="criterion" value="${c.id}">
<input name="comment" required placeholder="Pourquoi l'IA se trompe ?"><button class="small">Envoyer</button></form></details>` : ''}` : ''}</li>`;
  }).join('')}</ul>`).join('');

  return layout('Post', user, `<p><a href="/">← Retour aux posts</a></p>
<div class="post-head"><div><h1>${esc(brand.label)}</h1><p class="muted">${fmtDate(post.publication_date)} · ${JSON.parse(post.networks || '[]').join(', ')} · statut <b>${POST_STATUS[post.status]}</b></p></div>
<div>${pill(analysis)}</div></div>
<div class="grid2"><section class="card"><div class="media">${media.map((m) => `<a href="${esc(m)}" target="_blank" rel="noopener"><img src="${esc(m)}" alt=""></a>`).join('') || '<p class="muted">Aucun visuel</p>'}</div>
<pre class="text">${esc(post.text)}</pre>
<p class="muted small">Corrigez le post directement dans Metricool, puis resynchronisez et relancez l'analyse. <a href="/clients/${encodeURIComponent(brand.blog_id)}">Fiche client</a></p></section>
<section class="card"><form method="post" action="/posts/${encodeURIComponent(post.id)}/analyze"><button>${analysis ? "Relancer l'analyse IA" : "Lancer l'analyse IA"}</button></form>
${res ? `<div class="summary"><p><b>Verdict :</b> ${esc(res.resume)}</p><p><b>Objectif compris :</b> ${esc(res.objectif_detecte)}</p>
${res.priorite ? `<p><b>Priorité :</b> ${esc(res.priorite)}</p>` : ''}${res.points_forts?.length ? `<p><b>Points forts :</b> ${res.points_forts.map(esc).join(' · ')}</p>` : ''}
${res.skipped?.length ? `<p class="muted small">Non analysé : ${res.skipped.map(esc).join(' ; ')}</p>` : ''}
<p class="muted small">Analyse du ${fmtDate(analysis.created_at)} · modèle ${esc(analysis.model)}</p></div>${groups}` : '<p class="muted">Pas encore analysé.</p>'}
<h3>Statut</h3><form method="post" action="/posts/${encodeURIComponent(post.id)}/status" class="status-form">
<select name="status">${Object.entries(POST_STATUS).map(([k, v]) => `<option value="${k}" ${k === post.status ? 'selected' : ''}>${v}</option>`).join('')}</select>
<input name="comment" placeholder="Commentaire (obligatoire pour une dérogation)"><button class="secondary">Mettre à jour</button></form>
${log.length ? `<ul class="log">${log.map((l) => `<li>${fmtDate(l.created_at)} · ${esc(l.user_name)} → ${POST_STATUS[l.status]}${l.comment ? ` : ${esc(l.comment)}` : ''}</li>`).join('')}</ul>` : ''}
</section></div>`, flash);
}

export function clientsPage({ user, brands }) {
  return layout('Fiches clients', user, `<h1>Fiches écosystème client</h1><p class="muted">L'IA juge « adapté au client » à partir de ces fiches : plus elles sont précises, plus le contrôle est fiable.</p>
<table><thead><tr><th>Client</th><th>Complétude</th><th>Mise à jour</th><th></th></tr></thead><tbody>
${brands.map((b) => `<tr><td>${esc(b.label)}</td><td><div class="bar"><span style="width:${b.completion}%"></span></div> ${b.completion} %</td><td>${b.updated_at ? fmtDate(b.updated_at) : '—'}</td>
<td><a class="btn small" href="/clients/${encodeURIComponent(b.blog_id)}">Éditer</a></td></tr>`).join('')}</tbody></table>`);
}

export function clientPage({ user, brand, profile, flash }) {
  return layout(brand.label, user, `<p><a href="/clients">← Fiches clients</a></p><h1>${esc(brand.label)}</h1>
<form method="post" class="card profile">${PROFILE_FIELDS.map(([k, label, help, ph]) => `<label>${esc(label)}<span class="muted small">${esc(help)}</span>
<textarea name="${k}" rows="3" placeholder="${esc(ph)}">${esc(profile[k] || '')}</textarea></label>`).join('')}
<button>Enregistrer la fiche</button></form>`, flash);
}

const ROLE_LABELS = { cm: 'CM', responsable: 'Responsable', admin: 'Admin' };
const roleSelect = (cur) => Object.entries(ROLE_LABELS).map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`).join('');
const brandChecks = (brands, checked = []) => brands.map((b) => `<label class="chk"><input type="checkbox" name="brands" value="${esc(b.blog_id)}" ${checked.includes(b.blog_id) ? 'checked' : ''}> ${esc(b.label)}</label>`).join('') || '<span class="muted small">Aucun client synchronisé pour l’instant.</span>';
const fmtDay = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

export function usersPage({ user, users, invitations = [], link, brands, flash }) {
  const linkBox = link ? `<div class="card linkbox"><strong>${link.kind === 'reset' ? 'Lien de réinitialisation' : 'Lien d’invitation'} pour ${esc(link.email)}</strong>
<p class="muted small">À envoyer à la personne (email, Slack…). Valable ${7} jours, utilisable une seule fois. Il ne sera plus affiché ensuite.</p>
<div class="inline-form"><input id="invlink" value="${esc(link.url)}" readonly onclick="this.select()"><button type="button" onclick="navigator.clipboard.writeText(document.getElementById('invlink').value);this.textContent='Copié ✓'">Copier</button></div></div>` : '';
  return layout('Équipe', user, `<h1>Équipe</h1>${linkBox}
<table><thead><tr><th>Nom</th><th>Email</th><th>Rôle</th><th>Clients affectés</th><th>Accès</th></tr></thead><tbody>
${users.map((u) => `<tr class="${u.active ? '' : 'inactive'}"><td>${esc(u.name)}${u.active ? '' : ' <span class="muted small">(désactivé)</span>'}</td><td>${esc(u.email)}</td>
<td><form method="post" action="/admin/users/${u.id}/role" class="inline"><select name="role" onchange="this.form.submit()">${roleSelect(u.role)}</select></form></td>
<td>${u.role === 'cm' ? `<form method="post" action="/admin/users/${u.id}/brands" class="inline">${brandChecks(brands, u.brands)}
<button class="small secondary">Enregistrer</button></form>` : '<span class="muted small">Voit tous les clients</span>'}</td>
<td class="actions"><form method="post" action="/admin/users/${u.id}/reset" class="inline"><button class="small secondary">Lien nouveau mot de passe</button></form>
${u.id === user.id ? '' : `<form method="post" action="/admin/users/${u.id}/active" class="inline"><button class="small secondary">${u.active ? 'Désactiver' : 'Réactiver'}</button></form>`}</td></tr>`).join('')}</tbody></table>
${invitations.length ? `<h2>Invitations en attente</h2><table><tbody>${invitations.map((i) => `<tr><td>${esc(i.name || '')}</td><td>${esc(i.email)}</td><td>${ROLE_LABELS[i.role] || ''}</td><td class="muted small">expire le ${fmtDay(i.expires_at)}</td>
<td><form method="post" action="/admin/invitations/${i.id}/revoke" class="inline"><button class="small secondary">Annuler</button></form></td></tr>`).join('')}</tbody></table>` : ''}
<div class="grid2">
<form method="post" action="/admin/invitations" class="card"><h2>Inviter par lien</h2>
<p class="muted small">La personne choisit elle-même son mot de passe via le lien.</p>
<label>Email<input type="email" name="email" required></label><label>Nom (facultatif)<input name="name" placeholder="Prénom Nom"></label>
<label>Rôle<select name="role">${roleSelect('cm')}</select></label>
<fieldset><legend class="small">Clients (pour une CM)</legend>${brandChecks(brands)}</fieldset><button>Créer le lien d’invitation</button></form>
<form method="post" action="/admin/users" class="card"><h2>Ajouter avec un mot de passe</h2>
<p class="muted small">Vous fixez le mot de passe et le transmettez vous-même.</p>
<label>Nom<input name="name" placeholder="Prénom Nom" required></label><label>Email<input type="email" name="email" required></label>
<label>Mot de passe (10 caractères min.)<input type="password" name="password" minlength="10" required autocomplete="new-password"></label>
<label>Rôle<select name="role">${roleSelect('cm')}</select></label>
<fieldset><legend class="small">Clients (pour une CM)</legend>${brandChecks(brands)}</fieldset><button>Créer le compte</button></form></div>
<p class="muted small">CM : voit uniquement ses clients affectés. Responsable : voit tout et peut valider un post rouge. Admin : gère aussi l’équipe.</p>`, flash);
}

export function invitePage({ inv, error }) {
  if (!inv) return layout('Lien invalide', null, `<div class="card login"><h1>Control<span>CM</span></h1>
<p>Ce lien n’est plus valable (déjà utilisé ou expiré). Demandez un nouveau lien à votre administrateur.</p><p><a href="/login">Se connecter</a></p></div>`);
  const reset = inv.kind === 'reset';
  return layout(reset ? 'Nouveau mot de passe' : 'Invitation', null, `<form class="card login" method="post">
<h1>Control<span>CM</span></h1><p class="muted">${reset ? 'Choisissez un nouveau mot de passe' : 'Vous êtes invité(e) à rejoindre Control CM'} pour <strong>${esc(inv.email)}</strong>.</p>
${error ? `<p class="error">${esc(error)}</p>` : ''}
${reset ? '' : `<label>Nom<input name="name" value="${esc(inv.name || '')}" required></label>`}
<label>Mot de passe (10 caractères min.)<input type="password" name="password" minlength="10" required autocomplete="new-password" autofocus></label>
<label>Confirmer le mot de passe<input type="password" name="password2" minlength="10" required autocomplete="new-password"></label>
<button>${reset ? 'Enregistrer' : 'Créer mon compte'}</button></form>`);
}

export function accountPage({ user, error, flash }) {
  return layout('Mon compte', user, `<h1>Mon compte</h1><form method="post" action="/account" class="card narrow">
<p class="muted">${esc(user.name)} · ${esc(user.email)} · ${ROLE_LABELS[user.role]}</p>${error ? `<p class="error">${esc(error)}</p>` : ''}
<label>Mot de passe actuel<input type="password" name="current" required autocomplete="current-password"></label>
<label>Nouveau mot de passe (10 caractères min.)<input type="password" name="password" minlength="10" required autocomplete="new-password"></label>
<label>Confirmer<input type="password" name="password2" minlength="10" required autocomplete="new-password"></label>
<button>Changer le mot de passe</button></form>`, flash);
}
