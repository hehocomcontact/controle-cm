import { CATEGORIES, CRITERIA, STATUS_LABELS } from './criteria.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (d) => (d ? new Date(d).toLocaleString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

export const POST_STATUS = { a_controler: 'À contrôler', a_corriger: 'À corriger', pret_client: 'Prêt pour client', valide: 'Validé client' };

export const PROFILE_FIELDS = [
  ['liens', 'Liens', 'Site web, Instagram, Facebook, fiche Google… (utilisés par « Remplir avec l\'IA »)', 'https://maison-lumiere.fr · instagram.com/maisonlumiere'],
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
  const nav = [['/', 'Posts'], ['/planning', 'Planning'], ['/stats', 'Statistiques'], ['/clients', 'Clients']];
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Control</title><link rel="stylesheet" href="/style.css"></head><body>
${user ? `<header><a class="brand" href="/">Control<span>CM</span></a><nav>
${nav.map(([h, l]) => `<a href="${h}">${l}</a>`).join('')}${user.role === 'admin' ? '<a href="/admin/users">Équipe</a>' : ''}
<a href="/account" class="me">${esc(user.name)}</a><form method="post" action="/logout"><button class="link">Déconnexion</button></form></nav></header>` : ''}
<main>${flash ? `<div class="flash">${esc(flash)}</div>` : ''}${body}</main><script src="/jobs.js" defer></script></body></html>`;
}

/** Panneaux de suivi des tâches de fond (mis à jour en direct par /jobs.js). */
export const jobsPanel = (jobs = []) => (jobs.length ? `<div class="jobs">${jobs.map((j) => `<div data-job-id="${j.id}" class="job card ${j.status}">
<div class="job-head"><strong>${esc(j.label)}</strong><span class="muted small">${j.status === 'running' ? 'En cours…' : j.status === 'done' ? 'Terminé' : 'Erreur'}</span></div>
<div class="job-bar"><span style="width:${j.progress}%"></span></div></div>`).join('')}</div>` : '');

export const CLIENT_STATUS = {
  aucun: ['Pas envoyé', 'gris'], brouillon: ['Brouillon', 'gris'], attente: ['En attente client', 'jaune'],
  refuse: ['Refusé par le client', 'rouge'], valide: ['Validé par le client', 'vert'], publie: ['Publié', 'bleu'],
};
export const clientBadge = (s) => { const [l, c] = CLIENT_STATUS[s] || CLIENT_STATUS.aucun; return `<span class="cbadge ${c}">${l}</span>`; };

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
const thumb = (p) => { const m = JSON.parse(p.media || '[]'); return m[0] ? `<img class="thumb" src="${esc(m[0])}" alt="" loading="lazy">` : '<span class="thumb empty"></span>'; };
const notesBadge = (p) => (p.notes_count ? `<span class="notes ${p.unread_notes ? 'unread' : ''}" title="Commentaires dans Metricool">💬 ${p.notes_count}</span>` : '');

export function dashboard({ user, posts, brands, brandFilter, clientFilter, demo, aiDemo, jobs, flash }) {
  const rows = posts.map((p) => `<tr><td>${fmtDate(p.publication_date)}</td><td>${esc(p.brand_label)}</td>
<td>${JSON.parse(p.networks || '[]').map((n) => `<span class="tag">${esc(n)}</span>`).join(' ')}${p.post_type ? ` <span class="tag light">${esc(p.post_type.toLowerCase())}</span>` : ''}</td>
<td>${thumb(p)}</td>
<td class="excerpt">${p.text ? `${esc(p.text.slice(0, 110))}${p.text.length > 110 ? '…' : ''}` : '<span class="muted">(aucun texte)</span>'}</td>
<td>${pill(p.score != null ? p : null)}</td><td>${clientBadge(p.client_status)} ${notesBadge(p)}</td>
<td><a class="btn small" href="/posts/${encodeURIComponent(p.id)}">Ouvrir</a></td></tr>`).join('');
  const q = (extra) => `/?${new URLSearchParams({ ...(brandFilter ? { brand: brandFilter } : {}), ...extra })}`;
  return layout('Posts', user, `
${demo || aiDemo ? `<div class="banner">Mode démo : ${demo ? 'pas de clé Metricool (posts fictifs)' : ''}${demo && aiDemo ? ' · ' : ''}${aiDemo ? "pas de clé Anthropic (analyses fictives)" : ''}.</div>` : ''}
${jobsPanel(jobs)}
<div class="toolbar"><h1>Posts à venir</h1>
<form method="get" action="/"><select name="brand" onchange="this.form.submit()"><option value="">Tous mes clients</option>
${brands.map((b) => `<option value="${esc(b.blog_id)}" ${b.blog_id === brandFilter ? 'selected' : ''}>${esc(b.label)}</option>`).join('')}</select>
${clientFilter ? `<input type="hidden" name="client" value="${esc(clientFilter)}">` : ''}</form>
<form method="post" action="/sync" data-busy="Synchronisation…"><input type="hidden" name="brand" value="${esc(brandFilter || '')}"><button class="secondary">Synchroniser Metricool</button></form>
<form method="post" action="/analyze-pending" data-busy="Lancement…"><input type="hidden" name="brand" value="${esc(brandFilter || '')}"><button>Analyser les posts non analysés</button></form></div>
<div class="filters"><a href="${q({})}" class="${clientFilter ? '' : 'on'}">Tous</a>${Object.entries(CLIENT_STATUS).map(([k, [l]]) => `<a href="${q({ client: k })}" class="${clientFilter === k ? 'on' : ''}">${l}</a>`).join('')}</div>
<table class="posts"><thead><tr><th>Publication</th><th>Client</th><th>Réseaux</th><th>Visuel</th><th>Texte</th><th>Contrôle CM</th><th>Validation client</th><th></th></tr></thead>
<tbody>${rows || '<tr><td colspan="8" class="muted">Aucun post. Cliquez sur « Synchroniser Metricool ».</td></tr>'}</tbody></table>`, flash);
}

const VERDICT = { refuse: ['Refusé', 'rouge'], modifs: ['Modifications demandées', 'jaune'], valide: ['Validé', 'vert'], commentaire: ['Commentaire', 'gris'] };
const verdictBadge = (v) => { const [l, c] = VERDICT[v] || VERDICT.commentaire; return `<span class="cbadge ${c}">${l}</span>`; };
const feedbackItem = (f, withPost = false) => `<li class="fb-item ${f.is_client ? 'client' : 'team'}">
<div class="fb-meta">${verdictBadge(f.verdict)} <b>${esc(f.is_client ? (f.author || 'Client') : `Équipe · ${f.author}`)}</b> <span class="muted small">${fmtDate(f.created_at)}${f.source === 'cm' ? ' · saisi dans Control' : ''}</span></div>
${f.comment ? `<div class="fb-text">${esc(f.comment)}</div>` : ''}
${withPost && f.post_id ? `<div class="fb-post muted small">${(() => { const m = JSON.parse(f.post_media || '[]'); return m[0] ? `<img src="${esc(m[0])}" alt="" loading="lazy">` : ''; })()}<a href="/posts/${encodeURIComponent(f.post_id)}">« ${esc((f.post_text || '(post sans texte)').slice(0, 120))}… »</a></div>` : ''}</li>`;

export function postPage({ user, post, brand, analysis, contestations, log, feedback = [], jobs = [], flash }) {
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
  const plan = res?.plan_action || [];
  const planText = plan.map((a, i) => `${i + 1}. [${a.niveau}] ${a.ou ? `${a.ou} : ` : ''}${a.action}`).join('\n');
  const running = jobs.some((j) => j.status === 'running');
  const clientFb = feedback.filter((f) => f.is_client);

  return layout('Post', user, `<p><a href="/">← Retour aux posts</a></p>
<div class="post-head"><div><h1>${esc(brand.label)}</h1><p class="muted">${fmtDate(post.publication_date)} · ${JSON.parse(post.networks || '[]').join(', ')}${post.post_type ? ` · ${esc(post.post_type.toLowerCase())}` : ''}${post.author ? ` · créé par ${esc(post.author)}` : ''}</p></div>
<div class="head-badges"><div><span class="muted small">Contrôle CM</span>${pill(analysis)}</div><div><span class="muted small">Validation client</span>${clientBadge(post.client_status)}</div></div></div>
${jobsPanel(jobs)}
<div class="grid2"><section class="card"><div class="media">${media.map((m) => `<a href="${esc(m)}" target="_blank" rel="noopener"><img src="${esc(m)}" alt=""></a>`).join('') || '<p class="muted">Aucun visuel</p>'}</div>
${post.text ? `<pre class="text">${esc(post.text)}</pre>` : '<p class="muted">(aucun texte)</p>'}
<p class="muted small">Corrigez le post dans Metricool, resynchronisez, puis relancez l'analyse. <a href="/clients/${encodeURIComponent(brand.blog_id)}">Compte client</a>${post.public_url ? ` · <a href="${esc(post.public_url)}" target="_blank" rel="noopener">Voir le post publié</a>` : ''}</p>

<h3>Retours du client ${clientFb.length ? `(${clientFb.length})` : ''}</h3>
${feedback.length ? `<ul class="fb-list">${feedback.map((f) => feedbackItem(f)).join('')}</ul>` : '<p class="muted small">Aucun retour pour l’instant. Les commentaires et refus faits dans Metricool apparaissent ici après synchronisation.</p>'}
<details class="fb-add"><summary>Ajouter un retour reçu hors Metricool (téléphone, email…)</summary>
<form method="post" action="/posts/${encodeURIComponent(post.id)}/feedback" class="feedback-form"><select name="verdict"><option value="refuse">Refusé</option><option value="modifs">Modifications demandées</option><option value="valide">Validé</option><option value="commentaire">Commentaire</option></select>
<input name="comment" placeholder="Ce que le client a dit"><button class="small">Enregistrer</button></form></details>
</section>
<section class="card"><form method="post" action="/posts/${encodeURIComponent(post.id)}/analyze" data-busy="Lancement…"><button ${running ? 'disabled' : ''}>${running ? 'Analyse en cours…' : analysis ? "Relancer l'analyse IA" : "Lancer l'analyse IA"}</button></form>
${res ? `<div class="summary"><p><b>Verdict :</b> ${esc(res.resume)}</p><p><b>Objectif compris :</b> ${esc(res.objectif_detecte)}</p>
${res.points_forts?.length ? `<p><b>Points forts :</b> ${res.points_forts.map(esc).join(' · ')}</p>` : ''}</div>
<div class="plan ${plan.length ? '' : 'ready'}"><div class="plan-head"><h3>${plan.length ? 'À modifier avant l’envoi au client' : 'Prêt à envoyer au client'}</h3>
${plan.length ? `<button type="button" class="small secondary" onclick="navigator.clipboard.writeText(this.dataset.t);this.textContent='Copié ✓'" data-t="${esc(planText)}">Copier la liste</button>` : ''}</div>
${plan.length ? `<ol>${plan.map((a) => `<li><span class="lvl ${a.niveau}">${a.niveau}</span> ${a.ou ? `<b>${esc(a.ou)}</b> : ` : ''}${esc(a.action)}</li>`).join('')}</ol>` : res.priorite ? `<p>${esc(res.priorite)}</p>` : '<p class="muted small">Aucune correction nécessaire.</p>'}</div>
${res.infos_manquantes ? `<p class="hint small">ℹ️ ${esc(res.infos_manquantes)} <a href="/clients/${encodeURIComponent(brand.blog_id)}?tab=fiche">Compléter la fiche</a></p>` : ''}
${res.skipped?.length ? `<p class="muted small">Non analysé : ${res.skipped.map(esc).join(' ; ')}</p>` : ''}
<details class="details-crit"><summary>Détail des 20 critères</summary>${groups}</details>
<p class="muted small">Analyse du ${fmtDate(analysis.created_at)} · modèle ${esc(analysis.model)}</p>` : '<p class="muted">Pas encore analysé.</p>'}
<h3>Statut interne</h3><form method="post" action="/posts/${encodeURIComponent(post.id)}/status" class="status-form">
<select name="status">${Object.entries(POST_STATUS).map(([k, v]) => `<option value="${k}" ${k === post.status ? 'selected' : ''}>${v}</option>`).join('')}</select>
<input name="comment" placeholder="Commentaire (obligatoire pour une dérogation)"><button class="secondary">Mettre à jour</button></form>
${log.length ? `<ul class="log">${log.map((l) => `<li>${fmtDate(l.created_at)} · ${esc(l.user_name)} → ${POST_STATUS[l.status]}${l.comment ? ` : ${esc(l.comment)}` : ''}</li>`).join('')}</ul>` : ''}
</section></div>`, flash);
}

export function clientsPage({ user, brands }) {
  return layout('Clients', user, `<h1>Comptes clients</h1><p class="muted">Pour chaque client : sa fiche, ce qu'il aime ou non, ses retours et le journal de ce que l'équipe a appris. Le contrôle IA s'appuie sur tout ça.</p>
<table><thead><tr><th>Client</th><th>Fiche</th><th>En attente client</th><th>Refusés</th><th>Commentaires non lus</th><th>Apprentissages</th><th></th></tr></thead><tbody>
${brands.map((b) => `<tr><td><b>${esc(b.label)}</b></td><td><div class="bar"><span style="width:${b.completion}%"></span></div> ${b.completion} %</td>
<td>${b.attente || '—'}</td><td>${b.refuse ? `<span class="cbadge rouge">${b.refuse}</span>` : '—'}</td><td>${b.unread ? `💬 ${b.unread}` : '—'}</td>
<td>${b.learnings || 0}${b.insight ? ` <span class="muted small">· historique analysé</span>` : ''}</td>
<td><a class="btn small" href="/clients/${encodeURIComponent(b.blog_id)}">Ouvrir</a> <a class="btn small secondary" href="/planning?brand=${encodeURIComponent(b.blog_id)}">Planning</a></td></tr>`).join('')}</tbody></table>`);
}

const KIND = { aime: ['Aime', 'vert'], aime_pas: ['N’aime pas', 'rouge'], regle: ['Règle', 'bleu'], info: ['Info', 'gris'] };

export function clientPage({ user, brand, profile, proposal, insight, learnings, feedback, stats, jobs, tab, flash }) {
  const enc = encodeURIComponent(brand.blog_id);
  const tabs = [['apercu', 'Aperçu'], ['apprentissages', `Aime / n’aime pas · journal (${learnings.length})`], ['retours', `Retours client (${feedback.filter((f) => f.is_client).length})`], ['fiche', 'Fiche écosystème']];
  const running = (k) => jobs.some((j) => j.kind === k && j.status === 'running');
  const ins = insight?.data;
  const likes = [...(ins?.aime || []).map((x) => ({ text: x.point, why: x.preuve, src: 'historique' })), ...learnings.filter((l) => l.kind === 'aime').map((l) => ({ text: l.text, why: l.why, src: l.source, id: l.id }))];
  const dislikes = [...(ins?.aime_pas || []).map((x) => ({ text: x.point, why: x.preuve, src: 'historique' })), ...learnings.filter((l) => l.kind === 'aime_pas').map((l) => ({ text: l.text, why: l.why, src: l.source, id: l.id }))];
  const li = (x) => `<li>${esc(x.text)}${x.why ? `<div class="muted small">${esc(x.why)}</div>` : ''}<div class="muted small">source : ${esc(x.src || '')}${x.id ? ` · <form method="post" action="/clients/${enc}/learnings/${x.id}/archive" class="inline"><button class="link small">archiver</button></form>` : ''}</div></li>`;
  const board = `<div class="board"><div class="card likes"><h3>👍 Ce que le client aime</h3><ul>${likes.map(li).join('') || '<li class="muted">Rien encore. Lancez l’analyse de l’historique.</li>'}</ul></div>
<div class="card dislikes"><h3>👎 Ce qu’il n’aime pas</h3><ul>${dislikes.map(li).join('') || '<li class="muted">Rien encore.</li>'}</ul></div></div>`;

  const aiActions = `<div class="card ai-card"><h3>IA</h3><div class="ai-actions">
<form method="post" action="/clients/${enc}/research" data-busy="Lancement…"><button ${running('research') ? 'disabled' : ''}>✨ Remplir / compléter la fiche avec l’IA</button></form>
<form method="post" action="/clients/${enc}/history" data-busy="Lancement…"><select name="months"><option value="1">1 mois</option><option value="3" selected>3 mois</option><option value="6">6 mois</option><option value="12">12 mois</option></select>
<button ${running('history') ? 'disabled' : ''}>📈 Analyser l’historique</button></form>
<a class="btn secondary" href="/clients/${enc}/export.md">⬇️ Export Obsidian (.md)</a></div>
<p class="muted small">La fiche est proposée par l’IA puis validée par vous. L’historique croise les posts publiés et leurs statistiques, les validations, les refus et les commentaires du client.</p></div>`;

  let body = '';
  if (tab === 'apprentissages') {
    body = `${board}
${ins ? `<div class="card insights"><h3>Dernière analyse de l’historique · ${insight.months} mois · ${fmtDate(insight.created_at)} <span class="cbadge ${ins.fiabilite === 'bonne' ? 'vert' : ins.fiabilite === 'moyenne' ? 'jaune' : 'gris'}">fiabilité ${esc(ins.fiabilite)}</span></h3>
<p>${esc(ins.synthese)}</p><p class="muted small">${insight.stats?.published ?? 0} post(s) publiés analysés · ${insight.stats?.feedback ?? 0} retour(s) client · ${insight.stats?.refusals ?? 0} refus · ${esc(ins.fiabilite_raison)}</p>
<div class="grid3"><div><h4>Formats qui marchent</h4><ul>${ins.formats_gagnants.map((x) => `<li>${esc(x)}</li>`).join('') || '<li class="muted">—</li>'}</ul></div>
<div><h4>Sujets qui marchent</h4><ul>${ins.sujets_gagnants.map((x) => `<li>${esc(x)}</li>`).join('') || '<li class="muted">—</li>'}</ul></div>
<div><h4>Moments</h4><p>${esc(ins.moments || '—')}</p></div></div>
<h4>Recommandations</h4><ul>${ins.recommandations.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
${ins.ajouts_fiche?.length ? `<h4>À ajouter à la fiche ?</h4><ul>${ins.ajouts_fiche.map((a) => `<li><b>${esc(PROFILE_FIELDS.find(([k]) => k === a.champ)?.[1] || a.champ)}</b> : ${esc(a.texte)}
<form method="post" action="/clients/${enc}/append" class="inline"><input type="hidden" name="field" value="${esc(a.champ)}"><input type="hidden" name="text" value="${esc(a.texte)}"><button class="small secondary">Ajouter</button></form></li>`).join('')}</ul>` : ''}</div>` : ''}
<div class="card"><h3>Journal d’apprentissage</h3><p class="muted small">Chaque refus ou commentaire du client devient un enseignement, utilisé au prochain contrôle.</p>
<table class="journal"><tbody>${learnings.map((l) => `<tr><td><span class="cbadge ${KIND[l.kind][1]}">${KIND[l.kind][0]}</span></td><td>${esc(l.text)}${l.why ? `<div class="muted small">${esc(l.why)}</div>` : ''}</td>
<td class="muted small">${esc(l.source || '')}<br>${fmtDate(l.created_at)}${l.post_id ? `<br><a href="/posts/${encodeURIComponent(l.post_id)}">voir le post</a>` : ''}</td>
<td><form method="post" action="/clients/${enc}/learnings/${l.id}/archive"><button class="link small">archiver</button></form></td></tr>`).join('') || '<tr><td class="muted">Aucun enseignement pour l’instant.</td></tr>'}</tbody></table>
<form method="post" action="/clients/${enc}/learnings" class="feedback-form"><select name="kind"><option value="aime_pas">N’aime pas</option><option value="aime">Aime</option><option value="regle">Règle</option><option value="info">Info</option></select>
<input name="text" required placeholder="Ex. : pas de photo de salle vide"><input name="why" placeholder="Pourquoi (facultatif)"><button class="small">Ajouter</button></form></div>`;
  } else if (tab === 'retours') {
    body = `<div class="card"><h3>Tous les retours</h3><p class="muted small">Commentaires et avis de validation lus dans Metricool, plus ceux saisis dans Control.</p>
<ul class="fb-list">${feedback.map((f) => feedbackItem(f, true)).join('') || '<li class="muted">Aucun retour. Synchronisez ou lancez l’analyse de l’historique pour récupérer les mois passés.</li>'}</ul></div>`;
  } else if (tab === 'fiche') {
    const changed = (k) => proposal && String(proposal.champs?.[k] || '').trim() !== String(profile[k] || '').trim();
    const val = (k) => (proposal ? proposal.champs?.[k] ?? profile[k] : profile[k]) || '';
    body = `${proposal ? `<div class="card proposal"><h3>Proposition de l’IA</h3><p>${esc(proposal.resume)}</p>
<p class="small">Les champs modifiés sont surlignés. <b>Rien n’est enregistré</b> tant que vous ne cliquez pas sur « Enregistrer la fiche ».</p>
${proposal.a_verifier?.length ? `<p class="small"><b>À vérifier :</b></p><ul class="small">${proposal.a_verifier.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
${proposal.sources?.length ? `<details class="small"><summary>${proposal.sources.length} source(s)</summary><ul>${proposal.sources.map((u) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a></li>`).join('')}</ul></details>` : ''}
<a class="btn small secondary" href="/clients/${enc}?tab=fiche">Ignorer la proposition</a></div>` : ''}
<form method="post" action="/clients/${enc}" class="card profile">${PROFILE_FIELDS.map(([k, label, help, ph]) => `<label>${esc(label)}<span class="muted small">${esc(help)}</span>
<textarea name="${k}" rows="3" class="${changed(k) ? 'changed' : ''}" placeholder="Exemple : ${esc(ph)}">${esc(val(k))}</textarea></label>`).join('')}
<button>Enregistrer la fiche</button></form>`;
  } else {
    const recent = feedback.filter((f) => f.is_client).slice(0, 5);
    body = `<div class="kpis"><div class="card"><b>${stats.total || 0}</b><span>posts suivis</span></div><div class="card"><b>${stats.attente || 0}</b><span>en attente client</span></div>
<div class="card"><b>${stats.refuse || 0}</b><span>refusés</span></div><div class="card"><b>${stats.valide || 0}</b><span>validés</span></div><div class="card"><b>${stats.publie || 0}</b><span>publiés</span></div></div>
${board}
<div class="card"><h3>Derniers retours du client</h3><ul class="fb-list">${recent.map((f) => feedbackItem(f, true)).join('') || '<li class="muted">Aucun retour.</li>'}</ul>
<a href="/clients/${enc}?tab=retours">Tous les retours →</a></div>`;
  }
  return layout(brand.label, user, `<p><a href="/clients">← Clients</a></p><div class="toolbar"><h1>${esc(brand.label)}</h1><a class="btn secondary" href="/planning?brand=${enc}">📅 Planning</a><a class="btn secondary" href="/?brand=${enc}">Posts à venir</a></div>
${jobsPanel(jobs)}${aiActions}
<nav class="tabs">${tabs.map(([k, l]) => `<a href="/clients/${enc}?tab=${k}" class="${tab === k ? 'on' : ''}">${l}</a>`).join('')}</nav>
${body}`, flash);
}

export function planningPage({ user, brands, brandFilter, posts, monday, week, flash }) {
  const days = Array.from({ length: 7 }, (_, i) => new Date(monday.getTime() + i * 864e5));
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const byDay = {};
  for (const p of posts) (byDay[String(p.publication_date).slice(0, 10)] ||= []).push(p);
  const q = (w) => `/planning?${new URLSearchParams({ ...(brandFilter ? { brand: brandFilter } : {}), w })}`;
  const title = `${days[0].toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })} – ${days[6].toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}`;
  const today = key(new Date());
  return layout('Planning', user, `<div class="toolbar"><h1>Planning</h1>
<form method="get" action="/planning"><select name="brand" onchange="this.form.submit()"><option value="">Tous mes clients</option>
${brands.map((b) => `<option value="${esc(b.blog_id)}" ${b.blog_id === brandFilter ? 'selected' : ''}>${esc(b.label)}</option>`).join('')}</select><input type="hidden" name="w" value="${week}"></form>
<div class="weeknav"><a class="btn small secondary" href="${q(week - 1)}">←</a><b>${title}</b><a class="btn small secondary" href="${q(week + 1)}">→</a>${week ? `<a class="small" href="${q(0)}">cette semaine</a>` : ''}</div></div>
<div class="legend small">${Object.values(CLIENT_STATUS).map(([l, c]) => `<span class="cbadge ${c}">${l}</span>`).join(' ')}</div>
<div class="week">${days.map((d) => `<div class="day ${key(d) === today ? 'today' : ''}"><div class="day-head">${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric' })}</div>
${(byDay[key(d)] || []).map((p) => `<a class="pcard st-${p.client_status}" href="/posts/${encodeURIComponent(p.id)}">${thumb(p)}<div class="pc-body">
<div class="pc-time">${String(p.publication_date).slice(11, 16)} · ${JSON.parse(p.networks || '[]').join(', ')}</div>${brandFilter ? '' : `<div class="pc-brand">${esc(p.brand_label)}</div>`}
<div class="pc-text">${esc((p.text || '(aucun texte)').slice(0, 70))}</div><div class="pc-badges">${pill(p.score != null ? p : null)} ${clientBadge(p.client_status)} ${notesBadge(p)}</div></div></a>`).join('') || '<div class="muted small empty-day">—</div>'}</div>`).join('')}</div>`, flash);
}

/** Statistiques CM : volumes de la semaine / du mois, par client et par CM. */
export function statsPage({ user, brands, brandFilter, m, monthLabel, weekLabel, totals, perClient, perCm, weeks, flash }) {
  const q = (mm) => `/stats?${new URLSearchParams({ ...(brandFilter ? { brand: brandFilter } : {}), m: mm })}`;
  const kpi = (n, l, cls = '') => `<div class="kpi card ${cls}"><b>${n ?? 0}</b><span>${l}</span></div>`;
  const pct = (a, b) => (b ? `${Math.round((a / b) * 100)} %` : '—');
  const max = Math.max(1, ...weeks.map((w) => w.prevus));
  const row = (r, label) => `<tr><td>${label}</td><td>${r.semaine || 0}</td><td>${r.mois || 0}</td><td>${r.publies || 0}</td><td>${r.attente || 0}</td>
<td>${r.valides || 0}</td><td>${r.refuses || 0}</td><td>${pct(r.analyses || 0, r.mois || 0)}</td><td>${r.score != null ? `${Math.round(r.score)}/100` : '—'}</td></tr>`;
  const head = (first) => `<tr><th>${first}</th><th>Cette semaine</th><th>Prévus ${esc(monthLabel)}</th><th>Publiés</th><th>Attente client</th><th>Validés</th><th>Refusés</th><th>Contrôlés IA</th><th>Score moyen</th></tr>`;
  return layout('Statistiques', user, `<div class="toolbar"><h1>Statistiques</h1>
<form method="get" action="/stats"><select name="brand" onchange="this.form.submit()"><option value="">Tous mes clients</option>
${brands.map((b) => `<option value="${esc(b.blog_id)}" ${b.blog_id === brandFilter ? 'selected' : ''}>${esc(b.label)}</option>`).join('')}</select><input type="hidden" name="m" value="${m}"></form>
<div class="weeknav"><a class="btn small secondary" href="${q(m - 1)}">←</a><b>${esc(monthLabel)}</b><a class="btn small secondary" href="${q(m + 1)}">→</a>${m ? `<a class="small" href="${q(0)}">ce mois-ci</a>` : ''}</div></div>
<div class="kpis k4">${kpi(totals.semaine, `posts prévus cette semaine<br><small>${esc(weekLabel)}</small>`)}${kpi(totals.mois, `posts prévus en ${esc(monthLabel)}`)}
${kpi(totals.publies, `publiés en ${esc(monthLabel)}`, 'ok')}${kpi(totals.restants, 'encore à publier ce mois')}${kpi(totals.attente, 'en attente de validation client', 'warn')}
${kpi(totals.refuses, 'refusés par le client', 'bad')}${kpi(pct(totals.analyses || 0, totals.mois || 0), 'contrôlés par l’IA')}${kpi(totals.score != null ? Math.round(totals.score) : '—', 'score IA moyen')}</div>
<div class="card"><h2>Volume par semaine</h2><div class="bars">${weeks.map((w) => `<div class="bar-col" title="${w.prevus} prévus, ${w.publies} publiés">
<div class="bar-wrap"><div class="vbar b-plan" style="height:${(w.prevus / max) * 100}%"><span>${w.prevus || ''}</span></div><div class="vbar b-pub" style="height:${(w.publies / max) * 100}%"></div></div>
<div class="bar-label ${w.current ? 'cur' : ''}">${esc(w.label)}</div></div>`).join('')}</div>
<div class="legend small"><i class="sw b-plan"></i> prévus <i class="sw b-pub"></i> publiés</div></div>
<div class="card"><h2>Par client</h2><div class="tablewrap"><table class="stats">${head('Client')}
${perClient.map((r) => row(r, `<a href="/clients/${encodeURIComponent(r.blog_id)}">${esc(r.label)}</a>`)).join('') || '<tr><td colspan="9" class="muted">Aucun post sur la période.</td></tr>'}</table></div></div>
<div class="card"><h2>Par CM</h2><p class="muted small">D’après l’auteur du post dans Metricool.</p><div class="tablewrap"><table class="stats">${head('CM')}
${perCm.map((r) => row(r, esc(r.author || 'Inconnu'))).join('') || '<tr><td colspan="9" class="muted">Aucun post sur la période.</td></tr>'}</table></div></div>`, flash);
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
