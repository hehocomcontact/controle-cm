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

const ASSET_V = process.env.SOURCE_COMMIT?.slice(0, 8) || Date.now().toString(36);
const ICONS = {
  home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
  posts: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  clients: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  chart: '<path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/>',
  team: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  sparkles: '<path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
  message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 12 0v1"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>', thumbup: '<path d="M7 10v12M15 5.9 14 10h5.8a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.4 22H7V10l4-8a3 3 0 0 1 3 3.9z"/>',
  thumbdown: '<path d="M17 14V2M9 18.1 10 14H4.2a2 2 0 0 1-2-2.3l1.4-8A2 2 0 0 1 5.6 2H17v12l-4 8a3 3 0 0 1-3-3.9z"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  lynx: '<path d="M4 3l4 5h8l4-5v9a8 8 0 0 1-16 0z"/><path d="M9 13h.01M15 13h.01M10 17l2 1 2-1"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>', plus: '<path d="M12 5v14M5 12h14"/>', send: '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>',
};
export const icon = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;
const initials = (s) => String(s || '?').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
const HUES = [221, 262, 330, 24, 142, 190, 280, 12, 200, 160];
export const avatar = (label, size = '') => { let h = 0; for (const c of String(label)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `<span class="avatar ${size}" style="--h:${HUES[h % HUES.length]}">${esc(initials(label))}</span>`; };
export const pageHead = (title, sub = '', actions = '') => `<div class="page-head"><div><h1>${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div>${actions ? `<div class="page-actions">${actions}</div>` : ''}</div>`;
const brandSelect = (brands, brandFilter, action, hidden = {}) => `<form method="get" action="${action}" class="select-form">
<select name="brand" onchange="this.form.submit()"><option value="">Tous mes clients</option>
${brands.map((b) => `<option value="${esc(b.blog_id)}" ${b.blog_id === brandFilter ? 'selected' : ''}>${esc(b.label)}</option>`).join('')}</select>
${Object.entries(hidden).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join('')}</form>`;

export function layout(title, user, body, flash, active = '') {
  const b = user?.badges || {};
  const nav = [
    ['Pilotage', [['/', 'home', 'Tableau de bord', 'home'], ['/lynx', 'lynx', 'Lynx', 'lynx'], ['/posts', 'posts', 'Posts', 'posts', b.todo], ['/planning', 'calendar', 'Planning', 'planning'], ['/stats', 'chart', 'Statistiques', 'stats']]],
    ['Clients', [['/clients', 'clients', 'Comptes clients', 'clients', b.feedback]]],
    ...(user?.role === 'admin' ? [['Administration', [['/admin/users', 'team', 'Équipe', 'team']]]] : []),
  ];
  const head = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Control CM</title><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet"><link rel="stylesheet" href="/style.css?v=${ASSET_V}"></head>`;
  if (!user) return `${head}<body class="auth">${body}</body></html>`;
  return `${head}<body><div class="app">
<aside class="sidebar"><a class="logo" href="/"><span class="logo-mark">C</span><span>Control<b>CM</b></span></a>
${nav.map(([g, items]) => `<div class="nav-group"><div class="nav-label">${g}</div>${items.map(([h, ic, l, k, n]) => `<a href="${h}" class="nav-item ${active === k ? 'on' : ''}">${icon(ic)}<span>${l}</span>${n ? `<span class="nav-count">${n}</span>` : ''}</a>`).join('')}</div>`).join('')}
<div class="side-foot"><a href="/account" class="me ${active === 'account' ? 'on' : ''}">${avatar(user.name, 'sm')}<span><b>${esc(user.name)}</b><small>${esc({ cm: 'CM', responsable: 'Responsable', admin: 'Admin' }[user.role] || '')}</small></span></a>
<form method="post" action="/logout"><button class="icon-btn" title="Déconnexion">${icon('logout')}</button></form></div></aside>
<div class="main"><header class="topbar"><button class="icon-btn menu-btn" type="button">${icon('menu')}</button>
<form class="search" action="/search" method="get">${icon('search')}<input name="q" placeholder="Rechercher un client, un post, un commentaire…" autocomplete="off"><kbd>⌘K</kbd></form>
<div class="top-actions"><form method="post" action="/sync" data-busy="Synchro…"><input type="hidden" name="back" value=""><button class="btn ghost" title="Synchroniser Metricool">${icon('refresh')}<span>Synchroniser</span></button></form></div></header>
<div class="content">${flash ? `<div class="flash">${icon('check')}<span>${esc(flash)}</span></div>` : ''}${body}${user.jobs?.length && !body.includes('data-job-id') ? jobsPanel(user.jobs) : ''}</div></div></div>
<script src="/jobs.js?v=${ASSET_V}" defer></script><script>document.querySelectorAll('input[name=back]').forEach(i=>i.value=location.pathname+location.search.replace(/[?&]job=[^&]*/,''))</script></body></html>`;
}

/** Tâches de fond : cartes flottantes en bas à droite, mises à jour en direct par /jobs.js. */
export const jobsPanel = (jobs = []) => (jobs.length ? `<div class="jobs">${jobs.map((j) => `<div data-job-id="${j.id}" class="job ${j.status}">
<div class="job-top"><span class="job-ic"><span class="spin"></span></span><div class="job-main"><div class="job-title">${esc(j.label)}</div><div class="job-sub">${j.progress} %</div></div></div>
<div class="job-bar"><span style="width:${j.progress}%"></span></div></div>`).join('')}</div>` : '');

export const CLIENT_STATUS = {
  aucun: ['Pas envoyé', 'gris'], brouillon: ['Brouillon', 'gris'], attente: ['En attente client', 'jaune'],
  refuse: ['Refusé', 'rouge'], valide: ['Validé client', 'vert'], publie: ['Publié', 'bleu'],
};
export const clientBadge = (s) => { const [l, c] = CLIENT_STATUS[s] || CLIENT_STATUS.aucun; return `<span class="badge ${c}"><i></i>${l}</span>`; };

const authCard = (inner) => `<div class="auth-wrap"><div class="auth-side"><div class="logo big"><span class="logo-mark">C</span><span>Control<b>CM</b></span></div>
<h2>Le contrôle qualité des posts, avant le client.</h2><p>Analyse IA de chaque visuel et texte, goûts du client appris au fil des retours, planning et suivi de validation Metricool.</p></div>
<div class="auth-main"><div class="auth-card">${inner}</div></div></div>`;

export function loginPage(error) {
  return layout('Connexion', null, authCard(`<form method="post" action="/login" class="stack">
<h1>Connexion</h1><p class="muted">Accès réservé à l'équipe Hehocom.</p>
${error ? `<p class="alert error">${esc(error)}</p>` : ''}
<label>Email<input type="email" name="email" required autofocus></label>
<label>Mot de passe<input type="password" name="password" required></label>
<button class="btn primary block">Se connecter</button></form>`));
}

export function setupPage(error) {
  return layout('Installation', null, authCard(`<form method="post" action="/setup" class="stack">
<h1>Premier compte administrateur</h1><p class="muted">Le code d'installation est affiché dans les logs du serveur (Dokploy → Logs).</p>
${error ? `<p class="alert error">${esc(error)}</p>` : ''}
<label>Code d'installation<input name="code" required autofocus autocomplete="off"></label>
<label>Nom<input name="name" required></label>
<label>Email<input type="email" name="email" required></label>
<label>Mot de passe (10 caractères min.)<input type="password" name="password" minlength="10" required></label>
<button class="btn primary block">Créer le compte admin</button></form>`));
}

export const pill = (a) => (a ? `<span class="score ${a.color}"><b>${a.score}</b>${a.blocking ? `<small>${a.blocking} bloquant${a.blocking > 1 ? 's' : ''}</small>` : ''}</span>` : '<span class="score none">—</span>');
const thumb = (p, cls = 'thumb') => { const m = JSON.parse(p.media || '[]'); return m[0] ? `<img class="${cls}" src="${esc(m[0])}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'${cls} empty'}))">` : `<span class="${cls} empty"></span>`; };
const notesBadge = (p) => (p.notes_count ? `<span class="notes ${p.unread_notes ? 'unread' : ''}" title="Commentaires dans Metricool">${icon('message')}${p.notes_count}</span>` : '');
const nets = (p) => JSON.parse(p.networks || '[]').map((n) => `<span class="net net-${esc(n)}">${esc(n)}</span>`).join('');
const when = (d) => { if (!d) return '—'; const x = new Date(d); const t = new Date(); t.setHours(0, 0, 0, 0); const diff = Math.round((new Date(x).setHours(0, 0, 0, 0) - t) / 864e5);
  const h = x.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return diff === 0 ? `Aujourd'hui ${h}` : diff === 1 ? `Demain ${h}` : diff === -1 ? `Hier ${h}` : `${x.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })} ${h}`; };
const kpi = (ic, n, label, tone = '', href = '') => `<${href ? `a href="${href}"` : 'div'} class="kpi ${tone}"><span class="kpi-ic">${icon(ic)}</span><div><b>${n ?? 0}</b><span>${label}</span></div></${href ? 'a' : 'div'}>`;
const empty = (ic, title, text = '') => `<div class="empty">${icon(ic)}<b>${title}</b>${text ? `<p>${text}</p>` : ''}</div>`;

/** Tableau de bord d'accueil. */
export function homePage({ user, k, todo, days, clientsAttention, feedback, demo, aiDemo, jobs, flash }) {
  const max = Math.max(1, ...days.map((d) => d.total));
  const REASON = { refuse: ['Refusé par le client', 'rouge'], rouge: ['Score rouge', 'rouge'], notes: ['Commentaire non lu', 'bleu'], non_analyse: ['Pas encore contrôlé', 'gris'], orange: ['À améliorer', 'jaune'] };
  return layout('Tableau de bord', user, `${pageHead(`Bonjour ${esc(user.name.split(' ').slice(-1)[0])}`, `Voici l'état des posts de ${user.role === 'cm' ? 'vos clients' : 'l’agence'} au ${new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}.`,
  `<form method="post" action="/analyze-pending" data-busy="Lancement…"><input type="hidden" name="back" value="/"><button class="btn primary">${icon('sparkles')}Contrôler les posts à venir</button></form>`)}
${demo || aiDemo ? `<div class="alert warn">${icon('alert')}Mode démo : ${[demo && 'pas de clé Metricool', aiDemo && 'pas de clé Anthropic'].filter(Boolean).join(' · ')}.</div>` : ''}
${jobsPanel(jobs)}
<form method="post" action="/lynx/send" class="lynx-quick" data-busy="Envoi à Lynx…"><span class="bot-av">${icon('lynx')}</span><input name="text" required placeholder="Demandez à Lynx : « vérifie tous les posts de cette semaine et dis-moi quoi revoir »"><button class="btn primary">${icon('send')}Envoyer</button></form>
<div class="kpis">${kpi('calendar', k.today, 'posts aujourd’hui', '', '/planning')}${kpi('posts', k.week, 'posts cette semaine', '', '/posts')}
${kpi('alert', k.toFix, 'à corriger avant envoi', 'rouge', '/posts?view=todo')}${kpi('clock', k.waiting, 'en attente du client', 'jaune', '/posts?client=attente')}
${kpi('x', k.refused, 'refusés par le client', 'rouge', '/posts?client=refuse')}${kpi('sparkles', `${k.coverage} %`, 'contrôlés par l’IA (7 j)', 'bleu', '/posts?view=todo')}</div>
<div class="grid main-side">
<section class="panel"><div class="panel-head"><h2>À traiter en priorité</h2><a href="/posts?view=todo" class="link">Tout voir</a></div>
${todo.length ? `<ul class="todo">${todo.map((p) => { const [l, c] = REASON[p.reason]; return `<li><a href="/posts/${encodeURIComponent(p.id)}">${thumb(p, 'thumb sm')}
<div class="todo-main"><div class="todo-top">${avatar(p.brand_label, 'xs')}<b>${esc(p.brand_label)}</b><span class="muted">${when(p.publication_date)}</span></div>
<div class="todo-text">${esc((p.text || '(aucun texte)').slice(0, 90))}</div></div><span class="badge ${c}"><i></i>${l}</span></a></li>`; }).join('')}</ul>`
  : empty('check', 'Rien d’urgent', 'Tous les posts des 7 prochains jours sont contrôlés et sans retour bloquant.')}</section>
<section class="panel"><div class="panel-head"><h2>14 prochains jours</h2><a href="/planning" class="link">Planning</a></div>
<div class="spark">${days.map((d) => `<div class="spark-col ${d.today ? 'today' : ''}" title="${d.total} post(s) · ${d.ok} contrôlé(s) OK"><div class="spark-bar"><span class="all" style="height:${(d.total / max) * 100}%"></span><span class="ok" style="height:${(d.ok / max) * 100}%"></span></div><small>${d.label}</small></div>`).join('')}</div>
<div class="legend"><i class="sw all"></i>prévus <i class="sw ok"></i>contrôlés au vert</div>
<div class="panel-head mt"><h2>Clients à surveiller</h2><a href="/clients" class="link">Clients</a></div>
${clientsAttention.length ? `<ul class="mini-list">${clientsAttention.map((c) => `<li><a href="/clients/${encodeURIComponent(c.blog_id)}">${avatar(c.label, 'sm')}<span class="grow"><b>${esc(c.label)}</b><small>${[c.refuse && `${c.refuse} refusé(s)`, c.attente && `${c.attente} en attente`, c.rouge && `${c.rouge} rouge(s)`, c.completion < 50 && `fiche ${c.completion} %`].filter(Boolean).join(' · ')}</small></span>${icon('right')}</a></li>`).join('')}</ul>` : empty('check', 'Tout va bien')}
</section></div>
<section class="panel"><div class="panel-head"><h2>Derniers retours clients</h2></div>
${feedback.length ? `<ul class="feed">${feedback.map((f) => feedItem(f)).join('')}</ul>` : empty('message', 'Aucun retour récent', 'Les commentaires et refus faits dans Metricool arrivent ici à chaque synchronisation.')}</section>`, flash, 'home');
}

/** Résultats de la recherche globale. */
export function searchPage({ user, q, clients, posts, feedback }) {
  const n = clients.length + posts.length + feedback.length;
  return layout('Recherche', user, `${pageHead(`Recherche « ${esc(q)} »`, `${n} résultat${n > 1 ? 's' : ''}`)}
${clients.length ? `<section class="panel"><div class="panel-head"><h2>Clients</h2></div><ul class="mini-list">${clients.map((c) => `<li><a href="/clients/${encodeURIComponent(c.blog_id)}">${avatar(c.label, 'sm')}<span class="grow"><b>${esc(c.label)}</b></span>${icon('right')}</a></li>`).join('')}</ul></section>` : ''}
${posts.length ? `<section class="panel"><div class="panel-head"><h2>Posts</h2></div>${postsTable(posts)}</section>` : ''}
${feedback.length ? `<section class="panel"><div class="panel-head"><h2>Commentaires</h2></div><ul class="feed">${feedback.map((f) => feedItem(f)).join('')}</ul></section>` : ''}
${n ? '' : empty('search', 'Aucun résultat', 'Essayez un nom de client, un mot du texte d’un post ou d’un commentaire.')}`, null, '');
}

const postsTable = (posts, select = false) => `<div class="table-wrap"><table class="data"><thead><tr>${select ? '<th class="sel"><input type="checkbox" onclick="document.querySelectorAll(\'input[name=ids]\').forEach(c=>{if(c.closest(\'tr\').style.display!==\'none\')c.checked=this.checked});updSel()"></th>' : ''}<th>Publication</th><th>Post</th><th>Client</th><th>Réseaux</th><th>Contrôle IA</th><th>Validation client</th></tr></thead><tbody>
${posts.map((p) => `<tr data-href="/posts/${encodeURIComponent(p.id)}">${select ? `<td class="sel"><input type="checkbox" name="ids" value="${esc(p.id)}" form="bulk" onchange="updSel()"></td>` : ''}<td class="nowrap">${when(p.publication_date)}</td>
<td><div class="post-cell">${thumb(p)}<span>${p.text ? esc(p.text.slice(0, 90)) + (p.text.length > 90 ? '…' : '') : '<span class="muted">(aucun texte)</span>'}</span></div></td>
<td class="nowrap"><span class="who">${avatar(p.brand_label, 'xs')}${esc(p.brand_label)}</span></td><td>${nets(p)}${p.post_type ? `<span class="net light">${esc(p.post_type.toLowerCase())}</span>` : ''}</td>
<td>${pill(p.score != null ? p : null)}</td><td class="nowrap">${clientBadge(p.client_status)} ${notesBadge(p)}</td></tr>`).join('')}</tbody></table></div>`;

export function dashboard({ user, posts, brands, brandFilter, clientFilter, view, period = '', o = 0, range = {}, q, demo, aiDemo, jobs, flash, counts = {} }) {
  const base = { ...(brandFilter ? { brand: brandFilter } : {}), ...(period ? { p: period } : {}), ...(period && o ? { o } : {}) };
  const qs = (extra, b = base) => `/posts?${new URLSearchParams({ ...b, ...extra })}`;
  const seg = [['', 'Tous', counts.all], ['todo', 'À traiter', counts.todo], ...Object.entries(CLIENT_STATUS).filter(([k]) => k !== 'brouillon').map(([k, [l]]) => [`c:${k}`, l, counts[k]])];
  const cur = view === 'todo' ? 'todo' : clientFilter ? `c:${clientFilter}` : '';
  const keep = { ...(view ? { view } : {}), ...(clientFilter ? { client: clientFilter } : {}) };
  const periods = [['', 'À venir'], ['semaine', 'Semaine'], ['mois', 'Mois'], ['3mois', '3 mois']];
  const pq = (pp, oo = 0) => `/posts?${new URLSearchParams({ ...(brandFilter ? { brand: brandFilter } : {}), ...keep, ...(pp ? { p: pp } : {}), ...(pp && oo ? { o: oo } : {}) })}`;
  return layout('Posts', user, `${pageHead('Contrôle des posts', 'Choisissez une période, filtrez, cochez et lancez le contrôle IA.',
  `${brandSelect(brands, brandFilter, '/posts', { ...keep, ...(period ? { p: period } : {}) })}`)}
${demo || aiDemo ? `<div class="alert warn">${icon('alert')}Mode démo actif.</div>` : ''}
${jobsPanel(jobs)}
<div class="period-bar"><nav class="segments big">${periods.map(([k, l]) => `<a href="${pq(k)}" class="${period === k ? 'on' : ''}">${l}</a>`).join('')}</nav>
${period ? `<div class="pager"><a class="icon-btn" href="${pq(period, o - 1)}">${icon('left')}</a><b>${esc(range.label)}</b><a class="icon-btn" href="${pq(period, o + 1)}">${icon('right')}</a>${o ? `<a class="btn ghost sm" href="${pq(period)}">Actuelle</a>` : ''}</div>` : ''}
<div class="period-actions"><form method="post" action="/analyze-pending" id="bulk" data-busy="Lancement…"><input type="hidden" name="back" value=""><input type="hidden" name="brand" value="${esc(brandFilter || '')}">
<input type="hidden" name="from" value="${esc(range.from || '')}"><input type="hidden" name="to" value="${esc(range.to || '')}">
<button class="btn" id="sel-btn" name="mode" value="sel" style="display:none">${icon('sparkles')}<span>Contrôler la sélection (<b id="sel-n">0</b>)</span></button>
<button class="btn primary" name="mode" value="all" ${counts.unchecked ? '' : 'disabled'} onclick="document.querySelectorAll('input[name=ids]').forEach(c=>c.checked=false)">${icon('sparkles')}Contrôler les ${counts.unchecked || 0} non contrôlés</button></form></div></div>
<div class="panel flush"><div class="table-tools"><nav class="segments">${seg.map(([k, l, n]) => `<a href="${k === 'todo' ? qs({ view: 'todo' }) : k ? qs({ client: k.slice(2) }) : qs({})}" class="${cur === k ? 'on' : ''}">${l}${n != null ? `<span>${n}</span>` : ''}</a>`).join('')}</nav>
<div class="filter">${icon('search')}<input data-filter="table.data tbody tr" placeholder="Filtrer…" value="${esc(q || '')}"></div></div>
${posts.length ? postsTable(posts, true) : empty('posts', 'Aucun post', 'Changez de période ou de filtre, ou synchronisez Metricool.')}</div>
<script>function updSel(){const n=document.querySelectorAll('input[name=ids]:checked').length;document.getElementById('sel-n').textContent=n;document.getElementById('sel-btn').style.display=n?'':'none'}</script>`, flash, 'posts');
}

const VERDICT = { refuse: ['Refusé', 'rouge'], modifs: ['Modifs demandées', 'jaune'], valide: ['Validé', 'vert'], commentaire: ['Commentaire', 'gris'] };
const verdictBadge = (v) => { const [l, c] = VERDICT[v] || VERDICT.commentaire; return `<span class="badge ${c}"><i></i>${l}</span>`; };
const feedItem = (f, withPost = true) => `<li class="${f.is_client ? 'client' : 'team'}">${avatar(f.is_client ? (f.author || 'Client') : f.author, 'sm')}
<div class="feed-body"><div class="feed-meta"><b>${esc(f.is_client ? (f.author || 'Client') : `Équipe · ${f.author}`)}</b>${verdictBadge(f.verdict)}<span class="muted">${when(f.created_at)}${f.brand_label ? ` · ${esc(f.brand_label)}` : ''}${f.source === 'cm' ? ' · saisi dans Control' : ''}</span></div>
${f.comment ? `<div class="feed-text">${esc(f.comment)}</div>` : ''}
${withPost && f.post_id ? `<a class="feed-post" href="/posts/${encodeURIComponent(f.post_id)}">${(() => { const m = JSON.parse(f.post_media || '[]'); return m[0] ? `<img src="${esc(m[0])}" alt="" loading="lazy" onerror="this.remove()">` : ''; })()}<span>${esc((f.post_text || '(post sans texte)').slice(0, 110))}…</span></a>` : ''}</div></li>`;

const RSTATUS = { propose: ['Proposition', 'gris'], valide: ['Validée', 'vert'], rejete: ['Rejetée', 'rouge'], applique: ['Appliquée dans Metricool', 'bleu'] };
function retoucheCard(r, post) {
  const v = JSON.parse(r.verification || '{}'); const pl = JSON.parse(r.plan || '{}');
  const oldM = JSON.parse(post.media || '[]'); const newM = r.new_media ? JSON.parse(r.new_media) : null;
  const [sl, sc] = RSTATUS[r.status] || RSTATUS.propose;
  return `<div class="retouche ${r.status}"><div class="panel-head"><span class="badge ${sc}"><i></i>${sl}</span><span class="muted small">${when(r.created_at)}${r.model ? ` · ${esc(r.model)}` : ''}</span></div>
${newM ? `<div class="ba"><figure><img src="${esc(oldM[r.image_index] || '')}" alt="" onerror="this.remove()"><figcaption>Avant</figcaption></figure><figure><a href="${esc(newM[r.image_index])}" target="_blank"><img src="${esc(newM[r.image_index])}" alt=""></a><figcaption>Après</figcaption></figure></div>` : ''}
${r.new_text ? `<div class="ba-text"><div><small>Avant</small><div class="post-text">${esc(post.text || '')}</div></div><div><small>Après</small><div class="post-text new">${esc(r.new_text)}</div></div></div>` : ''}
${pl.changements?.length ? `<ul class="checks">${pl.changements.map((c) => `<li>${icon('check')}${esc(c)}</li>`).join('')}</ul>` : ''}
<div class="verif ${v.conforme ? 'ok' : 'ko'}">${icon(v.conforme ? 'check' : 'alert')}<div><b>Vérification IA : ${v.conforme ? 'conforme aux recommandations' : 'à vérifier'}</b><p>${esc(v.verdict || '')}</p>
${(v.alertes || []).map((x) => `<p class="small">⚠ ${esc(x)}</p>`).join('')}</div></div>
${r.error ? `<p class="alert error">${esc(r.error)}</p>` : ''}
<div class="row wrap">${r.status === 'propose' ? `<form method="post" action="/retouches/${r.id}/valider"><button class="btn primary sm">${icon('check')}Je valide la modification</button></form><form method="post" action="/retouches/${r.id}/rejeter"><button class="btn ghost sm">Rejeter</button></form>` : ''}
${r.status === 'valide' ? `<form method="post" action="/retouches/${r.id}/appliquer" onsubmit="return confirm('Remplacer le texte${newM ? ' et le visuel' : ''} de ce post dans Metricool ?')"><button class="btn primary sm">${icon('send')}Appliquer dans Metricool</button></form><form method="post" action="/retouches/${r.id}/rejeter"><button class="btn ghost sm">Annuler</button></form>` : ''}</div></div>`;
}

export function postPage({ user, post, brand, analysis, contestations, log, feedback = [], jobs = [], retouches = [], falReady = false, flash }) {
  const media = JSON.parse(post.media || '[]');
  const res = analysis ? JSON.parse(analysis.result) : null;
  const byId = res ? Object.fromEntries(res.criteres.map((c) => [c.id, c])) : {};
  const contestBy = {};
  for (const c of contestations) (contestBy[c.criterion] ||= []).push(c);
  const catScore = (cat) => { const l = CRITERIA.filter((c) => c.cat === cat).map((c) => byId[c.id]?.status).filter((x) => x && x !== 'na');
    return { ok: l.filter((x) => x === 'ok').length, n: l.length, bad: l.filter((x) => x === 'pas_bon').length }; };
  const groups = Object.entries(CATEGORIES).map(([cat, { label }]) => { const sc = catScore(cat);
    return `<details class="crit-group" ${sc.bad ? 'open' : ''}><summary><span>${esc(label)}</span><span class="crit-count ${sc.bad ? 'rouge' : sc.ok === sc.n ? 'vert' : 'jaune'}">${sc.ok}/${sc.n} OK</span></summary><ul class="checklist">${CRITERIA.filter((c) => c.cat === cat).map((c) => {
    const r = byId[c.id];
    return `<li class="${r ? r.status : 'none'}"><span class="st-dot"></span><div><div class="crit">${esc(c.label)}${c.blocking ? ' <span class="tag warn">bloquant</span>' : ''}</div>
${r ? `<div class="verdict">${esc(r.explication)}${r.correction ? `<div class="fix">→ ${esc(r.correction)}</div>` : ''}</div>
${(contestBy[c.id] || []).map((x) => `<div class="contest">Contesté par ${esc(x.user_name)} : ${esc(x.comment)}</div>`).join('')}
${r.status !== 'ok' && r.status !== 'na' ? `<details class="contest-form"><summary>Contester</summary><form method="post" action="/posts/${encodeURIComponent(post.id)}/contest" class="row">
<input type="hidden" name="analysis_id" value="${analysis.id}"><input type="hidden" name="criterion" value="${c.id}">
<input name="comment" required placeholder="Pourquoi l'IA se trompe ?"><button class="btn sm">Envoyer</button></form></details>` : ''}` : ''}</div><span class="st-label ${r?.status || ''}">${r ? STATUS_LABELS[r.status] : ''}</span></li>`;
  }).join('')}</ul></details>`; }).join('');
  const plan = res?.plan_action || [];
  const planText = plan.map((a, i) => `${i + 1}. ${a.ou ? `${a.ou} : ` : ''}${a.action}`).join('\n');
  const running = jobs.some((j) => j.status === 'running');
  const enc = encodeURIComponent(post.id);

  return layout('Post', user, `<a class="back" href="/posts">${icon('left')}Posts</a>
${pageHead(`<span class="who lg">${avatar(brand.label)}<span>${esc(brand.label)}<small>${when(post.publication_date)} · ${JSON.parse(post.networks || '[]').join(', ')}${post.post_type ? ` · ${esc(post.post_type.toLowerCase())}` : ''}${post.author ? ` · ${esc(post.author)}` : ''}</small></span></span>`, '',
  `${clientBadge(post.client_status)}<form method="post" action="/posts/${enc}/analyze" data-busy="Lancement…"><button class="btn primary" ${running ? 'disabled' : ''}>${icon('sparkles')}${running ? 'Analyse en cours…' : analysis ? 'Relancer le contrôle' : 'Lancer le contrôle IA'}</button></form>`)}
${jobsPanel(jobs)}
<div class="grid post-grid">
<div class="col">
<section class="panel"><div class="media">${media.map((m) => `<a href="${esc(m)}" target="_blank" rel="noopener"><img src="${esc(m)}" alt="" onerror="this.parentNode.classList.add('broken')"></a>`).join('') || empty('posts', 'Aucun visuel')}</div>
${post.text ? `<div class="post-text">${esc(post.text)}</div>` : '<p class="muted">(aucun texte)</p>'}
<div class="post-links"><a href="/clients/${encodeURIComponent(brand.blog_id)}">${icon('clients')}Compte client</a>${post.public_url ? `<a href="${esc(post.public_url)}" target="_blank" rel="noopener">${icon('external')}Post publié</a>` : ''}<span class="muted">Corrigez dans Metricool, synchronisez puis relancez le contrôle.</span></div></section>
<section class="panel"><div class="panel-head"><h2>Retours du client</h2><span class="muted">${feedback.filter((f) => f.is_client).length}</span></div>
${feedback.length ? `<ul class="feed">${feedback.map((f) => feedItem(f, false)).join('')}</ul>` : empty('message', 'Pas encore de retour', 'Les commentaires, validations et refus faits dans Metricool s’affichent ici.')}
<details class="add"><summary>${icon('plus')}Ajouter un retour reçu par téléphone, email…</summary>
<form method="post" action="/posts/${enc}/feedback" class="row"><select name="verdict"><option value="refuse">Refusé</option><option value="modifs">Modifs demandées</option><option value="valide">Validé</option><option value="commentaire">Commentaire</option></select>
<input name="comment" placeholder="Ce que le client a dit"><button class="btn sm">Enregistrer</button></form></details></section>
</div>
<div class="col">
${res ? `<section class="panel score-panel ${analysis.color}"><div class="score-big ${analysis.color}"><b>${analysis.score}</b><small>/100</small></div>
<div class="grow"><div class="score-title">${analysis.color === 'vert' ? 'Prêt à envoyer' : analysis.color === 'orange' ? 'À améliorer avant envoi' : 'À corriger avant envoi'}</div>
<p>${esc(res.resume)}</p><p class="muted small"><b>Objectif compris :</b> ${esc(res.objectif_detecte)}</p>
${res.points_forts?.length ? `<div class="chips">${res.points_forts.map((x) => `<span class="chip vert">${icon('check')}${esc(x)}</span>`).join('')}</div>` : ''}</div></section>
<section class="panel plan ${plan.length ? '' : 'ready'}"><div class="panel-head"><h2>${plan.length ? `À modifier avant l’envoi · ${plan.length}` : 'Rien à modifier'}</h2>
${plan.length ? `<button type="button" class="btn ghost sm" onclick="navigator.clipboard.writeText(this.dataset.t);this.innerHTML='Copié ✓'" data-t="${esc(planText)}">${icon('copy')}Copier</button>` : ''}</div>
<form method="post" action="/posts/${enc}/retouch" data-busy="Lancement de la retouche…">
${plan.length ? `<ol class="plan-list">${plan.map((a, i) => `<li><label class="pick"><input type="checkbox" name="points" value="${i}" ${a.niveau !== 'mineur' ? 'checked' : ''}></label><span class="lvl ${a.niveau}">${a.niveau}</span><div>${a.ou ? `<b>${esc(a.ou)}</b> · ` : ''}${esc(a.action)}</div></li>`).join('')}</ol>` : `<p class="muted">${esc(res.priorite || 'Aucune correction nécessaire.')}</p>`}
<div class="retouch-box"><input name="instruction" placeholder="Consigne en plus (facultatif) : « garder le fond, juste aligner les coussins »">
<button class="btn primary" ${running ? 'disabled' : ''}>${icon('sparkles')}Corriger avec l’IA</button></div>
<p class="muted small">Cochez les points à appliquer. Claude réécrit le texte${falReady ? ', fal.ai régénère le visuel avec le modèle le plus adapté' : ' (images : clé fal.ai à configurer)'}, puis l’IA vérifie le résultat. Rien n’est envoyé à Metricool sans votre validation.</p></form>
${res.infos_manquantes ? `<div class="hint">${icon('book')}<span>${esc(res.infos_manquantes)} <a href="/clients/${encodeURIComponent(brand.blog_id)}?tab=fiche">Compléter la fiche</a></span></div>` : ''}</section>
${retouches.length ? `<section class="panel" id="retouches"><div class="panel-head"><h2>${icon('sparkles')}Propositions de l’IA</h2></div>${retouches.map((r) => retoucheCard(r, post)).join('')}</section>` : ''}
<section class="panel"><div class="panel-head"><h2>Détail des 20 critères</h2><span class="muted small">${when(analysis.created_at)} · ${esc(analysis.model)}</span></div>${groups}
${res.skipped?.length ? `<p class="muted small">Non analysé : ${res.skipped.map(esc).join(' ; ')}</p>` : ''}</section>`
  : `<section class="panel">${empty('sparkles', 'Pas encore contrôlé', 'Lancez le contrôle IA : visuel, charte, cohérence avec le client et texte, avec la liste de ce qu’il faut modifier.')}</section>`}
<section class="panel"><div class="panel-head"><h2>Statut interne</h2></div><form method="post" action="/posts/${enc}/status" class="row wrap">
<select name="status">${Object.entries(POST_STATUS).map(([k, v]) => `<option value="${k}" ${k === post.status ? 'selected' : ''}>${v}</option>`).join('')}</select>
<input name="comment" placeholder="Commentaire (obligatoire pour une dérogation)"><button class="btn">Mettre à jour</button></form>
${log.length ? `<ul class="timeline">${log.map((l) => `<li><b>${esc(l.user_name)}</b> → ${POST_STATUS[l.status]}${l.comment ? ` : ${esc(l.comment)}` : ''}<span class="muted"> · ${when(l.created_at)}</span></li>`).join('')}</ul>` : ''}</section>
</div></div>`, flash, 'posts');
}

export function clientsPage({ user, brands }) {
  return layout('Clients', user, `${pageHead('Comptes clients', `${brands.length} clients · fiche, goûts appris, retours et journal de chacun.`,
  `<div class="filter">${icon('search')}<input data-filter="table.data tbody tr" placeholder="Filtrer les clients…"></div>`)}
<div class="panel flush"><div class="table-wrap"><table class="data"><thead><tr><th>Client</th><th>Fiche</th><th>En attente</th><th>Refusés</th><th>Non lus</th><th>Apprentissages</th><th></th></tr></thead><tbody>
${brands.map((b) => `<tr data-href="/clients/${encodeURIComponent(b.blog_id)}"><td><span class="who">${avatar(b.label, 'sm')}<b>${esc(b.label)}</b></span></td>
<td><div class="progress"><span style="width:${b.completion}%" class="${b.completion < 40 ? 'low' : b.completion < 80 ? 'mid' : 'high'}"></span></div><small class="muted">${b.completion} %</small></td>
<td>${b.attente ? `<span class="badge jaune"><i></i>${b.attente}</span>` : '<span class="muted">—</span>'}</td><td>${b.refuse ? `<span class="badge rouge"><i></i>${b.refuse}</span>` : '<span class="muted">—</span>'}</td>
<td>${b.unread ? `<span class="notes unread">${icon('message')}${b.unread}</span>` : '<span class="muted">—</span>'}</td>
<td>${b.learnings || 0}${b.insight ? ' <span class="chip bleu sm">historique analysé</span>' : ''}</td>
<td class="right"><a class="btn ghost sm" href="/planning?brand=${encodeURIComponent(b.blog_id)}">${icon('calendar')}</a></td></tr>`).join('')}</tbody></table></div></div>`, null, 'clients');
}

const KIND = { aime: ['Aime', 'vert'], aime_pas: ['N’aime pas', 'rouge'], regle: ['Règle', 'bleu'], info: ['Info', 'gris'] };

export function clientPage({ user, brand, profile, proposal, insight, learnings, feedback, stats, jobs, tab, flash }) {
  const enc = encodeURIComponent(brand.blog_id);
  const nFb = feedback.filter((f) => f.is_client).length;
  const filled = PROFILE_FIELDS.filter(([k]) => String(profile[k] || '').trim()).length;
  const tabs = [['apercu', 'Aperçu'], ['apprentissages', 'Goûts et journal', learnings.length], ['retours', 'Retours client', nFb], ['fiche', 'Fiche écosystème', `${Math.round((filled / PROFILE_FIELDS.length) * 100)} %`]];
  const running = (k) => jobs.some((j) => j.kind === k && j.status === 'running');
  const ins = insight?.data;
  const likes = [...(ins?.aime || []).map((x) => ({ text: x.point, why: x.preuve, src: 'historique' })), ...learnings.filter((l) => l.kind === 'aime').map((l) => ({ text: l.text, why: l.why, src: l.source, id: l.id }))];
  const dislikes = [...(ins?.aime_pas || []).map((x) => ({ text: x.point, why: x.preuve, src: 'historique' })), ...learnings.filter((l) => l.kind === 'aime_pas').map((l) => ({ text: l.text, why: l.why, src: l.source, id: l.id }))];
  const li = (x) => `<li><div>${esc(x.text)}${x.why ? `<small>${esc(x.why)}</small>` : ''}</div><span class="src">${esc(x.src || '')}</span>${x.id ? `<form method="post" action="/clients/${enc}/learnings/${x.id}/archive"><button class="icon-btn sm" title="Archiver">${icon('x')}</button></form>` : ''}</li>`;
  const board = `<div class="grid two"><section class="panel likes"><div class="panel-head"><h2>${icon('thumbup')}Ce que le client aime</h2><span class="muted">${likes.length}</span></div><ul class="board-list">${likes.map(li).join('') || `<li class="muted">Rien encore. Lancez l’analyse de l’historique.</li>`}</ul></section>
<section class="panel dislikes"><div class="panel-head"><h2>${icon('thumbdown')}Ce qu’il n’aime pas</h2><span class="muted">${dislikes.length}</span></div><ul class="board-list">${dislikes.map(li).join('') || '<li class="muted">Rien encore.</li>'}</ul></section></div>`;

  const actions = `<form method="post" action="/clients/${enc}/research" data-busy="Lancement…"><button class="btn" ${running('research') ? 'disabled' : ''}>${icon('sparkles')}Remplir la fiche avec l’IA</button></form>
<form method="post" action="/clients/${enc}/history" data-busy="Lancement…" class="btn-group"><select name="months"><option value="1">1 mois</option><option value="3" selected>3 mois</option><option value="6">6 mois</option><option value="12">12 mois</option></select>
<button class="btn primary" ${running('history') ? 'disabled' : ''}>${icon('chart')}Analyser l’historique</button></form>
<a class="icon-btn" title="Export Obsidian (.md)" href="/clients/${enc}/export.md">${icon('download')}</a>`;

  let body = '';
  if (tab === 'apprentissages') {
    body = `${board}
${ins ? `<section class="panel"><div class="panel-head"><h2>Analyse de l’historique · ${insight.months} mois</h2><span class="chip ${ins.fiabilite === 'bonne' ? 'vert' : ins.fiabilite === 'moyenne' ? 'jaune' : 'gris'}">fiabilité ${esc(ins.fiabilite)}</span></div>
<p class="lead">${esc(ins.synthese)}</p><p class="muted small">${insight.stats?.published ?? 0} posts publiés · ${insight.stats?.feedback ?? 0} retours client · ${insight.stats?.refusals ?? 0} refus · ${when(insight.created_at)} · ${esc(ins.fiabilite_raison)}</p>
<div class="grid three"><div class="sub-card"><h3>Formats qui marchent</h3><ul>${ins.formats_gagnants.map((x) => `<li>${esc(x)}</li>`).join('') || '<li class="muted">—</li>'}</ul></div>
<div class="sub-card"><h3>Sujets qui marchent</h3><ul>${ins.sujets_gagnants.map((x) => `<li>${esc(x)}</li>`).join('') || '<li class="muted">—</li>'}</ul></div>
<div class="sub-card"><h3>Meilleurs moments</h3><p>${esc(ins.moments || '—')}</p></div></div>
<h3>Recommandations</h3><ul class="checks">${ins.recommandations.map((r) => `<li>${icon('check')}${esc(r)}</li>`).join('')}</ul>
${ins.ajouts_fiche?.length ? `<h3>À ajouter à la fiche ?</h3><ul class="suggest">${ins.ajouts_fiche.map((a) => `<li><div><b>${esc(PROFILE_FIELDS.find(([k]) => k === a.champ)?.[1] || a.champ)}</b><span>${esc(a.texte)}</span></div>
<form method="post" action="/clients/${enc}/append"><input type="hidden" name="field" value="${esc(a.champ)}"><input type="hidden" name="text" value="${esc(a.texte)}"><button class="btn sm">${icon('plus')}Ajouter</button></form></li>`).join('')}</ul>` : ''}</section>` : ''}
<section class="panel"><div class="panel-head"><h2>${icon('book')}Journal d’apprentissage</h2><span class="muted small">Chaque refus ou commentaire devient une règle utilisée au prochain contrôle.</span></div>
<form method="post" action="/clients/${enc}/learnings" class="row add-row"><select name="kind"><option value="aime_pas">N’aime pas</option><option value="aime">Aime</option><option value="regle">Règle</option><option value="info">Info</option></select>
<input name="text" required placeholder="Ex. : pas de photo de salle vide"><input name="why" placeholder="Pourquoi (facultatif)"><button class="btn primary sm">${icon('plus')}Ajouter</button></form>
<ul class="journal">${learnings.map((l) => `<li><span class="badge ${KIND[l.kind][1]}"><i></i>${KIND[l.kind][0]}</span><div class="grow">${esc(l.text)}${l.why ? `<small>${esc(l.why)}</small>` : ''}</div>
<span class="muted small">${esc(l.source || '')} · ${when(l.created_at)}${l.post_id ? ` · <a href="/posts/${encodeURIComponent(l.post_id)}">post</a>` : ''}</span>
<form method="post" action="/clients/${enc}/learnings/${l.id}/archive"><button class="icon-btn sm" title="Archiver">${icon('x')}</button></form></li>`).join('') || `<li>${empty('book', 'Journal vide', 'Les enseignements apparaîtront ici après les premiers retours du client.')}</li>`}</ul></section>`;
  } else if (tab === 'retours') {
    body = `<section class="panel"><div class="panel-head"><h2>Tous les retours</h2><span class="muted small">Metricool + saisis dans Control</span></div>
${feedback.length ? `<ul class="feed">${feedback.map((f) => feedItem(f)).join('')}</ul>` : empty('message', 'Aucun retour', 'Synchronisez, ou analysez l’historique pour récupérer les mois passés.')}</section>`;
  } else if (tab === 'fiche') {
    const changed = (k) => proposal && String(proposal.champs?.[k] || '').trim() !== String(profile[k] || '').trim();
    const val = (k) => (proposal ? proposal.champs?.[k] ?? profile[k] : profile[k]) || '';
    body = `${proposal ? `<section class="panel proposal"><div class="panel-head"><h2>${icon('sparkles')}Proposition de l’IA</h2><a class="btn ghost sm" href="/clients/${enc}?tab=fiche">Ignorer</a></div>
<p>${esc(proposal.resume)}</p><p class="small">Les champs modifiés sont surlignés en violet. <b>Rien n’est enregistré</b> tant que vous ne cliquez pas sur « Enregistrer la fiche ».</p>
${proposal.a_verifier?.length ? `<div class="hint">${icon('alert')}<span><b>À vérifier :</b> ${proposal.a_verifier.map(esc).join(' · ')}</span></div>` : ''}
${proposal.sources?.length ? `<details class="small"><summary>${proposal.sources.length} source(s)</summary><ul>${proposal.sources.map((u) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a></li>`).join('')}</ul></details>` : ''}</section>` : ''}
<form method="post" action="/clients/${enc}" class="panel profile"><div class="profile-grid">${PROFILE_FIELDS.map(([k, label, help, ph]) => `<label class="${changed(k) ? 'changed' : ''}"><span class="lbl">${esc(label)}${changed(k) ? ' <span class="chip violet sm">IA</span>' : ''}</span><small>${esc(help)}</small>
<textarea name="${k}" rows="3" placeholder="Exemple : ${esc(ph)}">${esc(val(k))}</textarea></label>`).join('')}</div>
<div class="form-foot"><button class="btn primary">Enregistrer la fiche</button></div></form>`;
  } else {
    const recent = feedback.filter((f) => f.is_client).slice(0, 5);
    body = `<div class="kpis five">${kpi('posts', stats.total, 'posts suivis')}${kpi('clock', stats.attente, 'en attente client', 'jaune')}${kpi('x', stats.refuse, 'refusés', 'rouge')}${kpi('check', stats.valide, 'validés', 'vert')}${kpi('send', stats.publie, 'publiés', 'bleu')}</div>
${board}
<section class="panel"><div class="panel-head"><h2>Derniers retours du client</h2><a class="link" href="/clients/${enc}?tab=retours">Tout voir</a></div>
${recent.length ? `<ul class="feed">${recent.map((f) => feedItem(f)).join('')}</ul>` : empty('message', 'Aucun retour')}</section>`;
  }
  return layout(brand.label, user, `<a class="back" href="/clients">${icon('left')}Clients</a>
<div class="client-hero">${avatar(brand.label, 'xl')}<div class="grow"><h1>${esc(brand.label)}</h1><div class="hero-links"><a href="/posts?brand=${enc}">${icon('posts')}Posts</a><a href="/planning?brand=${enc}">${icon('calendar')}Planning</a><a href="/stats?brand=${enc}">${icon('chart')}Statistiques</a></div></div><div class="page-actions">${actions}</div></div>
${jobsPanel(jobs)}
<nav class="tabs">${tabs.map(([k, l, n]) => `<a href="/clients/${enc}?tab=${k}" class="${tab === k ? 'on' : ''}">${l}${n != null && n !== '' ? `<span>${n}</span>` : ''}</a>`).join('')}</nav>
${body}`, flash, 'clients');
}

export function planningPage({ user, brands, brandFilter, posts, monday, week, flash }) {
  const days = Array.from({ length: 7 }, (_, i) => new Date(monday.getTime() + i * 864e5));
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const byDay = {};
  for (const p of posts) (byDay[String(p.publication_date).slice(0, 10)] ||= []).push(p);
  const q = (w) => `/planning?${new URLSearchParams({ ...(brandFilter ? { brand: brandFilter } : {}), w })}`;
  const title = `${days[0].toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} – ${days[6].toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const today = key(new Date());
  return layout('Planning', user, `${pageHead('Planning', `${posts.length} post${posts.length > 1 ? 's' : ''} cette semaine-là`,
  `${brandSelect(brands, brandFilter, '/planning', { w: week })}<div class="pager"><a class="icon-btn" href="${q(week - 1)}">${icon('left')}</a><b>${title}</b><a class="icon-btn" href="${q(week + 1)}">${icon('right')}</a></div>${week ? `<a class="btn ghost sm" href="${q(0)}">Aujourd’hui</a>` : ''}`)}
<div class="legend">${Object.entries(CLIENT_STATUS).filter(([k]) => k !== 'brouillon').map(([, [l, c]]) => `<span class="badge ${c}"><i></i>${l}</span>`).join('')}</div>
<div class="week">${days.map((d) => `<div class="day ${key(d) === today ? 'today' : ''}"><div class="day-head"><span>${d.toLocaleDateString('fr-FR', { weekday: 'short' })}</span><b>${d.getDate()}</b><small>${(byDay[key(d)] || []).length || ''}</small></div>
${(byDay[key(d)] || []).map((p) => `<a class="pcard st-${p.client_status}" href="/posts/${encodeURIComponent(p.id)}">${thumb(p, 'pc-img')}<div class="pc-body">
<div class="pc-time">${String(p.publication_date).slice(11, 16)} · ${JSON.parse(p.networks || '[]').join(', ')}</div>${brandFilter ? '' : `<div class="pc-brand">${esc(p.brand_label)}</div>`}
<div class="pc-text">${esc((p.text || '(aucun texte)').slice(0, 60))}</div><div class="pc-badges">${pill(p.score != null ? p : null)}${notesBadge(p)}</div></div></a>`).join('') || '<div class="empty-day"></div>'}</div>`).join('')}</div>`, flash, 'planning');
}

/** Statistiques CM : volumes de la semaine / du mois, par client et par CM. */
export function statsPage({ user, brands, brandFilter, m, monthLabel, weekLabel, totals, perClient, perCm, weeks, flash }) {
  const q = (mm) => `/stats?${new URLSearchParams({ ...(brandFilter ? { brand: brandFilter } : {}), m: mm })}`;
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const max = Math.max(1, ...weeks.map((w) => w.prevus));
  const row = (r, label) => `<tr><td>${label}</td><td class="num">${r.semaine || 0}</td><td class="num"><b>${r.mois || 0}</b></td><td class="num">${r.publies || 0}</td><td class="num">${r.attente ? `<span class="badge jaune"><i></i>${r.attente}</span>` : 0}</td>
<td class="num">${r.valides || 0}</td><td class="num">${r.refuses ? `<span class="badge rouge"><i></i>${r.refuses}</span>` : 0}</td><td><div class="progress sm"><span class="${pct(r.analyses, r.mois) < 40 ? 'low' : pct(r.analyses, r.mois) < 80 ? 'mid' : 'high'}" style="width:${pct(r.analyses || 0, r.mois || 0)}%"></span></div><small class="muted">${pct(r.analyses || 0, r.mois || 0)} %</small></td><td class="num">${r.score != null ? pill({ score: Math.round(r.score), color: r.score >= 80 ? 'vert' : r.score >= 60 ? 'orange' : 'rouge' }) : '—'}</td></tr>`;
  const head = (first) => `<thead><tr><th>${first}</th><th class="num">Semaine</th><th class="num">Mois</th><th class="num">Publiés</th><th class="num">Attente</th><th class="num">Validés</th><th class="num">Refusés</th><th>Contrôlés IA</th><th class="num">Score moyen</th></tr></thead>`;
  return layout('Statistiques', user, `${pageHead('Statistiques', `Activité CM · semaine du ${esc(weekLabel)}`,
  `${brandSelect(brands, brandFilter, '/stats', { m })}<div class="pager"><a class="icon-btn" href="${q(m - 1)}">${icon('left')}</a><b class="cap">${esc(monthLabel)}</b><a class="icon-btn" href="${q(m + 1)}">${icon('right')}</a></div>`)}
<div class="kpis">${kpi('calendar', totals.semaine, 'prévus cette semaine')}${kpi('posts', totals.mois, `prévus en ${esc(monthLabel)}`)}${kpi('send', totals.publies, 'publiés', 'bleu')}
${kpi('clock', totals.attente, 'en attente client', 'jaune')}${kpi('x', totals.refuses, 'refusés', 'rouge')}${kpi('sparkles', `${pct(totals.analyses || 0, totals.mois || 0)} %`, `contrôlés · score ${totals.score != null ? Math.round(totals.score) : '—'}`, 'vert')}</div>
<section class="panel"><div class="panel-head"><h2>Volume par semaine</h2><div class="legend"><i class="sw all"></i>prévus <i class="sw pub"></i>publiés</div></div>
<div class="bars">${weeks.map((w) => `<div class="bar-col ${w.current ? 'cur' : ''}" title="${w.prevus} prévus, ${w.publies} publiés"><small class="bar-n">${w.prevus || ''}</small>
<div class="bar-wrap"><span class="b-all" style="height:${(w.prevus / max) * 100}%"></span><span class="b-pub" style="height:${(w.publies / max) * 100}%"></span></div><small>${esc(w.label)}</small></div>`).join('')}</div></section>
<section class="panel flush"><div class="panel-head pad"><h2>Par client</h2><div class="filter">${icon('search')}<input data-filter="#t-clients tbody tr" placeholder="Filtrer…"></div></div><div class="table-wrap"><table class="data" id="t-clients">${head('Client')}<tbody>
${perClient.map((r) => row(r, `<a class="who" href="/clients/${encodeURIComponent(r.blog_id)}">${avatar(r.label, 'xs')}${esc(r.label)}</a>`)).join('') || '<tr><td colspan="9" class="muted">Aucun post sur la période.</td></tr>'}</tbody></table></div></section>
<section class="panel flush"><div class="panel-head pad"><h2>Par CM</h2><span class="muted small">Auteur du post dans Metricool</span></div><div class="table-wrap"><table class="data">${head('CM')}<tbody>
${perCm.map((r) => row(r, `<span class="who">${avatar(r.author || '?', 'xs')}${esc(r.author || 'Inconnu')}</span>`)).join('') || '<tr><td colspan="9" class="muted">Aucun post sur la période.</td></tr>'}</tbody></table></div></section>`, flash, 'stats');
}

const ROLE_LABELS = { cm: 'CM', responsable: 'Responsable', admin: 'Admin' };
const roleSelect = (cur) => Object.entries(ROLE_LABELS).map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`).join('');
const brandChecks = (brands, checked = []) => `<div class="checks-box">${brands.map((b) => `<label class="chk"><input type="checkbox" name="brands" value="${esc(b.blog_id)}" ${checked.includes(b.blog_id) ? 'checked' : ''}> ${esc(b.label)}</label>`).join('') || '<span class="muted small">Aucun client synchronisé.</span>'}</div>`;
const fmtDay = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

export function usersPage({ user, users, invitations = [], link, brands, flash }) {
  const linkBox = link ? `<div class="alert info">${icon('send')}<div class="grow"><b>${link.kind === 'reset' ? 'Lien de réinitialisation' : 'Lien d’invitation'} pour ${esc(link.email)}</b>
<p class="small">À envoyer à la personne. Valable 7 jours, une seule fois. Il ne sera plus affiché ensuite.</p>
<div class="row"><input id="invlink" value="${esc(link.url)}" readonly onclick="this.select()"><button type="button" class="btn primary" onclick="navigator.clipboard.writeText(document.getElementById('invlink').value);this.textContent='Copié ✓'">Copier</button></div></div></div>` : '';
  return layout('Équipe', user, `${pageHead('Équipe', `${users.filter((u) => u.active).length} membre(s) actif(s)`)}${linkBox}
<section class="panel flush"><div class="table-wrap"><table class="data"><thead><tr><th>Membre</th><th>Rôle</th><th>Clients affectés</th><th class="right">Accès</th></tr></thead><tbody>
${users.map((u) => `<tr class="${u.active ? '' : 'inactive'}"><td><span class="who">${avatar(u.name, 'sm')}<span><b>${esc(u.name)}</b>${u.active ? '' : ' <span class="chip gris sm">désactivé</span>'}<small class="block muted">${esc(u.email)}</small></span></span></td>
<td><form method="post" action="/admin/users/${u.id}/role"><select name="role" onchange="this.form.submit()">${roleSelect(u.role)}</select></form></td>
<td>${u.role === 'cm' ? `<details class="assign"><summary>${u.brands.length} client(s)</summary><form method="post" action="/admin/users/${u.id}/brands">${brandChecks(brands, u.brands)}
<button class="btn sm">Enregistrer</button></form></details>` : '<span class="muted small">Tous les clients</span>'}</td>
<td class="right nowrap"><form method="post" action="/admin/users/${u.id}/reset" class="inline"><button class="btn ghost sm">Nouveau mot de passe</button></form>
${u.id === user.id ? '' : `<form method="post" action="/admin/users/${u.id}/active" class="inline"><button class="btn ghost sm">${u.active ? 'Désactiver' : 'Réactiver'}</button></form>`}</td></tr>`).join('')}</tbody></table></div></section>
${invitations.length ? `<section class="panel flush"><div class="panel-head pad"><h2>Invitations en attente</h2></div><div class="table-wrap"><table class="data"><tbody>${invitations.map((i) => `<tr><td><span class="who">${avatar(i.name || i.email, 'sm')}<span><b>${esc(i.name || '')}</b><small class="block muted">${esc(i.email)}</small></span></span></td><td>${ROLE_LABELS[i.role] || ''}</td><td class="muted small">expire le ${fmtDay(i.expires_at)}</td>
<td class="right"><form method="post" action="/admin/invitations/${i.id}/revoke" class="inline"><button class="btn ghost sm">Annuler</button></form></td></tr>`).join('')}</tbody></table></div></section>` : ''}
<div class="grid two">
<form method="post" action="/admin/invitations" class="panel stack"><h2>${icon('send')}Inviter par lien</h2>
<p class="muted small">La personne choisit elle-même son mot de passe.</p>
<label>Email<input type="email" name="email" required></label><label>Nom (facultatif)<input name="name" placeholder="Prénom Nom"></label>
<label>Rôle<select name="role">${roleSelect('cm')}</select></label>
<label>Clients (pour une CM)${brandChecks(brands)}</label><button class="btn primary">Créer le lien d’invitation</button></form>
<form method="post" action="/admin/users" class="panel stack"><h2>${icon('user')}Ajouter avec un mot de passe</h2>
<p class="muted small">Vous fixez le mot de passe et le transmettez vous-même.</p>
<label>Nom<input name="name" placeholder="Prénom Nom" required></label><label>Email<input type="email" name="email" required></label>
<label>Mot de passe (10 caractères min.)<input type="password" name="password" minlength="10" required autocomplete="new-password"></label>
<label>Rôle<select name="role">${roleSelect('cm')}</select></label>
<label>Clients (pour une CM)${brandChecks(brands)}</label><button class="btn primary">Créer le compte</button></form></div>
<p class="muted small">CM : voit uniquement ses clients. Responsable : voit tout et peut valider un post rouge. Admin : gère aussi l’équipe.</p>`, flash, 'team');
}

export function invitePage({ inv, error }) {
  if (!inv) return layout('Lien invalide', null, authCard(`<h1>Lien expiré</h1><p class="muted">Ce lien n’est plus valable (déjà utilisé ou expiré). Demandez un nouveau lien à votre administrateur.</p><a class="btn primary block" href="/login">Se connecter</a>`));
  const reset = inv.kind === 'reset';
  return layout(reset ? 'Nouveau mot de passe' : 'Invitation', null, authCard(`<form method="post" class="stack">
<h1>${reset ? 'Nouveau mot de passe' : 'Bienvenue'}</h1><p class="muted">${reset ? 'Choisissez un nouveau mot de passe' : 'Créez votre compte Control CM'} pour <b>${esc(inv.email)}</b>.</p>
${error ? `<p class="alert error">${esc(error)}</p>` : ''}
${reset ? '' : `<label>Nom<input name="name" value="${esc(inv.name || '')}" required></label>`}
<label>Mot de passe (10 caractères min.)<input type="password" name="password" minlength="10" required autocomplete="new-password" autofocus></label>
<label>Confirmer le mot de passe<input type="password" name="password2" minlength="10" required autocomplete="new-password"></label>
<button class="btn primary block">${reset ? 'Enregistrer' : 'Créer mon compte'}</button></form>`));
}

export function accountPage({ user, error, flash }) {
  return layout('Mon compte', user, `${pageHead('Mon compte')}<div class="grid two"><section class="panel"><div class="who lg">${avatar(user.name, 'xl')}<span><b>${esc(user.name)}</b><small>${esc(user.email)} · ${ROLE_LABELS[user.role]}</small></span></div></section>
<form method="post" action="/account" class="panel stack"><h2>Changer le mot de passe</h2>${error ? `<p class="alert error">${esc(error)}</p>` : ''}
<label>Mot de passe actuel<input type="password" name="current" required autocomplete="current-password"></label>
<label>Nouveau mot de passe (10 caractères min.)<input type="password" name="password" minlength="10" required autocomplete="new-password"></label>
<label>Confirmer<input type="password" name="password2" minlength="10" required autocomplete="new-password"></label>
<button class="btn primary">Changer le mot de passe</button></form></div>`, flash, 'account');
}

/** Markdown léger (titres, gras, listes, liens internes ou https) pour les réponses de Lynx. */
export function md(src) {
  const inline = (t) => esc(t)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\(((?:\/|https:\/\/)[^)\s]+)\)/g, (m, l, u) => `<a href="${u}"${u.startsWith('/') ? '' : ' target="_blank" rel="noopener"'}>${l}</a>`);
  const out = []; let list = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of String(src || '').split('\n')) {
    const line = raw.trimEnd();
    let m;
    if (!line.trim()) { close(); continue; }
    if ((m = line.match(/^(#{1,4})\s+(.*)/))) { close(); out.push(`<h${Math.min(6, m[1].length + 2)}>${inline(m[2])}</h${Math.min(6, m[1].length + 2)}>`); continue; }
    if ((m = line.match(/^\s*[-*•]\s+(.*)/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    if (/^---+$/.test(line.trim())) { close(); out.push('<hr>'); continue; }
    close(); out.push(`<p>${inline(line)}</p>`);
  }
  close();
  return out.join('');
}

const LYNX_SUGGESTIONS = [
  'Vérifie tous les posts de cette semaine et dis-moi lesquels revoir avant envoi',
  'Contrôle les posts de la semaine prochaine qui ne sont pas encore contrôlés',
  'Résume les retours clients du mois et ce qu’on doit en retenir',
  'Quels clients ont le plus de posts refusés ou en attente ce mois-ci ?',
];

/** Lynx, l'assistant IA : conversations, chat et suggestions. */
export function lynxPage({ user, convs, conv, msgs, jobs, prompt, flash }) {
  const running = jobs.some((j) => j.status === 'running');
  const input = `<form method="post" action="/lynx/send" class="lynx-input" data-busy="Lynx réfléchit…">${conv ? `<input type="hidden" name="c" value="${conv.id}">` : ''}
<textarea name="text" rows="2" placeholder="Demandez à Lynx : « vérifie les posts de cette semaine »…" required ${running ? 'disabled' : ''} onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();this.form.requestSubmit()}">${esc(prompt || conv?.draft || '')}</textarea>
<button class="btn primary" ${running ? 'disabled' : ''}>${icon('send')}</button></form>`;
  const welcome = `<div class="lynx-welcome"><div class="lynx-logo">${icon('lynx')}</div><h1>Lynx</h1><p class="muted">L’œil de l’agence. Lynx contrôle les posts, lit les retours clients et ce qu’on sait de chaque client, puis vous dit quoi revoir.</p>
<div class="lynx-sugg">${LYNX_SUGGESTIONS.map((q) => `<form method="post" action="/lynx/send" data-busy="Envoi…"><input type="hidden" name="text" value="${esc(q)}"><button class="sugg">${icon('sparkles')}<span>${esc(q)}</span></button></form>`).join('')}</div></div>`;
  return layout('Lynx', user, `<div class="lynx">
<aside class="lynx-side"><a class="btn primary block" href="/lynx">${icon('plus')}Nouvelle conversation</a>
<div class="nav-label dark">Conversations</div><ul>${convs.map((c) => `<li class="${conv?.id === c.id ? 'on' : ''}"><a href="/lynx?c=${c.id}"><span>${esc(c.title || 'Sans titre')}</span><small>${when(c.updated_at)}</small></a></li>`).join('') || '<li class="muted small">Aucune conversation.</li>'}</ul></aside>
<section class="lynx-main">${conv ? `<div class="lynx-head"><h2>${icon('lynx')}${esc(conv.title || 'Conversation')}</h2><form method="post" action="/lynx/${conv.id}/delete" onsubmit="return confirm('Supprimer cette conversation ?')"><button class="icon-btn sm" title="Supprimer">${icon('x')}</button></form></div>` : ''}
<div class="lynx-thread" id="thread">${conv ? msgs.map((m) => m.role === 'user' ? `<div class="msg me"><div class="bubble">${esc(m.text)}</div></div>`
    : `<div class="msg bot"><span class="bot-av">${icon('lynx')}</span><div class="bubble">${m.tools?.length ? `<div class="tools">${m.tools.map((t) => `<span class="chip sm">${icon('check')}${esc(t)}</span>`).join('')}</div>` : ''}<div class="md">${md(m.text) || '<p class="muted">…</p>'}</div></div></div>`).join('')
    + (running ? `<div class="msg bot"><span class="bot-av">${icon('lynx')}</span><div class="bubble typing"><span></span><span></span><span></span></div></div>` : '')
    + (conv.error ? `<div class="alert error">${icon('alert')}Lynx n’a pas pu répondre : ${esc(conv.error)}. Votre message est remis dans la zone de saisie.</div>` : '') : welcome}</div>
${input}<p class="lynx-note muted small">Lynx contrôle et recommande, il ne modifie rien dans Metricool. Les contrôles lancés coûtent environ 40 s par post.</p></section></div>
${jobsPanel(jobs.filter((j) => j.status !== 'done'))}<script>const t=document.getElementById('thread');if(t)t.scrollTop=t.scrollHeight</script>`, flash, 'lynx');
}
