// Écrans v4 : planning éditorial IA, stratégie, feed Instagram, rapports, espace client, alertes.
import { esc, icon, avatar, layout, pageHead, jobsPanel, md, clientBadge, thumb, when, kpi, empty } from './views.js';

const NET = (n) => `<span class="net net-${esc(String(n).toLowerCase())}">${esc(n)}</span>`;
const monthLabel = (m) => { const q = /^(\d{4})-T([1-4])$/.exec(m); if (q) return `${['1er', '2e', '3e', '4e'][q[2] - 1]} trimestre ${q[1]}`; return new Date(`${m}-01T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); };
export const periodLabel = monthLabel;
const PRIO_TONE = { haute: 'rouge', moyenne: 'jaune', basse: 'gris' };
const ED_STATUS = { propose: ['Proposé', 'gris'], garde: ['Retenu', 'vert'], ecarte: ['Écarté', 'rouge'], envoye: ['Dans Metricool', 'bleu'] };
const OBJ = { notoriete: 'Notoriété', engagement: 'Engagement', conversion: 'Conversion', communaute: 'Communauté', recrutement: 'Recrutement' };

// ---------------------------------------------------------------------------
// Alertes d'anticipation (tableau de bord)
// ---------------------------------------------------------------------------
/** Résultat de « Vérifier les textes » sous un texte : vert si rien à redire, sinon fautes (avant → après) et remarques. */
export function verifBox(v, applyBtn = '') {
  if (!v) return '';
  const f = v.fautes || [], r = v.remarques || [];
  if (v.ok && !f.length && !r.length) return `<div class="verif ok">${icon('check')}Texte vérifié : rien à corriger.</div>`;
  return `<div class="verif ${f.length ? 'ko' : 'warn'}"><b>${f.length ? `${f.length} faute(s)` : 'Remarques'}</b>
${f.length ? `<ul>${f.map((x) => `<li><s>${esc(x.avant)}</s> → <b>${esc(x.apres)}</b></li>`).join('')}</ul>` : ''}${r.length ? `<ul class="muted">${r.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${f.length ? applyBtn : ''}</div>`;
}

// Mix de contenus d'un planning : répartition par type et alertes (trop de promo, pas de coulisses ni de preuve sociale).
const MIX = { promo: ['Promo', '#ef4444'], coulisses: ['Coulisses', '#8b5cf6'], preuve_sociale: ['Preuve sociale', '#10b981'], engagement: ['Engagement', '#3b82f6'], information: ['Information', '#64748b'], inspiration: ['Inspiration', '#f59e0b'] };
function mixPanel(posts) {
  const list = posts.filter((p) => p.statut !== 'ecarte');
  const typed = list.filter((p) => MIX[p.type_contenu]);
  if (!typed.length) return '';
  const n = (k) => typed.filter((p) => p.type_contenu === k).length;
  const pct = (k) => Math.round((n(k) / typed.length) * 100);
  const warn = [pct('promo') > 40 && `${pct('promo')} % de promo : c'est trop, visez 30 % au plus.`, !n('coulisses') && 'Aucun post coulisses.', !n('preuve_sociale') && 'Aucune preuve sociale (avis, clients, chiffres).', !n('engagement') && 'Aucun post d’engagement (question, sondage, jeu).'].filter(Boolean);
  return `<section class="panel"><div class="panel-head"><h2>${icon('chart')}Mix de contenus</h2>${warn.length ? `<span class="badge jaune"><i></i>À rééquilibrer</span>` : `<span class="badge vert"><i></i>Équilibré</span>`}</div>
<div class="mix-bar">${Object.keys(MIX).filter(n).map((k) => `<span style="width:${pct(k)}%;background:${MIX[k][1]}" title="${MIX[k][0]} : ${n(k)}"></span>`).join('')}</div>
<div class="mix-legend">${Object.keys(MIX).map((k) => `<span class="${n(k) ? '' : 'muted'}"><i style="background:${MIX[k][1]}"></i>${MIX[k][0]} <b>${pct(k)} %</b></span>`).join('')}</div>
${warn.length ? `<ul class="checks warn">${warn.map((w) => `<li>${icon('alert')}${esc(w)}</li>`).join('')}</ul>` : ''}</section>`;
}

// Onglet Contrôle : liste unique triée par priorité, filtres simples par type.
const CTRL = { faute: ['Fautes', 'Faute', 'rouge'], image: ['Images', 'Image', 'violet'], texte: ['Textes', 'Texte', 'bleu'], client: ['Retours client', 'Client', 'jaune'], non: ['Non contrôlés', 'Non contrôlé', 'gris'] };
const LEVEL = { urgent: ['Urgent', 'rouge'], haute: ['Haute', 'jaune'], normale: ['Normale', 'gris'] };
const FMT = { post: 'Posts', carrousel: 'Carrousels', reel: 'Reels', story: 'Stories' };
export function controlPage({ user, items: all, hasMine, posts, cat, days, scope, fmt = '', niv = '', flash }) {
  const q = (o) => '/controle?' + new URLSearchParams(Object.fromEntries(Object.entries({ qui: scope, jours: days, cat, fmt, niv, ...o }).filter(([, v]) => v !== '' && v != null))).toString();
  const byFmt = fmt ? all.filter((i) => i.p.format === fmt) : all;
  // Par défaut : seulement les points prioritaires (urgent + haute) ; les simples suggestions sont à part.
  const items = niv === 'tout' ? byFmt : niv ? byFmt.filter((i) => i.level === niv) : byFmt.filter((i) => i.level !== 'normale');
  const nSug = byFmt.filter((i) => i.level === 'normale').length;
  const count = (k) => items.filter((i) => i.cat === k).length;
  const shown = cat ? items.filter((i) => i.cat === cat) : items;
  const urgent = byFmt.filter((i) => i.level === 'urgent').length;
  const tabs = `<div class="ctrl-tabs"><a href="${q({ cat: '' })}" class="${cat ? '' : 'on'}">Tout <b>${items.length}</b></a>${Object.entries(CTRL).map(([k, [l]]) => `<a href="${q({ cat: k })}" class="${cat === k ? 'on' : ''}">${l} <b>${count(k)}</b></a>`).join('')}</div>`;
  const fc = (k) => all.filter((i) => i.p.format === k).length;
  const opts = `<div class="ctrl-opts"><div class="seg"><a href="${q({ fmt: '' })}" class="${fmt ? '' : 'on'}">Tous formats</a>${Object.entries(FMT).map(([k, l]) => `<a href="${q({ fmt: k })}" class="${fmt === k ? 'on' : ''}">${l} ${fc(k)}</a>`).join('')}</div>
<div class="seg"><a href="${q({ niv: '' })}" class="${niv ? '' : 'on'}">À traiter</a><a href="${q({ niv: 'urgent' })}" class="${niv === 'urgent' ? 'on' : ''}">Urgent</a><a href="${q({ niv: 'normale' })}" class="${niv === 'normale' ? 'on' : ''}">Suggestions ${nSug}</a><a href="${q({ niv: 'tout' })}" class="${niv === 'tout' ? 'on' : ''}">Tout</a></div>
${hasMine ? `<div class="seg"><a href="${q({ qui: 'moi' })}" class="${scope === 'moi' ? 'on' : ''}">Mes posts</a><a href="${q({ qui: 'tout' })}" class="${scope === 'tout' ? 'on' : ''}">Toute l’agence</a></div>` : ''}
<div class="seg">${[7, 14, 30].map((d) => `<a href="${q({ jours: d })}" class="${days === d ? 'on' : ''}">${d} j</a>`).join('')}</div></div>`;
  const backUrl = q({});
  const fixOf = (it) => [it.fix, it.text].find((t) => /→|->/.test(String(t || ''))) || '';
  const hid = (it) => `<input type="hidden" name="post_id" value="${esc(it.p.id)}"><input type="hidden" name="key" value="${esc(it.key)}"><input type="hidden" name="back" value="${esc(backUrl)}">`;
  const row = (it) => { const [, l, c] = CTRL[it.cat]; const [ll, lc] = LEVEL[it.level];
    return `<li class="ctrl-row lvl-${it.level}"><a href="/posts/${encodeURIComponent(it.p.id)}">${thumb(it.p, 'thumb sm')}
<div class="ctrl-main"><div class="ctrl-top"><span class="badge ${lc}"><i></i>${ll}</span><span class="badge ${c}">${l}</span><span class="chip">${esc(FMT[it.p.format]?.replace(/s$/, '').replace(/ie$/, 'y') || 'Post')}</span><b>${esc(it.p.brand_label)}</b><span class="muted small">${when(it.p.publication_date)}${it.days <= 1 ? ' · <b class="txt-rouge">très bientôt</b>' : ''}</span></div>
<div class="ctrl-text">${it.label ? `<span class="muted">${esc(it.label)} : </span>` : ''}${esc(String(it.text).slice(0, 220))}</div>
${it.fix ? `<div class="ctrl-fix">${icon('pen')}${esc(String(it.fix).slice(0, 260))}</div>` : ''}</div>${icon('right')}</a>
<div class="ctrl-act">${it.cat === 'faute' && fixOf(it) ? `<form method="post" action="/controle/corriger" data-busy="Correction…" onsubmit="return confirm('Corriger ce texte directement dans Metricool ?')">${hid(it)}<input type="hidden" name="fix" value="${esc(fixOf(it))}"><button class="btn sm primary">${icon('check')}Corriger dans Metricool</button></form>` : ''}
${it.cat !== 'non' ? `<form method="post" action="/controle/marquer">${hid(it)}<input type="hidden" name="action" value="corrige"><button class="btn sm">Corrigé</button></form><form method="post" action="/controle/marquer">${hid(it)}<input type="hidden" name="action" value="ignore"><button class="btn sm ghost">Ignorer</button></form>` : ''}</div></li>`; };
  return layout('Contrôle', user, `${pageHead('Contrôle', `${posts} post(s) à venir sur ${days} jours · ${items.length} point(s) ${niv === 'normale' ? 'de suggestion' : 'à reprendre'}${urgent ? `, dont <b class="txt-rouge">${urgent} urgent(s)</b>` : ''}. Le plus important est en haut.`,
  `<form method="post" action="/analyze-pending" data-busy="Lancement…"><input type="hidden" name="back" value="/controle"><button class="btn primary">${icon('sparkles')}Contrôler les posts non contrôlés</button></form>`)}
<section class="panel">${opts}${tabs}
${shown.length ? `<ul class="ctrl-list">${shown.slice(0, 200).map(row).join('')}</ul>` : empty('check', 'Rien à reprendre', cat ? 'Aucun point de ce type sur la période.' : 'Tous les posts à venir sont contrôlés, sans point à reprendre.')}
<p class="small muted mt">Priorité = gravité du point (bloquant, faute, refus client) + proximité de la date de publication. Stories : un texte vide est normal, seuls le visuel et les vraies fautes sont signalés. Ouvrez le post pour corriger, puis relancez le contrôle IA.</p></section>`, flash, 'controle');
}

// Contrôle qualité personnel : 4 compteurs + une ligne par point à reprendre, triés par date de publication.
const QC = { faute: ['Faute', 'rouge', 'type'], erreur: ['Erreur', 'rouge', 'alert'], revoir: ['À revoir', 'jaune', 'eye'], non: ['Non contrôlé', 'gris', 'sparkles'] };
export function qcPanel(qc) {
  const { n, items, all, hasMine, total } = qc;
  const tile = (k, v) => `<a class="qc-tile qc-${k} ${v ? '' : 'zero'}" href="#qc-list" data-qc="${k}"><b>${v}</b><span>${QC[k][0]}${v > 1 && (k === 'faute' || k === 'erreur') ? 's' : ''}</span></a>`;
  const scope = hasMine ? `<div class="seg"><a href="/?qc=moi" class="${all ? '' : 'on'}">Mes posts</a><a href="/?qc=tout" class="${all ? 'on' : ''}">Toute l’agence</a></div>` : '';
  return `<section class="panel qc"><div class="panel-head"><h2>${icon('check')}Contrôle qualité · 14 prochains jours</h2><div class="row-gap">${scope}<a href="/controle" class="link">Ouvrir l’onglet Contrôle</a></div></div>
<p class="small muted">${total} post(s) à venir${all ? '' : ' dont vous êtes l’auteur'} · ${n.ok} sans remarque. Cliquez sur une ligne pour ouvrir le post et corriger.</p>
<div class="qc-tiles">${tile('faute', n.faute)}${tile('erreur', n.erreur)}${tile('revoir', n.revoir)}${tile('non', n.non)}<span class="qc-tile qc-ok"><b>${n.ok}</b><span>OK</span></span></div>
${items.length ? `<ul class="qc-list" id="qc-list">${items.slice(0, 40).map((it) => { const [l, c] = QC[it.kind]; return `<li data-kind="${it.kind}"><a href="/posts/${encodeURIComponent(it.p.id)}"><span class="badge ${c}"><i></i>${l}</span><span class="qc-when">${when(it.p.publication_date)}</span><b class="qc-brand">${esc(it.p.brand_label)}</b><span class="qc-text" title="${esc(it.title || '')}">${esc(String(it.text || '').slice(0, 160))}</span>${icon('right')}</a></li>`; }).join('')}</ul>${items.length > 40 ? `<p class="small muted">… et ${items.length - 40} autre(s) : voir <a class="link" href="/posts?view=todo">tous les posts à traiter</a>.</p>` : ''}
${n.non ? `<form method="post" action="/analyze-pending" data-busy="Lancement…" class="mt"><input type="hidden" name="back" value="/"><button class="btn">${icon('sparkles')}Contrôler les ${n.non} post(s) non contrôlé(s)</button></form>` : ''}
<script>document.querySelectorAll('.qc-tile[data-qc]').forEach(t=>t.addEventListener('click',e=>{e.preventDefault();const k=t.dataset.qc,on=t.classList.toggle('sel');document.querySelectorAll('.qc-tile').forEach(x=>x!==t&&x.classList.remove('sel'));document.querySelectorAll('.qc-list li').forEach(li=>li.hidden=on&&li.dataset.kind!==k);}));</script>`
  : empty('check', 'Rien à reprendre', 'Tous les posts à venir sont contrôlés, sans faute ni erreur.')}</section>`;
}

export function alertsPanel(alerts) {
  if (!alerts.length) return '';
  const tone = { haute: 'rouge', moyenne: 'jaune', info: 'bleu' };
  return `<section class="panel alerts-panel"><div class="panel-head"><h2>${icon('bell')}Alertes d’anticipation</h2>
<form method="post" action="/lynx/send" data-busy="Lynx prépare le brief…"><input type="hidden" name="text" value="Fais-moi le brief du matin : ce qui sort aujourd'hui et demain, ce qui n'est pas prêt, les retours clients à traiter, et par quoi je dois commencer. Ne lance pas de contrôle."><button class="btn sm">${icon('lynx')}Brief du matin avec Lynx</button></form></div>
<ul class="alerts">${alerts.map((a) => `<li class="al ${tone[a.level]}"><span class="al-dot"></span><div class="grow"><b>${esc(a.title)}</b><small>${esc(a.detail)}</small></div>${a.href ? `<a class="btn ghost sm" href="${esc(a.href)}">${esc(a.cta || 'Voir')}</a>` : ''}</li>`).join('')}</ul></section>`;
}

// ---------------------------------------------------------------------------
// Planning éditorial IA
// ---------------------------------------------------------------------------
export function editorialListPage({ user, brands, plans, months, jobs, flash, preset = {} }) {
  const allNets = [...new Set(brands.flatMap((b) => JSON.parse(b.networks || '[]')))].sort();
  return layout('Planning éditorial IA', user, `${pageHead('Planning éditorial IA', 'L’IA relit ce que le client a déjà publié (Metricool, Instagram, Facebook, TikTok, planning Google), puis propose un mois sans redite. Vous ajustez, puis vous envoyez en brouillons dans Metricool.')}
${jobsPanel(jobs)}
<form method="post" action="/editorial" class="panel ed-form" data-busy="Lancement…">
<div class="panel-head"><h2>${icon('sparkles')}Nouveau planning</h2></div>
<div class="form-row">
<label><span class="lbl">Client</span><select name="blog_id" required>${brands.map((b) => `<option value="${esc(b.blog_id)}" ${preset.blog_id === b.blog_id ? 'selected' : ''}>${esc(b.label)}</option>`).join('')}</select></label>
<label><span class="lbl">Mois</span><select name="month">${months.map((m, i) => `<option value="${m}" ${i === 1 ? 'selected' : ''}>${monthLabel(m)}</option>`).join('')}</select></label>
<label><span class="lbl">Posts / semaine</span><input type="number" name="per_week" min="1" max="21" value="3"></label>
</div>
<label><span class="lbl">Réseaux</span><small>Laissez vide pour prendre tous les réseaux du client.</small><div class="checks-row">${allNets.map((n) => `<label class="check"><input type="checkbox" name="networks" value="${esc(n)}">${NET(n)}</label>`).join('')}</div></label>
<label><span class="lbl">Consigne (facultatif)</span><textarea name="brief" rows="2" placeholder="Ex. : mettre en avant la carte de Noël, un jeu concours la 2e semaine, pas de promo."></textarea></label>
<div class="form-foot"><button class="btn primary">${icon('sparkles')}Générer le planning</button></div></form>
<section class="panel"><div class="panel-head"><h2>Plannings</h2><span class="muted small">${plans.length}</span></div>
${plans.length ? `<div class="table-wrap"><table><thead><tr><th>Client</th><th>Mois</th><th>Posts</th><th>Retenus</th><th>Dans Metricool</th><th>Créé</th></tr></thead><tbody>
${plans.map((p) => `<tr data-href="/editorial/${p.id}"><td><span class="who">${avatar(p.brand_label, 'xs')}<b>${esc(p.brand_label)}</b></span></td><td>${monthLabel(p.month)}</td><td>${p.n}</td><td>${p.kept}</td><td>${p.sent}</td><td class="muted">${when(p.created_at)} · ${esc(p.author || '')}</td></tr>`).join('')}</tbody></table></div>`
  : empty('pen', 'Aucun planning', 'Choisissez un client et un mois, l’IA prépare tout le calendrier.')}</section>`, flash, 'editorial');
}

export function editorialPage({ user, plan, brand, jobs, flash }) {
  const d = plan.data;
  const [y, m] = plan.month.split('-').map(Number);
  const first = new Date(y, m - 1, 1); const nDays = new Date(y, m, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const byDay = {};
  for (const p of d.posts) (byDay[Number(p.date.slice(8, 10))] ||= []).push(p);
  const cells = [...Array(lead).fill(null), ...Array.from({ length: nDays }, (_, i) => i + 1)];
  const counts = Object.fromEntries(Object.keys(ED_STATUS).map((k) => [k, d.posts.filter((p) => p.statut === k).length]));
  const sendable = d.posts.filter((p) => p.statut !== 'ecarte' && p.statut !== 'envoye').length;
  return layout(`Planning ${brand.label}`, user, `<a class="back" href="/editorial">${icon('left')}Plannings</a>
${pageHead(`${esc(brand.label)} · ${monthLabel(plan.month)}`, `${d.posts.length} posts proposés · ${counts.garde} retenus · ${counts.envoye} dans Metricool`,
  `<form method="post" action="/editorial/${plan.id}/verifier" data-busy="Vérification…"><button class="btn">${icon('check')}Vérifier les textes</button></form><a class="btn" href="/programmation?brand=${encodeURIComponent(plan.blog_id)}">${icon('send')}Programmer avec les visuels</a><a class="btn" href="/editorial/${plan.id}/tournage">${icon('image')}Brief de tournage</a><a class="btn ghost" href="/editorial/${plan.id}/export.md">${icon('download')}Export</a>`)}
${jobsPanel(jobs)}
${memoryLine(plan, d)}
<div class="grid main-side">
<section class="panel"><div class="panel-head"><h2>${icon('target')}Stratégie du mois</h2></div><p class="lead">${esc(d.strategie)}</p>
<div class="pillars">${d.piliers.map((p) => `<div class="pillar"><div class="pillar-top"><b>${esc(p.nom)}</b><span>${p.part} %</span></div><div class="progress sm"><span class="high" style="width:${Math.min(100, p.part)}%"></span></div><small>${esc(p.pourquoi)}</small></div>`).join('')}</div></section>
<section class="panel"><div class="panel-head"><h2>${icon('calendar')}Temps forts</h2></div>
<ul class="mini-list plain">${d.temps_forts.map((t) => `<li><span class="date-chip">${esc(t.date.slice(8, 10))}/${esc(t.date.slice(5, 7))}</span><span class="grow"><b>${esc(t.evenement)}</b><small>${esc(t.idee)}</small></span></li>`).join('') || '<li class="muted">—</li>'}</ul>
${d.idees_bonus?.length ? `<h3>Idées en réserve</h3><ul class="checks">${d.idees_bonus.map((x) => `<li>${icon('sparkles')}${esc(x)}</li>`).join('')}</ul>` : ''}</section></div>
${mixPanel(d.posts)}
<section class="panel"><div class="panel-head"><h2>Calendrier</h2><div class="legend">${Object.entries(ED_STATUS).map(([, [l, c]]) => `<span class="badge ${c}"><i></i>${l}</span>`).join('')}</div></div>
<div class="month-grid"><div class="mg-head">${['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'].map((x) => `<span>${x}</span>`).join('')}</div>
<div class="mg-body">${cells.map((n) => (n ? `<div class="mg-day"><b>${n}</b>${(byDay[n] || []).map((p) => `<a href="#idee-${p.id}" class="mg-item st-${p.statut}"><span>${esc(p.heure)}</span> ${esc(p.reseau.slice(0, 2).toUpperCase())} · ${esc(p.titre)}</a>`).join('')}</div>` : '<div class="mg-day off"></div>')).join('')}</div></div></section>
<form id="send-form" method="post" action="/editorial/${plan.id}/envoyer" onsubmit="return confirm('Créer les posts cochés en BROUILLON dans Metricool ? Rien ne sera publié.')"></form>
<section class="panel"><div class="panel-head"><h2>Les idées, une par une</h2>
<div class="btn-group"><button class="btn primary" form="send-form" ${sendable ? '' : 'disabled'}>${icon('send')}Envoyer la sélection en brouillons dans Metricool</button></div></div>
<p class="muted small">Cochez les idées à envoyer. Elles arrivent dans Metricool en <b>brouillon</b>, avec le visuel de la médiathèque quand il y en a un. Sinon la CM ajoute le visuel (brief fourni), puis lance le circuit de validation client comme d’habitude.</p>
<div class="ideas">${d.posts.map((p) => ideaCard(plan, p)).join('')}</div></section>`, flash, 'editorial');
}

const DEJA = { nouveau: ['Jamais traité', 'vert'], angle: ['Nouvel angle', 'bleu'], redite: ['Déjà fait', 'rouge'] };
/** Résumé de la comparaison avec les contenus passés, en tête du planning. */
function memoryLine(plan, d) {
  if (!d.memoire) return '';
  const link = `/clients/${encodeURIComponent(plan.blog_id)}?tab=deja`;
  if (!d.memoire.n) return `<div class="alert warn">${icon('alert')}<span>Aucun contenu passé retrouvé pour ce client : rien n’a pu être comparé. <a href="${link}">Ajouter des captures de ses comptes</a>, puis relancer.</span></div>`;
  const n = (v) => d.posts.filter((p) => p.deja?.verdict === v).length;
  return `<div class="hint">${icon('recycle')}<span>Comparé à <a href="${link}">${d.memoire.n} contenus déjà publiés ou prévus</a> : ${n('nouveau')} sujet(s) jamais traité(s), ${n('angle')} nouvel(s) angle(s), ${n('redite')} redite(s) à revoir${d.memoire.remplaces ? `. ${d.memoire.remplaces} redite(s) déjà remplacée(s) par l’IA` : ''}.</span></div>`;
}
function dejaLine(x) {
  if (!x || (x.verdict === 'nouveau' && !x.date)) return '';
  const when = x.date ? `${x.prevu ? 'prévu le' : 'publié le'} ${x.date.slice(8, 10)}/${x.date.slice(5, 7)}/${x.date.slice(0, 4)}` : 'publié (date inconnue)';
  const ref = `${when} : « ${esc(x.texte)} »`;
  return `<div class="deja">${x.thumb ? `<img src="${esc(x.thumb)}" alt="" loading="lazy">` : ''}<p class="small">${x.raison ? `${esc(x.raison)} ` : ''}<span class="muted">Le plus proche, ${/^https?:/.test(x.url || '') ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${ref}</a>` : ref}</span></p></div>`;
}

function ideaCard(plan, p) {
  const [l, c] = ED_STATUS[p.statut] || ED_STATUS.propose;
  const base = `/editorial/${plan.id}/items/${p.id}`;
  return `<article class="idea st-${p.statut}" id="idee-${p.id}">
<div class="idea-head">${p.statut !== 'envoye' && p.statut !== 'ecarte' ? `<input type="checkbox" name="ids" value="${p.id}" form="send-form" ${p.statut === 'garde' ? 'checked' : ''}>` : ''}
<span class="date-chip">${esc(p.date.slice(8, 10))}/${esc(p.date.slice(5, 7))} · ${esc(p.heure)}</span>${NET(p.reseau)}<span class="chip">${esc(p.format)}</span><span class="chip violet">${esc(OBJ[p.objectif] || p.objectif)}</span><span class="chip">${esc(p.pilier)}</span>${MIX[p.type_contenu] ? `<span class="chip"><i class="dot" style="background:${MIX[p.type_contenu][1]}"></i>${MIX[p.type_contenu][0]}</span>` : ''}${p.deja ? `<span class="chip ${DEJA[p.deja.verdict][1]}">${DEJA[p.deja.verdict][0]}</span>` : ''}
<span class="badge ${c}"><i></i>${l}</span></div>
<h3>${esc(p.titre)}</h3>
${dejaLine(p.deja)}
<form method="post" action="${base}" class="idea-form">
<div class="form-row"><label><span class="lbl">Date</span><input type="date" name="date" value="${esc(p.date)}"></label><label><span class="lbl">Heure</span><input type="time" name="heure" value="${esc(p.heure)}"></label>
<label><span class="lbl">Réseau</span><input name="reseau" value="${esc(p.reseau)}"></label></div>
<label><span class="lbl">Texte</span><textarea name="texte" rows="5">${esc(p.texte)}</textarea></label>
${verifBox(p.verif, p.statut !== 'envoye' ? `<button class="btn sm primary" name="action" value="appliquer">${icon('check')}Appliquer les corrections</button>` : '')}
<label><span class="lbl">Brief visuel</span><textarea name="brief_visuel" rows="2">${esc(p.brief_visuel)}</textarea></label>
${p.media?.length ? `<div class="deja">${p.media_thumb ? `<img src="${esc(p.media_thumb)}" alt="" loading="lazy">` : ''}<p class="small">Visuel de la médiathèque, jamais utilisé.${p.statut !== 'envoye' ? ' <label class="check"><input type="checkbox" name="sans_media" value="1">Le retirer</label>' : ''}</p></div>` : ''}
<p class="small muted">${icon('sparkles')}${esc(p.pourquoi)}</p>
${p.metricool_id ? `<p class="small">Créé dans Metricool (brouillon) ${when(p.sent_at)}.</p>` : ''}
${p.error ? `<div class="alert warn">${icon('alert')}${esc(p.error)}</div>` : ''}
<div class="idea-actions"><button class="btn sm" name="action" value="save">${icon('check')}Enregistrer</button>
<button class="btn sm" name="action" value="garde">${icon('thumbup')}Retenir</button><button class="btn ghost sm" name="action" value="ecarte">${icon('x')}Écarter</button>
<span class="grow"></span><input name="instruction" placeholder="Consigne pour l’IA (ex. : plus court, angle humain)"><button class="btn sm" name="action" value="regen" data-busy="L’IA retravaille…">${icon('sparkles')}Retravailler</button></div>
</form></article>`;
}

// ---------------------------------------------------------------------------
// Onglets client : stratégie, feed, espace client
// ---------------------------------------------------------------------------
export function strategyBody({ brand, strategy, running }) {
  const enc = encodeURIComponent(brand.blog_id);
  const launch = `<form method="post" action="/clients/${enc}/strategy" data-busy="Lancement…"><button class="btn primary" ${running ? 'disabled' : ''}>${icon('sparkles')}${strategy ? 'Mettre à jour la stratégie' : 'Générer la stratégie'}</button></form>`;
  if (!strategy) return `<section class="panel">${empty('target', 'Pas encore de stratégie', 'L’IA s’appuie sur la fiche, l’historique 12 mois, le journal et un audit web (avis Google, référencement local, visibilité dans ChatGPT et les autres IA).')}<div class="center">${launch}</div></section>`;
  const s = strategy.data;
  const prio = (x) => `<span class="chip ${PRIO_TONE[x] || 'gris'}">${esc(x)}</span>`;
  return `<div class="panel-head"><p class="muted small">Mise à jour ${when(strategy.created_at)}${s.sources?.length ? ` · ${s.sources.length} source(s)` : ''}</p>${launch}</div>
<div class="grid main-side"><section class="panel"><div class="panel-head"><h2>${icon('target')}Positionnement</h2></div><p class="lead">${esc(s.positionnement)}</p><h3>Diagnostic</h3><p>${esc(s.diagnostic)}</p></section>
<section class="panel"><div class="panel-head"><h2>${icon('check')}Quick wins (cette semaine)</h2></div><ul class="checks">${s.quick_wins.map((x) => `<li>${icon('check')}${esc(x)}</li>`).join('')}</ul>
<h3>À éviter</h3><ul class="checks neg">${s.a_eviter.map((x) => `<li>${icon('x')}${esc(x)}</li>`).join('')}</ul></section></div>
<section class="panel"><div class="panel-head"><h2>Objectifs à 3 mois</h2></div><div class="table-wrap"><table><thead><tr><th>Objectif</th><th>KPI</th><th>Cible</th></tr></thead><tbody>${s.objectifs.map((o) => `<tr><td><b>${esc(o.objectif)}</b></td><td>${esc(o.kpi)}</td><td>${esc(o.cible_3_mois)}</td></tr>`).join('')}</tbody></table></div></section>
<div class="grid two"><section class="panel"><div class="panel-head"><h2>Piliers de contenu</h2></div><div class="pillars">${s.piliers.map((p) => `<div class="pillar"><div class="pillar-top"><b>${esc(p.nom)}</b><span>${p.part} %</span></div><div class="progress sm"><span class="high" style="width:${Math.min(100, p.part)}%"></span></div><small>${esc(p.description)}</small></div>`).join('')}</div></section>
<section class="panel"><div class="panel-head"><h2>Potentiel viral</h2></div><ul class="mini-list plain">${s.viralite.map((v) => `<li><span class="chip">${esc(v.format)}</span><span class="grow"><b>${esc(v.idee)}</b><small>${esc(v.pourquoi)}</small></span></li>`).join('')}</ul></section></div>
<section class="panel"><div class="panel-head"><h2>Par réseau</h2></div><div class="grid three">${s.par_reseau.map((r) => `<div class="sub-card"><h3>${NET(r.reseau)} <span class="muted small">${esc(r.frequence)}</span></h3><p class="small"><b>Rôle :</b> ${esc(r.role)}</p><p class="small"><b>Formats :</b> ${esc(r.formats)}</p><p class="small">${esc(r.a_faire)}</p></div>`).join('')}</div></section>
<div class="grid three"><section class="panel"><div class="panel-head"><h2>Conversion</h2></div><ul class="checks">${s.conversion.map((x) => `<li>${icon('check')}${esc(x)}</li>`).join('')}</ul></section>
<section class="panel"><div class="panel-head"><h2>SEO local</h2></div><ul class="mini-list plain">${s.seo_local.map((x) => `<li>${prio(x.priorite)}<span class="grow"><b>${esc(x.action)}</b><small>${esc(x.detail)}</small></span></li>`).join('')}</ul></section>
<section class="panel"><div class="panel-head"><h2>GEO (visibilité dans les IA)</h2></div><ul class="mini-list plain">${s.geo.map((x) => `<li>${prio(x.priorite)}<span class="grow"><b>${esc(x.action)}</b><small>${esc(x.constat)}</small></span></li>`).join('')}</ul></section></div>
${s.sources?.length ? `<details class="small"><summary>Sources de l’audit web</summary><ul>${s.sources.map((u) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a></li>`).join('')}</ul></details>` : ''}`;
}

export function feedBody({ brand, tiles, review, fetchedAt, running, hasInstagram }) {
  const enc = encodeURIComponent(brand.blog_id);
  if (!hasInstagram) return `<section class="panel">${empty('grid', 'Pas d’Instagram', 'Ce client n’a pas de compte Instagram connecté dans Metricool.')}</section>`;
  const probs = {};
  for (const p of review?.data?.problemes || []) for (const c of p.cases) (probs[c] ||= []).push(p.probleme);
  return `<div class="feed-layout"><section class="panel phone"><div class="ig-head">${avatar(brand.label, 'sm')}<b>${esc(brand.label)}</b></div>
<div class="ig-grid">${tiles.map((t, i) => `<a class="ig-tile ${t.upcoming ? 'upcoming' : ''} ${probs[i + 1] ? 'flag' : ''}" ${t.href ? `href="${esc(t.href)}"` : ''} title="${esc(t.label)}${probs[i + 1] ? ` · ${esc(probs[i + 1].join(' / '))}` : ''}">${t.image ? `<img src="${esc(t.image)}" loading="lazy" alt="" onerror="this.remove()">` : '<span class="ig-empty">pas de visuel</span>'}<span class="ig-n">${i + 1}</span>${t.upcoming ? `<span class="ig-badge">À venir · ${esc(t.date)}</span>` : ''}</a>`).join('') || '<p class="muted pad">Aucun post Instagram trouvé.</p>'}</div></section>
<div class="feed-side"><section class="panel"><div class="panel-head"><h2>${icon('grid')}Aperçu du feed</h2></div>
<p class="small muted">Grille telle qu’elle apparaîtra : les posts <b>à venir</b> (planifiés dans Metricool) en haut, puis les derniers publiés${fetchedAt ? ` (lus ${when(fetchedAt)})` : ''}.</p>
<div class="btn-group"><form method="post" action="/clients/${enc}/feed/refresh" data-busy="Lecture…"><button class="btn sm">${icon('refresh')}Relire les posts publiés</button></form>
<form method="post" action="/clients/${enc}/feed/review" data-busy="Lancement…"><button class="btn primary sm" ${running || !tiles.length ? 'disabled' : ''}>${icon('sparkles')}Analyser la cohérence</button></form></div></section>
${review ? `<section class="panel"><div class="panel-head"><h2>Revue du feed</h2><span class="score ${review.data.note >= 75 ? 'vert' : review.data.note >= 55 ? 'orange' : 'rouge'}"><b>${review.data.note}</b></span></div>
<p class="lead">${esc(review.data.verdict)}</p><p class="small"><b>Palette :</b> ${esc(review.data.palette)}</p><p class="small"><b>Rythme :</b> ${esc(review.data.rythme)}</p>
${review.data.problemes.length ? `<h3>À corriger</h3><ul class="checks neg">${review.data.problemes.map((p) => `<li>${icon('alert')}<span>${esc(p.probleme)} <small class="muted">cases ${p.cases.join(', ')}</small></span></li>`).join('')}</ul>` : ''}
<h3>Recommandations</h3><ul class="checks">${review.data.recommandations.map((x) => `<li>${icon('check')}${esc(x)}</li>`).join('')}</ul>
${review.data.points_forts.length ? `<h3>Points forts</h3><ul class="checks">${review.data.points_forts.map((x) => `<li>${icon('thumbup')}${esc(x)}</li>`).join('')}</ul>` : ''}
<p class="muted small">${when(review.created_at)} · ${review.data.images} visuel(s) analysé(s)</p></section>` : ''}</div></div>`;
}

export function espaceBody({ brand, links, newLink }) {
  const enc = encodeURIComponent(brand.blog_id);
  return `${newLink ? `<div class="alert ok">${icon('link')}<div><b>Lien d’accès créé.</b> Copiez-le maintenant, il ne sera plus affiché :<div class="copy-row"><input readonly value="${esc(newLink)}" onclick="this.select()"><button class="btn sm" type="button" onclick="navigator.clipboard.writeText(this.previousElementSibling.value);this.textContent='Copié'">${icon('copy')}Copier</button></div></div></div>` : ''}
<div class="grid main-side"><section class="panel"><div class="panel-head"><h2>${icon('user')}Espace client</h2></div>
<p>Le client ouvre un lien personnel (sans mot de passe, valable 1 an, révocable) et retrouve :</p>
<ul class="checks"><li>${icon('check')}les posts des 30 prochains jours, avec visuel et texte, à valider ou à commenter ;</li><li>${icon('check')}les rapports mensuels que vous avez publiés ;</li><li>${icon('check')}ses statistiques mois par mois.</li></ul>
<p class="small muted">Ses validations et commentaires arrivent dans « Retours client » et alimentent l’apprentissage. Le statut de validation officiel reste celui de Metricool : la CM le reporte si besoin.</p>
<form method="post" action="/clients/${enc}/espace" class="row add-row"><input name="label" required placeholder="Pour qui ? (ex. : Marie, gérante)"><button class="btn primary sm">${icon('plus')}Créer un lien d’accès</button></form></section>
<section class="panel"><div class="panel-head"><h2>Liens actifs</h2></div>
${links.length ? `<ul class="mini-list plain">${links.map((l) => `<li><span class="grow"><b>${esc(l.label)}</b><small>créé ${when(l.created_at)}${l.last_seen ? ` · vu ${when(l.last_seen)}` : ' · jamais ouvert'} · expire ${when(l.expires_at)}</small></span>
<form method="post" action="/clients/${enc}/espace/${l.id}/revoke" onsubmit="return confirm('Révoquer ce lien ?')"><button class="btn ghost sm">${icon('x')}Révoquer</button></form></li>`).join('')}</ul>` : empty('link', 'Aucun lien', 'Créez un lien pour donner accès à ce client.')}</section></div>`;
}

// ---------------------------------------------------------------------------
// Rapports mensuels
// ---------------------------------------------------------------------------
export function reportsPage({ user, brands, reports, months, jobs, flash }) {
  return layout('Rapports clients', user, `${pageHead('Rapports clients', 'Reporting mensuel ou trimestriel au format Héhocom, rédigé par l’IA à partir des statistiques Metricool. Vous relisez, vous publiez, puis vous l’envoyez au client.')}
${jobsPanel(jobs)}
<form method="post" action="/rapports" class="panel ed-form" data-busy="Lancement…"><div class="panel-head"><h2>${icon('sparkles')}Nouveau rapport</h2></div>
<div class="form-row"><label><span class="lbl">Client</span><select name="blog_id"><option value="*">Tous mes clients (${brands.length})</option>${brands.map((b) => `<option value="${esc(b.blog_id)}">${esc(b.label)}</option>`).join('')}</select></label>
<label><span class="lbl">Période</span><select name="month"><optgroup label="Mois">${months.filter((m) => !m.includes('T')).map((m) => `<option value="${m}">${monthLabel(m)}</option>`).join('')}</optgroup><optgroup label="Trimestres">${months.filter((m) => m.includes('T')).map((m) => `<option value="${m}">${monthLabel(m)}</option>`).join('')}</optgroup></select></label></div>
<div class="form-foot"><button class="btn primary">${icon('sparkles')}Générer</button></div></form>
<section class="panel"><div class="panel-head"><h2>Rapports</h2><input class="filter" data-filter="#rep" placeholder="Filtrer…"></div>
${reports.length ? `<div class="table-wrap"><table id="rep"><thead><tr><th>Client</th><th>Période</th><th>Posts</th><th>Interactions</th><th>Statut</th><th>Créé</th></tr></thead><tbody>
${reports.map((r) => `<tr data-href="/rapports/${r.id}"><td><span class="who">${avatar(r.brand_label, 'xs')}<b>${esc(r.brand_label)}</b></span></td><td>${monthLabel(r.month)}</td><td>${r.stats.cur?.total?.posts ?? 0}</td><td>${r.stats.cur?.total?.interactions ?? 0}${r.stats.cur?.total?.taux != null ? ` · ${r.stats.cur.total.taux} %` : ''}</td>
<td>${r.status === 'publie' ? '<span class="badge vert"><i></i>Publié</span>' : '<span class="badge gris"><i></i>Brouillon</span>'}</td><td class="muted">${when(r.created_at)}</td></tr>`).join('')}</tbody></table></div>`
  : empty('file', 'Aucun rapport', 'Générez le rapport du mois dernier pour un client ou pour tous.')}</section>`, flash, 'reports');
}

const evo = (a, b) => (b ? `${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)} %` : '');
const fmtN = (n) => (n >= 10000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1).replace('.', ',')}K` : String(n ?? 0));
const NET_LABEL = { instagram: 'Instagram', facebook: 'Facebook', linkedin: 'LinkedIn', tiktok: 'TikTok', youtube: 'YouTube', pinterest: 'Pinterest', threads: 'Threads', bluesky: 'Bluesky', twitter: 'X' };
const netName = (n) => NET_LABEL[n] || n;

/**
 * Corps du rapport, sur le modèle des reportings Héhocom : couverture, objectifs, planning, données par réseau,
 * meilleures publications, axes d'amélioration, remerciements. Une « page » par section (impression = PDF paysage).
 */
export function reportBody({ report, brand }) {
  const d = report.data, st = report.stats, cur = st.cur, prev = st.prev || {};
  const months = cur.months || [report.month];
  const first = months[0], last = months[months.length - 1];
  const range = `Du 01/${first.slice(5, 7)}/${first.slice(0, 4)} au ${new Date(Number(last.slice(0, 4)), Number(last.slice(5, 7)), 0).getDate()}/${last.slice(5, 7)}/${last.slice(0, 4)}`;
  const foot = `<div class="rp-foot"><span>REPORTING SOCIAL MEDIA</span><span>${esc(brand.label.toUpperCase())} x HÉHOCOM</span></div>`;
  const page = (title, sub, inner, cls = '') => `<section class="rp-page ${cls}"><div class="rp-top"><div><h2>${title}</h2>${sub ? `<h3>${sub}</h3>` : ''}</div><span class="rp-logo">hc.</span></div>${inner}${foot}</section>`;
  const divider = (n, t) => `<section class="rp-page rp-dark rp-divider"><span class="rp-logo">hc.</span><div class="rp-num">${n}.</div><h2>${t}</h2>${foot}</section>`;
  // Planning : calendrier de chaque mois avec les posts publiés.
  const planning = months.map((m) => {
    const [y, mo] = m.split('-').map(Number); const nDays = new Date(y, mo, 0).getDate(); const lead = (new Date(y, mo - 1, 1).getDay() + 6) % 7;
    const by = {}; for (const p of (st.planning || []).filter((x) => String(x.date).startsWith(m))) (by[Number(String(p.date).slice(8, 10))] ||= []).push(p);
    const cells = [...Array(lead).fill(0), ...Array.from({ length: nDays }, (_, i) => i + 1)];
    return page(`PLANNING ${monthLabel(m).split(' ')[0].toUpperCase()}`, 'Contenus publiés', `<div class="rp-cal">${['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'].map((x) => `<b>${x}</b>`).join('')}${cells.map((n) => (n ? `<div><small>${n}</small>${(by[n] || []).slice(0, 2).map((p) => `<span class="rp-post">${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<em>${esc(netName(p.network))}${p.type === 'reels' ? ' · reel' : ''}</em></span>`).join('')}</div>` : '<div class="off"></div>')).join('')}</div>`);
  }).join('');
  let sec = 2;
  const nets = cur.per.map((n) => {
    const txt = d.par_reseau.find((x) => x.reseau === n.reseau) || {};
    const p = (prev.per || []).find((x) => x.reseau === n.reseau) || {};
    const days = n.days || cur.days || {};
    const maxI = Math.max(1, ...Object.values(days));
    const dayKeys = Object.keys(days).sort();
    const perPost = n.posts ? Math.round(n.interactions / n.posts) : 0;
    sec++;
    return divider(String(sec).padStart(2, '0'), `DONNÉES ${netName(n.reseau).toUpperCase()}`)
      + (!n.portee && !n.vues ? '' : page(netName(n.reseau).toUpperCase(), 'Performances · vues et portée', `<div class="rp-kpis"><div class="rp-kpi"><b>${fmtN(n.portee_moy)}</b><span>personnes touchées en moyenne par publication</span></div><div class="rp-kpi"><b>${fmtN(n.vues || n.portee)}</b><span>${n.vues ? 'vues cumulées' : 'portée cumulée'}${p.posts ? ` · ${evo(n.vues || n.portee, p.vues || p.portee)} vs période précédente` : ''}</span></div><div class="rp-kpi"><b>${n.posts}</b><span>publications</span></div></div>
<p class="rp-text">${esc(txt.portee || '')}</p><p class="rp-note">📌 Portée : nombre total de personnes ayant vu votre publication. Vue : nombre de fois où le contenu a été visionné.</p>`))
      + page(netName(n.reseau).toUpperCase(), n.taux != null ? 'Taux d’engagement' : 'Engagement', `<div class="rp-kpis">${(n.mois || []).map((mm) => `<div class="rp-kpi ${mm.taux >= 4 ? 'good' : ''}"><b>${mm.taux != null ? `${String(mm.taux).replace('.', ',')} %` : `${mm.posts ? Math.round(mm.interactions / mm.posts) : 0}<small> / post</small>`}</b><span>${monthLabel(mm.month)} · ${mm.posts} post(s)</span></div>`).join('')}${(n.mois || []).length > 1 ? `<div class="rp-kpi hl"><b>${n.taux != null ? `${String(n.taux).replace('.', ',')} %` : '—'}</b><span>sur la période</span></div>` : ''}${n.taux == null ? `<div class="rp-kpi"><b>${perPost}</b><span>interactions en moyenne par publication</span></div>` : ''}</div>
<p class="rp-text">${esc(txt.engagement || '')}</p><p class="rp-note">${n.taux == null ? 'Portée non communiquée par ce réseau : le taux d’engagement ne peut pas être calculé. ' : ''}NB : un bon taux d’engagement est de 3 %, au-delà de 4 % on estime que c’est excellent en fonction du nombre d’abonnés sur le compte.</p>`)
      + page(netName(n.reseau).toUpperCase(), 'Interactions organiques', `<div class="rp-spark">${dayKeys.map((k) => `<span title="${k} : ${days[k]}" style="height:${(days[k] / maxI) * 100}%"></span>`).join('')}</div><div class="rp-kpis"><div class="rp-kpi"><b>${fmtN(n.interactions)}</b><span>interactions${p.interactions ? ` · ${evo(n.interactions, p.interactions)}` : ''}</span></div></div><p class="rp-text">${esc(txt.interactions || '')}</p>`);
  }).join('');
  const top = st.top || [];
  return `<div class="report">
<section class="rp-page rp-dark rp-cover"><span class="rp-brand">héhocom.</span><h1>REPORTING<br><span class="outline">SOCIAL MEDIA</span></h1><p class="rp-client">${esc(brand.label.toUpperCase())}</p><p class="rp-range">${range}</p></section>
${divider('01', 'CONTEXTE &amp; OBJECTIF')}
${page('CONTEXTE', '&amp; objectifs', `<div class="rp-goals">${d.objectifs.slice(0, 3).map((o, i) => `<div class="rp-goal"><span class="rp-circle">0${i + 1}</span><b>${esc(o.titre)}</b><p>${esc(o.texte)}</p></div>`).join('')}</div><p class="rp-text">${esc(d.resume)}</p>`)}
${divider('02', 'PLANNING')}
${planning}
${nets}
${divider(String(++sec).padStart(2, '0'), 'PERFORMANCES CONTENUS')}
${page('PERFORMANCES CONTENUS', 'Meilleures publications', `<table class="rp-table"><thead><tr><th></th><th>Publication</th><th>Date</th><th>Portée</th><th>Vues</th><th>Interactions</th><th>Taux d’engagement</th></tr></thead><tbody>${top.map((t, i) => `<tr><td>${t.image ? `<img src="${esc(t.image)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</td><td><small>${esc(netName(t.network))}${t.type === 'reels' ? ' · reel' : ''}</small><br>${esc(String(t.text).slice(0, 70))}${d.top_posts.find((x) => x.numero === i + 1) ? `<br><em>${esc(d.top_posts.find((x) => x.numero === i + 1).pourquoi)}</em>` : ''}</td><td>${esc(String(t.date).slice(0, 10).split('-').reverse().join('/'))}</td><td>${fmtN(t.portee)}</td><td>${fmtN(t.vues)}</td><td>${t.interactions}</td><td><b>${t.taux != null ? `${String(t.taux).replace('.', ',')} %` : '—'}</b></td></tr>`).join('')}</tbody></table>
<p class="rp-text">${esc(d.commentaire_top)}</p><p class="rp-text"><b>${esc(d.reco_top)}</b></p>`)}
${divider(String(++sec).padStart(2, '0'), 'AXES D’AMÉLIORATION')}
${page('AXES', 'd’amélioration', `<ul class="rp-axes">${d.axes_amelioration.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${d.objectifs_suivants?.length ? `<h4>Objectifs de la période suivante</h4><ul class="rp-axes small">${d.objectifs_suivants.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`)}
<section class="rp-page rp-dark rp-thanks"><span class="rp-logo">hc.</span><h1 class="outline">MERCI<br>DE VOTRE<br>ÉCOUTE.</h1><p>${esc(d.mot_agence)}</p>
<div class="rp-contact"><b>${esc(st.author?.name || 'Héhocom')}</b><span>${esc(st.author?.email || '')}</span><span>hehocom.fr</span><span>55 Bd de la Mer, 83700 Saint-Raphaël</span></div></section>
</div>`;
}

export function reportPage({ user, report, brand, shareUrl, flash }) {
  const mail = shareUrl ? `mailto:?subject=${encodeURIComponent(`Votre reporting social media · ${monthLabel(report.month)}`)}&body=${encodeURIComponent(`Bonjour,\n\nVoici votre rapport social media de ${monthLabel(report.month)} :\n${shareUrl}\n\n${report.data.resume}\n\nBelle journée,\nL'équipe Hehocom`)}` : '';
  return layout(`Rapport ${brand.label}`, user, `<a class="back" href="/rapports">${icon('left')}Rapports</a>
<div class="panel rep-actions no-print"><div class="grow"><b>${report.status === 'publie' ? 'Publié' : 'Brouillon'}</b><small class="muted"> · relisez avant de publier. Le client ne voit rien tant que le rapport n’est pas publié.</small></div>
<button class="btn sm" type="button" onclick="window.print()">${icon('download')}PDF</button>
<form method="post" action="/rapports/${report.id}/regenerer" data-busy="Lancement…"><button class="btn sm">${icon('refresh')}Régénérer</button></form>
${report.status === 'publie' ? `<div class="copy-row"><input readonly value="${esc(shareUrl)}" onclick="this.select()"><button class="btn sm" type="button" onclick="navigator.clipboard.writeText(this.previousElementSibling.value);this.textContent='Copié'">${icon('copy')}Copier le lien</button></div>
<a class="btn primary sm" href="${esc(mail)}">${icon('send')}Envoyer par e-mail</a><form method="post" action="/rapports/${report.id}/depublier"><button class="btn ghost sm">Dépublier</button></form>`
  : `<form method="post" action="/rapports/${report.id}/publier" onsubmit="return confirm('Publier ce rapport ? Il devient visible par le client (lien et espace client).')"><button class="btn primary sm">${icon('check')}Publier pour le client</button></form>`}</div>
${reportBody({ report, brand })}`, flash, 'reports');
}

// ---------------------------------------------------------------------------
// Pages publiques (client) : rapport partagé et espace client
// ---------------------------------------------------------------------------
const publicShell = (title, body) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)}</title><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet"><link rel="stylesheet" href="/style.css"></head>
<body class="public"><div class="public-wrap">${body}<p class="muted small center">Hehocom · espace client</p></div></body></html>`;

export const publicReportPage = ({ report, brand }) => publicShell(`Rapport ${brand.label}`, `<div class="panel">${reportBody({ report, brand })}</div>`);

export function portalPage({ brand, posts, reports, stats, token, flash, tab, month, months = [], monthPosts = [] }) {
  const base = `/espace/${token}`;
  const tabs = [['posts', 'Posts à valider', posts.filter((p) => !p.my).length], ['mois', 'Mon mois'], ['rapports', 'Rapports', reports.length], ['stats', 'Statistiques']];
  let body = '';
  if (tab === 'mois') {
    const [y, m] = month.split('-').map(Number); const nDays = new Date(y, m, 0).getDate(); const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
    const byDay = {}; for (const p of monthPosts) (byDay[Number(p.publication_date.slice(8, 10))] ||= []).push(p);
    const todo = monthPosts.filter((p) => !p.my).length; const asked = monthPosts.filter((p) => p.my?.verdict === 'modifs').length;
    const cell = (d) => (d ? `<div class="pm-day"><span class="pm-n">${d}</span>${(byDay[d] || []).map((p) => `<a class="pm-post ${p.my ? (p.my.verdict === 'valide' ? 'ok' : 'warn') : ''}" href="${base}?tab=posts#p-${encodeURIComponent(p.id)}" title="${esc(String(p.text || '').slice(0, 200))}">${thumb(p, 'pm-img')}<small>${esc(p.publication_date.slice(11, 16))}</small></a>`).join('')}</div>` : '<div class="pm-day empty"></div>');
    body = `<div class="pm-head"><div class="seg">${months.map((k) => `<a href="${base}?tab=mois&m=${k}" class="${k === month ? 'on' : ''}">${monthLabel(k)}</a>`).join('')}</div>
<span class="muted small">${monthPosts.length} post(s) prévus · ${monthPosts.length - todo} avec votre retour${asked ? ` · ${asked} modification(s) demandée(s)` : ''}</span></div>
<div class="pm-grid">${['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'].map((d) => `<div class="pm-dow">${d}</div>`).join('')}${[...Array(lead).fill(0), ...Array.from({ length: nDays }, (_, i) => i + 1)].map(cell).join('')}</div>
${todo ? `<form method="post" action="${base}/mois" class="pm-validate" onsubmit="return confirm('Valider les ${todo} post(s) de ${monthLabel(month)} qui n’ont pas encore de retour ?')"><input type="hidden" name="month" value="${esc(month)}">
<input name="comment" placeholder="Un mot pour l’équipe ? (facultatif)"><button class="btn primary">${icon('check')}Tout valider (${todo} post${todo > 1 ? 's' : ''})</button></form>
<p class="muted small">Les posts pour lesquels vous avez demandé une modification ne sont pas concernés. Pour un retour sur un post précis, utilisez l’onglet « Posts à valider ».</p>`
      : monthPosts.length ? '<div class="alert ok small">Tous les posts de ce mois ont votre retour. Merci !</div>' : ''}`;
  } else if (tab === 'rapports') {
    body = reports.length ? `<ul class="mini-list">${reports.map((r) => `<li><a href="${base}/rapports/${r.id}">${icon('file')}<span class="grow"><b>${monthLabel(r.month)}</b><small>${esc(r.data.titre)}</small></span>${icon('right')}</a></li>`).join('')}</ul>` : empty('file', 'Pas encore de rapport');
  } else if (tab === 'stats') {
    const max = Math.max(1, ...stats.map((s) => s.interactions));
    body = stats.length ? `<div class="table-wrap"><table><thead><tr><th>Mois</th><th>Posts</th><th>Interactions</th><th></th></tr></thead><tbody>${stats.map((s) => `<tr><td>${monthLabel(s.month)}</td><td>${s.posts}</td><td>${s.interactions}</td><td style="width:40%"><div class="progress sm"><span class="high" style="width:${(s.interactions / max) * 100}%"></span></div></td></tr>`).join('')}</tbody></table></div>` : empty('chart', 'Statistiques bientôt disponibles', 'Elles apparaissent avec les rapports mensuels.');
  } else {
    body = posts.length ? `<div class="portal-posts">${posts.map((p) => `<article class="pp" id="p-${esc(p.id)}">${thumb(p, 'pp-img')}<div class="pp-body"><div class="small muted">${when(p.publication_date)} · ${JSON.parse(p.networks || '[]').map(NET).join(' ')} ${clientBadge(p.client_status)}</div>
<p>${esc(p.text || '').replace(/\n/g, '<br>')}</p>${p.my ? `<div class="alert ${p.my.verdict === 'valide' ? 'ok' : 'warn'} small">${icon('check')}Votre retour : ${esc(p.my.verdict === 'valide' ? 'validé' : 'modification demandée')}${p.my.comment ? ` · « ${esc(p.my.comment)} »` : ''}</div>` : ''}
<form method="post" action="${base}/posts/${encodeURIComponent(p.id)}" class="pp-form"><input name="comment" placeholder="Un commentaire ? (obligatoire pour demander une modification)">
<button class="btn primary sm" name="verdict" value="valide">${icon('check')}Je valide</button><button class="btn sm" name="verdict" value="modifs">${icon('message')}Demander une modification</button></form></div></article>`).join('')}</div>` : empty('check', 'Rien à valider', 'Aucun post prévu dans les 30 prochains jours.');
  }
  return publicShell(`Espace ${brand.label}`, `<div class="portal-head">${avatar(brand.label, 'lg')}<div><small class="muted">Espace client</small><h1>${esc(brand.label)}</h1></div></div>
${flash ? `<div class="flash">${icon('check')}<span>${esc(flash)}</span></div>` : ''}
<nav class="tabs">${tabs.map(([k, l, n]) => `<a href="${base}?tab=${k}" class="${tab === k ? 'on' : ''}">${l}${n ? `<span>${n}</span>` : ''}</a>`).join('')}</nav>
<section class="panel">${body}</section>`);
}

export const portalReportPage = ({ report, brand, token }) => publicShell(`Rapport ${brand.label}`, `<a class="back" href="/espace/${token}?tab=rapports">${icon('left')}Retour</a><div class="panel">${reportBody({ report, brand })}</div>`);
export const portalGone = () => publicShell('Lien expiré', `<div class="panel">${empty('link', 'Lien invalide ou expiré', 'Demandez un nouveau lien à votre community manager.')}</div>`);

// ---------------------------------------------------------------------------
// Brief de tournage (imprimable)
export function shootPage({ user, plan, brand, jobs, flash }) {
  const t = plan.data.tournage; const byId = Object.fromEntries(plan.data.posts.map((p) => [String(p.id), p]));
  const gen = `<form method="post" action="/editorial/${plan.id}/tournage" data-busy="Préparation…"><button class="btn${t ? '' : ' primary'}">${icon(t ? 'refresh' : 'sparkles')}${t ? 'Régénérer' : 'Préparer le brief'}</button></form>`;
  const body = !t ? empty('Pas encore de brief', 'L’IA regroupe les visuels du planning en séances de prise de vue : lieux, plans à ramener, cadrage, matériel.') : `
<section class="panel shoot"><p class="lead">${esc(t.resume)}</p>
<div class="grid two"><div><h3>Matériel</h3><ul>${t.materiel.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div><div><h3>À éviter</h3><ul>${t.a_eviter.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div></div></section>
${t.seances.map((s, i) => `<section class="panel shoot"><div class="panel-head"><h2>${i + 1}. ${esc(s.titre)}</h2><span class="muted">${esc(s.lieu)} · ${esc(s.moment)} · ${esc(s.duree)}</span></div>
<table class="table shoot-table"><thead><tr><th class="ck"></th><th>Plan</th><th>Cadrage</th><th>Format</th><th>Pour</th></tr></thead><tbody>
${s.plans.map((p) => `<tr><td class="ck">☐</td><td><b>${esc(p.plan)}</b>${p.notes ? `<small class="muted">${esc(p.notes)}</small>` : ''}</td><td>${esc(p.cadrage)}</td><td>${esc(p.format)}</td>
<td>${p.refs.map((r) => byId[r]).filter(Boolean).map((x) => `<span class="chip">${esc(x.date.slice(8, 10))}/${esc(x.date.slice(5, 7))} ${esc(x.titre).slice(0, 40)}</span>`).join(' ')}</td></tr>`).join('')}</tbody></table></section>`).join('')}`;
  return layout(`Brief de tournage ${brand.label}`, user, `<a class="back" href="/editorial/${plan.id}">${icon('left')}Planning</a>
${pageHead(`Brief de tournage · ${esc(brand.label)}`, `${monthLabel(plan.month)} · ${plan.data.posts.filter((p) => p.statut !== 'ecarte').length} visuels à produire`,
  `${t ? `<button class="btn" type="button" onclick="window.print()">${icon('download')}Imprimer / PDF</button>` : ''}${gen}`)}
${jobsPanel(jobs)}${body}`, flash, 'editorial');
}

// ---------------------------------------------------------------------------
// Banque d'idées
const ID_STATUS = { nouvelle: null, ajoutee: ['Dans le planning', 'vert'], ecartee: ['Écartée', 'gris'] };
export function ideasPage({ user, brands, brand, banks, week, activeCount, flash, jobs }) {
  const sel = `<form method="get" action="/idees" class="row-gap"><select name="brand" onchange="this.form.submit()"><option value="">Tous les clients</option>${brands.map((b) => `<option value="${esc(b.blog_id)}"${b.blog_id === brand ? ' selected' : ''}>${esc(b.label)}</option>`).join('')}</select></form>`;
  const gen = brand ? `<form method="post" action="/idees/generer" data-busy="Génération…"><input type="hidden" name="blog_id" value="${esc(brand)}"><button class="btn primary">${icon('sparkles')}10 nouvelles idées</button></form>`
    : `<form method="post" action="/idees/generer" data-busy="Lancement…" onsubmit="return confirm('Générer 10 idées pour chacun des ${activeCount} clients actifs ?')"><button class="btn">${icon('sparkles')}Générer pour les ${activeCount} clients actifs</button></form>`;
  const card = (bank, x) => { const st = ID_STATUS[x.statut];
    return `<article class="idea-card${x.statut !== 'nouvelle' ? ' done' : ''}"><div class="idea-top">${NET(x.reseau)}<span class="chip">${esc(x.format)}</span>${MIX[x.type_contenu] ? `<span class="chip"><i class="dot" style="background:${MIX[x.type_contenu][1]}"></i>${MIX[x.type_contenu][0]}</span>` : ''}${st ? `<span class="chip ${st[1]}">${st[0]}</span>` : ''}</div>
<h3>${esc(x.titre)}</h3><p>${esc(x.accroche)}</p><small class="muted">${icon('image')} ${esc(x.visuel)}</small><small class="muted">${esc(x.pourquoi)}</small>
${x.statut === 'nouvelle' ? `<div class="row-gap"><form method="post" action="/idees/${bank.id}/${x.i}"><button class="btn sm primary" name="action" value="planning">${icon('plus')}Ajouter au planning</button></form><form method="post" action="/idees/${bank.id}/${x.i}"><button class="btn sm ghost" name="action" value="ecarter">Écarter</button></form></div>`
      : x.plan_id ? `<a class="small" href="/editorial/${x.plan_id}">Voir le planning →</a>` : ''}</article>`; };
  const body = banks.length ? banks.map((b) => `<section class="panel"><div class="panel-head"><h2>${avatar(b.brand_label, 'xs')}${esc(b.brand_label)}</h2><span class="muted small">${b.week === week ? 'cette semaine' : `semaine du ${esc(b.week.slice(8, 10))}/${esc(b.week.slice(5, 7))}`} · ${b.data.filter((x) => x.statut === 'nouvelle').length} à trier</span>
${brand ? '' : `<a class="btn sm ghost" href="/idees?brand=${encodeURIComponent(b.blog_id)}">Ouvrir</a>`}</div><div class="ideas-grid">${b.data.map((x) => card(b, x)).join('')}</div></section>`).join('')
    : empty('Pas encore d’idées', brand ? 'Cliquez sur « 10 nouvelles idées » pour ce client.' : 'Chaque lundi matin, l’IA propose 10 idées par client actif. Vous pouvez aussi les générer maintenant.');
  return layout('Banque d’idées', user, `${pageHead('Banque d’idées', '10 idées de posts par client et par semaine, nourries par l’historique, la fiche, les temps forts et les tendances. Ajoutez celles qui vous plaisent au planning du mois en un clic.', `${sel}${gen}`)}
${jobsPanel(jobs)}${body}`, flash, 'idees');
}

// ---------------------------------------------------------------------------
// Benchmark concurrents (onglet de la fiche client)
export function benchBody({ brand, bench, running }) {
  const list = bench?.competitors || []; const d = bench?.data; const prio = (x) => `<span class="chip ${PRIO_TONE[x] || 'gris'}">${esc(x)}</span>`;
  const form = `<section class="panel"><div class="panel-head"><h2>${icon('target')}Concurrents suivis</h2></div>
<form method="post" action="/clients/${encodeURIComponent(brand.blog_id)}/concurrents" data-busy="Analyse…" class="bench-form">
${[0, 1, 2].map((i) => `<div class="bench-row"><input name="nom" placeholder="Concurrent ${i + 1} (nom)" value="${esc(list[i]?.nom || '')}"><input name="lien" placeholder="Lien Instagram ou site (facultatif)" value="${esc(list[i]?.lien || '')}"></div>`).join('')}
<div class="row-gap"><button class="btn primary" formaction="/clients/${encodeURIComponent(brand.blog_id)}/concurrents?go=1"${running ? ' disabled' : ''}>${icon('search')}${d ? 'Relancer le benchmark' : 'Lancer le benchmark'}</button><button class="btn ghost">Enregistrer sans analyser</button>
<span class="muted small">Recherche web sur leurs comptes, formats et rythme, puis comparaison avec ${esc(brand.label)}.</span></div></form></section>`;
  if (!d) return form + (running ? '<p class="muted">Benchmark en cours…</p>' : '');
  return `${form}<section class="panel"><div class="panel-head"><h2>${icon('chart')}Synthèse</h2><span class="muted small">${esc(new Date(bench.created_at).toLocaleDateString('fr-FR'))}</span></div><p class="lead">${esc(d.synthese)}</p></section>
<div class="bench-grid">${d.concurrents.map((c) => `<section class="panel"><div class="panel-head"><h2>${esc(c.nom)}</h2><span class="stars" title="Force sur les réseaux">${'★'.repeat(Math.max(0, Math.min(5, c.note)))}${'☆'.repeat(5 - Math.max(0, Math.min(5, c.note)))}</span></div>
<p class="small"><b>Positionnement :</b> ${esc(c.positionnement)}</p><p class="small"><b>Comptes :</b> ${esc(c.reseaux)}</p><p class="small"><b>Rythme :</b> ${esc(c.frequence)} · <b>Formats :</b> ${esc(c.formats)}</p>
<h3 class="bench-h">Ce qui marche</h3><ul class="small">${c.ce_qui_marche.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><h3 class="bench-h">Points faibles</h3><ul class="small">${c.points_faibles.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>`).join('')}</div>
<div class="grid two"><section class="panel"><div class="panel-head"><h2>${icon('target')}Opportunités</h2></div><ul class="mini-list plain">${d.opportunites.map((o) => `<li>${prio(o.priorite)}<span class="grow"><b>${esc(o.action)}</b><small>${esc(o.pourquoi)}</small></span></li>`).join('')}</ul></section>
<section class="panel"><div class="panel-head"><h2>${icon('sparkles')}À tester / à éviter</h2></div><ul class="small">${d.a_tester.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><h3 class="bench-h">À éviter</h3><ul class="small">${d.a_eviter.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section></div>
${d.sources?.length ? `<details class="small muted"><summary>${d.sources.length} source(s)</summary><ul>${d.sources.map((u) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a></li>`).join('')}</ul></details>` : ''}`;
}
