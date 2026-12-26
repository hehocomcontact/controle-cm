// Écrans « Programmation » : préparation d'un lot de posts et envoi dans Metricool.
import { esc, icon, avatar, layout, pageHead, jobsPanel, when, empty, clientBadge } from './views.js';
import { FORMATS } from './editorial.js';

const STATUT = { pret: ['À envoyer', 'gris'], envoi: ['Envoi en cours', 'jaune'], brouillon: ['Brouillon dans Metricool', 'bleu'], programme: ['Programmé', 'vert'], inconnu: ['À vérifier', 'rouge'] };
const monthLabel = (m) => new Date(`${m}-15`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
const assetThumb = (a) => (a.kind === 'video' && !a.thumb ? `<span class="pg-vid">${icon('posts')}</span>` : `<img src="${esc(a.thumb || a.url)}" alt="" loading="lazy">`);
export const userOptions = (users, current, none = 'Personne') => `<option value="">${none}</option>${users.map((u) => `<option value="${u.id}" ${u.id === current ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}`;

export function programmingListPage({ user, brands, batches, plans, brand, jobs, flash }) {
  return layout('Programmation', user, `${pageHead('Programmation', 'Donnez un planning et des visuels : Control prépare les posts, vous relisez, ils partent dans Metricool.')}
${jobsPanel(jobs)}
<section class="panel"><div class="panel-head"><h2>${icon('plus')}Préparer des posts</h2></div>
<form method="post" action="/programmation" enctype="multipart/form-data" class="pg-new" data-busy="Envoi des fichiers…">
<div class="pg-cols"><div><label class="stack"><span class="lbl">Client</span><select name="blog_id" required id="pg-brand"><option value="">Choisir…</option>${brands.map((b) => `<option value="${esc(b.blog_id)}" ${b.blog_id === brand ? 'selected' : ''}>${esc(b.label)}</option>`).join('')}</select></label>
<label class="stack"><span class="lbl">Planning fait dans Control</span><select name="plan_id" id="pg-plan"><option value="">Aucun, je colle mon PE</option>${plans.map((p) => `<option value="${p.id}" data-brand="${esc(p.blog_id)}">${esc(monthLabel(p.month))} · ${p.n} post(s) à envoyer</option>`).join('')}</select></label>
<label class="stack" id="pg-paste"><span class="lbl">PE copié depuis Google Sheets</span><textarea name="pasted" rows="8" placeholder="Sélectionnez les lignes dans Google Sheets, titres de colonnes compris, puis collez ici."></textarea></label></div>
<div><label class="dropzone">${icon('download')}<b>Visuels du mois</b><small>JPG, PNG, WEBP, MP4, MOV · 50 fichiers maximum</small><input type="file" name="files" multiple accept="image/*,video/mp4,video/quicktime,video/webm"></label>
<p class="muted small">Un nom de fichier avec la date ou le sujet (« 12-03 carrousel 1.jpg ») donne une association plus sûre.</p>
<label class="pg-check"><input type="checkbox" name="use_library" value="1"> Chercher aussi dans la médiathèque du client</label></div></div>
<div class="form-foot"><button class="btn primary">${icon('sparkles')}Préparer les posts</button></div></form></section>
<div class="panel flush">${batches.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Client</th><th>Source</th><th>Posts envoyés</th><th>Créé</th></tr></thead><tbody>${batches.map((b) => `<tr data-href="/programmation/${b.id}">
<td><span class="who">${avatar(b.brand_label, 'xs')}<a href="/programmation/${b.id}">${esc(b.brand_label)}</a></span></td><td>${esc(b.label)}</td><td>${b.sent || 0} sur ${b.n}</td><td class="muted">${when(b.created_at)}${b.author ? ` · ${esc(b.author)}` : ''}</td></tr>`).join('')}</tbody></table></div>` : empty('send', 'Aucun lot pour le moment', 'Les posts préparés apparaîtront ici.')}</div>
<script>(function(){const b=document.getElementById('pg-brand'),p=document.getElementById('pg-plan'),t=document.getElementById('pg-paste');
function upd(){for(const o of p.options)if(o.value)o.hidden=o.disabled=o.dataset.brand!==b.value;if(p.selectedOptions[0].disabled)p.value='';t.style.display=p.value?'none':''}
b.onchange=p.onchange=upd;upd()})()</script>`, flash, 'programmation');
}

const checksHtml = ({ draft, program }, warn) => [...draft.map((x) => `<li class="ko">${icon('x')}${esc(x)}</li>`), ...program.map((x) => `<li class="mid">${icon('alert')}${esc(x)}</li>`), ...(warn ? [`<li>${icon('calendar')}${esc(warn)}</li>`] : [])].join('')
  || `<li class="ok">${icon('check')}Prêt à programmer</li>`;

function rowCard({ batch, row, assets, networks, users }) {
  const d = row.data; const [l, c] = STATUT[row.statut]; const base = `/programmation/${batch.id}/lignes/${row.id}`; const open = row.statut === 'pret';
  const nets = [...new Set([...networks, ...d.reseaux])];
  const head = `<div class="idea-head">${open ? `<input type="checkbox" name="ids" value="${row.id}" form="pg-send" aria-label="Sélectionner ce post" ${row.checks.draft.length ? '' : 'checked'}>` : ''}<b class="grow">${esc(d.titre || '(sans titre)')}</b><span class="badge ${c}"><i></i>${l}</span></div>`;
  const thumbs = row.media.map((a) => `<button type="button" class="pg-thumb" data-id="${a.id}" title="Retirer : ${esc(a.name || '')}">${assetThumb(a)}</button>`).join('');
  if (!open) return `<article class="idea" id="ligne-${row.id}">${head}<div class="pg-sent"><div class="pg-thumbs">${row.media.map((a) => `<span class="pg-thumb">${assetThumb(a)}</span>`).join('')}</div>
<div class="grow"><p class="small muted">${d.date ? when(`${d.date}T${d.heure}`) : 'Sans date'} · ${d.reseaux.map(esc).join(', ')} · ${esc(d.format)}</p><p class="pg-text">${esc(d.texte)}</p>
${row.error ? `<div class="alert warn">${icon('alert')}${esc(row.error)}</div>` : ''}
${row.statut === 'inconnu' ? `<div class="row"><form method="post" action="${base}/reprendre"><button class="btn sm">Il n’y est pas, le remettre à envoyer</button></form><form method="post" action="${base}/supprimer"><button class="btn ghost sm">Il y est, retirer la ligne</button></form></div>` : ''}</div></div></article>`;
  return `<article class="idea" id="ligne-${row.id}">${head}
<form class="pg-row" method="post" action="${base}"><input type="hidden" name="asset_ids" value="${d.asset_ids.join(',')}">
<div class="pg-media"><div class="pg-thumbs">${thumbs}</div><details class="pg-pick"><summary>${icon('plus')}Choisir les visuels</summary><div class="pg-lib">${assets.map((a) => `<button type="button" data-id="${a.id}" title="${esc(a.name || a.description || '')}">${assetThumb(a)}</button>`).join('') || '<span class="muted small">Médiathèque vide</span>'}</div></details></div>
<div class="grow"><div class="pg-fields"><label><span class="lbl">Date</span><input type="date" name="date" value="${esc(d.date)}"></label><label><span class="lbl">Heure</span><input type="time" name="heure" value="${esc(d.heure)}"></label>
<label><span class="lbl">Format</span><select name="format">${FORMATS.map((f) => `<option ${f === d.format ? 'selected' : ''}>${f}</option>`).join('')}</select></label>
<label><span class="lbl">Responsable</span><select name="assignee">${userOptions(users, row.assignee)}</select></label></div>
<div class="pg-nets">${nets.map((n) => `<label class="chip"><input type="checkbox" name="reseaux" value="${esc(n)}" ${d.reseaux.includes(n) ? 'checked' : ''}>${esc(n)}</label>`).join('')}</div>
<label><span class="lbl">Légende</span><textarea name="texte" rows="5">${esc(d.texte)}</textarea></label>
${d.note ? `<div class="hint">${icon('sparkles')}<span>${esc(d.note)}</span></div>` : ''}${row.error ? `<div class="alert error">${icon('alert')}${esc(row.error)}</div>` : ''}
<div class="pg-foot"><ul class="pg-checks">${checksHtml(row.checks, row.warn)}</ul><span class="pg-state muted small" role="status"></span></div></div></form>
<form method="post" action="${base}/supprimer" class="pg-del" onsubmit="return confirm('Retirer ce post du lot ?')"><button class="btn ghost sm">${icon('x')}Retirer</button></form></article>`;
}

export function programmingPage({ user, batch, brand, rows, assets, networks, users, jobs, demo, flash }) {
  const left = rows.filter((r) => r.statut === 'pret').length;
  const n = (s) => rows.filter((r) => r.statut === s).length;
  const drafts = rows.filter((r) => r.statut === 'brouillon' && r.metricool_id);
  return layout(`Programmation ${brand.label}`, user, `<a class="back" href="/programmation">${icon('left')}Programmation</a>
${pageHead(`${esc(brand.label)} · ${esc(batch.label)}`, `${left} à envoyer · ${n('brouillon')} en brouillon · ${n('programme')} programmé(s)`,
  `${drafts.length ? `<a class="btn primary" href="/validation?${esc(new URLSearchParams([['back', `/programmation/${batch.id}`], ...drafts.map((r) => ['ids', r.metricool_id])]))}">${icon('send')}Envoyer en validation (${drafts.length})</a>` : ''}<form method="post" action="/programmation/${batch.id}/lignes"><button class="btn">${icon('plus')}Ajouter un post</button></form><form method="post" action="/programmation/${batch.id}/supprimer" onsubmit="return confirm('Supprimer ce lot de Control ? Les posts déjà envoyés restent dans Metricool.')"><button class="btn ghost">${icon('x')}Supprimer le lot</button></form>`)}
${demo ? `<div class="alert warn">${icon('alert')}Mode démo : rien ne part dans Metricool.</div>` : ''}${jobsPanel(jobs)}
${left ? `<form id="pg-send" method="post" action="/programmation/${batch.id}/envoyer" class="pg-bar"><label class="pg-check"><input type="checkbox" id="pg-all"> Tout cocher</label><span class="muted small grow"><b id="pg-n">0</b> coché(s). En brouillon, vous gardez le circuit de validation client. Programmé, le post est publié à l’heure prévue.</span>
<button class="btn" formaction="/programmation/${batch.id}/envoyer?mode=programmer" data-confirm="Programmer les posts cochés ? Ils seront publiés à l’heure prévue, sans autre validation.">${icon('clock')}Programmer</button>
<button class="btn primary" formaction="/programmation/${batch.id}/envoyer?mode=brouillon" data-confirm="Créer les posts cochés en brouillon dans Metricool ?">${icon('send')}Envoyer en brouillons</button></form>` : ''}
<div class="ideas pg-rows">${rows.map((row) => rowCard({ batch, row, assets, networks, users })).join('') || empty('send', 'Aucun post dans ce lot')}</div><script src="/programming.js" defer></script>`, flash, 'programmation');
}

/** Bloc « Programmation » de la page d'un post : responsable, date, brouillon ou programmé. */
export function schedulePanel({ post, users, assignee }) {
  const enc = encodeURIComponent(post.id); const [date, time] = String(post.publication_date || '').split('T'); const draft = post.client_status === 'brouillon';
  const editable = post.client_status !== 'publie' && JSON.parse(post.raw || '{}').id;
  const reset = ['valide', 'attente'].includes(post.client_status) ? ' Metricool redemandera la validation du client.' : '';
  const ask = (t) => `onclick="return confirm('${esc(t + reset)}')"`;
  return `<section class="panel"><div class="panel-head"><h2>${icon('clock')}Programmation</h2></div>
<form method="post" action="/posts/assigner" class="row"><input type="hidden" name="ids" value="${esc(post.id)}"><input type="hidden" name="back" value=""><label class="pg-inline"><span class="lbl">Responsable</span><select name="user_id">${userOptions(users, assignee?.id).replace('value=""', 'value="0"')}</select></label><button class="btn sm">Assigner</button></form>
${editable ? `<form method="post" action="/posts/${enc}/programmation" class="row mt"><label class="pg-inline"><span class="lbl">Publication</span><input type="date" name="date" required value="${esc(date)}"></label><input type="time" name="heure" required aria-label="Heure" value="${esc((time || '').slice(0, 5))}">
<button class="btn sm" ${ask('Changer la date de ce post dans Metricool ?')}>Changer la date</button>
${draft ? `<button class="btn primary sm" formaction="/posts/${enc}/programmation?action=programmer" ${ask('Programmer ce post ? Il sera publié à cette date, sans autre validation.')}>Programmer</button>`
    : `<button class="btn ghost sm" formaction="/posts/${enc}/programmation?action=brouillon" ${ask('Repasser ce post en brouillon ? Il ne sera pas publié.')}>Repasser en brouillon</button>`}
${['aucun', 'brouillon', 'refuse', 'attente'].includes(post.client_status) ? `<a class="btn sm" href="/validation?ids=${enc}&back=${encodeURIComponent(`/posts/${enc}`)}">${icon('send')}${post.client_status === 'attente' ? 'Renvoyer' : 'Envoyer'} en validation</a>` : ''}</form>` : ''}</section>`;
}

/** Choix des relecteurs avant l'envoi en validation, client par client. */
export function reviewPage({ user, groups, back, demo, flash }) {
  return layout('Validation client', user, `<a class="back" href="${esc(back)}">${icon('left')}Retour</a>${pageHead('Envoyer en validation', 'Le post est publié à sa date une fois validé par le client.')}
${demo ? `<div class="alert warn">${icon('alert')}Mode démo : rien ne part dans Metricool.</div>` : ''}
${groups.map(({ brand, posts, config, error }) => `<section class="panel"><div class="panel-head"><h2>${avatar(brand.label, 'xs')}${esc(brand.label)}</h2><span class="muted small">${posts.length} post(s)</span></div>
<form method="post" action="/validation" data-busy="Envoi…"><input type="hidden" name="blog_id" value="${esc(brand.blog_id)}"><input type="hidden" name="retour" value="${esc(back)}">
${posts.map((p) => `<div class="row mt"><label class="pg-check grow"><input type="checkbox" name="ids" value="${esc(p.id)}" checked><span>${when(p.publication_date)} · ${esc((p.text || '(aucun texte)').slice(0, 90))}</span></label>${clientBadge(p.client_status)}</div>`).join('')}
${error ? `<div class="alert warn mt">${icon('alert')}${esc(error)}</div>` : `<h3>Relecteurs</h3>${config.possibleReviewers.map((r) => `<label class="pg-check mt"><input type="checkbox" name="reviewers" value="${esc(r.mail)}" ${r.selected ? 'checked' : ''}><span>${esc(r.fullName || r.mail)}${r.fullName ? ` <small class="muted">${esc(r.mail)}</small>` : ''}</span></label>`).join('')}
<div class="form-foot row"><label class="pg-check grow"><input type="checkbox" name="mail" value="1" ${config.sendMailToReviewers === false ? '' : 'checked'}> Metricool prévient les relecteurs par email</label><button class="btn primary">${icon('send')}Envoyer en validation</button></div>`}</form></section>`).join('')}`, flash, 'posts');
}
