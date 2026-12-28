// Onglet client « Déjà publié » : sujets traités, visuels utilisés, sources lues, captures pour un nouveau client.
import { esc, icon, when, kpi, empty } from './views.js';
import { perfLabel } from './deja.js';

const NET = (n) => `<span class="net net-${esc(n)}">${esc(n)}</span>`;
const fr = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : 'date inconnue');
const perf = (p) => { const l = perfLabel(p); return l ? `<span class="chip sm ${p > 1 ? 'vert' : 'gris'}">${l}</span>` : ''; };

export function dejaBody({ brand, rows, topics, read, running }) {
  const enc = encodeURIComponent(brand.blog_id);
  const seen = rows.filter((r) => r.thumb || r.visuel);
  const button = `<form method="post" action="/clients/${enc}/deja" data-busy="Lancement…"><button class="btn${read ? '' : ' primary'}" ${running ? 'disabled' : ''}>${icon('refresh')}${read ? 'Mettre à jour' : 'Lire les comptes'}</button></form>`;
  const sources = read ? `<p class="small muted">Lu ${when(read.at)} : ${read.sources.map((s) => (s.error ? `<span title="${esc(s.error)}">${esc(s.name)} indisponible</span>` : `${esc(s.name)} (${s.n})`)).join(' · ') || 'aucun compte connecté dans Metricool'}</p>` : '';
  const captures = `<section class="panel"><div class="panel-head"><h2>${icon('image')}Nouveau client ?</h2></div>
<p class="small">Si ses comptes ne sont pas encore dans Metricool, ajoutez des captures d’écran de son profil (grille ou fil). L’IA y relève les sujets et les visuels déjà utilisés.</p>
<form method="post" action="/clients/${enc}/deja/captures" enctype="multipart/form-data" class="row add-row" data-busy="Envoi…"><select name="network" aria-label="Réseau">${['instagram', 'facebook', 'tiktok', 'linkedin'].map((n) => `<option>${n}</option>`).join('')}</select>
<input type="file" name="files" multiple required accept="image/jpeg,image/png,image/webp" aria-label="Captures"><button class="btn sm">${icon('plus')}Ajouter (10 max)</button></form></section>`;
  if (!rows.length) return `<section class="panel"><div class="panel-head"><h2>Déjà publié</h2>${button}</div>${sources}${empty('recycle', read ? 'Aucun contenu trouvé' : 'Pas encore lu', 'L’IA relève les sujets et les visuels des 12 derniers mois pour ne pas les reproposer dans les plannings.')}</section>${captures}`;
  return `<section class="panel"><div class="panel-head deja-head"><h2>Déjà publié · 12 mois</h2><div class="row-gap">${button}<a class="btn primary" href="/editorial?brand=${enc}">${icon('sparkles')}Créer un planning</a></div></div>
<div class="kpis">${kpi('posts', rows.length, 'contenus')}${kpi('bulb', topics.length, 'sujets traités')}${kpi('clock', rows.filter((r) => r.statut === 'prevu').length, 'à venir')}</div>${sources}</section>
<section class="panel flush"><div class="panel-head pad"><h2>Sujets traités</h2></div>
${topics.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Sujet</th><th>Fois</th><th>Dernière fois</th><th>Réseaux</th><th>Résultat</th></tr></thead><tbody>${topics.map((t) => `<tr><td><b>${esc(t.sujet)}</b><div class="muted small">${t.angles.map(esc).join(' · ')}</div></td><td>${t.n}</td><td>${fr(t.last)}</td><td>${t.networks.map(NET).join(' ')}</td><td>${perf(t.perf)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small pad">Les contenus ne sont pas encore lus par l’IA.</p>'}</section>
${seen.length ? `<section class="panel"><div class="panel-head"><h2>Visuels déjà utilisés</h2><span class="muted small">${seen.length}</span></div><div class="deja-grid">${seen.slice(0, 120).map((r) => { const inner = `${r.thumb ? `<img src="${esc(r.thumb)}" alt="" loading="lazy">` : '<span class="deja-none">sans image</span>'}<small><b>${fr(r.date)}</b> ${esc(r.visuel || r.sujet || '')}</small>`;
    return /^https?:/.test(r.url || '') ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${inner}</a>` : `<div>${inner}</div>`; }).join('')}</div></section>` : ''}
${captures}`;
}
