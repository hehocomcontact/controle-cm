// Écrans « PE Google Sheets » : synchronisation des dates Metricool vers les plannings éditoriaux.
import { esc, icon, layout, pageHead, jobsPanel, when, empty } from './views.js';

const BASE = '/plannings-google';
const fr = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : 'sans date');
const sheetUrl = (id) => `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit`;
const STATE = { ok: ['À jour', 'vert'], ecart: ['Écart', 'jaune'], attente: ['En attente', 'bleu'], bloque: ['À faire à la main', 'rouge'], disparu: ['Absent de Metricool', 'gris'] };
const badge = (s) => `<span class="badge ${STATE[s]?.[1] || 'gris'}"><i></i>${STATE[s]?.[0] || esc(s)}</span>`;

const setupHelp = (error) => `<section class="panel"><div class="panel-head"><h2>Connexion à Google Sheets à faire une fois</h2></div>
${error ? `<p class="alert error">${esc(error)}</p>` : ''}
<ol><li>Dans Google Cloud, activer les API « Google Sheets » et « Google Drive », créer un compte de service et télécharger sa clé JSON.</li>
<li>Coller cette clé dans Dokploy → Environment, variable <code>GOOGLE_SERVICE_ACCOUNT_JSON</code>, puis redéployer.</li>
<li>Dans Google Drive, partager les plannings en Éditeur avec l’adresse du compte de service.</li></ol></section>`;

export function peListPage({ user, items, files, suggestions, canSet, ready, email, error, jobs, flash }) {
  const linked = items.filter((i) => i.file), free = items.filter((i) => !i.file);
  const actions = ready && linked.length ? `<form method="post" action="${BASE}/synchroniser" data-busy="Synchro…"><button class="btn primary">${icon('refresh')}Vérifier maintenant</button></form>` : '';
  const row = ({ brand, file, counts }) => { const pending = JSON.parse(file.report || '{}').pending?.length || 0;
    return `<tr><td><a href="${BASE}/${encodeURIComponent(brand.blog_id)}"><b>${esc(brand.label)}</b></a></td><td><a href="${sheetUrl(file.spreadsheet_id)}" target="_blank" rel="noopener">${esc(file.title || 'Planning')}</a></td>
<td>${file.error ? `<span class="badge rouge"><i></i>Erreur</span> <span class="muted small">${esc(file.error)}</span>` : file.auto ? '<span class="badge vert"><i></i>Automatique</span>' : '<span class="badge gris"><i></i>En pause</span>'}</td>
<td>${counts.ok}</td><td>${counts.issues || 0}</td><td>${pending}</td><td class="muted small">${file.checked_at ? when(file.checked_at) : 'jamais'}</td></tr>`; };
  const used = new Set(linked.map((i) => i.file.spreadsheet_id));
  const choices = files.filter((f) => !used.has(f.id));
  const select = (b) => `<select name="file_${esc(b.blog_id)}"><option value="">Ne pas relier</option>${choices.map((f) => `<option value="${esc(f.id)}"${suggestions[b.blog_id] === f.id ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select>`;
  const nb = Object.keys(suggestions).length;
  return layout('PE Google Sheets', user, `${pageHead('PE Google Sheets', 'Quand la date d’un post change dans Metricool, elle est reportée dans le planning éditorial du client.', actions)}
${jobsPanel(jobs)}${!ready ? (canSet ? setupHelp(error) : empty('Pas encore connecté', 'Un responsable doit relier Google Sheets.')) : error ? `<p class="alert error">${esc(error)}</p>` : ''}
${linked.length ? `<section class="panel flush"><div class="table-wrap"><table class="data"><thead><tr><th>Client</th><th>Planning</th><th>Synchro</th><th>Posts à jour</th><th>Écarts</th><th>À relier</th><th>Vérifié</th></tr></thead><tbody>${linked.map(row).join('')}</tbody></table></div></section>` : ''}
${ready && canSet && free.length ? `<form method="post" action="${BASE}/relier" class="panel flush" data-busy="Liaison…"><div class="panel-head pad"><div><h2>Relier les plannings</h2><p class="muted small">${choices.length ? `${nb} planning(s) reconnu(s) d’après le nom du client. Vérifiez les choix, puis enregistrez.` : `Aucun Google Sheets partagé pour le moment. Partagez les plannings en Éditeur avec <code>${esc(email)}</code>.`}</p></div><button class="btn primary"${choices.length ? '' : ' disabled'}>Enregistrer</button></div>
${choices.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Client Metricool</th><th>Planning Google Sheets</th></tr></thead><tbody>${free.map(({ brand }) => `<tr><td>${esc(brand.label)}</td><td>${select(brand)}</td></tr>`).join('')}</tbody></table></div>` : ''}</form>` : ''}`, flash, 'pe');
}

export function peClientPage({ user, brand, file, report, links, pending, ignored, log, canSet, jobs, flash }) {
  const enc = encodeURIComponent(brand.blog_id); const url = `${BASE}/${enc}`;
  const form = (action, label, fields = {}, cls = 'btn sm') => `<form method="post" action="${url}/${action}" data-busy="…">${Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join('')}<button class="${cls}">${label}</button></form>`;
  const actions = `<a class="btn ghost" href="${sheetUrl(file.spreadsheet_id)}" target="_blank" rel="noopener">${icon('external')}Ouvrir le planning</a>${canSet ? form('auto', file.auto ? 'Mettre en pause' : 'Activer la mise à jour', { auto: file.auto ? '0' : '1' }, 'btn ghost') : ''}${form('synchroniser', `${icon('refresh')}Vérifier maintenant`, {}, 'btn primary')}`;
  const postLink = (id, text) => `<a href="/posts/${encodeURIComponent(id)}">${esc(String(text || 'Post sans texte').slice(0, 90))}</a>`;
  const issues = links.filter((l) => l.state !== 'ok'), ok = links.filter((l) => l.state === 'ok');
  const lines = (list) => `<div class="table-wrap"><table class="data"><thead><tr><th>Sujet au planning</th><th>Post Metricool</th><th>Date planning</th><th>Date Metricool</th><th>État</th><th></th></tr></thead><tbody>${list.map((l) => `<tr><td><b>${esc(l.subject || '')}</b></td><td>${postLink(l.post_id, l.text)}</td><td>${fr(l.pe_date)}</td><td>${fr(String(l.publication_date).slice(0, 10))}</td>
<td>${badge(l.state)}${l.detail ? `<div class="muted small">${esc(l.detail)}</div>` : ''}</td><td><div class="row-gap">${['ecart', 'attente', 'bloque'].includes(l.state) ? form('reporter', 'Reporter la date Metricool', { post_id: l.post_id }, 'btn sm primary') : ''}${form('delier', 'Délier', { post_id: l.post_id }, 'btn sm ghost')}</div></td></tr>`).join('')}</tbody></table></div>`;
  return layout(`PE · ${brand.label}`, user, `${pageHead(esc(brand.label), `${esc(file.title || 'Planning Google Sheets')} · ${file.auto ? 'mise à jour automatique' : 'en pause'}${file.checked_at ? ` · vérifié ${when(file.checked_at)}` : ''} · <a href="${BASE}">tous les plannings</a>`, actions)}
${jobsPanel(jobs)}${file.error ? `<p class="alert error">${esc(file.error)}</p>` : ''}${(report.notices || []).map((n) => `<p class="muted small">${esc(n)}</p>`).join('')}
${issues.length ? `<section class="panel flush"><div class="panel-head pad"><h2>À vérifier · ${issues.length}</h2></div>${lines(issues)}</section>` : ''}
${pending.length ? `<section class="panel flush"><div class="panel-head pad"><div><h2>Posts à relier · ${pending.length}</h2><p class="muted small">Le lien avec une ligne du planning n’est pas certain. Choisissez la ligne une fois, la suite est automatique.</p></div></div><div class="table-wrap"><table class="data"><thead><tr><th>Post Metricool</th><th>Date</th><th>Ligne du planning</th></tr></thead><tbody>${pending.map((p) => `<tr><td>${postLink(p.post_id, p.post.text)}</td><td>${fr(String(p.post.publication_date).slice(0, 10))}</td><td><form method="post" action="${url}/lier" class="row-gap"><input type="hidden" name="post_id" value="${esc(p.post_id)}">${p.options.length ? `<select name="option" style="max-width:340px"><option value="">Choisir…</option>${p.options.map((o) => `<option value="${esc(o.id)}">${esc(fr(o.date))} · ${esc(o.subject)}</option>`).join('')}</select><button class="btn sm primary" name="action" value="lier">Relier</button>` : '<span class="muted small">Aucune ligne proche.</span>'}<button class="btn sm ghost" name="action" value="ignorer">Pas au planning</button></form></td></tr>`).join('')}</tbody></table></div></section>` : ''}
${ok.length ? `<section class="panel flush"><div class="panel-head pad"><h2>À jour · ${ok.length}</h2></div>${lines(ok)}</section>` : ''}
${!links.length && !pending.length && !file.error ? empty('Rien à comparer', file.checked_at ? 'Aucun post à venir dans Metricool pour ce client.' : 'La première vérification n’est pas encore passée.') : ''}
<section class="panel"><div class="panel-head"><h2>Modifications écrites dans le planning</h2></div>${log.length ? `<ul>${log.map((l) => `<li><b>${esc(l.subject || '')}</b> : ${fr(l.from_date)} → ${fr(l.to_date)}${l.detail ? ` · ${esc(l.detail)}` : ''} <span class="muted small">${when(l.created_at)}</span></li>`).join('')}</ul>` : '<p class="muted small">Aucune pour le moment.</p>'}
<div class="row-gap">${ignored ? form('reprendre', `Réexaminer les ${ignored} post(s) écarté(s)`, {}, 'btn sm ghost') : ''}${canSet ? form('detacher', 'Détacher ce planning', {}, 'btn sm ghost') : ''}</div></section>`, flash, 'pe');
}
