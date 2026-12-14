import { verifBox } from './views2.js';
// Écrans v4 (suite) : médiathèque, studio de création, temps forts, commentaires.
import { esc, icon, avatar, layout, pageHead, jobsPanel, when, empty } from './views.js';

const NET = (n) => `<span class="net net-${esc(String(n).toLowerCase())}">${esc(n)}</span>`;
const OBJ = { notoriete: 'Notoriété', engagement: 'Engagement', conversion: 'Conversion', communaute: 'Communauté', recrutement: 'Recrutement' };
const mediaTag = (a, cls = '') => (a.kind === 'video'
  ? `<video class="${cls}" src="${esc(a.url)}" ${a.thumb ? `poster="${esc(a.thumb)}"` : ''} muted loop playsinline preload="none" onmouseenter="this.play()" onmouseleave="this.pause()"></video>`
  : `<img class="${cls}" src="${esc(a.url)}" alt="" loading="lazy">`);

// ---------------------------------------------------------------------------
// Médiathèque (onglet client)
// ---------------------------------------------------------------------------
export function mediaBody({ brand, assets, falReady }) {
  const enc = encodeURIComponent(brand.blog_id);
  const tags = [...new Set(assets.flatMap((a) => a.tags))].slice(0, 30);
  return `<div class="grid main-side"><section class="panel"><div class="panel-head"><h2>${icon('plus')}Ajouter des médias</h2></div>
<form method="post" action="/clients/${enc}/medias" enctype="multipart/form-data" class="drop" data-busy="Envoi…">
<label class="dropzone">${icon('download')}<b>Déposez vos photos et vidéos</b><small>JPG, PNG, WEBP, MP4, MOV · 500 Mo max par fichier</small><input type="file" name="files" multiple accept="image/*,video/mp4,video/quicktime,video/webm" onchange="this.form.querySelector('.drop-n').textContent=this.files.length+' fichier(s) sélectionné(s)'"></label>
<div class="row"><span class="drop-n muted small"></span><span class="grow"></span><button class="btn primary">${icon('plus')}Ajouter à la médiathèque</button></div></form>
<form method="post" action="/clients/${enc}/medias/import" class="row add-row" data-busy="Import…"><input name="url" required placeholder="Lien direct Frame.io (Télécharger), Google Drive, Dropbox, WeTransfer…"><button class="btn sm">${icon('link')}Importer</button></form>
<p class="muted small">Chaque média est décrit par l’IA (sujet, ambiance, qualité, réseaux conseillés) pour être retrouvé et proposé au bon endroit.</p></section>
<section class="panel"><div class="panel-head"><h2>${icon('sparkles')}Créer des posts</h2></div>
<p class="small">Cochez des médias puis lancez le studio : l’IA propose les posts réseau par réseau, avec légendes adaptées, objectif et retouches.</p>
<form id="studio-form" method="post" action="/studio" data-busy="Lancement…"><input type="hidden" name="blog_id" value="${esc(brand.blog_id)}">
<label class="stack"><span class="lbl">Thème (facultatif)</span><input name="theme" placeholder="Ex. : Nouvel An, nouvelle carte, coulisses"></label>
<div class="row"><label class="stack"><span class="lbl">Nombre de posts</span><input type="number" name="count" min="1" max="12" value="4"></label><span class="grow"></span>
<button class="btn primary">${icon('sparkles')}Lancer le studio</button></div>
<p class="muted small">Sans média coché, l’IA crée le visuel${falReady ? ' (fal.ai)' : ' (clé fal.ai absente : prompt seulement)'}.</p></form></section></div>
<section class="panel"><div class="panel-head"><h2>${icon('grid')}Médiathèque</h2><span class="muted small">${assets.length} média(s)</span>${tags.length ? `<div class="tagbar">${tags.map((t) => `<button type="button" class="chip" onclick="document.querySelectorAll('.asset').forEach(e=>e.hidden=!e.dataset.tags.includes('${esc(t)}'))">${esc(t)}</button>`).join('')}<button type="button" class="chip violet" onclick="document.querySelectorAll('.asset').forEach(e=>e.hidden=false)">tout</button></div>` : ''}</div>
${assets.length ? `<div class="assets">${assets.map((a) => `<label class="asset ${a.used ? 'used' : ''}" data-tags="${esc(a.tags.join(' '))}"><input type="checkbox" name="ids" value="${a.id}" form="studio-form">
<div class="asset-media">${mediaTag(a)}${a.kind === 'video' ? `<span class="asset-kind">${icon('posts')}vidéo</span>` : ''}${a.source === 'ia' ? '<span class="asset-kind ia">IA</span>' : ''}${a.qualite ? `<span class="asset-q ${a.qualite >= 7 ? 'ok' : a.qualite >= 5 ? 'mid' : 'low'}">${a.qualite}/10</span>` : ''}</div>
<div class="asset-body"><b>${esc(a.description || a.name)}</b>${a.remarques ? `<small class="warn-t">${icon('alert')}${esc(a.remarques)}</small>` : ''}<div>${a.reseaux.map(NET).join('')}</div>
<div class="asset-foot"><small class="muted">${when(a.created_at)}${a.used ? ' · utilisé' : ''}</small><form method="post" action="/clients/${enc}/medias/${a.id}/delete" onsubmit="return confirm('Supprimer ce média ?')"><button class="icon-btn sm" title="Supprimer">${icon('x')}</button></form></div></div></label>`).join('')}</div>`
  : empty('grid', 'Médiathèque vide', 'Déposez les photos et vidéos de la dernière prod, l’IA les décrit et propose les posts.')}</section>`;
}

// ---------------------------------------------------------------------------
// Studio
// ---------------------------------------------------------------------------
export function studioListPage({ user, sessions, brands, jobs, flash }) {
  return layout('Studio de création', user, `${pageHead('Studio de création', 'Les propositions de posts de l’IA, à partir de vos médias ou de visuels générés. Vous validez, l’IA prépare tout dans Metricool en brouillon.',
  `<a class="btn" href="/temps-forts">${icon('calendar')}Temps forts</a>`)}
${jobsPanel(jobs)}
<form method="post" action="/studio" class="panel ed-form" data-busy="Lancement…"><div class="panel-head"><h2>${icon('sparkles')}Nouvelle session</h2><span class="muted small">Pour partir de vos médias, passez par l’onglet Médiathèque du client.</span></div>
<div class="form-row"><label><span class="lbl">Client</span><select name="blog_id">${brands.map((b) => `<option value="${esc(b.blog_id)}">${esc(b.label)}</option>`).join('')}</select></label>
<label><span class="lbl">Thème</span><input name="theme" required placeholder="Ex. : Nouvel An, fermeture annuelle, nouveauté"></label><label><span class="lbl">Posts</span><input type="number" name="count" min="1" max="8" value="2"></label></div>
<label class="check"><input type="checkbox" name="use_library" value="1" checked>Chercher d’abord dans la médiathèque du client (sinon création IA)</label>
<div class="form-foot"><button class="btn primary">${icon('sparkles')}Proposer</button></div></form>
<section class="panel"><div class="panel-head"><h2>Sessions</h2></div>
${sessions.length ? `<div class="table-wrap"><table><thead><tr><th>Client</th><th>Thème</th><th>Posts</th><th>Dans Metricool</th><th>Créé</th></tr></thead><tbody>${sessions.map((s) => `<tr data-href="/studio/${s.id}"><td><span class="who">${avatar(s.brand_label, 'xs')}<b>${esc(s.brand_label)}</b></span></td><td>${esc(s.theme || 'Médias')}</td><td>${s.n}</td><td>${s.sent}</td><td class="muted">${when(s.created_at)}</td></tr>`).join('')}</tbody></table></div>` : empty('sparkles', 'Aucune session', 'Lancez le studio depuis la médiathèque d’un client ou depuis un temps fort.')}</section>`, flash, 'studio');
}

/** Aperçu « comme sur le réseau ». */
function mock(net, brand, media, text, fmt) {
  const m = media ? mediaTag(media, 'mk-media') : '<div class="mk-media mk-empty">visuel à venir</div>';
  const t = esc(text || '').replace(/\n/g, '<br>');
  const head = `<div class="mk-head">${avatar(brand.label, 'xs')}<b>${esc(brand.label)}</b></div>`;
  if (net === 'linkedin' || net === 'facebook') return `<div class="mk mk-${net}">${head}<div class="mk-text">${t}</div>${m}<div class="mk-actions">${net === 'linkedin' ? 'J’aime · Commenter · Republier' : 'J’aime · Commenter · Partager'}</div></div>`;
  if (net === 'tiktok' || fmt === 'story' || fmt === 'reel') return `<div class="mk mk-vertical">${m}<div class="mk-overlay"><b>@${esc(brand.label.split(' ')[0].toLowerCase())}</b><span>${t.slice(0, 160)}</span></div></div>`;
  if (net === 'twitter' || net === 'x') return `<div class="mk mk-x">${head}<div class="mk-text">${t}</div>${m}</div>`;
  return `<div class="mk mk-instagram">${head}${m}<div class="mk-actions">♡ 💬 ➤</div><div class="mk-text"><b>${esc(brand.label.split(' ')[0].toLowerCase())}</b> ${t}</div></div>`;
}

export function studioPage({ user, session, brand, assets, jobs, falReady, flash }) {
  const props = session.data.propositions;
  const byId = Object.fromEntries(assets.map((a) => [a.id, a]));
  return layout(`Studio ${brand.label}`, user, `<a class="back" href="/studio">${icon('left')}Studio</a>
${pageHead(`${esc(brand.label)} · ${esc(session.theme || 'propositions depuis la médiathèque')}`, `${props.length} proposition(s) · cochez les réseaux à créer dans Metricool (en brouillon)`,
  `<form method="post" action="/studio/${session.id}/verifier" data-busy="Vérification…"><button class="btn">${icon('check')}Vérifier les textes</button></form>`)}
${jobsPanel(jobs)}
${props.map((p, i) => {
    const media = (p.asset_ids || []).map((id) => byId[id]).filter(Boolean);
    const main = media[0] || null;
    const base = `/studio/${session.id}/props/${i}`;
    return `<section class="panel prop" id="prop-${i}"><div class="panel-head"><h2>${icon('sparkles')}${esc(p.titre)}</h2><span class="date-chip">${esc(p.date_conseillee)}</span></div>
<div class="prop-grid"><div class="prop-media">${media.length ? media.map((a) => mediaTag(a, 'pm')).join('') : '<div class="pm mk-empty">Pas encore de visuel</div>'}
${p.retouche?.necessaire && main ? `<div class="hint small">${icon('alert')}<span>Retouche conseillée : ${esc(p.retouche.consigne)}</span></div>` : ''}
<div class="btn-col">${main && main.kind === 'image' ? `<form method="post" action="${base}/retouch" data-busy="Retouche…" class="row"><input name="consigne" value="${esc(p.retouche?.consigne || '')}" placeholder="Consigne de retouche (en anglais ou français)"><button class="btn sm" ${falReady ? '' : 'disabled'}>${icon('sparkles')}Retoucher</button></form>` : ''}
<form method="post" action="${base}/image" data-busy="Création…" class="row"><input name="prompt" value="${esc(p.creation_ia?.prompt || '')}" placeholder="Décrivez le visuel à créer"><button class="btn sm" ${falReady ? '' : 'disabled'}>${icon('posts')}${main ? 'Autre visuel IA' : 'Créer le visuel IA'}</button></form>
${main && main.kind === 'image' ? `<form method="post" action="${base}/video" data-busy="Vidéo…" class="row" onsubmit="return confirm('Générer une vidéo de 5 s à partir de ce visuel ? (quelques minutes, coût fal.ai plus élevé)')"><input name="prompt" placeholder="Mouvement souhaité (ex. : lent travelling, bougies qui scintillent)"><button class="btn sm" ${falReady ? '' : 'disabled'}>${icon('posts')}Animer en vidéo</button></form>` : ''}
${!falReady ? '<p class="muted small">Clé fal.ai absente : création et retouche indisponibles.</p>' : ''}</div></div>
<form method="post" action="${base}/send" class="prop-nets" onsubmit="return confirm('Créer les réseaux cochés en BROUILLON dans Metricool ? Rien ne sera publié.')">
${p.reseaux.map((r, j) => `<div class="pn ${r.statut === 'envoye' ? 'sent' : ''}"><div class="pn-head">${r.statut === 'envoye' ? `<span class="badge bleu"><i></i>Dans Metricool</span>` : `<input type="checkbox" name="nets" value="${j}" checked>`}${NET(r.reseau)}<span class="chip">${esc(r.format)}</span><span class="chip violet">${esc(OBJ[r.objectif] || r.objectif)}</span><span class="muted small">${esc(r.heure)}</span></div>
${mock(r.reseau, brand, main, r.texte, r.format)}
<textarea name="texte_${j}" rows="5">${esc(r.texte)}</textarea>${verifBox(r.verif, r.statut !== 'envoye' ? `<button class="btn sm primary" name="only" value="fix_${j}">${icon('check')}Appliquer les corrections</button>` : '')}<p class="small muted">${icon('target')}${esc(r.pourquoi)}</p>${r.error ? `<div class="alert warn small">${icon('alert')}${esc(r.error)}</div>` : ''}</div>`).join('')}
<div class="prop-foot"><label class="stack"><span class="lbl">Date</span><input type="date" name="date" value="${esc(p.date_conseillee)}"></label><span class="grow"></span>
<button class="btn" name="only" value="save">${icon('check')}Enregistrer les textes</button><button class="btn primary">${icon('send')}Créer dans Metricool (brouillon)</button></div></form></div></section>`;
  }).join('') || `<section class="panel">${empty('sparkles', 'Aucune proposition')}</section>`}`, flash, 'studio');
}

// ---------------------------------------------------------------------------
// Temps forts
// ---------------------------------------------------------------------------
export function seasonsPage({ user, events, brands, flash, jobs }) {
  return layout('Temps forts', user, `${pageHead('Temps forts', 'Fêtes, saisons et dates clés de chaque secteur (restauration, hôtellerie, sport…) sur 60 jours. Pour chaque client, voyez s’il a déjà un post prévu et créez-le en un clic (visuel ou vidéo IA si besoin).')}
${jobsPanel(jobs)}
${events.map((e) => `<section class="panel"><div class="panel-head"><h2>${icon('calendar')}${esc(e.label)}${e.sector ? ` <span class="chip violet">${esc(e.sectorLabel)}</span>` : ''}</h2><span class="date-chip">${esc(e.dateLabel)}</span><span class="muted small">${e.days === 0 ? "aujourd'hui" : `dans ${e.days} jour(s)`} · ${e.missing.length} client(s) sans post autour</span></div>
${e.missing.length ? `<form method="post" action="/temps-forts/creer" data-busy="Lancement…" onsubmit="return confirm('Préparer un post « ${esc(e.label)} » pour les clients cochés ? (1 proposition par client, visuel IA si aucun média)')">
<input type="hidden" name="theme" value="${esc(e.label)}"><input type="hidden" name="date" value="${esc(e.date)}">
<div class="season-grid">${e.missing.map((b) => `<label class="season-c"><input type="checkbox" name="ids" value="${esc(b.blog_id)}">${avatar(b.label, 'xs')}<span>${esc(b.label)}</span></label>`).join('')}</div>
<div class="row mt"><button type="button" class="btn ghost sm" onclick="this.form.querySelectorAll('input[name=ids]').forEach(c=>c.checked=true)">Tout cocher</button><span class="grow"></span><button class="btn primary sm">${icon('sparkles')}Créer le post pour la sélection</button></div></form>` : `<p class="muted">${icon('check')} Tous les clients actifs ont un post prévu.</p>`}
${e.covered.length ? `<p class="small muted mt">Déjà prévu : ${e.covered.map((b) => esc(b.label)).join(', ')}</p>` : ''}</section>`).join('') || `<section class="panel">${empty('calendar', 'Aucun temps fort dans les 60 jours')}</section>`}`, flash, 'seasons');
}

// ---------------------------------------------------------------------------
// Commentaires
// ---------------------------------------------------------------------------
const CAT = { question: ['Question', 'bleu'], compliment: ['Compliment', 'vert'], reclamation: ['Réclamation', 'rouge'], avis_negatif: ['Avis négatif', 'rouge'], spam: ['Spam', 'gris'], mention: ['Mention', 'violet'], autre: ['Autre', 'gris'] };
export function commentsList(comments, { showBrand = false } = {}) {
  if (!comments.length) return empty('message', 'Aucun commentaire à traiter', 'Lancez « Récupérer les commentaires » : Facebook, Instagram, LinkedIn, YouTube et TikTok (via l’Inbox Metricool).');
  return `<ul class="comments">${comments.map((c) => { const [l, t] = CAT[c.categorie] || CAT.autre; return `<li class="cm ${c.status} prio-${c.priorite || 'basse'}">
<div class="cm-head">${NET(c.network)}${showBrand ? `<b>${esc(c.brand_label)}</b>` : ''}<span class="muted small">${esc(c.author || 'anonyme')} · ${when(c.created || c.fetched_at)}</span>${c.categorie ? `<span class="badge ${t}"><i></i>${l}</span>` : ''}${c.priorite === 'haute' ? '<span class="chip rouge">priorité</span>' : ''}</div>
<p class="cm-text">« ${esc(c.text)} »</p>${c.post_text ? `<p class="small muted">sur : ${esc(c.post_text.slice(0, 100))}${c.post_url ? ` · <a class="link" href="${esc(c.post_url)}" target="_blank" rel="noopener">voir le post</a>` : ''}</p>` : ''}
<form method="post" action="/commentaires/${c.id}" class="cm-form"><textarea name="reponse" rows="2" placeholder="Réponse">${esc(c.reponse || '')}</textarea>
<div class="row"><button type="button" class="btn sm" onclick="navigator.clipboard.writeText(this.form.reponse.value);this.textContent='Copié'">${icon('copy')}Copier</button>
<button class="btn sm" name="action" value="traite">${icon('check')}Répondu</button><button class="btn ghost sm" name="action" value="ignore">Ignorer</button><button class="btn ghost sm" name="action" value="save">Enregistrer</button></div></form></li>`; }).join('')}</ul>`;
}
export function commentsPage({ user, comments, brands, brandFilter, counts, jobs, flash }) {
  return layout('Commentaires', user, `${pageHead('Commentaires', `${counts.nouveau} à traiter · ${counts.haute} prioritaire(s). L’IA classe chaque commentaire et propose une réponse au ton de la marque ; vous copiez puis répondez dans l’Inbox Metricool.`,
  `<form method="get" class="select-form"><select name="brand" onchange="this.form.submit()"><option value="">Tous mes clients</option>${brands.map((b) => `<option value="${esc(b.blog_id)}" ${b.blog_id === brandFilter ? 'selected' : ''}>${esc(b.label)}</option>`).join('')}</select></form>
<form method="post" action="/commentaires/sync" data-busy="Récupération…"><input type="hidden" name="brand" value="${esc(brandFilter || '')}"><button class="btn primary">${icon('refresh')}Récupérer les commentaires</button></form>`)}
${jobsPanel(jobs)}<section class="panel">${commentsList(comments, { showBrand: !brandFilter })}</section>`, flash, 'comments');
}

// ---------------------------------------------------------------------------
// Recyclage des meilleurs posts
export function recyclePage({ user, brands, brand, tops, known, flash, jobs }) {
  const kn = Object.fromEntries(known.map((k) => [k.blog_id, k.created_at]));
  const sel = `<form method="get" action="/recyclage" class="row-gap"><select name="brand" onchange="this.form.submit()"><option value="">Choisir un client…</option>${brands.map((b) => `<option value="${esc(b.blog_id)}"${b.blog_id === brand ? ' selected' : ''}>${esc(b.label)}${kn[b.blog_id] ? ' ✓' : ''}</option>`).join('')}</select></form>`;
  const find = brand ? `<form method="post" action="/recyclage/chercher" data-busy="Recherche…"><input type="hidden" name="blog_id" value="${esc(brand)}"><button class="btn${tops ? '' : ' primary'}">${icon(tops ? 'refresh' : 'search')}${tops ? 'Mettre à jour' : 'Chercher les meilleurs posts (12 mois)'}</button></form>` : '';
  const old = (d) => (Date.now() - new Date(d).getTime()) / 864e5;
  const card = (p) => `<article class="recy-card">${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<div class="recy-noimg">pas de visuel</div>'}
<div class="recy-body"><div class="idea-top"><span class="net net-${esc(p.network)}">${esc(p.network)}</span><span class="chip">${esc(p.type)}</span><span class="chip">${esc(p.date.slice(8, 10))}/${esc(p.date.slice(5, 7))}/${esc(p.date.slice(0, 4))}</span>${old(p.date) < 90 ? '<span class="chip jaune">récent</span>' : ''}</div>
<b class="recy-score">${p.score} interactions${p.reach ? ` · ${p.reach} portée` : ''}</b><p>${esc(String(p.text).slice(0, 220))}${String(p.text).length > 220 ? '…' : ''}</p>
<div class="row-gap">${p.recycled ? `<a class="btn sm" href="/studio/${p.recycled}">Voir la nouvelle version</a>` : ''}<form method="post" action="/recyclage/${encodeURIComponent(brand)}/${p.i}" data-busy="Recyclage…"><button class="btn sm${p.recycled ? ' ghost' : ' primary'}">${icon('recycle')}${p.recycled ? 'Recycler encore' : 'Recycler'}</button></form>${p.url ? `<a class="btn sm ghost" href="${esc(p.url)}" target="_blank" rel="noopener">${icon('external')}Original</a>` : ''}</div></div></article>`;
  const body = !brand ? empty('Choisissez un client', 'L’outil retrouve ses 12 posts les plus performants des 12 derniers mois. « Recycler » reprend le visuel et demande à l’IA une nouvelle version (nouvel angle, nouveau texte) dans le studio.')
    : !tops ? empty('Pas encore de classement', 'Cliquez sur « Chercher les meilleurs posts » : lecture des statistiques Metricool sur 12 mois.')
    : tops.data.length ? `<p class="muted small">Classement du ${esc(new Date(tops.created_at).toLocaleDateString('fr-FR'))}. Les posts marqués « récent » ont moins de 3 mois : attendez un peu avant de les recycler.</p><div class="recy-grid">${tops.data.map(card).join('')}</div>`
    : empty('Aucun post publié trouvé', 'Metricool ne renvoie pas de statistiques sur 12 mois pour ce client.');
  return layout('Recyclage', user, `${pageHead('Recyclage des meilleurs posts', 'Ce qui a le mieux marché mérite une seconde vie : nouvel angle, nouveau texte, même recette.', `${sel}${find}`)}
${jobsPanel(jobs)}${body}`, flash, 'recyclage');
}
