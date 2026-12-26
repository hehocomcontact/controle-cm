// Écran « Échéances Asana ».
import { esc, icon, avatar, layout, pageHead, jobsPanel, when, empty } from './views.js';
import { STAGES } from './asana-rules.js';

const STAGE = Object.fromEntries(STAGES.map((s) => [s.id, s.label]));
const day = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : 'sans date');
const STATUS = {
  decaler: ['À décaler', 'jaune', ''], ok: ['À jour', 'vert', ''], retard: ['En retard', 'rouge', 'La date idéale est déjà passée : la tâche est laissée telle quelle.'],
  manuel: ['Modifiée à la main', 'violet', 'Laissée telle quelle jusqu’à la prochaine avancée de la programmation. Cochez-la pour la recaler.'],
  vide: ['Rien de programmé', 'gris', 'Aucun post programmé dans les prochains jours : rien n’est modifié.'], inconnu: ['À actualiser', 'gris', 'Programmation Metricool pas encore lue pour ce client.'],
};
const badge = (s) => { const [l, c, t] = STATUS[s]; return `<span class="badge ${c}" title="${esc(t)}"><i></i>${l}</span>`; };
const num = (name, value, placeholder = '', label = '') => `<input type="number" name="${name}" min="${name === 'gap' ? 1 : 0}" max="120" value="${value ?? ''}" placeholder="${placeholder}" aria-label="${esc(label)}">`;

export function deadlinesPage({ user, manager, connected, demo, plan, brands, filter, agency, overrides, auto, log, jobs, flash }) {
  const n = (s) => plan.rows.filter((r) => r.status === s).length;
  const view = STATUS[filter] ? filter : filter === 'tout' ? 'tout' : n('decaler') ? 'decaler' : 'tout';
  const rows = view === 'tout' ? plan.rows : plan.rows.filter((r) => r.status === view);
  const canPick = (r) => agency.saved && ['decaler', 'manuel'].includes(r.status);
  const tabs = [['tout', 'Toutes', plan.rows.length], ...Object.entries(STATUS).map(([k, [l]]) => [k, l, n(k)]).filter(([, , c]) => c)];
  const ruleForm = `<form method="post" action="/echeances/delais"><div class="ech-rules">
${STAGES.map((s) => `<label>${esc(s.label)}<span class="ech-num">${num(s.id, agency.rules[s.id])}<small>jours avant</small></span></label>`).join('')}
<label>Trou toléré<span class="ech-num">${num('gap', agency.rules.gap)}<small>jours sans post</small></span></label></div>
<p class="small muted mt">Les jours se comptent avant le premier jour sans contenu programmé. Un week-end ou un jour férié ramène au jour ouvré précédent. Laissez une étape vide pour ne pas la gérer.</p>
<button class="btn ${agency.saved ? '' : 'primary'} sm">${icon('check')}Enregistrer les délais</button></form>`;

  return layout('Échéances Asana', user, `${pageHead('Échéances Asana', 'Les échéances des prochains contenus suivent l’avance de programmation dans Metricool.',
  connected ? `<form method="post" action="/echeances/actualiser" data-busy="Lecture…"><button class="btn">${icon('refresh')}Actualiser</button></form>` : '')}
${jobsPanel(jobs)}
${demo ? `<div class="alert warn">${icon('alert')}Mode démo : tâches fictives.</div>` : ''}
${connected ? '' : `<div class="alert info">${icon('link')}<div><b>Asana n’est pas encore connecté.</b><br>Ajoutez un jeton d’accès personnel Asana dans la variable <code>ASANA_ACCESS_TOKEN</code> de l’app (Dokploy, onglet Environment), puis redéployez.</div></div>`}
${agency.saved ? '' : `<div class="alert warn">${icon('clock')}<div>Délais provisoires : rien n’est écrit dans Asana tant qu’un responsable ne les a pas enregistrés ci-dessous.</div></div>`}
${plan.at ? `<div class="panel flush"><div class="table-tools"><nav class="segments">${tabs.map(([k, l, c]) => `<a href="/echeances?vue=${k}" class="${view === k ? 'on' : ''}">${l}<span>${c}</span></a>`).join('')}</nav>
<div class="filter">${icon('search')}<input data-filter="table.data tbody tr" placeholder="Filtrer…"></div></div>
${rows.length ? `<form method="post" action="/echeances/appliquer" data-busy="Mise à jour…" onsubmit="this.querySelectorAll('tbody tr').forEach(r=>{if(r.style.display==='none')r.querySelectorAll('input').forEach(c=>{c.disabled=true})})"><div class="table-wrap"><table class="data"><thead><tr><th class="sel"><input type="checkbox" aria-label="Tout cocher" ${view === 'decaler' && agency.saved ? 'checked' : ''} onclick="this.form.querySelectorAll('input[name=ids]').forEach(c=>{if(c.closest('tr').style.display!=='none')c.checked=this.checked})"></th><th>Client</th><th>Étape</th><th>Programmé jusqu’au</th><th>Échéance Asana</th><th>Statut</th><th>Assignée à</th></tr></thead><tbody>
${rows.map((r) => `<tr><td class="sel">${canPick(r) ? `<input type="checkbox" name="ids" value="${esc(`${r.gid}|${r.target}`)}" aria-label="Décaler" ${r.status === 'decaler' ? 'checked' : ''}>` : ''}</td>
<td class="nowrap"><span class="who">${avatar(r.brand.label, 'xs')}${esc(r.brand.label)}</span></td><td>${r.url ? `<a class="link" href="${esc(r.url)}" target="_blank" rel="noopener">${esc(STAGE[r.stage])}</a>` : esc(STAGE[r.stage])}</td>
<td class="nowrap">${r.covered ? day(r.covered) : '<span class="muted">—</span>'}</td>
<td class="nowrap">${['decaler', 'manuel'].includes(r.status) ? `<span class="muted">${day(r.due_on)}</span> → <b>${day(r.target)}</b>` : day(r.due_on)}</td><td>${badge(r.status)}</td><td>${esc(r.assignee || '—')}</td></tr>`).join('')}</tbody></table></div>
${rows.some(canPick) ? `<div class="ech-foot"><span class="muted small">Relevé ${when(plan.at)}, compte Asana de ${esc(plan.account)}.</span><button class="btn primary">${icon('check')}Mettre à jour les échéances cochées</button></div>` : ''}</form>`
    : empty('check', 'Aucune tâche dans cette vue')}</div>` : connected ? `<section class="panel">${empty('calendar', 'Pas encore de relevé', 'Cliquez sur « Actualiser » pour lire les tâches Asana et la programmation Metricool.')}</section>` : ''}
${manager && plan.unlinked.length ? `<section class="panel"><div class="panel-head"><h2>${icon('link')}Clients Asana à associer</h2><span class="muted small">Le nom diffère de celui de Metricool</span></div>
<form method="post" action="/echeances/associer" data-busy="Enregistrement…"><div class="ech-links">${plan.unlinked.map((u) => `<label><span>${esc(u.client)}</span><input type="hidden" name="client" value="${esc(u.client)}">
<select name="blog"><option value="">Plus tard</option><option value="-">Ne pas suivre</option>${brands.map((b) => `<option value="${esc(b.blog_id)}" ${b.blog_id === u.suggestion ? 'selected' : ''}>${esc(b.label)}</option>`).join('')}</select></label>`).join('')}</div>
<p class="small muted">Les choix préremplis sont des suggestions à vérifier.</p><button class="btn primary sm">${icon('check')}Enregistrer</button></form></section>` : ''}
${manager ? `<div class="grid main-side"><section class="panel"><div class="panel-head"><h2>${icon('clock')}Délais de l’agence</h2>${agency.saved ? '' : '<span class="badge jaune"><i></i>Provisoires</span>'}</div>${ruleForm}</section>
<section class="panel"><div class="panel-head"><h2>${icon('refresh')}Mode automatique</h2><span class="badge ${auto ? 'vert' : 'gris'}"><i></i>${auto ? 'Activé' : 'Coupé'}</span></div>
<p class="small muted">Chaque matin ouvré, l’app met à jour toutes les échéances « À décaler ». Une date changée à la main est respectée jusqu’à la prochaine avancée de la programmation.</p>
<form method="post" action="/echeances/auto"><input type="hidden" name="auto" value="${auto ? '0' : '1'}"><button class="btn sm" ${auto || (agency.saved && connected && !demo) ? '' : 'disabled'}>${auto ? 'Couper' : 'Activer'}</button></form></section></div>
<details class="panel ech-over"><summary>${icon('clients')}Délais particuliers par client</summary><p class="small muted">Un champ vide reprend le délai de l’agence.</p>
<div class="table-wrap"><table class="data"><thead><tr><th>Client</th>${STAGES.map((s) => `<th>${esc(s.label)}</th>`).join('')}<th>Trou toléré</th><th></th></tr></thead><tbody>
${brands.map((b, i) => `<tr><td class="nowrap">${esc(b.label)}</td>${[...STAGES.map((s) => [s.id, s.label]), ['gap', 'Trou toléré']].map(([k, l]) => `<td>${num(k, overrides[b.blog_id]?.[k], agency.rules[k] ?? '—', `${l}, ${b.label}`).replace('<input', `<input form="ech${i}"`)}</td>`).join('')}
<td><form id="ech${i}" method="post" action="/echeances/delais/${encodeURIComponent(b.blog_id)}"><button class="btn sm">Enregistrer</button></form></td></tr>`).join('')}</tbody></table></div>
${plan.ignored.length ? `<p class="small muted mt">Clients non suivis :</p><div class="row">${plan.ignored.map((c) => `<form method="post" action="/echeances/reprendre"><input type="hidden" name="client" value="${esc(c)}"><button class="btn ghost sm" title="Suivre à nouveau">${esc(c)} ${icon('x')}</button></form>`).join('')}</div>` : ''}</details>` : ''}
${log.length ? `<section class="panel"><div class="panel-head"><h2>Dernières modifications</h2></div><ul class="ech-log">${log.map((l) => `<li><span class="grow"><b>${esc(l.task_name)}</b><small class="muted">${day(l.old_due)} → ${day(l.new_due)} · ${l.auto ? 'automatique' : esc(l.user_name || 'équipe')} · ${when(l.created_at)}</small></span>
${l.undone_at ? '<span class="badge gris"><i></i>Annulée</span>' : `<form method="post" action="/echeances/annuler/${l.id}" data-busy="…"><button class="btn ghost sm">Annuler</button></form>`}</li>`).join('')}</ul></section>` : ''}`, flash, 'deadlines');
}
