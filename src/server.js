import 'dotenv/config';
import express from 'express';
import cookieSession from 'cookie-session';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { db, now } from './db.js';
import { updateScheduledPost, createDraftPost, fetchComments, COMMENT_NETWORKS } from './metricool.js';
import { LIB_DIR, storeFile, videoThumb, fileFromUrl, downloadToLibrary, kindOf, isAllowed, describeAsset, proposePosts, generateImage, generateVideo, suggestReplies } from './studio.js';
import { mediaBody, studioListPage, studioPage, seasonsPage, commentsPage, commentsList, recyclePage } from './views3.js';
import { generateEditorial, regenerateItem, reviewFeed , checkTexts, applyFixes, shootBrief, generateIdeas } from './editorial.js';
import { generateStrategy, generateReport, periodStats, benchmarkCompetitors } from './strategy.js';
import { CRITERIA } from './criteria.js';
import { controlPage, qcPanel, alertsPanel, editorialListPage, editorialPage, strategyBody, feedBody, espaceBody, reportsPage, reportPage, publicReportPage, portalPage, portalReportPage, portalGone, periodLabel, shootPage, ideasPage, benchBody } from './views2.js';
import { schedulePanel } from './views-programming.js';
import { FAL_KEY, FAL_MODELS, MEDIA_DIR, planRetouch, falEdit, verifyRetouch } from './retouch.js';
import { DEMO, syncAll, syncPosts, syncBrands, fetchScheduled, storePosts, fetchPublished } from './metricool.js';
import { AI_DEMO, analyzePost } from './analyze.js';
import { researchProfile, learnHistory, learnFromFeedback } from './insights.js';
import { runLynx, toolLabel, lastText } from './lynx.js';
import { registerProgramming, minePosts, withAssignees, postAssignee, assignableUsers } from './programming-routes.js';
import { registerAsana } from './asana-sync.js';
import { syncAllPe } from './pesync.js';
import { registerPe } from './pe-routes.js';
import { refreshMemory, listContents, memoryText, topics, withPerf, lastRead, addCaptures } from './deja.js';
import { checkRepeats } from './deja-ai.js';
import { dejaBody } from './views-deja.js';
import { startJob, jobView, getJob, recentJobs, runningJob } from './jobs.js';
import { dashboard, loginPage, setupPage, postPage, clientsPage, clientPage, usersPage, invitePage, accountPage, planningPage, statsPage, homePage, searchPage, lynxPage, knowledgePage, PROFILE_FIELDS, POST_STATUS, CLIENT_STATUS } from './views.js';

const app = express();
app.set('trust proxy', 1);
app.use(express.urlencoded({ extended: false }));
app.use((req, res, next) => { req.body ??= {}; next(); });
app.use(express.static(new URL('../public', import.meta.url).pathname));
app.use('/media', express.static(MEDIA_DIR, { maxAge: '30d', fallthrough: false }));
app.use(cookieSession({
  name: 'control_session',
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  maxAge: 12 * 3600 * 1000, sameSite: 'lax', httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
}));

// ---------- Auth ----------
const findUser = db.prepare('SELECT * FROM users WHERE id = ?');
app.use((req, res, next) => {
  req.user = req.session?.uid ? findUser.get(req.session.uid) : null;
  if (req.user && !req.user.active) { req.user = null; req.session = null; }
  res.locals.flash = req.session?.flash; if (req.session) req.session.flash = null;
  next();
});
const flash = (req, msg) => { req.session.flash = msg; };
const auth = (req, res, next) => {
  if (!req.user) return res.redirect('/login');
  if (req.method === 'GET' && !req.path.startsWith('/jobs/') && !req.path.endsWith('.md')) {
    try {
      const ids = brandIdsOf(req.user);
      if (ids.length) {
        const ph = ids.map(() => '?').join(',');
        const soon = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
        req.user.badges = db.prepare(`SELECT
          SUM(p.client_status = 'refuse' OR a.color = 'rouge' OR p.unread_notes > 0 OR (a.id IS NULL AND p.client_status <> 'publie')) todo,
          SUM(p.unread_notes > 0) feedback
          FROM posts p ${LATEST} WHERE p.blog_id IN (${ph}) AND p.publication_date >= ? AND p.publication_date < ?`).get(...ids, yesterday(), soon);
      }
      try { req.user.badges = { ...(req.user.badges || {}), controle: controlIssues(req.user).items.filter((i) => i.level === 'urgent').length || null, alerts: computeAlerts(req.user).filter((a) => a.level === 'haute').length || null,
        comments: ids.length ? db.prepare(`SELECT COUNT(*) n FROM comments WHERE status = 'nouveau' AND priorite = 'haute' AND blog_id IN (${ids.map(() => '?').join(',')})`).get(...ids).n || null : null }; } catch (e) { /* alertes indisponibles */ }
      req.user.jobs = recentJobs({ blogIds: ids, kinds: ['sync', 'analyze_batch'] }).filter((j) => j.status === 'running');
    } catch (e) { console.error('badges', e.message); }
  }
  next();
};
const role = (...roles) => (req, res, next) => (roles.includes(req.user.role) ? next() : res.status(403).send('Accès refusé'));
const seesAll = (u) => u.role !== 'cm';

/** Marques visibles par l'utilisateur (une CM ne voit que ses clients). */
function visibleBrands(user) {
  return seesAll(user)
    ? db.prepare('SELECT * FROM brands ORDER BY label').all()
    : db.prepare('SELECT b.* FROM brands b JOIN user_brands ub ON ub.blog_id = b.blog_id WHERE ub.user_id = ? ORDER BY b.label').all(user.id);
}
const canSee = (user, blogId) => visibleBrands(user).some((b) => b.blog_id === blogId);

// ---------- Installation (premier compte admin) ----------
const noUsers = () => !db.prepare('SELECT COUNT(*) n FROM users').get().n;
let setupCode = null;
app.use((req, res, next) => (noUsers() && setupCode && !['/setup', '/health', '/style.css'].includes(req.path) && !req.path.startsWith('/invite/') ? res.redirect('/setup') : next()));
app.get('/setup', (req, res) => (noUsers() ? res.send(setupPage()) : res.redirect('/login')));
app.post('/setup', (req, res) => {
  if (!noUsers() || !setupCode) return res.redirect('/login');
  const { code, email, name, password } = req.body;
  const ok = typeof code === 'string' && code.length === setupCode.length && crypto.timingSafeEqual(Buffer.from(code), Buffer.from(setupCode));
  if (!ok) return res.status(401).send(setupPage("Code d'installation incorrect."));
  if (!email || !name || String(password || '').length < 10) return res.status(400).send(setupPage('Renseignez nom, email et un mot de passe de 10 caractères minimum.'));
  const r = db.prepare("INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, 'admin')")
    .run(String(email).toLowerCase().trim(), String(name).trim(), bcrypt.hashSync(password, 12));
  setupCode = null;
  req.session.uid = r.lastInsertRowid;
  res.redirect('/');
});

app.get('/login', (req, res) => res.send(loginPage()));
app.post('/login', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(String(req.body.email || '').toLowerCase().trim());
  if (!u || !u.active || !bcrypt.compareSync(String(req.body.password || ''), u.password_hash)) return res.status(401).send(loginPage('Email ou mot de passe incorrect.'));
  req.session.uid = u.id;
  res.redirect('/');
});
app.post('/logout', (req, res) => { req.session = null; res.redirect('/login'); });

// ---------- Données partagées ----------
const getBrand = (blogId) => db.prepare('SELECT * FROM brands WHERE blog_id = ?').get(blogId);
// Les contrôles faits en mode démo (avant le branchement de la clé IA) sont fictifs (« coussins de la banquette »…) : on les efface pour que les posts soient recontrôlés pour de vrai.
if (!AI_DEMO) {
  const fake = db.prepare("SELECT COUNT(*) n FROM analyses WHERE model = 'démo'").get().n;
  if (fake) { db.prepare("DELETE FROM analyses WHERE model = 'démo'").run(); console.log(`${fake} contrôle(s) fictif(s) du mode démo supprimé(s)`); }
}
const getProfile = (blogId) => JSON.parse(db.prepare('SELECT data FROM client_profiles WHERE blog_id = ?').get(blogId)?.data || '{}');
const saveProfile = (blogId, data, userId) => db.prepare(`INSERT INTO client_profiles (blog_id, data, updated_at, updated_by) VALUES (?, ?, ?, ?)
  ON CONFLICT(blog_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).run(blogId, JSON.stringify(data), now(), userId);
const latestInsight = (blogId) => { const r = db.prepare('SELECT * FROM insights WHERE blog_id = ? ORDER BY id DESC LIMIT 1').get(blogId); return r ? { ...r, data: JSON.parse(r.data), stats: JSON.parse(r.stats || '{}') } : null; };
const activeLearnings = (blogId) => db.prepare('SELECT * FROM learnings WHERE blog_id = ? AND active = 1 ORDER BY id DESC').all(blogId);
const clientFeedback = (blogId, limit = 200) => db.prepare(`SELECT f.*, p.publication_date FROM feedback f LEFT JOIN posts p ON p.id = f.post_id
  WHERE f.blog_id = ? ORDER BY f.created_at DESC LIMIT ?`).all(blogId, limit);
const backTo = (req, def, extra = '') => { const b = String(req.body.back || ''); const base = b.startsWith('/') && !b.startsWith('//') ? b : def; return extra ? base + (base.includes('?') ? '&' : '?') + extra : base; };
const brandIdsOf = (user) => visibleBrands(user).map((b) => b.blog_id);
const LATEST = `LEFT JOIN analyses a ON a.id = (SELECT id FROM analyses WHERE post_id = p.id ORDER BY id DESC LIMIT 1)`;
const yesterday = () => new Date(Date.now() - 864e5).toISOString().slice(0, 19);

/** Contexte « goûts du client » envoyé à l'IA lors du contrôle d'un post. */
const AGENCY = '_agence';
function learningContextRest(blogId) {
  const feedback = db.prepare(`SELECT verdict, comment FROM feedback WHERE blog_id = ? AND is_client = 1 AND (comment <> '' OR verdict = 'refuse') ORDER BY created_at DESC LIMIT 12`).all(blogId);
  const refs = db.prepare(`SELECT media FROM posts WHERE blog_id = ? AND client_status IN ('valide','publie') AND media <> '[]' ORDER BY publication_date DESC LIMIT 3`).all(blogId).map((r) => JSON.parse(r.media)[0]).filter(Boolean);
  return { feedback, references: refs };
}
function learningContext(blogId) {
  const ins = latestInsight(blogId)?.data || null;
  const learned = activeLearnings(blogId).slice(0, 25);
  const insight = ins || learned.length ? {
    synthese: ins?.synthese || '',
    aime: [...(ins?.aime || []), ...learned.filter((l) => l.kind === 'aime').map((l) => l.text)],
    aime_pas: [...(ins?.aime_pas || []), ...learned.filter((l) => l.kind === 'aime_pas').map((l) => l.text)],
    recommandations: [...(ins?.recommandations || []), ...learned.filter((l) => ['regle', 'info'].includes(l.kind)).map((l) => l.text)],
  } : null;
  const agency = activeLearnings(AGENCY).slice(0, 15).map((l) => `[Règle agence] ${l.text}`);
  if (agency.length) {
    if (insight) insight.recommandations.push(...agency);
    else return { insight: { synthese: '', aime: [], aime_pas: [], recommandations: agency }, ...learningContextRest(blogId) };
  }
  const feedback = db.prepare(`SELECT verdict, comment FROM feedback WHERE blog_id = ? AND is_client = 1 AND (comment <> '' OR verdict = 'refuse')
    ORDER BY created_at DESC LIMIT 12`).all(blogId);
  // Visuels de posts récemment validés par le client : référence de ce qu'il accepte.
  const refs = db.prepare(`SELECT media FROM posts WHERE blog_id = ? AND client_status IN ('valide','publie') AND media <> '[]'
    ORDER BY publication_date DESC LIMIT 3`).all(blogId).map((r) => JSON.parse(r.media)[0]).filter(Boolean);
  return { insight, feedback, references: refs };
}

// ---------- Tâches de fond ----------
app.get('/jobs/:id', auth, (req, res) => {
  const row = getJob(req.params.id);
  if (!row || (row.blog_id && !canSee(req.user, row.blog_id))) return res.status(404).json({ error: 'introuvable' });
  res.json(jobView(row));
});

const analysisSteps = ['Chargement des visuels', 'Contexte client (fiche, goûts appris, retours)', 'Analyse IA : visuels + texte, 20 critères', 'Score et plan d’action'];
async function runAnalysis(post, userId, job, offset = 0) {
  const brand = getBrand(post.blog_id);
  const map = { images: offset, ia: offset + 2, score: offset + 3 };
  job?.start(offset + 1); const ctx = learningContext(post.blog_id);
  // Les retours du client sur CE post passent en tête (refus, modification demandée, commentaire).
  const own = db.prepare("SELECT verdict, comment FROM feedback WHERE post_id = ? AND is_client = 1 AND (comment <> '' OR verdict = 'refuse') ORDER BY created_at DESC LIMIT 8").all(post.id)
    .map((f) => ({ verdict: `SUR CE POST (${f.verdict})`, comment: f.comment }));
  ctx.feedback = [...own, ...ctx.feedback.filter((f) => !own.some((o) => o.comment === f.comment))];
  job?.done(offset + 1, `${ctx.insight ? 'goûts appris' : 'pas encore d’apprentissage'} · ${ctx.feedback.length} retour(s) · ${ctx.references.length} visuel(s) de référence`);
  const step = (k, state, detail) => { if (!job) return; if (state === 'doing') job.start(map[k], detail); else job.done(map[k], detail); };
  const r = await analyzePost(post, brand, fullProfile(post.blog_id), { ...ctx, step });
  db.prepare(`INSERT INTO analyses (post_id, created_at, created_by, model, score, color, blocking, result) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(post.id, now(), userId, r.model, r.score, r.color, r.blocking, JSON.stringify(r));
  if (r.color !== 'vert' && post.status === 'a_controler') db.prepare("UPDATE posts SET status = 'a_corriger' WHERE id = ?").run(post.id);
  return r;
}

// ---------- Posts ----------
// Contrôle qualité personnel : pour chaque post à venir, une ligne simple (faute, erreur, à revoir, non contrôlé).
const TYPO_CRIT = ['T1', 'V5'];
function qualityControl(user, rows, scope) {
  const mine = minePosts(user, rows);
  const all = scope === 'tout' || !mine.length;
  const list = (all ? rows : mine).filter((r) => r.client_status !== 'publie');
  const label = Object.fromEntries(CRITERIA.map((c) => [c.id, c]));
  const items = [];
  const n = { faute: 0, erreur: 0, revoir: 0, non: 0, ok: 0 };
  for (const r of list) {
    if (!r.aid) { n.non++; items.push({ p: r, kind: 'non', text: 'Pas encore contrôlé par l’IA' }); continue; }
    const res = JSON.parse(r.result || '{}');
    const story = postFormat(r) === 'story'; const noText = String(r.text || '').trim().length < 3;
    const bad = (res.criteres || []).filter((c) => c.status === 'pas_bon' || (c.status === 'ameliorer' && TYPO_CRIT.includes(c.id)))
      .filter((c) => !story || !((CTRL_CAT[c.id] || 'texte') === 'texte' || (TYPO_CRIT.includes(c.id) && noText) || /légende|texte (du post )?(est )?vide/i.test(c.explication || '')));
    const typos = bad.filter((c) => TYPO_CRIT.includes(c.id));
    const errs = bad.filter((c) => !TYPO_CRIT.includes(c.id) && c.status === 'pas_bon' && label[c.id]?.blocking);
    let pushed = false;
    for (const c of typos) { n.faute++; pushed = true; items.push({ p: r, kind: 'faute', text: c.correction || c.explication, title: label[c.id]?.label }); }
    for (const c of errs) { n.erreur++; pushed = true; items.push({ p: r, kind: 'erreur', text: c.correction || c.explication, title: label[c.id].label }); }
    const why = r.client_status === 'refuse' ? 'Refusé par le client' : r.unread_notes ? 'Commentaire client non lu' : r.status === 'a_corriger' ? 'Marqué à corriger' : r.color === 'orange' || r.color === 'rouge' ? (res.priorite || res.resume || 'Score à améliorer') : '';
    if (why) { n.revoir++; pushed = true; items.push({ p: r, kind: 'revoir', text: why }); }
    if (!pushed) n.ok++;
  }
  const order = { faute: 0, erreur: 1, revoir: 2, non: 3 };
  items.sort((a, b) => a.p.publication_date.localeCompare(b.p.publication_date) || order[a.kind] - order[b.kind]);
  return { all, hasMine: mine.length > 0, n, items, total: list.length };
}

// Onglet Contrôle : tous les points à reprendre (images, textes, fautes, retours client), triés par priorité.
const CTRL_CAT = { T1: 'faute', V5: 'faute', V1: 'image', V2: 'image', V3: 'image', V4: 'image', C1: 'image', C2: 'image', C3: 'image', C4: 'image', E1: 'image', O2: 'image',
  E2: 'texte', E3: 'texte', E4: 'texte', O1: 'texte', O3: 'texte', T2: 'texte', T3: 'texte', T4: 'texte' };
/** Format d'un post pour le Contrôle : story, reel, carrousel ou post (type Metricool, sinon nombre de médias). */
function postFormat(p) {
  const t = String(p.post_type || '').toLowerCase();
  if (t.includes('story')) return 'story';
  if (t.includes('reel') || t.includes('video') || t.includes('short')) return 'reel';
  if (t.includes('carousel') || t.includes('carrousel') || JSON.parse(p.media || '[]').length > 1) return 'carrousel';
  return 'post';
}
function controlIssues(user, { scope, days = 14 } = {}) {
  const ids = visibleBrands(user).map((b) => b.blog_id);
  if (!ids.length) return { items: [], hasMine: false, all: true, posts: 0 };
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const rows = db.prepare(`SELECT p.*, b.label AS brand_label, a.score, a.color, a.blocking, a.id AS aid, a.result, a.created_at AS analysis_at FROM posts p JOIN brands b ON b.blog_id = p.blog_id ${LATEST}
    WHERE p.blog_id IN (${ids.map(() => '?').join(',')}) AND p.publication_date >= ? AND p.publication_date < ? AND COALESCE(p.client_status, '') <> 'publie' ORDER BY p.publication_date`)
    .all(...ids, iso(today), iso(new Date(today.getTime() + days * 864e5)));
  const mine = minePosts(user, rows);
  const all = scope === 'tout' || !mine.length;
  const list = all ? rows : mine;
  const crit = Object.fromEntries(CRITERIA.map((c) => [c.id, c]));
  const marks = new Set(list.length ? db.prepare(`SELECT post_id || '|' || item_key k FROM control_marks WHERE post_id IN (${list.map(() => '?').join(',')})`).all(...list.map((r) => r.id)).map((m) => m.k) : []);
  const items = [];
  for (const r of list) {
    r.format = postFormat(r);
    const d = Math.max(0, Math.round((Date.parse(r.publication_date.slice(0, 10)) - today.getTime()) / 864e5));
    const urg = d <= 1 ? 3 : d <= 3 ? 2 : d <= 7 ? 1 : 0;
    const add = (cat, base, text, fix = '', label = '', key = cat) => { const k = `${r.aid || 0}:${key}`; if (!marks.has(`${r.id}|${k}`)) items.push({ p: r, cat, text, fix, label, key: k, days: d, prio: base + urg }); };
    if (r.client_status === 'refuse') add('client', 4, 'Refusé par le client', 'Lire le retour du client et corriger');
    else if (r.unread_notes) add('client', 3, 'Commentaire client non lu', 'Lire le commentaire dans le post');
    if (!r.aid) { add('non', 1, 'Pas encore contrôlé par l’IA', 'Lancer le contrôle'); continue; }
    if (r.changed_at && r.analysis_at && r.changed_at > r.analysis_at) { add('non', 2, 'Modifié dans Metricool depuis le dernier contrôle', 'Le nouveau contrôle se lance tout seul à la prochaine synchronisation'); continue; }
    const res = JSON.parse(r.result || '{}');
    // Story : pas de légende publiée, donc un texte vide ou court n'est pas une erreur ; seuls le visuel et les vraies fautes comptent.
    const story = r.format === 'story'; const noText = String(r.text || '').trim().length < 3;
    // Post sans légende : un seul point « légende à rédiger » au lieu de 4 (CTA, hashtags, objectif, orthographe…).
    if (!story && noText) add('texte', 3, 'Légende pas encore rédigée', 'Rédiger la légende (message, appel à l’action, hashtags)', '', 'legende');
    for (const c of res.criteres || []) {
      if (c.status !== 'pas_bon' && c.status !== 'ameliorer') continue;
      const cat = CTRL_CAT[c.id] || 'texte';
      const why = c.explication || '';
      if ((story || noText) && (cat === 'texte' || (cat === 'faute' && c.id === 'T1') || /légende|texte (du post )?(est )?vide/i.test(why))) continue;
      // Une info absente de la fiche client n'est pas une erreur du post (on complète la fiche, pas le post).
      if (c.status === 'ameliorer' && /(n'est|ne sont) pas (définie?s?|précisée?s?|renseignée?s?) dans la fiche|la fiche ne (précise|définit|mentionne)|aucune cible n'est définie/i.test(why.replace(/’/g, "'"))) continue;
      const base = c.status === 'pas_bon' ? (crit[c.id]?.blocking ? 3 : 2) : (cat === 'faute' ? 2 : 0);
      add(cat, base, c.explication || crit[c.id]?.label || '', c.correction || '', crit[c.id]?.short || crit[c.id]?.label || c.id, c.id);
    }
  }
  for (const it of items) it.level = it.prio >= 5 ? 'urgent' : it.prio >= 3 ? 'haute' : 'normale';
  items.sort((a, b) => b.prio - a.prio || a.p.publication_date.localeCompare(b.p.publication_date));
  return { items, hasMine: mine.length > 0, all, posts: list.length };
}
// « Corrigé » / « Ignorer » : le point disparaît de la liste jusqu'au prochain contrôle IA du post.
app.post('/controle/marquer', auth, (req, res) => {
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(String(req.body.post_id || ''));
  if (post && canSee(req.user, post.blog_id) && ['corrige', 'ignore'].includes(req.body.action)) {
    db.prepare('INSERT OR REPLACE INTO control_marks (post_id, item_key, action, user_id, created_at) VALUES (?, ?, ?, ?, ?)').run(post.id, String(req.body.key || '').slice(0, 80), req.body.action, req.user.id, now());
  }
  res.redirect(backTo(req, '/controle'));
});
// Correction d'une faute en un clic : remplace « ancien → nouveau » dans le texte du post, puis met à jour Metricool (sur clic du CM uniquement).
function parseFix(fix) {
  const m = /[«"“]?\s*([^«»"“”→]{1,200}?)\s*[»"”]?\s*(?:→|->)\s*[«"“]?\s*([^«»"“”→]{1,200}?)\s*[»"”]?\s*\.?$/.exec(String(fix || '').trim());
  if (m && m[1] !== m[2]) return { from: m[1], to: m[2] };
  // « Corriger « lien en biol » en « lien en bio » » / « remplacer « X » par « Y » »
  const m2 = /«\s*([^«»]{1,200}?)\s*»\s*(?:en|par)\s*«\s*([^«»]{1,200}?)\s*»/.exec(String(fix || ''));
  return m2 && m2[1] !== m2[2] ? { from: m2[1], to: m2[2] } : null;
}
app.post('/controle/corriger', auth, async (req, res) => {
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(String(req.body.post_id || ''));
  const back = backTo(req, '/controle');
  if (!post || !canSee(req.user, post.blog_id)) return res.redirect(back);
  const fx = parseFix(req.body.fix);
  if (!fx || !String(post.text || '').includes(fx.from)) { flash(req, 'Correction impossible automatiquement : le texte a changé ou la correction n’est pas précise. Ouvrez le post.'); return res.redirect(back); }
  try {
    const raw = JSON.parse(post.raw || '{}');
    if (!raw.id) throw new Error('Données Metricool du post introuvables, resynchronisez.');
    const text = post.text.split(fx.from).join(fx.to);
    raw.text = text;
    await updateScheduledPost(post.blog_id, raw);
    if (!DEMO) db.prepare('UPDATE posts SET text = ?, raw = ?, changed_at = ? WHERE id = ?').run(text, JSON.stringify(raw), now(), post.id);
    db.prepare('INSERT OR REPLACE INTO control_marks (post_id, item_key, action, user_id, created_at) VALUES (?, ?, ?, ?, ?)').run(post.id, String(req.body.key || '').slice(0, 80), 'corrige', req.user.id, now());
    db.prepare('INSERT INTO status_log (post_id, user_id, status, comment, created_at) VALUES (?, ?, ?, ?, ?)').run(post.id, req.user.id, post.status, `Faute corrigée dans Metricool : « ${fx.from} » → « ${fx.to} »`, now());
    flash(req, DEMO ? 'Mode démo : rien n’a été envoyé à Metricool.' : `Corrigé dans Metricool : « ${fx.from} » → « ${fx.to} ».`);
  } catch (e) { flash(req, `Échec de la mise à jour Metricool : ${e.message.slice(0, 200)}`); }
  res.redirect(back);
});
app.get('/controle', auth, (req, res) => {
  const days = [7, 14, 30].includes(Number(req.query.jours)) ? Number(req.query.jours) : 14;
  const data = controlIssues(req.user, { scope: req.query.qui, days });
  const cat = ['faute', 'image', 'texte', 'client', 'non'].includes(req.query.cat) ? req.query.cat : '';
  const fmt = ['post', 'carrousel', 'reel', 'story'].includes(req.query.fmt) ? req.query.fmt : '';
  const niv = ['urgent', 'haute', 'normale', 'tout'].includes(req.query.niv) ? req.query.niv : '';
  res.send(controlPage({ user: req.user, ...data, cat, days, fmt, niv, scope: data.all ? 'tout' : 'moi', flash: res.locals.flash }));
});

app.get('/', auth, (req, res) => {
  const brands = visibleBrands(req.user);
  const ids = brands.map((b) => b.blog_id);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const in7 = new Date(today.getTime() + 7 * 864e5), in14 = new Date(today.getTime() + 14 * 864e5);
  const monday = new Date(today); monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const sunday = new Date(monday.getTime() + 7 * 864e5);
  const ph = ids.map(() => '?').join(',') || "''";
  const rows = ids.length ? db.prepare(`SELECT p.*, b.label AS brand_label, a.score, a.color, a.blocking, a.id AS aid, a.result FROM posts p JOIN brands b ON b.blog_id = p.blog_id ${LATEST}
    WHERE p.blog_id IN (${ph}) AND p.publication_date >= ? AND p.publication_date < ? ORDER BY p.publication_date`).all(...ids, iso(new Date(Math.min(monday, today))), iso(in14)) : [];
  const upcoming = rows.filter((r) => r.publication_date >= iso(today) && r.publication_date < iso(in7));
  const k = {
    today: rows.filter((r) => r.publication_date.slice(0, 10) === iso(today)).length,
    week: rows.filter((r) => r.publication_date >= iso(monday) && r.publication_date < iso(sunday)).length,
    toFix: upcoming.filter((r) => r.color === 'rouge' || r.client_status === 'refuse').length,
    waiting: upcoming.filter((r) => r.client_status === 'attente').length,
    refused: upcoming.filter((r) => r.client_status === 'refuse').length,
    coverage: upcoming.length ? Math.round((upcoming.filter((r) => r.aid).length / upcoming.length) * 100) : 0,
  };
  const reasonOf = (r) => (r.client_status === 'refuse' ? 'refuse' : r.color === 'rouge' ? 'rouge' : r.unread_notes ? 'notes' : !r.aid && r.client_status !== 'publie' ? 'non_analyse' : null);
  const order = { refuse: 0, rouge: 1, notes: 2, non_analyse: 3 };
  const todo = upcoming.map((r) => ({ ...r, reason: reasonOf(r) })).filter((r) => r.reason)
    .sort((a, b) => order[a.reason] - order[b.reason] || a.publication_date.localeCompare(b.publication_date)).slice(0, 8);
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(today.getTime() + i * 864e5); const l = rows.filter((r) => r.publication_date.slice(0, 10) === iso(d));
    return { label: i === 0 ? 'auj.' : d.toLocaleDateString('fr-FR', { weekday: 'narrow' }) + d.getDate(), total: l.length, ok: l.filter((r) => r.color === 'vert').length, today: i === 0 }; });
  const byBrand = {};
  for (const r of upcoming) { const c = (byBrand[r.blog_id] ||= { blog_id: r.blog_id, label: r.brand_label, refuse: 0, attente: 0, rouge: 0 }); if (r.client_status === 'refuse') c.refuse++; if (r.client_status === 'attente') c.attente++; if (r.color === 'rouge') c.rouge++; }
  const clientsAttention = Object.values(byBrand).map((c) => {
    const data = JSON.parse(db.prepare('SELECT data FROM client_profiles WHERE blog_id = ?').get(c.blog_id)?.data || '{}');
    return { ...c, completion: Math.round((PROFILE_FIELDS.filter(([f]) => String(data[f] || '').trim()).length / PROFILE_FIELDS.length) * 100) };
  }).map((c) => ({ ...c, w: c.refuse * 5 + c.rouge * 3 + c.attente + (c.completion < 50 ? 2 : 0) })).filter((c) => c.w > 0).sort((a, b) => b.w - a.w).slice(0, 6);
  const feedback = ids.length ? db.prepare(`SELECT f.*, b.label AS brand_label FROM feedback f JOIN brands b ON b.blog_id = f.blog_id
    WHERE f.blog_id IN (${ph}) AND f.is_client = 1 ORDER BY f.created_at DESC LIMIT 6`).all(...ids) : [];
  const jobs = recentJobs({ blogIds: ids, kinds: ['sync', 'analyze_batch'] });
  res.send(homePage({ user: req.user, k, todo, days, clientsAttention, feedback, demo: DEMO, aiDemo: AI_DEMO, jobs, flash: res.locals.flash,
    alertsHtml: alertsPanel(computeAlerts(req.user)), qcHtml: qcPanel(qualityControl(req.user, rows.filter((r) => r.publication_date >= iso(today)), req.query.qc)) }));
});

/** Période de contrôle : semaine / mois / 3 mois (avec décalage), sinon « à venir ». */
function periodRange(period, o = 0) {
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const fr = (d, opt) => d.toLocaleDateString('fr-FR', opt);
  if (period === 'semaine') {
    const s = new Date(t); s.setDate(t.getDate() - ((t.getDay() + 6) % 7) + o * 7); const e = new Date(s.getTime() + 7 * 864e5);
    return { from: iso(s), to: iso(e), label: `${fr(s, { day: 'numeric', month: 'short' })} – ${fr(new Date(e - 864e5), { day: 'numeric', month: 'short' })}` };
  }
  if (period === 'mois' || period === '3mois') {
    const n = period === 'mois' ? 1 : 3;
    const s = new Date(t.getFullYear(), t.getMonth() + o * n, 1), e = new Date(t.getFullYear(), t.getMonth() + (o + 1) * n, 1);
    return { from: iso(s), to: iso(e), label: n === 1 ? fr(s, { month: 'long', year: 'numeric' }) : `${fr(s, { month: 'short' })} – ${fr(new Date(e - 864e5), { month: 'short', year: 'numeric' })}` };
  }
  return { from: yesterday(), to: null, label: 'À venir' };
}

app.get('/posts', auth, (req, res) => {
  const brands = visibleBrands(req.user);
  const brandFilter = brands.some((b) => b.blog_id === req.query.brand) ? req.query.brand : '';
  const cs = CLIENT_STATUS[req.query.client] ? req.query.client : '';
  const view = req.query.view === 'todo' ? 'todo' : '';
  const period = ['semaine', 'mois', '3mois'].includes(req.query.p) ? req.query.p : '';
  const o = Math.max(-24, Math.min(24, parseInt(req.query.o, 10) || 0));
  const range = periodRange(period, o);
  const ids = brandFilter ? [brandFilter] : brands.map((b) => b.blog_id);
  const inPeriod = ids.length ? db.prepare(`SELECT p.*, b.label AS brand_label, a.score, a.color, a.blocking, a.id AS aid FROM posts p
    JOIN brands b ON b.blog_id = p.blog_id ${LATEST}
    WHERE p.blog_id IN (${ids.map(() => '?').join(',')}) AND p.publication_date >= ? ${range.to ? 'AND p.publication_date < ?' : ''}
    ORDER BY p.publication_date`).all(...ids, range.from, ...(range.to ? [range.to] : [])) : [];
  const mineOnly = req.query.qui === 'moi';
  const all = mineOnly ? minePosts(req.user, inPeriod) : withAssignees(inPeriod);
  const isTodo = (p) => p.client_status === 'refuse' || p.color === 'rouge' || p.unread_notes > 0 || (!p.aid && p.client_status !== 'publie');
  const counts = { all: all.length, todo: all.filter(isTodo).length, unchecked: all.filter((p) => !p.aid && p.client_status !== 'publie').length };
  for (const k of Object.keys(CLIENT_STATUS)) counts[k] = all.filter((p) => p.client_status === k).length;
  const posts = all.filter((p) => (view ? isTodo(p) : cs ? p.client_status === cs : true));
  const users = db.prepare('SELECT id, name FROM users WHERE active = 1 ORDER BY name').all();
  const jobs = recentJobs({ blogIds: ids, kinds: ['sync', 'analyze_batch', 'programming_send'] });
  res.send(dashboard({ user: req.user, users, mineOnly, posts, brands, brandFilter, clientFilter: cs, view, period, o, range, q: req.query.q || '', counts, demo: DEMO, aiDemo: AI_DEMO, jobs, flash: res.locals.flash }));
});

// ---------- Retouche IA (texte + image fal.ai) ----------
db.exec(`CREATE TABLE IF NOT EXISTS retouches (
  id INTEGER PRIMARY KEY, post_id TEXT NOT NULL, analysis_id INTEGER, created_at TEXT NOT NULL, created_by INTEGER,
  points TEXT, instruction TEXT, plan TEXT, new_text TEXT, new_media TEXT, image_index INTEGER, model TEXT,
  verification TEXT, status TEXT NOT NULL DEFAULT 'propose', applied_at TEXT, applied_by INTEGER, error TEXT
)`);
const APP_URL = (process.env.APP_URL || 'https://control.hehocom.fr').replace(/\/$/, '');
const postGuard = (req, res) => { const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id); if (!p || !canSee(req.user, p.blog_id)) { res.status(404).send('Post introuvable'); return null; } return p; };

app.post('/posts/:id/retouch', auth, (req, res) => {
  const post = postGuard(req, res); if (!post) return;
  const a = db.prepare('SELECT * FROM analyses WHERE post_id = ? ORDER BY id DESC LIMIT 1').get(post.id);
  const plan = a ? JSON.parse(a.result).plan_action || [] : [];
  const points = [].concat(req.body.points || []).map(Number).filter((i) => plan[i]).map((i) => plan[i]);
  const instruction = String(req.body.instruction || '').trim().slice(0, 1000);
  if (!points.length && !instruction) { flash(req, 'Cochez au moins un point ou écrivez une consigne.'); return res.redirect(`/posts/${encodeURIComponent(post.id)}`); }
  const media = JSON.parse(post.media || '[]');
  const brand = getBrand(post.blog_id);
  const uid = req.user.id;
  const id = startJob({ kind: 'retouch', label: `Retouche IA · ${brand.label}`, blogId: post.blog_id, postId: post.id, userId: uid,
    steps: ['Préparation des corrections (Claude)', 'Nouveau visuel (fal.ai)', 'Vérification IA du résultat'], units: 1 }, async (job) => {
    job.start(0);
    const profile = fullProfile(post.blog_id);
    const ptext = Object.entries(profile).filter(([, v]) => String(v || '').trim()).map(([k, v]) => `${PROFILE_FIELDS.find(([f]) => f === k)?.[1] || k} : ${v}`).join('\n');
    const postFeedback = db.prepare("SELECT verdict, author, comment, created_at FROM feedback WHERE post_id = ? AND is_client = 1 AND (comment <> '' OR verdict = 'refuse') ORDER BY created_at DESC LIMIT 10").all(post.id);
    const pl = await planRetouch({ post, brand, profileText: ptext, learnings: activeLearnings(post.blog_id).slice(0, 30), points, instruction, media, postFeedback });
    job.done(0, [pl.modifier_texte && 'texte réécrit', pl.modifier_image && `image → ${FAL_MODELS[pl.modele]?.label}`].filter(Boolean).join(' · ') || 'rien à modifier');
    let newMedia = null, model = null;
    const idx = Math.max(0, Math.min(media.length - 1, pl.image_index || 0));
    if (pl.modifier_image && media.length) {
      if (!FAL_KEY) job.skip(1, 'clé fal.ai absente');
      else {
        job.start(1, FAL_MODELS[pl.modele]?.label);
        const out = await falEdit(pl.modele, pl.prompt_image, media[idx], (d) => job.start(1, `${FAL_MODELS[pl.modele]?.label} · ${d}`));
        newMedia = media.map((m, i) => (i === idx ? out.url : m)); model = out.model;
        job.done(1, out.model);
      }
    } else job.skip(1, 'pas de changement d’image');
    job.start(2);
    const v = await verifyRetouch({ points, instruction, oldText: post.text, newText: pl.modifier_texte ? pl.nouveau_texte : '', oldImage: newMedia ? media[idx] : null, newImageAbs: newMedia ? newMedia[idx] : null });
    job.done(2, v.conforme ? 'conforme' : 'à vérifier');
    db.prepare(`INSERT INTO retouches (post_id, analysis_id, created_at, created_by, points, instruction, plan, new_text, new_media, image_index, model, verification)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(post.id, a?.id || null, now(), uid, JSON.stringify(points), instruction, JSON.stringify(pl),
      pl.modifier_texte ? pl.nouveau_texte : null, newMedia ? JSON.stringify(newMedia) : null, idx, model, JSON.stringify(v));
    return { message: v.verdict, redirect: `/posts/${encodeURIComponent(post.id)}#retouches` };
  });
  res.redirect(`/posts/${encodeURIComponent(post.id)}?job=${id}`);
});

app.post('/retouches/:rid/:action', auth, async (req, res) => {
  const r = db.prepare('SELECT * FROM retouches WHERE id = ?').get(req.params.rid);
  const post = r && db.prepare('SELECT * FROM posts WHERE id = ?').get(r.post_id);
  if (!post || !canSee(req.user, post.blog_id)) return res.status(404).send('Introuvable');
  const back = `/posts/${encodeURIComponent(post.id)}#retouches`;
  const act = req.params.action;
  if (act === 'valider') db.prepare("UPDATE retouches SET status = 'valide' WHERE id = ?").run(r.id);
  else if (act === 'rejeter') db.prepare("UPDATE retouches SET status = 'rejete' WHERE id = ?").run(r.id);
  else if (act === 'appliquer') {
    if (r.status !== 'valide') { flash(req, 'Validez d’abord la proposition.'); return res.redirect(back); }
    try {
      const raw = JSON.parse(post.raw || '{}');
      if (!raw.id) throw new Error('Données Metricool du post introuvables, resynchronisez.');
      if (r.new_text) raw.text = r.new_text;
      if (r.new_media) {
        const urls = JSON.parse(r.new_media).map((u) => (u.startsWith('/media/') ? APP_URL + u : u));
        const list = raw.media || [];
        raw.media = urls.map((u, i) => (typeof list[i] === 'object' && list[i] ? { ...list[i], url: u, mediaUrl: u, originalUrl: u, thumbnailUrl: u } : u));
      }
      await updateScheduledPost(post.blog_id, raw);
      db.prepare("UPDATE retouches SET status = 'applique', applied_at = ?, applied_by = ? WHERE id = ?").run(now(), req.user.id, r.id);
      if (r.new_text) db.prepare('UPDATE posts SET text = ? WHERE id = ?').run(r.new_text, post.id);
      if (r.new_media) db.prepare('UPDATE posts SET media = ? WHERE id = ?').run(r.new_media.replace(/"\/media\//g, `"${APP_URL}/media/`), post.id);
      db.prepare('INSERT INTO status_log (post_id, user_id, status, comment, created_at) VALUES (?, ?, ?, ?, ?)').run(post.id, req.user.id, post.status, 'Retouche IA appliquée dans Metricool', now());
      flash(req, DEMO ? 'Mode démo : rien n’a été envoyé à Metricool.' : 'Post mis à jour dans Metricool. Relancez le contrôle pour vérifier.');
    } catch (e) {
      db.prepare('UPDATE retouches SET error = ? WHERE id = ?').run(e.message.slice(0, 400), r.id);
      flash(req, `Échec de la mise à jour Metricool : ${e.message.slice(0, 200)}`);
    }
  }
  res.redirect(back);
});

// ---------- Connaissance IA (mémoire par client + générale, carte) ----------
function knowledgeData(user) {
  const brands = visibleBrands(user);
  const NETS = {};
  const clients = brands.map((b) => {
    const profile = getProfile(b.blog_id);
    const filled = PROFILE_FIELDS.filter(([k]) => String(profile[k] || '').trim());
    const learned = activeLearnings(b.blog_id);
    const ins = latestInsight(b.blog_id);
    const nets = db.prepare('SELECT networks FROM posts WHERE blog_id = ? LIMIT 400').all(b.blog_id).flatMap((r) => JSON.parse(r.networks || '[]'));
    const netCount = {}; for (const n of nets) { netCount[n] = (netCount[n] || 0) + 1; NETS[n] = (NETS[n] || 0) + 1; }
    const fb = db.prepare("SELECT COUNT(*) n, SUM(verdict = 'refuse') r FROM feedback WHERE blog_id = ? AND is_client = 1").get(b.blog_id);
    return { id: b.blog_id, label: b.label, completion: Math.round((filled.length / PROFILE_FIELDS.length) * 100),
      fiche: Object.fromEntries(filled.map(([k, l]) => [l, String(profile[k]).slice(0, 400)])),
      aime: [...(ins?.data.aime || []).map((x) => x.point), ...learned.filter((l) => l.kind === 'aime').map((l) => l.text)].slice(0, 12),
      aime_pas: [...(ins?.data.aime_pas || []).map((x) => x.point), ...learned.filter((l) => l.kind === 'aime_pas').map((l) => l.text)].slice(0, 12),
      regles: learned.filter((l) => ['regle', 'info'].includes(l.kind)).map((l) => l.text).slice(0, 12),
      synthese: ins?.data.synthese || '', par_reseau: ins?.data.par_reseau || [], recommandations: ins?.data.recommandations || [],
      historique: ins ? { mois: ins.months, date: ins.created_at, fiabilite: ins.data.fiabilite } : null,
      reseaux: netCount, retours: fb.n || 0, refus: fb.r || 0, apprentissages: learned.length };
  });
  return { clients, networks: NETS, agency: activeLearnings(AGENCY) };
}

app.get('/connaissance', auth, (req, res) => res.send(knowledgePage({ user: req.user, ...knowledgeData(req.user), jobs: recentJobs({ kinds: ['history_all'] }), flash: res.locals.flash })));
app.post('/connaissance/agence', auth, (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 500);
  const kind = ['regle', 'info', 'aime', 'aime_pas'].includes(req.body.kind) ? req.body.kind : 'regle';
  if (text) db.prepare(`INSERT INTO learnings (blog_id, kind, text, why, source, created_at, created_by) VALUES (?, ?, ?, ?, 'CM', ?, ?)`).run(AGENCY, kind, text, String(req.body.why || '').slice(0, 500), now(), req.user.id);
  res.redirect('/connaissance');
});
app.post('/connaissance/agence/:id/archive', auth, (req, res) => {
  db.prepare('UPDATE learnings SET active = 0 WHERE id = ? AND blog_id = ?').run(req.params.id, AGENCY);
  res.redirect('/connaissance');
});
app.get('/connaissance/export.md', auth, (req, res) => {
  const d = knowledgeData(req.user);
  const l = (a) => a.map((x) => `- ${x}`).join('\n') || '- —';
  const md = [`---\ntitre: Connaissance Control CM\ndate: ${now().slice(0, 10)}\n---\n`, '# Mémoire de l’agence', l(d.agency.map((x) => `[${x.kind}] ${x.text}`)), '',
    ...d.clients.map((c) => `## [[${c.label}]]\nFiche remplie à ${c.completion} % · ${c.apprentissages} apprentissage(s) · ${c.retours} retour(s) client\n\n${c.synthese ? `> ${c.synthese}\n\n` : ''}### Aime\n${l(c.aime)}\n\n### N’aime pas\n${l(c.aime_pas)}\n\n### Règles\n${l(c.regles)}\n\n### Par réseau\n${l(c.par_reseau.map((r) => `[[${r.reseau}]] : ${r.ce_qui_marche} / à éviter : ${r.ce_qui_marche_pas}`))}\n\n### Fiche\n${Object.entries(c.fiche).map(([k, v]) => `**${k}** : ${v}`).join('\n\n')}\n`)].join('\n');
  res.set('content-type', 'text/markdown; charset=utf-8').set('content-disposition', 'attachment; filename="connaissance-control-cm.md"').send(md);
});

// ---------- Lynx : assistant IA ----------
db.exec(`CREATE TABLE IF NOT EXISTS lynx_convs (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, title TEXT, messages TEXT NOT NULL DEFAULT '[]',
  error TEXT, draft TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
)`);
const normName = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Outils de Lynx, limités aux clients visibles par l'utilisateur. */
function lynxTools(user) {
  const brands = visibleBrands(user);
  const allIds = brands.map((b) => b.blog_id);
  const findClient = (name) => {
    const n = normName(name);
    const exact = brands.filter((b) => normName(b.label) === n);
    const hits = exact.length ? exact : brands.filter((b) => normName(b.label).includes(n));
    if (!hits.length) throw new Error(`Client « ${name} » introuvable. Clients possibles : ${brands.map((b) => b.label).join(', ')}`);
    if (hits.length > 1) throw new Error(`Plusieurs clients correspondent à « ${name} » : ${hits.map((b) => b.label).join(', ')}`);
    return hits[0];
  };
  const idsFor = (name) => (name ? [findClient(name).blog_id] : allIds);
  const ph = (a) => a.map(() => '?').join(',') || "''";
  const day = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) ? d : null;
  const compact = (p) => ({ id: p.id, client: p.brand_label, date: String(p.publication_date || '').slice(0, 16).replace('T', ' '), reseaux: JSON.parse(p.networks || '[]'),
    type: p.post_type, texte: String(p.text || '').slice(0, 220), score: p.score ?? null, couleur: p.color ?? null, bloquants: p.blocking ?? null,
    validation_client: p.client_status, commentaires: p.notes_count || 0, non_lus: p.unread_notes || 0 });
  const postsIn = ({ from, to, client, status, only_unchecked, force } = {}) => {
    const ids = idsFor(client); const f = day(from) || yesterday().slice(0, 10); const t = day(to);
    return db.prepare(`SELECT p.*, b.label AS brand_label, a.score, a.color, a.blocking, a.id AS aid FROM posts p JOIN brands b ON b.blog_id = p.blog_id ${LATEST}
      WHERE p.blog_id IN (${ph(ids)}) AND p.publication_date >= ? ${t ? 'AND p.publication_date < ?' : ''} ${status ? 'AND p.client_status = ?' : ''}
      ${only_unchecked || force === false ? 'AND a.id IS NULL' : ''} ORDER BY p.publication_date LIMIT 300`).all(...ids, f, ...(t ? [t] : []), ...(status ? [status] : []));
  };
  return {
    list_posts: (i) => { const rows = postsIn(i); return { total: rows.length, posts: rows.slice(0, 200).map(compact) }; },
    analyze_posts: async (i, step) => {
      let list;
      if (i.post_ids?.length) list = db.prepare(`SELECT p.*, b.label AS brand_label FROM posts p JOIN brands b ON b.blog_id = p.blog_id WHERE p.blog_id IN (${ph(allIds)}) AND p.id IN (${ph(i.post_ids)})`).all(...allIds, ...i.post_ids.map(String));
      else list = postsIn({ ...i, only_unchecked: !i.force }).filter((p) => p.client_status !== 'publie');
      list = list.slice(0, 25);
      const out = [];
      for (const [k, p] of list.entries()) {
        step?.update?.(`${k + 1}/${list.length} · ${p.brand_label}`);
        try {
          const r = await runAnalysis(p, user.id);
          out.push({ id: p.id, client: p.brand_label, date: String(p.publication_date).slice(0, 16).replace('T', ' '), score: r.score, couleur: r.color, bloquants: r.blocking,
            verdict: r.resume, a_modifier: r.plan_action || [], infos_manquantes: r.infos_manquantes || '' });
        } catch (e) { out.push({ id: p.id, client: p.brand_label, erreur: e.message }); }
      }
      return { controles: out.length, resultats: out };
    },
    get_post: ({ post_id }) => {
      const p = db.prepare(`SELECT p.*, b.label AS brand_label FROM posts p JOIN brands b ON b.blog_id = p.blog_id WHERE p.id = ? AND p.blog_id IN (${ph(allIds)})`).get(String(post_id), ...allIds);
      if (!p) throw new Error('Post introuvable.');
      const a = db.prepare('SELECT * FROM analyses WHERE post_id = ? ORDER BY id DESC LIMIT 1').get(p.id);
      return { ...compact(p), texte: p.text, visuels: JSON.parse(p.media || '[]'), analyse: a ? JSON.parse(a.result) : null,
        retours: db.prepare('SELECT verdict, author, comment, created_at, is_client FROM feedback WHERE post_id = ? ORDER BY created_at').all(p.id) };
    },
    client_knowledge: ({ client }) => {
      const b = findClient(client); const ins = latestInsight(b.blog_id);
      return { client: b.label, fiche: fullProfile(b.blog_id), apprentissages: activeLearnings(b.blog_id).map((l) => ({ type: l.kind, texte: l.text, pourquoi: l.why, source: l.source })),
        historique: ins ? { mois: ins.months, date: ins.created_at, ...ins.data } : null, derniers_retours: clientFeedback(b.blog_id, 12).map((f) => ({ verdict: f.verdict, commentaire: f.comment, date: f.created_at })) };
    },
    client_feedback: ({ from, to, client }) => {
      const ids = idsFor(client);
      return db.prepare(`SELECT f.post_id, b.label client, f.verdict, f.author, f.comment, f.created_at date, substr(f.post_text, 1, 140) post FROM feedback f JOIN brands b ON b.blog_id = f.blog_id
        WHERE f.blog_id IN (${ph(ids)}) AND f.is_client = 1 AND f.created_at >= ? AND f.created_at < ? ORDER BY f.created_at DESC LIMIT 150`).all(...ids, day(from) || '2000-01-01', day(to) || '2100-01-01');
    },
    stats: ({ from, to, client }) => {
      const ids = idsFor(client);
      return db.prepare(`SELECT b.label client, COUNT(*) prevus, SUM(p.client_status = 'publie') publies, SUM(p.client_status = 'attente') attente,
        SUM(p.client_status = 'refuse') refuses, SUM(p.client_status = 'valide') valides, SUM(a.id IS NOT NULL) controles, ROUND(AVG(a.score)) score_moyen
        FROM posts p JOIN brands b ON b.blog_id = p.blog_id ${LATEST} WHERE p.blog_id IN (${ph(ids)}) AND p.publication_date >= ? AND p.publication_date < ?
        GROUP BY b.blog_id ORDER BY prevus DESC`).all(...ids, day(from) || '2000-01-01', day(to) || '2100-01-01');
    },
    save_learning: ({ client, kind, text, why }) => {
      const b = /^(agence|hehocom|general|général)$/i.test(String(client).trim()) ? { blog_id: AGENCY, label: 'Agence (règle générale)' } : findClient(client);
      if (!['aime', 'aime_pas', 'regle', 'info'].includes(kind) || !String(text || '').trim()) throw new Error('Enseignement invalide.');
      db.prepare(`INSERT INTO learnings (blog_id, kind, text, why, source, created_at, created_by) VALUES (?, ?, ?, ?, 'Lynx', ?, ?)`).run(b.blog_id, kind, String(text).slice(0, 500), String(why || '').slice(0, 500), now(), user.id);
      return { ok: true, client: b.label };
    },
  };
}

/** Messages affichables d'une conversation (texte de l'utilisateur, réponses et outils utilisés). */
function lynxDisplay(messages) {
  const out = [];
  for (const m of messages) {
    if (m.role === 'user') {
      if (typeof m.content === 'string') out.push({ role: 'user', text: m.content });
      continue;
    }
    const blocks = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content;
    let last = out[out.length - 1];
    if (!last || last.role !== 'assistant') { last = { role: 'assistant', text: '', tools: [] }; out.push(last); }
    for (const b of blocks) {
      if (b.type === 'text' && b.text.trim()) last.text += (last.text ? '\n\n' : '') + b.text;
      if (b.type === 'tool_use') last.tools.push(toolLabel(b.name, b.input));
    }
  }
  return out;
}

app.get('/lynx', auth, (req, res) => {
  const convs = db.prepare('SELECT id, title, updated_at FROM lynx_convs WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30').all(req.user.id);
  const conv = req.query.c ? db.prepare('SELECT * FROM lynx_convs WHERE id = ? AND user_id = ?').get(req.query.c, req.user.id) : null;
  const jobs = recentJobs({ kinds: ['lynx'] }).filter((j) => j.user_id === req.user.id && (!conv || j.post_id === `lynx-${conv.id}`));
  res.send(lynxPage({ user: req.user, convs, conv, msgs: conv ? lynxDisplay(JSON.parse(conv.messages)) : [], jobs, prompt: req.query.q || '', flash: res.locals.flash }));
});

app.post('/lynx/send', auth, (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 4000);
  if (!text) return res.redirect('/lynx');
  let conv = req.body.c ? db.prepare('SELECT * FROM lynx_convs WHERE id = ? AND user_id = ?').get(req.body.c, req.user.id) : null;
  if (!conv) {
    const id = db.prepare('INSERT INTO lynx_convs (user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?)').run(req.user.id, text.slice(0, 70), now(), now()).lastInsertRowid;
    conv = db.prepare('SELECT * FROM lynx_convs WHERE id = ?').get(id);
  }
  if (runningJob('lynx', `lynx-${conv.id}`)) { flash(req, 'Lynx répond déjà dans cette conversation.'); return res.redirect(`/lynx?c=${conv.id}`); }
  const before = JSON.parse(conv.messages);
  const history = [...before, { role: 'user', content: text }];
  db.prepare('UPDATE lynx_convs SET messages = ?, error = NULL, draft = NULL, updated_at = ? WHERE id = ?').run(JSON.stringify(history), now(), conv.id);
  const user = req.user;
  const brands = visibleBrands(user);
  const id = startJob({ kind: 'lynx', label: `Lynx · ${text.slice(0, 60)}`, postId: `lynx-${conv.id}`, userId: user.id, steps: ['Lynx lit la demande'], units: 1 }, async (job) => {
    job.start(0);
    let first = true;
    const onTool = (name, input) => {
      if (first) { job.done(0); first = false; }
      const k = job.add(toolLabel(name, input)); job.start(k);
      return { update: (d) => job.start(k, d), end: (err) => (err ? job.fail(k, err) : job.done(k)) };
    };
    try {
      const r = await runLynx({ history, impl: lynxTools(user), onTool,
        ctx: { today: new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' }) + ` (${new Date().toISOString().slice(0, 10)})`, userName: user.name, clients: brands.map((b) => b.label).join(', ') } });
      if (first) job.done(0);
      const w = job.add('Rédaction de la réponse'); job.done(w);
      db.prepare('UPDATE lynx_convs SET messages = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(r.messages), now(), conv.id);
      return { message: lastText(r.messages).slice(0, 200), redirect: `/lynx?c=${conv.id}` };
    } catch (e) {
      db.prepare('UPDATE lynx_convs SET messages = ?, error = ?, draft = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(before), e.message.slice(0, 300), text, now(), conv.id);
      throw e;
    }
  });
  res.redirect(`/lynx?c=${conv.id}&job=${id}`);
});

app.post('/lynx/:id/delete', auth, (req, res) => {
  db.prepare('DELETE FROM lynx_convs WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  res.redirect('/lynx');
});

app.get('/search', auth, (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (!q) return res.redirect('/');
  const brands = visibleBrands(req.user);
  const ids = brands.map((b) => b.blog_id);
  const norm = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const nq = norm(q);
  const clients = brands.filter((b) => norm(b.label).includes(nq));
  const like = `%${q}%`;
  const ph = ids.map(() => '?').join(',') || "''";
  const posts = ids.length ? db.prepare(`SELECT p.*, b.label AS brand_label, a.score, a.color, a.blocking FROM posts p JOIN brands b ON b.blog_id = p.blog_id ${LATEST}
    WHERE p.blog_id IN (${ph}) AND (p.text LIKE ? OR b.label LIKE ? OR p.author LIKE ?) ORDER BY p.publication_date DESC LIMIT 40`).all(...ids, like, like, like) : [];
  const feedback = ids.length ? db.prepare(`SELECT f.*, b.label AS brand_label FROM feedback f JOIN brands b ON b.blog_id = f.blog_id
    WHERE f.blog_id IN (${ph}) AND (f.comment LIKE ? OR f.author LIKE ?) ORDER BY f.created_at DESC LIMIT 20`).all(...ids, like, like) : [];
  res.send(searchPage({ user: req.user, q, clients, posts, feedback }));
});

// Nouveau contrôle automatique des posts modifiés dans Metricool depuis leur dernier contrôle (14 prochains jours, 20 max par passage).
const AUTO_RECHECK = process.env.AUTO_RECHECK !== '0';
function startAutoRecheck(userId = null) {
  if (!AUTO_RECHECK || AI_DEMO || db.prepare("SELECT 1 FROM jobs WHERE kind = 'recheck' AND status = 'running'").get()) return null;
  const to = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
  const stale = db.prepare(`SELECT p.*, b.label AS brand_label FROM posts p JOIN brands b ON b.blog_id = p.blog_id ${LATEST}
    WHERE p.publication_date >= ? AND p.publication_date < ? AND COALESCE(p.client_status, '') <> 'publie' AND a.id IS NOT NULL AND p.changed_at > a.created_at
    ORDER BY p.publication_date LIMIT 20`).all(yesterday(), to);
  if (!stale.length) return null;
  return startJob({ kind: 'recheck', label: `Nouveau contrôle de ${stale.length} post(s) modifié(s)`, userId, steps: stale.map((p) => `${p.brand_label} · ${String(p.publication_date).slice(0, 16).replace('T', ' ')}`), units: stale.length }, async (job) => {
    let ok = 0;
    for (const [i, p] of stale.entries()) {
      job.start(i, 'contrôle…');
      try { const r = await runAnalysis(p, userId); ok++; job.done(i, `${r.score}/100 · ${r.color}`); } catch (e) { job.fail(i, e.message.slice(0, 120)); }
    }
    return { message: `${ok} post(s) modifié(s) recontrôlé(s).` };
  });
}

app.post('/sync', auth, (req, res) => {
  const brands = visibleBrands(req.user).filter((b) => !req.body.brand || b.blog_id === req.body.brand);
  const id = startJob({ kind: 'sync', label: `Synchronisation Metricool${req.body.brand ? ` · ${brands[0]?.label}` : ` · ${brands.length} clients`}`,
    blogId: req.body.brand || null, userId: req.user.id, steps: ['Liste des clients Metricool'], units: Math.max(1, brands.length) }, async (job) => {
    job.start(0); await syncBrands(); job.done(0);
    let n = 0, fb = 0, errors = 0;
    const idx = brands.map((b) => job.add(b.label));
    for (const [i, b] of brands.entries()) {
      job.start(idx[i]);
      try { const r = storePosts(b.blog_id, await fetchScheduled(b.blog_id, { pastDays: 30, days: 45 })); n += r.posts; fb += r.newFeedback; job.done(idx[i], `${r.posts} post(s)${r.newFeedback ? `, ${r.newFeedback} nouveau(x) retour(s) client` : ''}`); }
      catch (e) { errors++; job.fail(idx[i], e.message.slice(0, 120)); }
    }
    if (fb) { const k = job.add('Apprentissage des nouveaux retours client'); job.start(k); const l = await learnPending(); job.done(k, `${l} enseignement(s) ajouté(s)`); }
    setTimeout(() => { startAutoRecheck(req.user.id); syncAllPe(); }, 0);
    return { message: `${n} post(s) synchronisé(s), ${fb} nouveau(x) retour(s) client${errors ? `, ${errors} client(s) en erreur` : ''}.` };
  });
  res.redirect(backTo(req, '/posts' + (req.body.brand ? `?brand=${encodeURIComponent(req.body.brand)}` : ''), `job=${id}`));
});

function loadPost(req, res) {
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!post || !canSee(req.user, post.blog_id)) { res.status(404).send('Post introuvable'); return null; }
  return post;
}

app.get('/posts/:id', auth, (req, res) => {
  const post = loadPost(req, res); if (!post) return;
  const brand = getBrand(post.blog_id);
  const analysis = db.prepare('SELECT * FROM analyses WHERE post_id = ? ORDER BY id DESC LIMIT 1').get(post.id);
  const contestations = analysis ? db.prepare('SELECT c.*, u.name AS user_name FROM contestations c LEFT JOIN users u ON u.id = c.user_id WHERE analysis_id = ?').all(analysis.id) : [];
  const log = db.prepare('SELECT l.*, u.name AS user_name FROM status_log l LEFT JOIN users u ON u.id = l.user_id WHERE post_id = ? ORDER BY l.id DESC').all(post.id);
  const feedback = db.prepare('SELECT * FROM feedback WHERE post_id = ? ORDER BY created_at').all(post.id);
  const jobs = recentJobs({ postId: post.id });
  // Corrections de fautes « ancien → nouveau » applicables en un clic dans l'éditeur de texte du post.
  const lastRes = analysis ? JSON.parse(analysis.result || '{}') : null;
  const fixes = (lastRes?.criteres || []).filter((c) => ['T1', 'T2', 'T3', 'T4', 'E2'].includes(c.id) || /→|->/.test(c.correction || ''))
    .map((c) => parseFix(c.correction) || parseFix(c.explication)).filter((f) => f && String(post.text || '').includes(f.from));
  res.send(postPage({ schedule: schedulePanel({ post, users: assignableUsers(post.blog_id), assignee: postAssignee(post.id) }), fixes, retouches: db.prepare('SELECT * FROM retouches WHERE post_id = ? ORDER BY id DESC LIMIT 5').all(post.id), falReady: !!FAL_KEY, user: req.user, post, brand, analysis, contestations, log, feedback, jobs, flash: res.locals.flash }));
});

app.post('/posts/:id/analyze', auth, (req, res) => {
  const post = loadPost(req, res); if (!post) return;
  const running = runningJob('analyze', post.id);
  const id = running?.id || startJob({ kind: 'analyze', label: `Analyse IA du post · ${getBrand(post.blog_id).label}`, blogId: post.blog_id, postId: post.id,
    userId: req.user.id, steps: analysisSteps }, async (job) => {
    const r = await runAnalysis(post, req.user.id, job);
    return { message: `Score ${r.score}/100 (${r.color}).`, redirect: `/posts/${encodeURIComponent(post.id)}` };
  });
  res.redirect(`/posts/${encodeURIComponent(post.id)}?job=${id}`);
});

app.post('/analyze-pending', auth, (req, res) => {
  const ids = brandIdsOf(req.user).filter((id) => !req.body.brand || id === req.body.brand);
  const ph = ids.map(() => '?').join(',') || "''";
  const picked = [].concat(req.body.ids || []).map(String).slice(0, 60);
  const dateOk = (d) => /^\d{4}-\d{2}-\d{2}/.test(String(d || ''));
  const from = dateOk(req.body.from) ? req.body.from : yesterday();
  const to = dateOk(req.body.to) ? req.body.to : null;
  const pending = !ids.length ? [] : picked.length
    ? db.prepare(`SELECT p.*, b.label AS brand_label FROM posts p JOIN brands b ON b.blog_id = p.blog_id
      WHERE p.blog_id IN (${ph}) AND p.id IN (${picked.map(() => '?').join(',')}) ORDER BY p.publication_date`).all(...ids, ...picked)
    : db.prepare(`SELECT p.*, b.label AS brand_label FROM posts p JOIN brands b ON b.blog_id = p.blog_id
      WHERE p.blog_id IN (${ph}) AND p.publication_date >= ? ${to ? 'AND p.publication_date < ?' : ''} AND p.client_status NOT IN ('publie')
      AND NOT EXISTS (SELECT 1 FROM analyses a WHERE a.post_id = p.id) ORDER BY p.publication_date LIMIT 60`).all(...ids, from, ...(to ? [to] : []));
  if (!pending.length) { flash(req, picked.length ? 'Aucun post sélectionné.' : 'Tous les posts de la période sont déjà contrôlés.'); return res.redirect(backTo(req, '/posts')); }
  const fmt = (d) => (d ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
  const id = startJob({ kind: 'analyze_batch', label: `Analyse IA de ${pending.length} post(s)`, blogId: req.body.brand || null, userId: req.user.id,
    steps: pending.map((p) => `${p.brand_label} · ${fmt(p.publication_date)}`), units: pending.length }, async (job) => {
    let ok = 0, ko = 0;
    for (const [i, p] of pending.entries()) {
      job.start(i, 'analyse en cours…');
      try { const r = await runAnalysis(p, req.user.id); ok++; job.done(i, `${r.score}/100 · ${r.color}`); }
      catch (e) { ko++; job.fail(i, e.message.slice(0, 120)); }
    }
    return { message: `${ok} post(s) analysé(s)${ko ? `, ${ko} en erreur` : ''}.` };
  });
  res.redirect(backTo(req, '/posts' + (req.body.brand ? `?brand=${encodeURIComponent(req.body.brand)}` : ''), `job=${id}`));
});

// Modification directe du texte d'un post, puis envoi dans Metricool (uniquement sur clic du CM, après confirmation).
app.post('/posts/:id/texte', auth, async (req, res) => {
  const post = postGuard(req, res); if (!post) return;
  const back = `/posts/${encodeURIComponent(post.id)}`;
  const text = String(req.body.text ?? '').replace(/\r\n/g, '\n');
  if (String(req.body.base_text ?? '').replace(/\r\n/g, '\n') !== String(post.text || '')) { flash(req, 'Le texte a changé dans Metricool entre-temps : rechargez la page et refaites la modification.'); return res.redirect(back); }
  if (text === String(post.text || '')) { flash(req, 'Aucune modification.'); return res.redirect(back); }
  if (text.length > 5000) { flash(req, 'Texte trop long (5 000 caractères maximum).'); return res.redirect(back); }
  try {
    const raw = JSON.parse(post.raw || '{}');
    if (!raw.id) throw new Error('Données Metricool du post introuvables, resynchronisez.');
    raw.text = text;
    await updateScheduledPost(post.blog_id, raw);
    if (!DEMO) db.prepare('UPDATE posts SET text = ?, raw = ?, changed_at = ? WHERE id = ?').run(text, JSON.stringify(raw), now(), post.id);
    db.prepare('INSERT INTO status_log (post_id, user_id, status, comment, created_at) VALUES (?, ?, ?, ?, ?)').run(post.id, req.user.id, post.status, 'Texte modifié dans Control et envoyé dans Metricool', now());
    flash(req, DEMO ? 'Mode démo : rien n’a été envoyé à Metricool.' : 'Texte mis à jour dans Metricool. Relancez le contrôle IA si besoin.');
  } catch (e) { flash(req, `Échec de la mise à jour Metricool : ${e.message.slice(0, 200)}`); }
  res.redirect(back);
});
app.post('/posts/:id/status', auth, (req, res) => {
  const post = loadPost(req, res); if (!post) return;
  const status = req.body.status; const comment = String(req.body.comment || '').trim();
  if (!POST_STATUS[status]) return res.status(400).send('Statut invalide');
  const a = db.prepare('SELECT * FROM analyses WHERE post_id = ? ORDER BY id DESC LIMIT 1').get(post.id);
  if (status === 'pret_client' || status === 'valide') {
    if (!a) { flash(req, "Lancez l'analyse IA avant de marquer le post prêt pour le client."); return res.redirect(`/posts/${encodeURIComponent(post.id)}`); }
    if (a.color === 'rouge' && !seesAll(req.user)) { flash(req, 'Pastille rouge : validation par un responsable obligatoire.'); return res.redirect(`/posts/${encodeURIComponent(post.id)}`); }
    if (a.color !== 'vert' && !comment) { flash(req, 'Pastille non verte : ajoutez un commentaire de dérogation.'); return res.redirect(`/posts/${encodeURIComponent(post.id)}`); }
  }
  db.prepare('UPDATE posts SET status = ? WHERE id = ?').run(status, post.id);
  db.prepare('INSERT INTO status_log (post_id, user_id, status, comment, created_at) VALUES (?, ?, ?, ?, ?)').run(post.id, req.user.id, status, comment || null, now());
  flash(req, `Statut mis à jour : ${POST_STATUS[status]}.`);
  res.redirect(`/posts/${encodeURIComponent(post.id)}`);
});

app.post('/posts/:id/contest', auth, (req, res) => {
  const post = loadPost(req, res); if (!post) return;
  const comment = String(req.body.comment || '').trim();
  if (comment) db.prepare('INSERT INTO contestations (analysis_id, criterion, user_id, comment, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(Number(req.body.analysis_id), String(req.body.criterion), req.user.id, comment, now());
  flash(req, 'Contestation enregistrée : elle sera prise en compte dans les apprentissages.');
  res.redirect(`/posts/${encodeURIComponent(post.id)}`);
});

// Retour client saisi à la main (téléphone, email…), en plus de ceux lus dans Metricool.
app.post('/posts/:id/feedback', auth, (req, res) => {
  const post = loadPost(req, res); if (!post) return;
  const verdict = ['refuse', 'modifs', 'valide', 'commentaire'].includes(req.body.verdict) ? req.body.verdict : 'commentaire';
  const comment = String(req.body.comment || '').trim().slice(0, 2000);
  if (!comment && verdict === 'commentaire') return res.redirect(`/posts/${encodeURIComponent(post.id)}`);
  db.prepare(`INSERT INTO feedback (blog_id, post_id, source, is_client, verdict, author, comment, post_text, post_media, created_at)
    VALUES (?, ?, 'cm', 1, ?, ?, ?, ?, ?, ?)`).run(post.blog_id, post.id, verdict, `saisi par ${req.user.name}`, comment, post.text, post.media, now());
  startJob({ kind: 'learn', label: 'Apprentissage du retour client', blogId: post.blog_id, userId: req.user.id, steps: ['Tirer les enseignements du retour'] }, async (job) => {
    job.start(0); const n = await learnPending(post.blog_id); job.done(0, `${n} enseignement(s)`);
  });
  flash(req, 'Retour client enregistré. L’IA en tire les enseignements pour ce client.');
  res.redirect(`/posts/${encodeURIComponent(post.id)}`);
});

/** Transforme les retours client pas encore exploités en enseignements (journal du client). */
async function learnPending(blogId = null) {
  const rows = db.prepare(`SELECT * FROM feedback WHERE learned = 0 AND is_client = 1 AND (comment <> '' OR verdict IN ('refuse','modifs')) ${blogId ? 'AND blog_id = ?' : ''}
    ORDER BY created_at LIMIT 200`).all(...(blogId ? [blogId] : []));
  const byBrand = {};
  for (const r of rows) (byBrand[r.blog_id] ||= []).push(r);
  let n = 0;
  for (const [b, list] of Object.entries(byBrand)) {
    const brand = getBrand(b); if (!brand) continue;
    try {
      const lessons = await learnFromFeedback({ brand, profile: getProfile(b), feedback: list, existing: activeLearnings(b).map((l) => l.text) });
      const ins = db.prepare(`INSERT INTO learnings (blog_id, kind, text, why, source, feedback_ids, post_id, created_at) VALUES (?, ?, ?, ?, 'retour client', ?, ?, ?)`);
      for (const l of lessons) { ins.run(b, l.type, l.enseignement, l.pourquoi, JSON.stringify(l.retours || []), l.post_id || null, now()); n++; }
      db.prepare(`UPDATE feedback SET learned = 1 WHERE id IN (${list.map(() => '?').join(',')})`).run(...list.map((x) => x.id));
    } catch (e) { console.error('apprentissage', b, e.message); }
  }
  // Les retours sans contenu exploitable sont marqués comme vus.
  db.prepare(`UPDATE feedback SET learned = 1 WHERE learned = 0 AND (is_client = 0 OR (comment = '' AND verdict NOT IN ('refuse','modifs')))`).run();
  return n;
}

// ---------- Planning ----------
app.get('/planning', auth, (req, res) => {
  const brands = visibleBrands(req.user);
  const brandFilter = brands.some((b) => b.blog_id === req.query.brand) ? req.query.brand : '';
  const ids = brandFilter ? [brandFilter] : brands.map((b) => b.blog_id);
  const week = Number.isInteger(Number(req.query.w)) ? Number(req.query.w) : 0;
  const monday = new Date(); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) + week * 7);
  const end = new Date(monday.getTime() + 7 * 864e5);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const posts = ids.length ? db.prepare(`SELECT p.*, b.label AS brand_label, a.score, a.color, a.blocking FROM posts p JOIN brands b ON b.blog_id = p.blog_id ${LATEST}
    WHERE p.blog_id IN (${ids.map(() => '?').join(',')}) AND p.publication_date >= ? AND p.publication_date < ? ORDER BY p.publication_date`)
    .all(...ids, iso(monday), iso(end)) : [];
  res.send(planningPage({ user: req.user, brands, brandFilter, posts: withAssignees(posts), monday, week, flash: res.locals.flash }));
});

// ---------- Statistiques ----------
app.get('/stats', auth, (req, res) => {
  const brands = visibleBrands(req.user);
  const brandFilter = brands.some((b) => b.blog_id === req.query.brand) ? req.query.brand : '';
  const ids = brandFilter ? [brandFilter] : brands.map((b) => b.blog_id);
  const m = Number.isInteger(Number(req.query.m)) ? Math.max(-24, Math.min(12, Number(req.query.m))) : 0;
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const mStart = new Date(today.getFullYear(), today.getMonth() + m, 1);
  const mEnd = new Date(today.getFullYear(), today.getMonth() + m + 1, 1);
  const monday = new Date(today); monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const sunday = new Date(monday.getTime() + 7 * 864e5);
  const fr = (d, o) => d.toLocaleDateString('fr-FR', o);
  const monthLabel = fr(mStart, { month: 'long', year: 'numeric' });
  const weekLabel = `${fr(monday, { day: 'numeric', month: 'short' })} – ${fr(new Date(sunday - 864e5), { day: 'numeric', month: 'short' })}`;
  const empty = { totals: {}, perClient: [], perCm: [], weeks: [] };
  if (!ids.length) return res.send(statsPage({ user: req.user, brands, brandFilter, m, monthLabel, weekLabel, ...empty, flash: res.locals.flash }));
  const inIds = `p.blog_id IN (${ids.map(() => '?').join(',')})`;
  // Une ligne par post (dernière analyse), sur la fenêtre utile : semaine courante + mois choisi + 8 semaines.
  const from = new Date(Math.min(mStart, monday - 7 * 7 * 864e5));
  const to = new Date(Math.max(mEnd, sunday));
  const rows = db.prepare(`SELECT p.blog_id, b.label, p.author, p.publication_date d, p.client_status cs, a.score
    FROM posts p JOIN brands b ON b.blog_id = p.blog_id ${LATEST} WHERE ${inIds} AND p.publication_date >= ? AND p.publication_date < ?`)
    .all(...ids, iso(from), iso(to));
  const ms = iso(mStart), me = iso(mEnd), ws = iso(monday), we = iso(sunday);
  const agg = (list) => {
    const inM = list.filter((r) => r.d >= ms && r.d < me);
    const scored = inM.filter((r) => r.score != null);
    return {
      semaine: list.filter((r) => r.d >= ws && r.d < we).length, mois: inM.length,
      publies: inM.filter((r) => r.cs === 'publie').length, restants: inM.filter((r) => r.cs !== 'publie' && r.d >= iso(today)).length,
      attente: inM.filter((r) => r.cs === 'attente').length, valides: inM.filter((r) => r.cs === 'valide').length,
      refuses: inM.filter((r) => r.cs === 'refuse').length, analyses: scored.length,
      score: scored.length ? scored.reduce((s, r) => s + r.score, 0) / scored.length : null,
    };
  };
  const group = (keyFn) => Object.values(rows.reduce((acc, r) => { (acc[keyFn(r)] ||= []).push(r); return acc; }, {}));
  const perClient = group((r) => r.blog_id).map((l) => ({ blog_id: l[0].blog_id, label: l[0].label, ...agg(l) }))
    .filter((r) => r.mois || r.semaine).sort((a, b) => b.mois - a.mois || a.label.localeCompare(b.label));
  const perCm = group((r) => (r.author || '').toLowerCase()).map((l) => ({ author: l[0].author, ...agg(l) }))
    .filter((r) => r.mois || r.semaine).sort((a, b) => b.mois - a.mois);
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const s = new Date(monday.getTime() + (i - 6) * 7 * 864e5), e = new Date(s.getTime() + 7 * 864e5);
    const l = rows.filter((r) => r.d >= iso(s) && r.d < iso(e));
    return { label: fr(s, { day: 'numeric', month: 'short' }), prevus: l.length, publies: l.filter((r) => r.cs === 'publie').length, current: i === 6 };
  });
  res.send(statsPage({ user: req.user, brands, brandFilter, m, monthLabel, weekLabel, totals: agg(rows), perClient, perCm, weeks, flash: res.locals.flash }));
});

// ---------- Comptes clients ----------
app.get('/clients', auth, (req, res) => {
  const brands = visibleBrands(req.user).map((b) => {
    const row = db.prepare('SELECT * FROM client_profiles WHERE blog_id = ?').get(b.blog_id);
    const data = JSON.parse(row?.data || '{}');
    const filled = PROFILE_FIELDS.filter(([k]) => String(data[k] || '').trim()).length;
    const counts = db.prepare(`SELECT SUM(client_status = 'attente') attente, SUM(client_status = 'refuse') refuse, SUM(unread_notes) unread
      FROM posts WHERE blog_id = ? AND publication_date >= ?`).get(b.blog_id, yesterday());
    return { ...b, updated_at: row?.updated_at, completion: Math.round((filled / PROFILE_FIELDS.length) * 100), ...counts,
      learnings: db.prepare('SELECT COUNT(*) n FROM learnings WHERE blog_id = ? AND active = 1').get(b.blog_id).n,
      insight: db.prepare('SELECT created_at FROM insights WHERE blog_id = ? ORDER BY id DESC LIMIT 1').get(b.blog_id)?.created_at };
  });
  res.send(clientsPage({ user: req.user, brands }));
});

function renderClient(req, res, extra = {}) {
  const brand = getBrand(req.params.blogId);
  const jobs = recentJobs({ blogIds: [brand.blog_id], kinds: ['research', 'history', 'learn'] }).filter((j) => j.blog_id === brand.blog_id);
  let proposal = null;
  if (req.query.proposal) {
    const j = getJob(req.query.proposal);
    if (j && j.blog_id === brand.blog_id && j.status === 'done') proposal = JSON.parse(j.result);
  }
  const stats = db.prepare(`SELECT COUNT(*) total, SUM(client_status = 'attente') attente, SUM(client_status = 'refuse') refuse,
    SUM(client_status = 'valide') valide, SUM(client_status = 'publie') publie FROM posts WHERE blog_id = ?`).get(brand.blog_id);
  res.send(clientPage({ user: req.user, brand, profile: getProfile(brand.blog_id), proposal, insight: latestInsight(brand.blog_id),
    learnings: activeLearnings(brand.blog_id), feedback: clientFeedback(brand.blog_id), stats, jobs, tab: req.query.tab || 'apercu', flash: res.locals.flash, ...extra }));
}
const clientGuard = (req, res, next) => (canSee(req.user, req.params.blogId) && getBrand(req.params.blogId) ? next() : res.status(404).send('Client introuvable'));
const back = (req, tab) => `/clients/${encodeURIComponent(req.params.blogId)}${tab ? `?tab=${tab}` : ''}`;


// =====================================================================================
// v4 : planning éditorial IA, feed Instagram, alertes, stratégie, rapports, espace client
// =====================================================================================
db.exec(`
CREATE TABLE IF NOT EXISTS editorial_plans (id INTEGER PRIMARY KEY, blog_id TEXT NOT NULL, month TEXT NOT NULL, brief TEXT, data TEXT NOT NULL, created_at TEXT NOT NULL, created_by INTEGER);
CREATE TABLE IF NOT EXISTS strategies (id INTEGER PRIMARY KEY, blog_id TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL, created_by INTEGER);
CREATE TABLE IF NOT EXISTS feed_cache (blog_id TEXT PRIMARY KEY, data TEXT NOT NULL, fetched_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS feed_reviews (id INTEGER PRIMARY KEY, blog_id TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL, created_by INTEGER);
CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY, blog_id TEXT NOT NULL, month TEXT NOT NULL, data TEXT NOT NULL, stats TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'brouillon', share_token TEXT UNIQUE, created_at TEXT NOT NULL, created_by INTEGER, published_at TEXT);
CREATE TABLE IF NOT EXISTS client_links (id INTEGER PRIMARY KEY, blog_id TEXT NOT NULL, label TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL,
  created_at TEXT NOT NULL, created_by INTEGER, expires_at TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, last_seen TEXT);
`);
const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const brandNets = (b) => JSON.parse(b.networks || '[]');

// ---------- Alertes d'anticipation ----------
/** Temps forts récurrents (mois-jour) utiles à la plupart des clients. */
const SEASONS = [['01-01', 'Nouvel An'], ['01-06', 'Épiphanie (galette)'], ['01-14', 'Soldes d’hiver'], ['02-02', 'Chandeleur'], ['02-14', 'Saint-Valentin'],
  ['03-08', 'Journée des droits des femmes'], ['03-20', 'Printemps'], ['04-01', 'Poisson d’avril'], ['05-01', 'Fête du travail'], ['05-31', 'Fête des mères (fin mai)'],
  ['06-21', 'Fête de la musique'], ['06-24', 'Soldes d’été'], ['07-14', 'Fête nationale'], ['09-01', 'Rentrée'], ['10-31', 'Halloween'],
  ['11-27', 'Black Friday'], ['12-01', 'Début des fêtes de fin d’année'], ['12-24', 'Réveillon de Noël'], ['12-25', 'Noël'], ['12-31', 'Réveillon du Nouvel An']];
// Temps forts propres à un secteur (dates indicatives), détectés d'après la fiche client (identité) et le nom du client.
const SECTORS = {
  restauration: { label: 'Restauration', re: /restau|bistro|brasserie|cuisine|kitchen|traiteur|pizz|gastronom|\bbar\b|café|boulang|pâtiss/i,
    events: [['01-06', 'Galette des rois'], ['02-14', 'Menu de la Saint-Valentin'], ['03-15', 'Carte de printemps'], ['05-20', 'Fête des mères : réservations'], ['06-01', 'Ouverture de la terrasse'], ['09-20', 'Fête de la gastronomie'], ['11-19', 'Beaujolais nouveau'], ['12-01', 'Menus de fêtes et réservations']] },
  hotellerie: { label: 'Hôtellerie', re: /h[ôo]tel|\bspa\b|resort|camping|g[îi]te|chambres? d.h[ôo]tes|baïa|beach/i,
    events: [['01-20', 'Escapades de la Saint-Valentin'], ['03-10', 'Réservations des vacances de Pâques'], ['04-10', 'Ponts de mai'], ['05-15', 'Réservations de l’été'], ['09-25', 'Week-ends d’automne'], ['11-10', 'Coffrets cadeaux de Noël']] },
  sport: { label: 'Sport et bien-être', re: /fitness|sport|coach|golf|yoga|crossfit|pilates|salle de|gym/i,
    events: [['01-02', 'Bonnes résolutions : reprise du sport'], ['03-15', 'Objectif été'], ['04-01', 'Reprise de la saison'], ['08-25', 'Rentrée sportive : inscriptions'], ['11-20', 'Offres abonnements de fin d’année']] },
  immobilier: { label: 'Immobilier', re: /immobili|agence immo|promoteur|notaire|logement/i,
    events: [['01-15', 'Bilan du marché de l’année'], ['03-01', 'Printemps des ventes'], ['08-25', 'Rentrée : locations étudiantes'], ['10-01', 'Dernier trimestre : projets avant l’hiver']] },
  commerce: { label: 'Commerce et mode', re: /boutique|shop|magasin|mode|prêt-à-porter|cosmét|coiff|beauté|bijou|concept store|bâton/i,
    events: [['02-05', 'Idées cadeaux Saint-Valentin'], ['05-15', 'Idées cadeaux fête des mères'], ['06-05', 'Idées cadeaux fête des pères'], ['11-20', 'Préparer le Black Friday'], ['12-01', 'Idées cadeaux de Noël']] },
  vin: { label: 'Vins et spiritueux', re: /\bvins?\b|vignob|domaine|château|cave|spiritueux|caviste/i,
    events: [['08-25', 'Vendanges'], ['09-25', 'Foires aux vins'], ['11-19', 'Beaujolais nouveau'], ['12-05', 'Accords mets-vins des fêtes']] },
  artisans: { label: 'Artisans et énergie', re: /électri|plomb|artisan|bâtiment|rénovation|énergie|chauffag|menuis|elec/i,
    events: [['01-10', 'Aides à la rénovation de l’année'], ['03-01', 'Travaux de printemps'], ['10-01', 'Préparer l’hiver : chauffage et isolation']] },
  sante: { label: 'Santé', re: /audition|optique|opticien|santé|pharmac|dentaire|kiné|médical/i,
    events: [['03-03', 'Journée mondiale de l’audition'], ['10-09', 'Journée mondiale de la vue'], ['11-01', 'Mois sans tabac']] },
};
function sectorsOf(brand) {
  const txt = `${brand.label} ${getProfile(brand.blog_id).identite || ''}`;
  return Object.entries(SECTORS).filter(([, s]) => s.re.test(txt)).map(([k]) => k);
}
function upcomingSeasons(days = 21) {
  const out = []; const t = new Date(); t.setHours(0, 0, 0, 0);
  for (let i = 0; i <= days; i++) { const d = new Date(t.getTime() + i * 864e5); const k = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    for (const [md, label] of SEASONS) if (md === k) out.push({ date: d, days: i, label, sector: null });
    for (const [sk, sec] of Object.entries(SECTORS)) for (const [md, label] of sec.events) if (md === k) out.push({ date: d, days: i, label, sector: sk, sectorLabel: sec.label }); }
  return out;
}

function computeAlerts(user) {
  const ids = brandIdsOf(user); if (!ids.length) return [];
  const ph = ids.map(() => '?').join(',');
  const nowIso = new Date().toISOString().slice(0, 16);
  const h = (n) => new Date(Date.now() + n * 3600e3).toISOString().slice(0, 16);
  const q = (where, ...a) => db.prepare(`SELECT p.*, b.label AS brand_label FROM posts p JOIN brands b ON b.blog_id = p.blog_id ${LATEST}
    WHERE p.blog_id IN (${ph}) AND p.publication_date >= ? ${where} ORDER BY p.publication_date`).all(...ids, nowIso, ...a);
  const out = [];
  const names = (rows) => [...new Set(rows.map((r) => r.brand_label))].slice(0, 4).join(', ') + (new Set(rows.map((r) => r.brand_label)).size > 4 ? '…' : '');
  const empties = q("AND p.publication_date < ? AND p.client_status <> 'publie' AND LENGTH(TRIM(COALESCE(p.text,''))) < 40", h(72));
  if (empties.length) out.push({ level: 'haute', title: `${empties.length} post(s) sans texte rédigé dans les 3 jours`, detail: names(empties), href: empties.length === 1 ? `/posts/${encodeURIComponent(empties[0].id)}` : '/posts?p=semaine', cta: 'Rédiger' });
  const refused = q("AND p.publication_date < ? AND p.client_status = 'refuse'", h(24 * 7));
  if (refused.length) out.push({ level: 'haute', title: `${refused.length} post(s) refusé(s) par le client à reprendre`, detail: names(refused), href: '/posts?client=refuse', cta: 'Reprendre' });
  const unchecked = q("AND p.publication_date < ? AND a.id IS NULL AND p.client_status NOT IN ('publie')", h(36));
  if (unchecked.length) out.push({ level: 'haute', title: `${unchecked.length} post(s) publiés d’ici 36 h sans contrôle IA`, detail: names(unchecked), href: '/posts?p=semaine&view=todo', cta: 'Contrôler' });
  const waiting = q("AND p.publication_date < ? AND p.client_status = 'attente'", h(48));
  if (waiting.length) out.push({ level: 'moyenne', title: `${waiting.length} post(s) toujours en attente du client à J-2`, detail: `Relancer : ${names(waiting)}`, href: '/posts?client=attente', cta: 'Voir' });
  const notes = q('AND p.unread_notes > 0');
  if (notes.length) out.push({ level: 'moyenne', title: `${notes.length} post(s) avec commentaire non lu`, detail: names(notes), href: '/posts?view=todo', cta: 'Lire' });
  // Clients actifs le mois dernier sans rien de prévu sur 7 jours.
  const active = db.prepare(`SELECT DISTINCT p.blog_id, b.label FROM posts p JOIN brands b ON b.blog_id = p.blog_id WHERE p.blog_id IN (${ph}) AND p.publication_date >= ? AND p.publication_date < ?`)
    .all(...ids, new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10), nowIso);
  const planned = new Set(q('AND p.publication_date < ?', h(24 * 7)).map((r) => r.blog_id));
  const idle = active.filter((c) => !planned.has(c.blog_id));
  if (idle.length) out.push({ level: 'moyenne', title: `${idle.length} client(s) sans aucun post prévu les 7 prochains jours`, detail: idle.slice(0, 5).map((c) => c.label).join(', '), href: '/editorial', cta: 'Planifier' });
  for (const s of upcomingSeasons(42).filter((e) => e.sector || e.days <= 21)) {
    const day = s.date.toISOString().slice(0, 10);
    const covered = new Set(db.prepare(`SELECT DISTINCT blog_id FROM posts WHERE blog_id IN (${ph}) AND substr(publication_date,1,10) BETWEEN ? AND ?`)
      .all(...ids, new Date(s.date.getTime() - 2 * 864e5).toISOString().slice(0, 10), day).map((r) => r.blog_id));
    const missing = active.filter((c) => !covered.has(c.blog_id) && (!s.sector || sectorsOf(c).includes(s.sector))).length;
    if (missing) out.push({ level: 'info', title: `${s.label}${s.sector ? ` (${s.sectorLabel})` : ''} ${s.days === 0 ? "aujourd'hui" : `dans ${s.days} jour(s)`} · ${missing} client(s) n’ont rien prévu autour`, detail: 'Créez le post dédié en un clic depuis les temps forts (visuel ou vidéo IA si besoin).', href: '/temps-forts', cta: 'Créer le post' });
  }
  return out;
}

// ---------- Planning éditorial ----------
const nextMonths = (n = 4) => Array.from({ length: n }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + i); return ym(d); });
const getPlan = (id) => { const r = db.prepare('SELECT * FROM editorial_plans WHERE id = ?').get(id); return r ? { ...r, data: JSON.parse(r.data) } : null; };
const savePlan = (plan) => db.prepare('UPDATE editorial_plans SET data = ? WHERE id = ?').run(JSON.stringify(plan.data), plan.id);
const planGuard = (req, res, next) => { const p = getPlan(req.params.id); if (!p || !canSee(req.user, p.blog_id)) return res.status(404).send('Planning introuvable'); req.plan = p; next(); };

/** Ce que l'IA doit savoir pour ne pas se répéter : contenus passés et prévus, idées écartées, médias encore inutilisés. */
function noveltyContext(blogId, exceptPlan = null) {
  const rows = listContents(blogId); const usedNow = new Set(); const refused = [];
  for (const r of db.prepare('SELECT id, data FROM editorial_plans WHERE blog_id = ? ORDER BY id DESC LIMIT 6').all(blogId)) {
    for (const p of JSON.parse(r.data).posts) {
      if (p.statut === 'ecarte') refused.push(`${p.titre}${p.sujet ? ` (${p.sujet})` : ''}`);
      else if (p.media_asset && (r.id === exceptPlan || ['garde', 'envoye'].includes(p.statut))) usedNow.add(p.media_asset);
    }
  }
  const library = clientAssets(blogId).filter((a) => !a.used && a.description && !usedNow.has(a.id)).slice(0, 60);
  return { rows, memory: memoryText(rows), refused: refused.slice(0, 40), library };
}
/** Note sur chaque post ce qui s'en rapproche dans l'historique (affiché à la CM). */
async function markRepeats(brand, posts, ctx) {
  const found = await checkRepeats({ brand, posts, rows: ctx.rows, memory: ctx.memory });
  const byId = new Map(ctx.rows.map((r) => [r.id, r]));
  for (const p of posts) {
    const c = found.get(p.id); if (!c) { delete p.deja; continue; }
    const r = byId.get(c.id);
    p.deja = { verdict: c.verdict, raison: c.raison, ...(r ? { date: r.date, texte: String(r.text || r.sujet || '').slice(0, 140), url: r.url, thumb: r.thumb, reseaux: r.networks, prevu: r.statut !== 'publie' && r.statut !== 'capture' } : {}) };
  }
}

app.get('/editorial', auth, (req, res) => {
  const brands = visibleBrands(req.user); const ids = brands.map((b) => b.blog_id);
  const plans = ids.length ? db.prepare(`SELECT e.*, b.label AS brand_label, u.name AS author FROM editorial_plans e JOIN brands b ON b.blog_id = e.blog_id LEFT JOIN users u ON u.id = e.created_by
    WHERE e.blog_id IN (${ids.map(() => '?').join(',')}) ORDER BY e.id DESC LIMIT 100`).all(...ids).map((p) => { const d = JSON.parse(p.data);
    return { ...p, n: d.posts.length, kept: d.posts.filter((x) => x.statut === 'garde').length, sent: d.posts.filter((x) => x.statut === 'envoye').length }; }) : [];
  res.send(editorialListPage({ user: req.user, brands, plans, months: nextMonths(), jobs: recentJobs({ blogIds: ids, kinds: ['editorial'] }), flash: res.locals.flash, preset: { blog_id: req.query.brand } }));
});

app.post('/editorial', auth, (req, res) => {
  const blogId = String(req.body.blog_id || ''); const brand = getBrand(blogId);
  if (!brand || !canSee(req.user, blogId)) return res.status(404).send('Client introuvable');
  const month = nextMonths(6).includes(req.body.month) ? req.body.month : nextMonths()[1];
  const perWeek = Math.min(21, Math.max(1, Number(req.body.per_week) || 3));
  const asked = [].concat(req.body.networks || []).map(String);
  const nets = asked.length ? brandNets(brand).filter((n) => asked.includes(n)) : brandNets(brand);
  const networks = nets.length ? nets : brandNets(brand);
  const brief = String(req.body.brief || '').slice(0, 1500); const uid = req.user.id;
  const id = startJob({ kind: 'editorial', label: `Planning éditorial ${month} · ${brand.label}`, blogId, userId: uid,
    steps: ['Contexte client (fiche, historique 12 mois, retours)', 'Relevé des posts déjà publiés et prévus', 'Lecture des sujets et des visuels', 'Temps forts du mois', 'Rédaction du planning', 'Contrôle des redites'] }, async (job) => {
    job.start(0);
    const insight = latestInsight(blogId)?.data || null;
    const learnings = activeLearnings(blogId).slice(0, 30).concat(activeLearnings(AGENCY).slice(0, 10));
    const feedback = db.prepare("SELECT verdict, comment FROM feedback WHERE blog_id = ? AND is_client = 1 AND comment <> '' ORDER BY created_at DESC LIMIT 15").all(blogId);
    const existing = db.prepare('SELECT publication_date, networks, text FROM posts WHERE blog_id = ? AND substr(publication_date,1,7) = ? ORDER BY publication_date').all(blogId, month);
    job.done(0, `${insight ? 'historique analysé' : 'pas d’historique'} · ${learnings.length} apprentissage(s) · ${existing.length} post(s) déjà prévus`);
    const keys = { sources: 1, lecture: 2, temps_forts: 3, redaction: 4 }; const step = (k, st, d) => job.set(keys[k], st, d);
    await refreshMemory(brand, { step });
    const ctx = noveltyContext(blogId); const profile = fullProfile(blogId);
    const data = await generateEditorial({ brand, profile, insight, learnings, feedback, existing, ...ctx, month, perWeek, networks, brief, step });
    job.start(5);
    let redone = 0;
    if (!ctx.rows.length) job.skip(5, 'aucun contenu passé à comparer');
    else {
      try {
        await markRepeats(brand, data.posts, ctx);
        const again = data.posts.filter((p) => p.deja?.verdict === 'redite').slice(0, 8);
        for (const p of again) {
          job.start(5, `${redone}/${again.length} redite(s) remplacée(s)`);
          const taken = new Set(data.posts.map((x) => x.media_asset).filter((x) => x && x !== p.media_asset));
          Object.assign(p, { media: [], media_asset: null, media_thumb: null }, await regenerateItem({ brand, profile, plan: data, item: p, memory: ctx.memory, library: ctx.library.filter((a) => !taken.has(a.id)),
            instruction: `Ce post répète un contenu déjà fait (${p.deja.date || 'date inconnue'} : « ${p.deja.texte} »). Propose un autre sujet, jamais traité, pour ce créneau : même date, même réseau.` }), { date: p.date, heure: p.heure, reseau: p.reseau });
          redone++;
        }
        if (redone) await markRepeats(brand, again, ctx);
        job.done(5, `${ctx.rows.length} contenus comparés · ${redone} redite(s) remplacée(s)`);
      } catch (e) { job.fail(5, e.message.slice(0, 140)); }
    }
    data.memoire = { n: ctx.rows.length, remplaces: redone, at: now() };
    const pid = db.prepare('INSERT INTO editorial_plans (blog_id, month, brief, data, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)').run(blogId, month, brief, JSON.stringify(data), now(), uid).lastInsertRowid;
    return { message: `${data.posts.length} posts proposés.`, redirect: `/editorial/${pid}` };
  });
  res.redirect(`/editorial?job=${id}`);
});

app.get('/editorial/:id', auth, planGuard, (req, res) => {
  res.send(editorialPage({ user: req.user, plan: req.plan, brand: getBrand(req.plan.blog_id), jobs: recentJobs({ kinds: ['editorial_item', 'editorial_send'] }).filter((j) => j.post_id === `plan-${req.plan.id}`), flash: res.locals.flash }));
});

// « Vérifier les textes » : fautes et remarques sur chaque idée (planning) ou chaque réseau (studio), avant l'envoi dans Metricool.
async function verifyInChunks(brand, texts, job) {
  const out = [];
  for (let k = 0; k < texts.length; k += 15) {
    job.start(0, `${Math.min(k + 15, texts.length)}/${texts.length} texte(s)`);
    out.push(...await checkTexts({ brand, profile: fullProfile(brand.blog_id), texts: texts.slice(k, k + 15) }));
  }
  job.done(0, `${out.filter((v) => !v.ok || v.fautes.length).length} texte(s) à reprendre`);
  return Object.fromEntries(out.map((v) => [v.ref, { ok: v.ok, fautes: v.fautes, remarques: v.remarques, at: now() }]));
}
app.post('/editorial/:id/verifier', auth, planGuard, (req, res) => {
  const plan = req.plan; const brand = getBrand(plan.blog_id);
  const texts = plan.data.posts.filter((p) => !['envoye', 'ecarte'].includes(p.statut) && String(p.texte || '').trim()).map((p) => ({ ref: String(p.id), texte: p.texte, reseau: p.reseau }));
  if (!texts.length) { flash(req, 'Aucun texte à vérifier.'); return res.redirect(`/editorial/${plan.id}`); }
  const jid = startJob({ kind: 'editorial_check', label: `Vérification des textes · ${brand.label}`, blogId: plan.blog_id, postId: `plan-${plan.id}`, userId: req.user.id, steps: ['Relecture par l’IA'] }, async (job) => {
    const res2 = await verifyInChunks(brand, texts, job);
    const fresh = getPlan(plan.id); for (const p of fresh.data.posts) if (res2[String(p.id)]) p.verif = res2[String(p.id)];
    savePlan(fresh); return { redirect: `/editorial/${plan.id}` };
  });
  res.redirect(`/editorial/${plan.id}?job=${jid}`);
});
app.get('/editorial/:id/tournage', auth, planGuard, (req, res) => {
  const plan = req.plan;
  res.send(shootPage({ user: req.user, plan, brand: getBrand(plan.blog_id), flash: res.locals.flash, jobs: recentJobs({ blogIds: [plan.blog_id], kinds: ['shoot'] }).filter((j) => j.post_id === `plan-${plan.id}`) }));
});
app.post('/editorial/:id/tournage', auth, planGuard, (req, res) => {
  const plan = req.plan; const brand = getBrand(plan.blog_id);
  const posts = plan.data.posts.filter((p) => p.statut !== 'ecarte' && String(p.brief_visuel || '').trim());
  if (!posts.length) { flash(req, 'Aucun brief visuel dans ce planning.'); return res.redirect(`/editorial/${plan.id}/tournage`); }
  const jid = startJob({ kind: 'shoot', label: `Brief de tournage · ${brand.label}`, blogId: plan.blog_id, postId: `plan-${plan.id}`, userId: req.user.id, steps: ['Regroupement des visuels en séances'] }, async (job) => {
    job.start(0);
    const t = await shootBrief({ brand, profile: fullProfile(plan.blog_id), posts });
    const fresh = getPlan(plan.id); fresh.data.tournage = { ...t, created_at: now() }; savePlan(fresh);
    job.done(0, `${t.seances.length} séance(s), ${t.seances.reduce((n, s) => n + s.plans.length, 0)} plans`);
    return { redirect: `/editorial/${plan.id}/tournage` };
  });
  res.redirect(`/editorial/${plan.id}/tournage?job=${jid}`);
});
app.post('/editorial/:id/items/:item', auth, planGuard, async (req, res) => {
  const plan = req.plan; const item = plan.data.posts.find((p) => p.id === Number(req.params.item));
  if (!item) return res.status(404).send('Idée introuvable');
  const b = req.body;
  if (item.statut !== 'envoye') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(b.date || '')) item.date = b.date;
    if (/^\d{2}:\d{2}$/.test(b.heure || '')) item.heure = b.heure;
    if (b.reseau) item.reseau = String(b.reseau).trim().toLowerCase().slice(0, 30);
    if (b.texte != null) item.texte = String(b.texte).slice(0, 5000);
    if (b.sans_media === '1') Object.assign(item, { media: [], media_asset: null, media_thumb: null });
    if (b.brief_visuel != null) item.brief_visuel = String(b.brief_visuel).slice(0, 2000);
  }
  if (b.action === 'appliquer' && item.statut !== 'envoye') { item.texte = applyFixes(item.texte, item.verif?.fautes); item.verif = { ...item.verif, ok: true, fautes: [] }; }
  if (['garde', 'ecarte'].includes(b.action) && item.statut !== 'envoye') item.statut = b.action;
  if (b.action === 'save' && item.statut === 'ecarte') item.statut = 'propose';
  savePlan(plan);
  if (b.action === 'regen' && item.statut !== 'envoye') {
    const instruction = String(b.instruction || '').slice(0, 600);
    const jid = startJob({ kind: 'editorial_item', label: `Idée « ${item.titre} » retravaillée`, blogId: plan.blog_id, postId: `plan-${plan.id}`, userId: req.user.id, steps: ['Réécriture par l’IA'] }, async (job) => {
      job.start(0);
      const fresh = getPlan(plan.id); const idx = fresh.data.posts.findIndex((p) => p.id === item.id);
      const brand = getBrand(plan.blog_id); const cur = fresh.data.posts[idx];
      const ctx = noveltyContext(plan.blog_id, plan.id); const own = cur.media_asset && clientAssets(plan.blog_id).find((a) => a.id === cur.media_asset);
      const next = await regenerateItem({ brand, profile: fullProfile(plan.blog_id), plan: fresh.data, item: cur, instruction, memory: ctx.memory, library: own ? [own, ...ctx.library] : ctx.library });
      await markRepeats(brand, [next], ctx).catch((e) => console.error('redites', e.message));
      const latest = getPlan(plan.id); latest.data.posts[latest.data.posts.findIndex((p) => p.id === item.id)] = next; savePlan(latest); job.done(0);
      return { redirect: `/editorial/${plan.id}#idee-${item.id}` };
    });
    return res.redirect(`/editorial/${plan.id}?job=${jid}#idee-${item.id}`);
  }
  flash(req, b.action === 'garde' ? 'Idée retenue.' : b.action === 'ecarte' ? 'Idée écartée.' : b.action === 'appliquer' ? 'Corrections appliquées au texte.' : 'Idée enregistrée.');
  res.redirect(`/editorial/${plan.id}#idee-${item.id}`);
});

// Envoi des idées cochées en BROUILLONS Metricool (sur clic de la CM uniquement).
app.post('/editorial/:id/envoyer', auth, planGuard, (req, res) => {
  const plan = req.plan; const brand = getBrand(plan.blog_id);
  const ids = [].concat(req.body.ids || []).map(Number);
  const items = plan.data.posts.filter((p) => ids.includes(p.id) && p.statut !== 'envoye' && p.statut !== 'ecarte');
  if (!items.length) { flash(req, 'Cochez au moins une idée.'); return res.redirect(`/editorial/${plan.id}`); }
  const uid = req.user.id;
  const jid = startJob({ kind: 'editorial_send', label: `Envoi de ${items.length} brouillon(s) dans Metricool · ${brand.label}`, blogId: plan.blog_id, postId: `plan-${plan.id}`, userId: uid, units: items.length,
    steps: items.map((p) => `${p.date} ${p.heure} · ${p.reseau} · ${p.titre}`) }, async (job) => {
    let ok = 0;
    for (const [i, it] of items.entries()) {
      job.start(i);
      const fresh = getPlan(plan.id); const cur = fresh.data.posts.find((p) => p.id === it.id);
      try {
        const out = await createDraftPost(plan.blog_id, { dateTime: `${cur.date}T${cur.heure}:00`, timezone: brand.timezone, network: cur.reseau,
          text: cur.texte, media: (cur.media || []).map((m) => (m.startsWith('/') ? APP_URL + m : m)) });
        Object.assign(cur, { statut: 'envoye', metricool_id: String(out?.id ?? out?.uuid ?? 'ok'), sent_at: now(), sent_by: uid, error: null });
        if (cur.media_asset) db.prepare('UPDATE media_assets SET used = 1 WHERE id = ?').run(cur.media_asset);
        ok++; job.done(i, out?.demo ? 'mode démo : rien envoyé' : 'brouillon créé');
      } catch (e) { cur.error = e.message.slice(0, 300); job.fail(i, e.message.slice(0, 140)); }
      savePlan(fresh);
    }
    syncPosts(plan.blog_id).catch(() => {});
    return { message: `${ok} brouillon(s) créé(s) dans Metricool.`, redirect: `/editorial/${plan.id}` };
  });
  res.redirect(`/editorial/${plan.id}?job=${jid}`);
});

app.get('/editorial/:id/export.md', auth, planGuard, (req, res) => {
  const { data: d, month } = req.plan; const brand = getBrand(req.plan.blog_id);
  const out = [`# Planning ${brand.label} · ${month}`, '', `## Stratégie`, d.strategie, '', '## Piliers', ...d.piliers.map((p) => `- **${p.nom}** (${p.part} %) : ${p.pourquoi}`), '',
    '## Temps forts', ...d.temps_forts.map((t) => `- ${t.date} : ${t.evenement} → ${t.idee}`), '', '## Posts',
    ...d.posts.flatMap((p) => [`### ${p.date} ${p.heure} · ${p.reseau} · ${p.titre}`, `*${p.format} · ${p.objectif} · ${p.pilier} · ${p.statut}*`, '', p.texte, '', `> Visuel : ${p.brief_visuel}`, ''])].join('\n');
  res.type('text/markdown').attachment(`planning-${month}.md`).send(out);
});

// ---------- Onglets client : stratégie, feed, espace client ----------
const latestStrategy = (blogId) => { const r = db.prepare('SELECT * FROM strategies WHERE blog_id = ? ORDER BY id DESC LIMIT 1').get(blogId); return r ? { ...r, data: JSON.parse(r.data) } : null; };

/**
 * Mémoire complète d'un client pour toutes les IA : fiche + goûts appris (historique 12 mois), journal d'apprentissage,
 * derniers retours du client, stratégie du compte et benchmark concurrents. Ajoutée à la fiche sous « memoire_client ».
 */
function clientMemo(blogId) {
  const parts = [];
  const ins = latestInsight(blogId)?.data;
  if (ins) {
    if (ins.synthese) parts.push(`Synthèse de l'historique : ${ins.synthese}`);
    if (ins.aime?.length) parts.push(`Le client aime : ${ins.aime.slice(0, 8).map((x) => x.point || x).join(' ; ')}`);
    if (ins.aime_pas?.length) parts.push(`Le client n'aime pas : ${ins.aime_pas.slice(0, 8).map((x) => x.point || x).join(' ; ')}`);
  }
  const learned = activeLearnings(blogId).slice(0, 20);
  if (learned.length) parts.push(`Journal d'apprentissage :\n${learned.map((l) => `- [${l.kind}] ${l.text}`).join('\n')}`);
  const agency = activeLearnings(AGENCY).slice(0, 10);
  if (agency.length) parts.push(`Règles de l'agence :\n${agency.map((l) => `- ${l.text}`).join('\n')}`);
  const fb = db.prepare("SELECT verdict, comment, created_at FROM feedback WHERE blog_id = ? AND is_client = 1 AND (comment <> '' OR verdict = 'refuse') ORDER BY created_at DESC LIMIT 10").all(blogId);
  if (fb.length) parts.push(`Derniers retours du client :\n${fb.map((f) => `- ${String(f.created_at).slice(0, 10)} ${f.verdict}${f.comment ? ` : « ${String(f.comment).slice(0, 200)} »` : ''}`).join('\n')}`);
  const st = latestStrategy(blogId)?.data;
  if (st) parts.push(`Stratégie du compte : ${st.positionnement || ''}${st.piliers?.length ? ` · piliers : ${st.piliers.map((p) => `${p.nom} ${p.part ?? ''}%`).join(', ')}` : ''}${st.a_eviter?.length ? ` · à éviter : ${st.a_eviter.slice(0, 5).join(' ; ')}` : ''}`);
  const bench = db.prepare("SELECT data FROM benchmarks WHERE blog_id = ? AND data IS NOT NULL").get(blogId);
  if (bench) { const b = JSON.parse(bench.data); parts.push(`Benchmark concurrents : ${b.synthese}${b.opportunites?.length ? ` · opportunités : ${b.opportunites.slice(0, 4).map((o) => o.action).join(' ; ')}` : ''}${b.a_eviter?.length ? ` · à éviter : ${b.a_eviter.slice(0, 3).join(' ; ')}` : ''}`); }
  return parts.join('\n').slice(0, 6000);
}
const fullProfile = (blogId) => { const memo = clientMemo(blogId); return memo ? { ...getProfile(blogId), memoire_client: memo } : getProfile(blogId); };
const latestFeedReview = (blogId) => { const r = db.prepare('SELECT * FROM feed_reviews WHERE blog_id = ? ORDER BY id DESC LIMIT 1').get(blogId); return r ? { ...r, data: JSON.parse(r.data) } : null; };

function feedTiles(brand) {
  const upcoming = db.prepare(`SELECT id, publication_date, text, media FROM posts WHERE blog_id = ? AND networks LIKE '%instagram%' AND publication_date >= ?
    AND client_status <> 'publie' ORDER BY publication_date DESC LIMIT 12`).all(brand.blog_id, new Date().toISOString().slice(0, 16));
  const cache = db.prepare('SELECT * FROM feed_cache WHERE blog_id = ?').get(brand.blog_id);
  let published = cache ? JSON.parse(cache.data) : [];
  if (!published.length) published = db.prepare(`SELECT publication_date date, text, media, public_url url FROM posts WHERE blog_id = ? AND networks LIKE '%instagram%' AND client_status = 'publie' ORDER BY publication_date DESC LIMIT 18`)
    .all(brand.blog_id).map((p) => ({ date: p.date, text: p.text, image: JSON.parse(p.media || '[]')[0], url: p.url }));
  const tiles = [
    ...upcoming.map((p) => ({ upcoming: true, image: JSON.parse(p.media || '[]')[0], label: String(p.text || '').slice(0, 80), date: String(p.publication_date).slice(8, 10) + '/' + String(p.publication_date).slice(5, 7), href: `/posts/${encodeURIComponent(p.id)}` })),
    ...published.slice(0, 18).map((p) => ({ upcoming: false, image: p.image, label: String(p.text || '').slice(0, 80), href: p.url || '' })),
  ].slice(0, 24);
  return { tiles, fetchedAt: cache?.fetched_at };
}
async function refreshFeed(brand) {
  const { posts } = await fetchPublished({ ...brand, networks: JSON.stringify(['instagram']) }, 3);
  const list = posts.filter((p) => p.network === 'instagram').sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 18)
    .map((p) => ({ date: p.date, text: p.text, image: p.image, url: p.url }));
  db.prepare('INSERT INTO feed_cache (blog_id, data, fetched_at) VALUES (?, ?, ?) ON CONFLICT(blog_id) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at').run(brand.blog_id, JSON.stringify(list), now());
  return list.length;
}

app.get('/clients/:blogId', auth, clientGuard, async (req, res, next) => {
  const tab = req.query.tab; const brand = getBrand(req.params.blogId);
  const running = (k) => !!runningJob(k, brand.blog_id);
  if (tab === 'strategie') return renderClient(req, res, { extraBody: strategyBody({ brand, strategy: latestStrategy(brand.blog_id), running: running('strategy') }) });
  if (tab === 'concurrents') return renderClient(req, res, { extraBody: benchBody({ brand, bench: getBench(brand.blog_id), running: running('bench') }) });
  if (tab === 'feed') {
    const hasInstagram = brandNets(brand).includes('instagram');
    if (hasInstagram && !db.prepare('SELECT 1 FROM feed_cache WHERE blog_id = ?').get(brand.blog_id)) { try { await refreshFeed(brand); } catch (e) { console.error('feed', e.message); } }
    const { tiles, fetchedAt } = feedTiles(brand);
    return renderClient(req, res, { extraBody: feedBody({ brand, tiles, fetchedAt, review: latestFeedReview(brand.blog_id), running: running('feed_review'), hasInstagram }) });
  }
  if (tab === 'deja') {
    const rows = withPerf(listContents(brand.blog_id));
    return renderClient(req, res, { extraBody: dejaBody({ brand, rows, topics: topics(rows), read: lastRead(brand.blog_id), running: running('deja') }), jobs: recentJobs({ blogIds: [brand.blog_id], kinds: ['deja', 'deja_captures'] }).filter((j) => j.blog_id === brand.blog_id) });
  }
  if (tab === 'medias') return renderClient(req, res, { extraBody: mediaBody({ brand, assets: clientAssets(brand.blog_id), falReady: !!FAL_KEY }), jobs: recentJobs({ blogIds: [brand.blog_id], kinds: ['media', 'studio'] }).filter((j) => j.blog_id === brand.blog_id) });
  if (tab === 'commentaires') {
    const list = listComments([brand.blog_id]);
    return renderClient(req, res, { extraBody: `<div class="panel-head"><p class="muted small">${list.length} commentaire(s) à traiter · l’IA classe et propose une réponse.</p><form method="post" action="/commentaires/sync" data-busy="Récupération…"><input type="hidden" name="brand" value="${brand.blog_id.replace(/"/g, '')}"><button class="btn primary sm">Récupérer les commentaires</button></form></div><section class="panel">${commentsList(list)}</section>` });
  }
  if (tab === 'espace' && req.user.role !== 'cm') {
    const links = db.prepare('SELECT * FROM client_links WHERE blog_id = ? AND revoked = 0 AND expires_at > ? ORDER BY id DESC').all(brand.blog_id, now());
    const newLink = req.session.newLink?.blog_id === brand.blog_id ? req.session.newLink.url : null; delete req.session.newLink;
    return renderClient(req, res, { extraBody: espaceBody({ brand, links, newLink }) });
  }
  next();
});

app.post('/clients/:blogId/strategy', auth, clientGuard, (req, res) => {
  const blogId = req.params.blogId; const brand = getBrand(blogId); const uid = req.user.id;
  const id = runningJob('strategy', blogId)?.id || startJob({ kind: 'strategy', label: `Stratégie du compte · ${brand.label}`, blogId, userId: uid,
    steps: ['Audit web : avis, référencement local, visibilité dans les IA', 'Rédaction de la stratégie'] }, async (job) => {
    const stats = db.prepare(`SELECT COUNT(*) posts, SUM(client_status = 'refuse') refus, SUM(client_status = 'valide') valides FROM posts WHERE blog_id = ?`).get(blogId);
    const keys = { web: 0, redaction: 1 };
    const data = await generateStrategy({ brand, profile: getProfile(blogId), insight: latestInsight(blogId)?.data || null, learnings: activeLearnings(blogId).slice(0, 30), stats, step: (k, st, d) => job.set(keys[k], st, d) });
    db.prepare('INSERT INTO strategies (blog_id, data, created_at, created_by) VALUES (?, ?, ?, ?)').run(blogId, JSON.stringify(data), now(), uid);
    return { redirect: `/clients/${encodeURIComponent(blogId)}?tab=strategie` };
  });
  res.redirect(`${back(req, 'strategie')}&job=${id}`);
});

// ---------- Déjà publié : mémoire des sujets et des visuels ----------
app.post('/clients/:blogId/deja', auth, clientGuard, (req, res) => {
  const blogId = req.params.blogId; const brand = getBrand(blogId);
  const id = runningJob('deja', blogId)?.id || startJob({ kind: 'deja', label: `Déjà publié · ${brand.label}`, blogId, userId: req.user.id, steps: ['Relevé des posts publiés et prévus', 'Lecture des sujets et des visuels'] }, async (job) => {
    const keys = { sources: 0, lecture: 1 };
    await refreshMemory(brand, { force: true, step: (k, st, d) => job.set(keys[k], st, d) });
    return { redirect: `/clients/${encodeURIComponent(blogId)}?tab=deja` };
  });
  res.redirect(`${back(req, 'deja')}&job=${id}`);
});
app.post('/clients/:blogId/deja/captures', auth, clientGuard, (req, res, next) => upload.array('files', 10)(req, res, next), (req, res) => {
  const blogId = req.params.blogId; const brand = getBrand(blogId); const files = (req.files || []).map((f) => f.path);
  const network = ['instagram', 'facebook', 'tiktok', 'linkedin'].includes(req.body.network) ? req.body.network : 'instagram';
  if (!files.length) { flash(req, 'Choisissez au moins une capture.'); return res.redirect(back(req, 'deja')); }
  const id = startJob({ kind: 'deja_captures', label: `Captures ${network} · ${brand.label}`, blogId, userId: req.user.id, steps: [`Lecture de ${files.length} capture(s)`] }, async (job) => {
    job.start(0);
    try { const n = await addCaptures(brand, network, files); job.done(0, `${n} contenu(s) ajouté(s)`); return { message: `${n} contenu(s) ajouté(s).`, redirect: `/clients/${encodeURIComponent(blogId)}?tab=deja` }; }
    finally { for (const f of files) fs.rm(f, { force: true }, () => {}); }
  });
  res.redirect(`${back(req, 'deja')}&job=${id}`);
});

// ---------- Benchmark concurrents ----------
db.exec('CREATE TABLE IF NOT EXISTS benchmarks (blog_id TEXT PRIMARY KEY, competitors TEXT NOT NULL, data TEXT, created_at TEXT, updated_at TEXT NOT NULL, created_by INTEGER)');
const getBench = (blogId) => { const r = db.prepare('SELECT * FROM benchmarks WHERE blog_id = ?').get(blogId); return r ? { ...r, competitors: JSON.parse(r.competitors), data: r.data ? JSON.parse(r.data) : null } : null; };
app.post('/clients/:blogId/concurrents', auth, clientGuard, (req, res) => {
  const blogId = req.params.blogId; const brand = getBrand(blogId); const uid = req.user.id;
  const noms = [].concat(req.body.nom || []).map((x) => String(x).trim().slice(0, 120)); const liens = [].concat(req.body.lien || []).map((x) => String(x).trim().slice(0, 300));
  const competitors = noms.map((nom, i) => ({ nom, lien: /^https?:\/\//.test(liens[i] || '') ? liens[i] : '' })).filter((c) => c.nom).slice(0, 3);
  if (!competitors.length) { flash(req, 'Indiquez au moins un concurrent.'); return res.redirect(back(req, 'concurrents')); }
  db.prepare('INSERT INTO benchmarks (blog_id, competitors, updated_at, created_by) VALUES (?, ?, ?, ?) ON CONFLICT(blog_id) DO UPDATE SET competitors = excluded.competitors, updated_at = excluded.updated_at').run(blogId, JSON.stringify(competitors), now(), uid);
  if (req.query.go !== '1') { flash(req, 'Concurrents enregistrés.'); return res.redirect(back(req, 'concurrents')); }
  const id = runningJob('bench', blogId)?.id || startJob({ kind: 'bench', label: `Benchmark concurrents · ${brand.label}`, blogId, userId: uid,
    steps: ['Recherche web : comptes et contenus des concurrents', 'Rédaction du benchmark'] }, async (job) => {
    const keys = { web: 0, redaction: 1 };
    const data = await benchmarkCompetitors({ brand, profile: fullProfile(blogId), competitors, insight: latestInsight(blogId)?.data || null, step: (k, st, d) => job.set(keys[k], st, d) });
    db.prepare('UPDATE benchmarks SET data = ?, created_at = ? WHERE blog_id = ?').run(JSON.stringify(data), now(), blogId);
    return { redirect: `/clients/${encodeURIComponent(blogId)}?tab=concurrents` };
  });
  res.redirect(`${back(req, 'concurrents')}&job=${id}`);
});

app.post('/clients/:blogId/feed/refresh', auth, clientGuard, async (req, res) => {
  try { const n = await refreshFeed(getBrand(req.params.blogId)); flash(req, `${n} post(s) Instagram publiés relus.`); } catch (e) { flash(req, `Lecture impossible : ${e.message.slice(0, 120)}`); }
  res.redirect(back(req, 'feed'));
});
app.post('/clients/:blogId/feed/review', auth, clientGuard, (req, res) => {
  const blogId = req.params.blogId; const brand = getBrand(blogId); const uid = req.user.id;
  const id = runningJob('feed_review', blogId)?.id || startJob({ kind: 'feed_review', label: `Revue du feed Instagram · ${brand.label}`, blogId, userId: uid, steps: ['Chargement des visuels', 'Analyse de la cohérence par l’IA'] }, async (job) => {
    job.start(0); const { tiles } = feedTiles(brand); job.done(0, `${tiles.length} case(s)`);
    job.start(1); const data = await reviewFeed({ brand, profile: fullProfile(blogId), tiles }); job.done(1, `note ${data.note}/100`);
    db.prepare('INSERT INTO feed_reviews (blog_id, data, created_at, created_by) VALUES (?, ?, ?, ?)').run(blogId, JSON.stringify(data), now(), uid);
    return { redirect: `/clients/${encodeURIComponent(blogId)}?tab=feed` };
  });
  res.redirect(`${back(req, 'feed')}&job=${id}`);
});

const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');
app.post('/clients/:blogId/espace', auth, clientGuard, role('admin', 'responsable'), (req, res) => {
  const token = crypto.randomBytes(24).toString('base64url');
  db.prepare('INSERT INTO client_links (blog_id, label, token_hash, created_at, created_by, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(req.params.blogId, String(req.body.label || 'Client').slice(0, 80), hashToken(token), now(), req.user.id, new Date(Date.now() + 365 * 864e5).toISOString());
  req.session.newLink = { blog_id: req.params.blogId, url: `${APP_URL}/espace/${token}` };
  res.redirect(back(req, 'espace'));
});
app.post('/clients/:blogId/espace/:id/revoke', auth, clientGuard, role('admin', 'responsable'), (req, res) => {
  db.prepare('UPDATE client_links SET revoked = 1 WHERE id = ? AND blog_id = ?').run(req.params.id, req.params.blogId);
  flash(req, 'Lien révoqué.'); res.redirect(back(req, 'espace'));
});

// ---------- Rapports clients (mois « YYYY-MM » ou trimestre « YYYY-Tn ») ----------
const periodMonths = (per) => { const q = /^(\d{4})-T([1-4])$/.exec(per); if (q) return [0, 1, 2].map((i) => `${q[1]}-${String((Number(q[2]) - 1) * 3 + 1 + i).padStart(2, '0')}`); return [per]; };
const prevPeriod = (per) => { const q = /^(\d{4})-T([1-4])$/.exec(per); if (q) return Number(q[2]) === 1 ? `${Number(q[1]) - 1}-T4` : `${q[1]}-T${Number(q[2]) - 1}`;
  const [y, m] = per.split('-').map(Number); return ym(new Date(y, m - 2, 1)); };
const lastPeriods = () => { const out = []; for (let i = 0; i < 6; i++) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1 - i); out.push(ym(d)); }
  const d = new Date(); let q = Math.floor(d.getMonth() / 3); let y = d.getFullYear(); for (let i = 0; i < 4; i++) { q--; if (q < 0) { q = 3; y--; } out.push(`${y}-T${q + 1}`); } return out; };
const getReport = (id) => { const r = db.prepare('SELECT * FROM reports WHERE id = ?').get(id); return r ? { ...r, data: JSON.parse(r.data), stats: JSON.parse(r.stats) } : null; };
const reportGuard = (req, res, next) => { const r = getReport(req.params.id); if (!r || !canSee(req.user, r.blog_id)) return res.status(404).send('Rapport introuvable'); req.report = r; next(); };

async function buildReport(blogId, period, uid, rep = () => {}) {
  const brand = getBrand(blogId);
  const curM = periodMonths(period), prevM = periodMonths(prevPeriod(period));
  const [y, m] = prevM[0].split('-').map(Number);
  const months = (Date.now() - new Date(y, m - 1, 1).getTime()) / (30.5 * 864e5) + 0.2;
  rep('stats', 'doing');
  const { posts, errors } = await fetchPublished(brand, months);
  const cur = periodStats(posts, curM), prev = periodStats(posts, prevM);
  const top = [...cur.list].sort((a, b) => (b.taux ?? 0) - (a.taux ?? 0) || b.interactions - a.interactions).slice(0, 5);
  rep('stats', 'done', `${cur.total.posts} post(s) sur la période, ${prev.total.posts} sur la précédente${errors.length ? ` · ${errors.length} source(s) indisponible(s)` : ''}`);
  const feedback = db.prepare(`SELECT verdict, comment FROM feedback WHERE blog_id = ? AND is_client = 1 AND substr(created_at,1,7) IN (${curM.map(() => '?').join(',')})`).all(blogId, ...curM);
  const data = await generateReport({ brand, profile: fullProfile(blogId), insight: latestInsight(blogId)?.data || null, strategy: latestStrategy(blogId)?.data || null,
    periodLabel: periodLabel(period), cur, prev, top, feedback, step: rep });
  const strip = (s) => ({ months: s.months, total: s.total, per: s.per, days: s.days });
  const planning = cur.list.map((p) => ({ network: p.network, type: p.type, date: p.date, text: String(p.text).slice(0, 80), image: p.image }));
  const author = db.prepare('SELECT name, email FROM users WHERE id = ?').get(uid);
  const stats = { cur: strip(cur), prev: strip(prev), planning, author, top: top.map((p) => ({ network: p.network, type: p.type, date: p.date, text: p.text, image: p.image, url: p.url, interactions: p.interactions, portee: p.portee, vues: p.vues, taux: p.taux })), errors };
  const old = db.prepare("SELECT id FROM reports WHERE blog_id = ? AND month = ? AND status = 'brouillon'").get(blogId, period);
  if (old) { db.prepare('UPDATE reports SET data = ?, stats = ?, created_at = ?, created_by = ? WHERE id = ?').run(JSON.stringify(data), JSON.stringify(stats), now(), uid, old.id); return old.id; }
  return db.prepare('INSERT INTO reports (blog_id, month, data, stats, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)').run(blogId, period, JSON.stringify(data), JSON.stringify(stats), now(), uid).lastInsertRowid;
}

app.get('/rapports', auth, (req, res) => {
  const brands = visibleBrands(req.user); const ids = brands.map((b) => b.blog_id);
  const reports = ids.length ? db.prepare(`SELECT r.*, b.label AS brand_label FROM reports r JOIN brands b ON b.blog_id = r.blog_id WHERE r.blog_id IN (${ids.map(() => '?').join(',')}) ORDER BY r.month DESC, b.label LIMIT 300`)
    .all(...ids).map((r) => ({ ...r, stats: JSON.parse(r.stats) })) : [];
  res.send(reportsPage({ user: req.user, brands, reports, months: lastPeriods(), jobs: recentJobs({ blogIds: ids, kinds: ['report', 'report_all'] }), flash: res.locals.flash }));
});
app.post('/rapports', auth, (req, res) => {
  const month = lastPeriods().includes(req.body.month) ? req.body.month : lastPeriods()[0];
  const all = req.body.blog_id === '*';
  const brands = all ? visibleBrands(req.user) : visibleBrands(req.user).filter((b) => b.blog_id === req.body.blog_id);
  if (!brands.length) return res.status(404).send('Client introuvable');
  const uid = req.user.id;
  const id = startJob({ kind: all ? 'report_all' : 'report', label: `Rapport ${month} · ${all ? `${brands.length} clients` : brands[0].label}`, blogId: all ? null : brands[0].blog_id, userId: uid, units: brands.length,
    steps: all ? brands.map((b) => b.label) : ['Statistiques Metricool du mois et du mois précédent', 'Rédaction du rapport par l’IA'] }, async (job) => {
    if (!all) { const keys = { stats: 0, redaction: 1 }; const rid = await buildReport(brands[0].blog_id, month, uid, (k, st, d) => job.set(keys[k], st, d)); return { redirect: `/rapports/${rid}` }; }
    let ok = 0;
    for (const [i, b] of brands.entries()) {
      job.start(i);
      try { await buildReport(b.blog_id, month, uid, (k, st, d) => { if (st === 'doing') job.start(i, k === 'stats' ? 'statistiques…' : 'rédaction…'); }); ok++; job.done(i); }
      catch (e) { job.fail(i, e.message.slice(0, 140)); }
    }
    return { message: `${ok} rapport(s) prêt(s) à relire.`, redirect: '/rapports' };
  });
  res.redirect(`/rapports?job=${id}`);
});
app.get('/rapports/:id', auth, reportGuard, (req, res) => {
  const r = req.report;
  res.send(reportPage({ user: req.user, report: r, brand: getBrand(r.blog_id), shareUrl: r.share_token ? `${APP_URL}/r/${r.share_token}` : '', flash: res.locals.flash }));
});
app.post('/rapports/:id/publier', auth, reportGuard, (req, res) => {
  const token = req.report.share_token || crypto.randomBytes(18).toString('base64url');
  db.prepare("UPDATE reports SET status = 'publie', share_token = ?, published_at = ? WHERE id = ?").run(token, now(), req.report.id);
  flash(req, 'Rapport publié : visible par le client (lien et espace client).'); res.redirect(`/rapports/${req.report.id}`);
});
app.post('/rapports/:id/depublier', auth, reportGuard, (req, res) => {
  db.prepare("UPDATE reports SET status = 'brouillon' WHERE id = ?").run(req.report.id);
  flash(req, 'Rapport dépublié.'); res.redirect(`/rapports/${req.report.id}`);
});
app.post('/rapports/:id/regenerer', auth, reportGuard, (req, res) => {
  const r = req.report; const uid = req.user.id;
  if (r.status === 'publie') db.prepare("UPDATE reports SET status = 'brouillon' WHERE id = ?").run(r.id);
  const id = startJob({ kind: 'report', label: `Rapport ${r.month} · ${getBrand(r.blog_id).label}`, blogId: r.blog_id, userId: uid, steps: ['Statistiques Metricool du mois et du mois précédent', 'Rédaction du rapport par l’IA'] }, async (job) => {
    const keys = { stats: 0, redaction: 1 };
    const rid = await buildReport(r.blog_id, r.month, uid, (k, st, d) => job.set(keys[k], st, d)); return { redirect: `/rapports/${rid}` };
  });
  res.redirect(`/rapports/${r.id}?job=${id}`);
});

// Rapport public (lien partagé, uniquement s'il est publié).
app.get('/r/:token', (req, res) => {
  const row = db.prepare("SELECT id FROM reports WHERE share_token = ? AND status = 'publie'").get(String(req.params.token));
  if (!row) return res.status(404).send(portalGone());
  const r = getReport(row.id); res.send(publicReportPage({ report: r, brand: getBrand(r.blog_id) }));
});

// ---------- Espace client (lien personnel) ----------
const portalLink = (token) => db.prepare('SELECT * FROM client_links WHERE token_hash = ? AND revoked = 0 AND expires_at > ?').get(hashToken(String(token)), now());
app.get('/espace/:token', (req, res) => {
  const link = portalLink(req.params.token); if (!link) return res.status(404).send(portalGone());
  db.prepare('UPDATE client_links SET last_seen = ? WHERE id = ?').run(now(), link.id);
  const brand = getBrand(link.blog_id);
  const posts = db.prepare(`SELECT * FROM posts WHERE blog_id = ? AND publication_date >= ? AND publication_date < ? AND client_status NOT IN ('publie','brouillon') ORDER BY publication_date LIMIT 60`)
    .all(brand.blog_id, new Date().toISOString().slice(0, 16), new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10))
    .map((p) => ({ ...p, my: db.prepare("SELECT verdict, comment FROM feedback WHERE post_id = ? AND source = 'portail' ORDER BY id DESC LIMIT 1").get(p.id) }));
  const reports = db.prepare("SELECT * FROM reports WHERE blog_id = ? AND status = 'publie' ORDER BY month DESC").all(brand.blog_id).map((r) => ({ ...r, data: JSON.parse(r.data), stats: JSON.parse(r.stats) }));
  const stats = reports.map((r) => ({ month: r.month, posts: r.stats.cur.total.posts, interactions: r.stats.cur.total.interactions, taux: r.stats.cur.total.taux }));
  const msg = req.session.portalFlash; delete req.session.portalFlash;
  const tab = ['posts', 'mois', 'rapports', 'stats'].includes(req.query.tab) ? req.query.tab : 'posts';
  const months = nextMonths(3); const month = months.includes(req.query.m) ? req.query.m : months[0];
  const monthPosts = tab === 'mois' ? portalMonthPosts(brand.blog_id, month) : [];
  res.send(portalPage({ brand, posts, reports, stats, token: req.params.token, flash: msg, tab, month, months, monthPosts }));
});
app.get('/espace/:token/rapports/:id', (req, res) => {
  const link = portalLink(req.params.token); if (!link) return res.status(404).send(portalGone());
  const r = getReport(req.params.id); if (!r || r.blog_id !== link.blog_id || r.status !== 'publie') return res.status(404).send(portalGone());
  res.send(portalReportPage({ report: r, brand: getBrand(r.blog_id), token: req.params.token }));
});
// Validation du mois en un clic : tous les posts du mois sans retour du client passent en « validé ».
function portalMonthPosts(blogId, month) {
  return db.prepare(`SELECT * FROM posts WHERE blog_id = ? AND substr(publication_date,1,7) = ? AND publication_date >= ? AND client_status NOT IN ('publie','brouillon') ORDER BY publication_date`)
    .all(blogId, month, new Date().toISOString().slice(0, 16))
    .map((p) => ({ ...p, my: db.prepare("SELECT verdict, comment FROM feedback WHERE post_id = ? AND source = 'portail' ORDER BY id DESC LIMIT 1").get(p.id) }));
}
app.post('/espace/:token/mois', (req, res) => {
  const link = portalLink(req.params.token); if (!link) return res.status(404).send(portalGone());
  const month = nextMonths(3).includes(req.body.month) ? req.body.month : null; if (!month) return res.redirect(`/espace/${req.params.token}?tab=mois`);
  const comment = String(req.body.comment || '').trim().slice(0, 2000);
  const todo = portalMonthPosts(link.blog_id, month).filter((p) => !p.my);
  const ins = db.prepare(`INSERT INTO feedback (ext_id, blog_id, post_id, source, is_client, verdict, author, comment, post_text, post_media, created_at) VALUES (?, ?, ?, 'portail', 1, 'valide', ?, ?, ?, ?, ?)`);
  const log = db.prepare("INSERT INTO status_log (post_id, user_id, status, comment, created_at) VALUES (?, NULL, 'client_valide', ?, ?)");
  db.transaction(() => { for (const p of todo) { ins.run(`portail-${link.id}-${p.id}-${Date.now()}`, link.blog_id, p.id, link.label, comment, p.text, p.media, now()); log.run(p.id, `Espace client (${link.label}) : mois validé en un clic${comment ? ` · ${comment}` : ''}`, now()); } })();
  req.session.portalFlash = todo.length ? `Merci, ${todo.length} post(s) validé(s) pour ${periodLabel(month)}.` : 'Tous les posts de ce mois ont déjà un retour.';
  res.redirect(`/espace/${req.params.token}?tab=mois&m=${month}`);
});
app.post('/espace/:token/posts/:postId', (req, res) => {
  const link = portalLink(req.params.token); if (!link) return res.status(404).send(portalGone());
  const post = db.prepare('SELECT * FROM posts WHERE id = ? AND blog_id = ?').get(req.params.postId, link.blog_id);
  const verdict = req.body.verdict === 'valide' ? 'valide' : 'modifs';
  const comment = String(req.body.comment || '').trim().slice(0, 2000);
  if (!post) return res.status(404).send(portalGone());
  if (verdict === 'modifs' && !comment) { req.session.portalFlash = 'Précisez la modification souhaitée dans le commentaire.'; return res.redirect(`/espace/${req.params.token}#`); }
  db.prepare(`INSERT INTO feedback (ext_id, blog_id, post_id, source, is_client, verdict, author, comment, post_text, post_media, created_at) VALUES (?, ?, ?, 'portail', 1, ?, ?, ?, ?, ?, ?)`)
    .run(`portail-${link.id}-${post.id}-${Date.now()}`, link.blog_id, post.id, verdict, link.label, comment, post.text, post.media, now());
  db.prepare('INSERT INTO status_log (post_id, user_id, status, comment, created_at) VALUES (?, NULL, ?, ?, ?)').run(post.id, verdict === 'valide' ? 'client_valide' : 'client_modifs', `Espace client (${link.label}) : ${comment}`, now());
  req.session.portalFlash = verdict === 'valide' ? 'Merci, votre validation est enregistrée.' : 'Merci, votre demande a été transmise à votre community manager.';
  res.redirect(`/espace/${req.params.token}`);
});


// =====================================================================================
// v4 (suite) : médiathèque, studio de création, temps forts, commentaires
// =====================================================================================
db.exec(`
CREATE TABLE IF NOT EXISTS media_assets (id INTEGER PRIMARY KEY, blog_id TEXT NOT NULL, kind TEXT NOT NULL, name TEXT, url TEXT NOT NULL, thumb TEXT, mime TEXT, size INTEGER,
  source TEXT NOT NULL DEFAULT 'upload', description TEXT, tags TEXT NOT NULL DEFAULT '[]', qualite INTEGER, remarques TEXT, reseaux TEXT NOT NULL DEFAULT '[]', idees TEXT NOT NULL DEFAULT '[]',
  used INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, created_by INTEGER);
CREATE INDEX IF NOT EXISTS media_blog ON media_assets(blog_id, id);
CREATE TABLE IF NOT EXISTS studio_sessions (id INTEGER PRIMARY KEY, blog_id TEXT NOT NULL, theme TEXT, data TEXT NOT NULL, created_at TEXT NOT NULL, created_by INTEGER);
CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY, blog_id TEXT NOT NULL, network TEXT, ext_id TEXT UNIQUE, author TEXT, text TEXT, created TEXT, post_text TEXT, post_url TEXT,
  categorie TEXT, priorite TEXT, reponse TEXT, status TEXT NOT NULL DEFAULT 'nouveau', fetched_at TEXT NOT NULL, updated_at TEXT, updated_by INTEGER);
CREATE INDEX IF NOT EXISTS comments_blog ON comments(blog_id, status);
`);
if (!db.prepare("SELECT 1 FROM pragma_table_info('media_assets') WHERE name = 'hash'").get()) db.exec('ALTER TABLE media_assets ADD COLUMN hash TEXT'); // empreinte visuelle, voir deja.js
const TMP_UP = path.join(MEDIA_DIR, 'tmp'); fs.mkdirSync(TMP_UP, { recursive: true });
const upload = multer({ dest: TMP_UP, limits: { fileSize: 500 * 1024 * 1024, files: 50 } });
const assetRow = (a) => (a ? { ...a, tags: JSON.parse(a.tags || '[]'), reseaux: JSON.parse(a.reseaux || '[]'), idees: JSON.parse(a.idees || '[]') } : null);
const clientAssets = (blogId) => db.prepare('SELECT * FROM media_assets WHERE blog_id = ? ORDER BY id DESC LIMIT 400').all(blogId).map(assetRow);
const insertAsset = (blogId, a, uid) => db.prepare(`INSERT INTO media_assets (blog_id, kind, name, url, thumb, mime, size, source, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  .run(blogId, a.kind, a.name, a.url, a.thumb || null, a.mime, a.size || 0, a.source || 'upload', now(), uid).lastInsertRowid;
async function describeAndSave(id) {
  const a = assetRow(db.prepare('SELECT * FROM media_assets WHERE id = ?').get(id)); if (!a) return;
  const brand = getBrand(a.blog_id);
  const d = await describeAsset({ brand, profile: getProfile(a.blog_id), file: fileFromUrl(a.thumb || a.url), kind: a.kind, name: a.name });
  db.prepare('UPDATE media_assets SET description = ?, tags = ?, qualite = ?, remarques = ?, reseaux = ?, idees = ? WHERE id = ?')
    .run(d.description, JSON.stringify(d.tags), d.qualite, d.remarques, JSON.stringify(d.reseaux), JSON.stringify(d.idees), id);
}
async function registerFile(blogId, stored, name, uid, source = 'upload') {
  const kind = kindOf(stored.mime);
  let thumb = null;
  if (kind === 'video') { const t = await videoThumb(stored.file); if (t) thumb = `/media/${path.relative(MEDIA_DIR, t).split(path.sep).join('/')}`; }
  return insertAsset(blogId, { kind, name, url: stored.url, thumb, mime: stored.mime, size: stored.size, source }, uid);
}

// ---------- Médiathèque ----------
app.post('/clients/:blogId/medias', auth, clientGuard, upload.array('files', 50), (req, res) => {
  const blogId = req.params.blogId; const files = (req.files || []).filter((f) => isAllowed(f.mimetype));
  for (const f of req.files || []) if (!isAllowed(f.mimetype)) fs.rmSync(f.path, { force: true });
  if (!files.length) { flash(req, 'Aucun fichier image ou vidéo reçu.'); return res.redirect(back(req, 'medias')); }
  const uid = req.user.id; const brand = getBrand(blogId);
  const id = startJob({ kind: 'media', label: `Médiathèque : ${files.length} fichier(s) · ${brand.label}`, blogId, userId: uid, units: files.length, steps: files.map((f) => f.originalname.slice(0, 60)) }, async (job) => {
    for (const [i, f] of files.entries()) {
      job.start(i, 'rangement…');
      try {
        const stored = { ...storeFile(blogId, { tmpPath: f.path, mime: f.mimetype }), mime: f.mimetype };
        const aid = await registerFile(blogId, stored, f.originalname, uid);
        job.start(i, 'description par l’IA…'); await describeAndSave(aid); job.done(i, 'ajouté et décrit');
      } catch (e) { job.fail(i, e.message.slice(0, 140)); }
    }
    return { redirect: `/clients/${encodeURIComponent(blogId)}?tab=medias` };
  });
  res.redirect(`${back(req, 'medias')}&job=${id}`);
});
app.post('/clients/:blogId/medias/import', auth, clientGuard, (req, res) => {
  const blogId = req.params.blogId; const url = String(req.body.url || '').trim(); const uid = req.user.id;
  if (!/^https:\/\//.test(url)) { flash(req, 'Collez un lien https.'); return res.redirect(back(req, 'medias')); }
  const id = startJob({ kind: 'media', label: `Import d’un média · ${getBrand(blogId).label}`, blogId, userId: uid, steps: ['Téléchargement', 'Description par l’IA'] }, async (job) => {
    job.start(0); const stored = await downloadToLibrary(blogId, url); const aid = await registerFile(blogId, stored, decodeURIComponent(new URL(url).pathname.split('/').pop() || 'import').slice(0, 80), uid, 'lien');
    job.done(0, `${Math.round(stored.size / 1024)} Ko`); job.start(1); await describeAndSave(aid); job.done(1);
    return { redirect: `/clients/${encodeURIComponent(blogId)}?tab=medias` };
  });
  res.redirect(`${back(req, 'medias')}&job=${id}`);
});
app.post('/clients/:blogId/medias/:aid/delete', auth, clientGuard, (req, res) => {
  const a = db.prepare('SELECT * FROM media_assets WHERE id = ? AND blog_id = ?').get(req.params.aid, req.params.blogId);
  if (a) {
    // Le fichier reste sur le disque s'il a déjà été envoyé dans Metricool (Metricool peut encore le lire).
    if (!a.used) for (const u of [a.url, a.thumb]) { const f = u && fileFromUrl(u); if (f && f.startsWith(LIB_DIR)) fs.rmSync(f, { force: true }); }
    db.prepare('DELETE FROM media_assets WHERE id = ?').run(a.id);
  }
  flash(req, 'Média supprimé.'); res.redirect(back(req, 'medias'));
});

// ---------- Programmation dans Metricool et responsables ----------
registerProgramming(app, { auth, upload, flash, backTo, visibleBrands, canSee, getBrand, getPlan, savePlan, brandNets, assetRow, clientAssets, registerFile, describeAndSave, APP_URL });

// ---------- Studio de création ----------
const getSession = (id) => { const r = db.prepare('SELECT * FROM studio_sessions WHERE id = ?').get(id); return r ? { ...r, data: JSON.parse(r.data) } : null; };
const saveSession = (s) => db.prepare('UPDATE studio_sessions SET data = ? WHERE id = ?').run(JSON.stringify(s.data), s.id);
const sessionGuard = (req, res, next) => { const s = getSession(req.params.id); if (!s || !canSee(req.user, s.blog_id)) return res.status(404).send('Session introuvable'); req.sess = s; next(); };

/** Lance une session studio pour un client (médias choisis, ou recherche dans la médiathèque, ou création IA). */
async function runStudio({ blogId, theme, count, assetIds, useLibrary, date, uid, rep }) {
  const brand = getBrand(blogId);
  let assets = assetIds.length ? assetIds.map((id) => assetRow(db.prepare('SELECT * FROM media_assets WHERE id = ? AND blog_id = ?').get(id, blogId))).filter(Boolean)
    : useLibrary ? clientAssets(blogId).filter((a) => a.description).slice(0, 12) : [];
  rep('ia', 'doing');
  const out = await proposePosts({ brand, profile: fullProfile(blogId), strategy: latestStrategy(blogId)?.data || null, insight: latestInsight(blogId)?.data || null,
    learnings: activeLearnings(blogId).slice(0, 25), assets, theme: theme + (date ? ` (publication autour du ${date})` : ''), count, networks: brandNets(brand), step: rep });
  const props = out.propositions.map((p) => ({ ...p, asset_ids: p.medias.map((n) => assets[n - 1]?.id).filter(Boolean), reseaux: p.reseaux.map((r) => ({ ...r, statut: 'propose' })),
    ...(date && !p.date_conseillee?.startsWith(date.slice(0, 7)) ? { date_conseillee: date } : {}) }));
  // Création IA automatique du visuel quand aucun média ne convient (4 max par session).
  let made = 0;
  for (const p of props) {
    if (p.asset_ids.length || !p.creation_ia?.necessaire || !p.creation_ia.prompt || !FAL_KEY || made >= 4) continue;
    rep('visuels', 'doing', `visuel ${made + 1}…`);
    try {
      const g = await generateImage(blogId, p.creation_ia.prompt, p.reseaux[0]?.format || 'post');
      const aid = insertAsset(blogId, { kind: 'image', name: `IA · ${p.titre}`.slice(0, 80), url: g.url, mime: g.mime, size: g.size, source: 'ia' }, uid);
      await describeAndSave(aid).catch(() => {}); p.asset_ids = [Number(aid)]; made++;
    } catch (e) { p.error = e.message.slice(0, 200); }
  }
  rep('visuels', made ? 'done' : 'skip', made ? `${made} visuel(s) créé(s)` : FAL_KEY ? 'aucun visuel à créer' : 'clé fal.ai absente');
  return db.prepare('INSERT INTO studio_sessions (blog_id, theme, data, created_at, created_by) VALUES (?, ?, ?, ?, ?)').run(blogId, theme || null, JSON.stringify({ propositions: props }), now(), uid).lastInsertRowid;
}

// ---------- Recyclage des meilleurs posts ----------
db.exec('CREATE TABLE IF NOT EXISTS recycle_tops (blog_id TEXT PRIMARY KEY, data TEXT NOT NULL, created_at TEXT NOT NULL)');
const getTops = (blogId) => { const r = db.prepare('SELECT * FROM recycle_tops WHERE blog_id = ?').get(blogId); return r ? { ...r, data: JSON.parse(r.data) } : null; };
app.get('/recyclage', auth, (req, res) => {
  const brands = visibleBrands(req.user); const ids = brands.map((b) => b.blog_id);
  const brand = req.query.brand && ids.includes(String(req.query.brand)) ? String(req.query.brand) : null;
  const known = ids.length ? db.prepare(`SELECT blog_id, created_at FROM recycle_tops WHERE blog_id IN (${ids.map(() => '?').join(',')})`).all(...ids) : [];
  res.send(recyclePage({ user: req.user, brands, brand, tops: brand ? getTops(brand) : null, known, flash: res.locals.flash,
    jobs: recentJobs({ kinds: ['recycle_find', 'recycle'] }).filter((j) => ids.includes(j.blog_id) && (!brand || j.blog_id === brand)).slice(0, 3) }));
});
app.post('/recyclage/chercher', auth, (req, res) => {
  const blogId = String(req.body.blog_id || ''); const brand = getBrand(blogId);
  if (!brand || !canSee(req.user, blogId)) return res.status(404).send('Client introuvable');
  const jid = startJob({ kind: 'recycle_find', label: `Meilleurs posts 12 mois · ${brand.label}`, blogId, userId: req.user.id, steps: ['Posts publiés et statistiques (Metricool)', 'Classement'] }, async (job) => {
    job.start(0);
    const { posts, errors } = await fetchPublished(brand, 12, (net, type, n) => job.start(0, `${net}/${type} : ${n < 0 ? 'indisponible' : n}`));
    job.done(0, `${posts.length} post(s) publié(s)${errors.length ? ` · ${errors.length} source(s) indisponible(s)` : ''}`);
    job.start(1);
    const score = (p) => Number(p.engagement) || Number(p.interactions) || 0;
    const top = posts.filter((p) => score(p) > 0 && (p.text || p.image)).sort((a, b) => score(b) - score(a)).slice(0, 12)
      .map((p, i) => ({ i, network: p.network, type: p.type, date: p.date, text: p.text, url: p.url, image: p.image, score: score(p),
        reach: p.metrics?.reach ?? p.metrics?.impressions ?? null, metrics: p.metrics }));
    db.prepare('INSERT INTO recycle_tops (blog_id, data, created_at) VALUES (?, ?, ?) ON CONFLICT(blog_id) DO UPDATE SET data = excluded.data, created_at = excluded.created_at').run(blogId, JSON.stringify(top), now());
    job.done(1, `${top.length} post(s) retenus`);
    return { redirect: `/recyclage?brand=${encodeURIComponent(blogId)}` };
  });
  res.redirect(`/recyclage?brand=${encodeURIComponent(blogId)}&job=${jid}`);
});
app.post('/recyclage/:blogId/:i', auth, (req, res) => {
  const blogId = req.params.blogId; const brand = getBrand(blogId);
  if (!brand || !canSee(req.user, blogId)) return res.status(404).send('Client introuvable');
  const tops = getTops(blogId); const p = tops?.data.find((x) => String(x.i) === req.params.i); if (!p) return res.status(404).send('Post introuvable');
  const uid = req.user.id;
  const jid = startJob({ kind: 'recycle', label: `Recyclage · ${brand.label}`, blogId, userId: uid, steps: ['Reprise du visuel dans la médiathèque', 'Nouvelle version par l’IA', 'Création des visuels manquants (fal.ai)'] }, async (job) => {
    job.start(0); let aid = null;
    if (p.image && /^https:\/\//.test(p.image)) {
      try { const stored = await downloadToLibrary(blogId, p.image); aid = Number(await registerFile(blogId, stored, `Recyclage ${p.date.slice(0, 10)}`, uid, 'recyclage')); await describeAndSave(aid).catch(() => {}); job.done(0, 'visuel repris'); }
      catch (e) { job.set(0, 'skip', `visuel non récupérable : ${e.message.slice(0, 80)}`); }
    } else job.set(0, 'skip', 'pas de visuel');
    const theme = `Recyclage d'un post qui a très bien marché (${p.date.slice(0, 10)}, ${p.network}, ${p.score} interactions) : « ${String(p.text).slice(0, 400)} ». Reprends l'idée avec un nouvel angle et un texte entièrement neuf, sans copier l'ancien${aid ? ', en réutilisant ce visuel ou en proposant un nouveau cadrage' : ''}.`;
    const keys = { ia: 1, visuels: 2 };
    const sid = await runStudio({ blogId, theme, count: 1, assetIds: aid ? [aid] : [], useLibrary: !aid, uid, rep: (k, st, d) => job.set(keys[k], st, d) });
    const fresh = getTops(blogId); const x = fresh?.data.find((y) => y.i === p.i); if (x) { x.recycled = sid; db.prepare('UPDATE recycle_tops SET data = ? WHERE blog_id = ?').run(JSON.stringify(fresh.data), blogId); }
    return { redirect: `/studio/${sid}` };
  });
  res.redirect(`/recyclage?brand=${encodeURIComponent(blogId)}&job=${jid}`);
});

app.get('/studio', auth, (req, res) => {
  const brands = visibleBrands(req.user); const ids = brands.map((b) => b.blog_id);
  const sessions = ids.length ? db.prepare(`SELECT s.*, b.label AS brand_label FROM studio_sessions s JOIN brands b ON b.blog_id = s.blog_id WHERE s.blog_id IN (${ids.map(() => '?').join(',')}) ORDER BY s.id DESC LIMIT 100`).all(...ids)
    .map((s) => { const d = JSON.parse(s.data); return { ...s, n: d.propositions.length, sent: d.propositions.reduce((a, p) => a + p.reseaux.filter((r) => r.statut === 'envoye').length, 0) }; }) : [];
  res.send(studioListPage({ user: req.user, sessions, brands, jobs: recentJobs({ blogIds: ids, kinds: ['studio', 'seasons'] }), flash: res.locals.flash }));
});
app.post('/studio', auth, (req, res) => {
  const blogId = String(req.body.blog_id || ''); if (!canSee(req.user, blogId) || !getBrand(blogId)) return res.status(404).send('Client introuvable');
  const assetIds = [].concat(req.body.ids || []).map(Number).filter(Boolean).slice(0, 20);
  const theme = String(req.body.theme || '').slice(0, 200); const count = Math.min(12, Math.max(1, Number(req.body.count) || 3)); const uid = req.user.id;
  const useLibrary = req.body.use_library === '1';
  const id = startJob({ kind: 'studio', label: `Studio · ${getBrand(blogId).label}${theme ? ` · ${theme}` : ''}`, blogId, userId: uid, steps: ['Propositions de posts par l’IA', 'Création des visuels manquants (fal.ai)'] }, async (job) => {
    const keys = { ia: 0, visuels: 1 };
    const sid = await runStudio({ blogId, theme, count, assetIds, useLibrary, uid, rep: (k, st, d) => job.set(keys[k], st, d) });
    return { redirect: `/studio/${sid}` };
  });
  res.redirect(`/studio?job=${id}`);
});
app.get('/studio/:id', auth, sessionGuard, (req, res) => {
  const s = req.sess; const ids = [...new Set(s.data.propositions.flatMap((p) => p.asset_ids || []))];
  const assets = ids.length ? db.prepare(`SELECT * FROM media_assets WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids).map(assetRow) : [];
  res.send(studioPage({ user: req.user, session: s, brand: getBrand(s.blog_id), assets, falReady: !!FAL_KEY, jobs: recentJobs({ kinds: ['studio_edit', 'studio_send'] }).filter((j) => j.post_id === `studio-${s.id}`), flash: res.locals.flash }));
});
app.post('/studio/:id/verifier', auth, sessionGuard, (req, res) => {
  const s = req.sess; const brand = getBrand(s.blog_id);
  const texts = s.data.propositions.flatMap((p, i) => p.reseaux.map((r, j) => ({ ref: `${i}-${j}`, texte: r.texte, reseau: r.reseau, statut: r.statut }))).filter((t) => t.statut !== 'envoye' && String(t.texte || '').trim());
  if (!texts.length) { flash(req, 'Aucun texte à vérifier.'); return res.redirect(`/studio/${s.id}`); }
  const jid = startJob({ kind: 'studio_check', label: `Vérification des textes · ${brand.label}`, blogId: s.blog_id, postId: `studio-${s.id}`, userId: req.user.id, steps: ['Relecture par l’IA'] }, async (job) => {
    const res2 = await verifyInChunks(brand, texts, job);
    const fresh = getSession(s.id); fresh.data.propositions.forEach((p, i) => p.reseaux.forEach((r, j) => { if (res2[`${i}-${j}`]) r.verif = res2[`${i}-${j}`]; }));
    saveSession(fresh); return { redirect: `/studio/${s.id}` };
  });
  res.redirect(`/studio/${s.id}?job=${jid}`);
});
app.post('/studio/:id/props/:i/:action', auth, sessionGuard, async (req, res) => {
  const s = req.sess; const i = Number(req.params.i); const p = s.data.propositions[i]; const action = req.params.action;
  if (!p) return res.status(404).send('Proposition introuvable');
  const brand = getBrand(s.blog_id); const uid = req.user.id; const backUrl = `/studio/${s.id}#prop-${i}`;
  const mainAsset = () => assetRow(db.prepare('SELECT * FROM media_assets WHERE id = ?').get(p.asset_ids?.[0]));
  if (action === 'send') {
    p.reseaux.forEach((r, j) => { if (req.body[`texte_${j}`] != null && r.statut !== 'envoye') r.texte = String(req.body[`texte_${j}`]).slice(0, 5000); });
    if (/^\d{4}-\d{2}-\d{2}$/.test(req.body.date || '')) p.date_conseillee = req.body.date;
    saveSession(s);
    const fx = /^fix_(\d+)$/.exec(req.body.only || '');
    if (fx && p.reseaux[Number(fx[1])]) { const r = p.reseaux[Number(fx[1])]; r.texte = applyFixes(r.texte, r.verif?.fautes); r.verif = { ...r.verif, ok: true, fautes: [] }; saveSession(s); flash(req, 'Corrections appliquées au texte.'); return res.redirect(backUrl); }
    if (req.body.only === 'save') { flash(req, 'Textes enregistrés.'); return res.redirect(backUrl); }
    const nets = [].concat(req.body.nets || []).map(Number).filter((j) => p.reseaux[j] && p.reseaux[j].statut !== 'envoye');
    if (!nets.length) { flash(req, 'Cochez au moins un réseau.'); return res.redirect(backUrl); }
    const jid = startJob({ kind: 'studio_send', label: `Brouillons Metricool · ${brand.label} · ${p.titre}`, blogId: s.blog_id, postId: `studio-${s.id}`, userId: uid, units: nets.length, steps: nets.map((j) => p.reseaux[j].reseau) }, async (job) => {
      const fresh = getSession(s.id); const fp = fresh.data.propositions[i];
      const media = (fp.asset_ids || []).map((aid) => db.prepare('SELECT url FROM media_assets WHERE id = ?').get(aid)?.url).filter(Boolean).map((u) => APP_URL + u);
      for (const [k, j] of nets.entries()) {
        const r = fp.reseaux[j]; job.start(k);
        try {
          const outp = await createDraftPost(s.blog_id, { dateTime: `${fp.date_conseillee}T${/^\d{2}:\d{2}$/.test(r.heure) ? r.heure : '12:00'}:00`, timezone: brand.timezone, network: r.reseau, text: r.texte, media });
          Object.assign(r, { statut: 'envoye', metricool_id: String(outp?.id ?? 'ok'), sent_at: now(), error: null }); job.done(k, outp?.demo ? 'mode démo : rien envoyé' : 'brouillon créé');
        } catch (e) { r.error = e.message.slice(0, 300); job.fail(k, e.message.slice(0, 140)); }
      }
      if (fp.reseaux.some((r) => r.statut === 'envoye')) for (const aid of fp.asset_ids || []) db.prepare('UPDATE media_assets SET used = 1 WHERE id = ?').run(aid);
      saveSession(fresh); syncPosts(s.blog_id).catch(() => {});
      return { redirect: backUrl };
    });
    return res.redirect(`/studio/${s.id}?job=${jid}#prop-${i}`);
  }
  if (!['retouch', 'image', 'video'].includes(action)) return res.status(404).send('Action inconnue');
  if (!FAL_KEY) { flash(req, 'Clé fal.ai absente.'); return res.redirect(backUrl); }
  const prompt = String(req.body.consigne || req.body.prompt || '').slice(0, 1500);
  const label = { retouch: 'Retouche du visuel', image: 'Création du visuel IA', video: 'Création de la vidéo (5 s)' }[action];
  const jid = startJob({ kind: 'studio_edit', label: `${label} · ${p.titre}`, blogId: s.blog_id, postId: `studio-${s.id}`, userId: uid, steps: [label, 'Ajout à la médiathèque'] }, async (job) => {
    job.start(0); let aid;
    if (action === 'image') {
      const g = await generateImage(s.blog_id, prompt || p.creation_ia?.prompt || p.titre, p.reseaux[0]?.format || 'post', (st) => job.start(0, st));
      aid = insertAsset(s.blog_id, { kind: 'image', name: `IA · ${p.titre}`.slice(0, 80), url: g.url, mime: g.mime, size: g.size, source: 'ia' }, uid);
    } else {
      const a = mainAsset(); if (!a) throw new Error('Pas de visuel de départ.');
      if (action === 'retouch') {
        const r = await falEdit('flux', `${prompt}. Keep everything else identical (framing, people, products, brand colors).`, APP_URL + a.url, (st) => job.start(0, st));
        aid = insertAsset(s.blog_id, { kind: 'image', name: `Retouche · ${a.name || ''}`.slice(0, 80), url: r.url, mime: 'image/png', source: 'ia' }, uid);
      } else {
        const v = await generateVideo(s.blog_id, APP_URL + a.url, prompt || 'Subtle cinematic camera movement, natural motion, keep the scene identical', (st) => job.start(0, st));
        aid = await registerFile(s.blog_id, v, `Vidéo IA · ${p.titre}`.slice(0, 80), uid, 'ia');
        for (const r of p.reseaux) if (r.reseau === 'instagram' || r.reseau === 'tiktok') r.format = 'reel';
      }
    }
    job.done(0); job.start(1); await describeAndSave(aid).catch(() => {});
    const fresh = getSession(s.id); fresh.data.propositions[i].asset_ids = [Number(aid), ...(fresh.data.propositions[i].asset_ids || []).filter((x) => x !== Number(aid))];
    if (action === 'video') fresh.data.propositions[i].reseaux = p.reseaux;
    saveSession(fresh); job.done(1);
    return { redirect: backUrl };
  });
  res.redirect(`/studio/${s.id}?job=${jid}#prop-${i}`);
});

// ---------- Temps forts ----------
// ---------------------------------------------------------------------------
// Banque d'idées : 10 idées par client et par semaine (auto le lundi matin + bouton).
const weekOf = (d = new Date()) => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
const activeBrandIds = (ids) => (ids.length ? db.prepare(`SELECT DISTINCT blog_id FROM posts WHERE blog_id IN (${ids.map(() => '?').join(',')}) AND publication_date >= ?`)
  .all(...ids, new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10)).map((r) => r.blog_id) : []);
async function ideasFor(brand, userId) {
  const blogId = brand.blog_id;
  const recent = db.prepare('SELECT text FROM posts WHERE blog_id = ? AND publication_date >= ? ORDER BY publication_date DESC LIMIT 25').all(blogId, new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10)).map((r) => r.text).filter(Boolean);
  const idees = await generateIdeas({ brand, profile: fullProfile(blogId), insight: latestInsight(blogId)?.data || null, learnings: activeLearnings(blogId).slice(0, 25),
    seasons: upcomingSeasons(30).filter((e) => !e.sector || sectorsOf(brand).includes(e.sector)).map((e) => `${e.date.toISOString().slice(0, 10)} ${e.label}`), recent, networks: brandNets(brand) });
  db.prepare('INSERT INTO idea_banks (blog_id, week, data, created_at, created_by) VALUES (?, ?, ?, ?, ?)').run(blogId, weekOf(), JSON.stringify(idees.map((x, i) => ({ ...x, i, statut: 'nouvelle' }))), now(), userId || null);
  return idees.length;
}
function startIdeas(brands, userId, label) {
  return startJob({ kind: 'ideas', label, userId, blogId: brands.length === 1 ? brands[0].blog_id : null, steps: brands.map((b) => b.label) }, async (job) => {
    let ok = 0;
    for (const [k, b] of brands.entries()) {
      job.start(k);
      try { const n = await ideasFor(b, userId); job.done(k, `${n} idées`); ok++; } catch (e) { job.set(k, 'error', String(e.message || e).slice(0, 160)); }
    }
    return { message: `Idées générées pour ${ok}/${brands.length} client(s).`, redirect: brands.length === 1 ? `/idees?brand=${encodeURIComponent(brands[0].blog_id)}` : '/idees' };
  });
}
const getBank = (id) => { const r = db.prepare('SELECT * FROM idea_banks WHERE id = ?').get(id); return r ? { ...r, data: JSON.parse(r.data) } : null; };
app.get('/idees', auth, (req, res) => {
  const brands = visibleBrands(req.user); const ids = brands.map((b) => b.blog_id);
  const brand = req.query.brand && ids.includes(String(req.query.brand)) ? String(req.query.brand) : null;
  const scope = brand ? [brand] : ids;
  const banks = scope.length ? db.prepare(`SELECT i.*, b.label AS brand_label FROM idea_banks i JOIN brands b ON b.blog_id = i.blog_id
    WHERE i.id IN (SELECT MAX(id) FROM idea_banks WHERE blog_id IN (${scope.map(() => '?').join(',')}) GROUP BY blog_id) ORDER BY b.label`).all(...scope).map((r) => ({ ...r, data: JSON.parse(r.data) })) : [];
  res.send(ideasPage({ user: req.user, brands, brand, banks, week: weekOf(), activeCount: activeBrandIds(ids).length, flash: res.locals.flash, jobs: recentJobs({ kinds: ['ideas'] }).filter((j) => !j.blog_id || ids.includes(j.blog_id)).slice(0, 3) }));
});
app.post('/idees/generer', auth, (req, res) => {
  const ids = visibleBrands(req.user).map((b) => b.blog_id);
  const one = req.body.blog_id ? String(req.body.blog_id) : null;
  if (one && !ids.includes(one)) return res.status(404).send('Client introuvable');
  const brands = (one ? [one] : activeBrandIds(ids)).map(getBrand).filter(Boolean);
  if (!brands.length) { flash(req, 'Aucun client actif (aucun post sur les 45 derniers jours).'); return res.redirect('/idees'); }
  if (!one && db.prepare("SELECT 1 FROM jobs WHERE kind = 'ideas' AND status = 'running'").get()) { flash(req, 'Une génération d’idées est déjà en cours.'); return res.redirect('/idees'); }
  const jid = startIdeas(brands, req.user.id, one ? `Banque d'idées · ${brands[0].label}` : `Banque d'idées · ${brands.length} clients`);
  res.redirect(`/idees${one ? `?brand=${encodeURIComponent(one)}&` : '?'}job=${jid}`);
});
app.post('/idees/:bank/:i', auth, (req, res) => {
  const bank = getBank(req.params.bank); if (!bank || !canSee(req.user, bank.blog_id)) return res.status(404).send('Introuvable');
  const idea = bank.data.find((x) => String(x.i) === req.params.i); if (!idea) return res.status(404).send('Idée introuvable');
  const back = `/idees?brand=${encodeURIComponent(bank.blog_id)}`;
  if (req.body.action === 'ecarter') { idea.statut = 'ecartee'; }
  else if (req.body.action === 'planning') {
    const brand = getBrand(bank.blog_id); const thisMonth = nextMonths(1)[0];
    let row = db.prepare('SELECT id FROM editorial_plans WHERE blog_id = ? AND month >= ? ORDER BY month, id DESC LIMIT 1').get(bank.blog_id, thisMonth);
    if (!row) {
      const month = nextMonths(2)[new Date().getDate() > 20 ? 1 : 0];
      const pid = db.prepare('INSERT INTO editorial_plans (blog_id, month, brief, data, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)').run(bank.blog_id, month, 'Depuis la banque d’idées',
        JSON.stringify({ strategie: 'Planning ouvert depuis la banque d’idées : complétez-le ou générez le mois complet.', piliers: [], temps_forts: [], posts: [], idees_bonus: [] }), now(), req.user.id).lastInsertRowid;
      row = { id: pid };
    }
    const plan = getPlan(row.id); const taken = new Set(plan.data.posts.map((p) => p.date));
    const [y, m] = plan.month.split('-').map(Number); const nDays = new Date(y, m, 0).getDate(); const today = new Date().toISOString().slice(0, 10);
    let date = null; for (let d = 1; d <= nDays && !date; d++) { const k = `${plan.month}-${String(d).padStart(2, '0')}`; if (k > today && !taken.has(k)) date = k; }
    date ||= `${plan.month}-${String(nDays).padStart(2, '0')}`;
    const nets = brandNets(brand);
    plan.data.posts.push({ id: Math.max(0, ...plan.data.posts.map((p) => Number(p.id) || 0)) + 1, statut: 'propose', date, heure: '12:00', reseau: nets.includes(idea.reseau) ? idea.reseau : (nets[0] || idea.reseau),
      format: idea.format, pilier: idea.type_contenu, objectif: idea.type_contenu === 'promo' ? 'conversion' : 'engagement', type_contenu: idea.type_contenu, titre: idea.titre, texte: idea.accroche, brief_visuel: idea.visuel, pourquoi: idea.pourquoi });
    plan.data.posts.sort((a, b) => (a.date + a.heure).localeCompare(b.date + b.heure)); savePlan(plan);
    idea.statut = 'ajoutee'; idea.plan_id = plan.id;
    flash(req, `Idée ajoutée au planning ${periodLabel(plan.month)} (le ${date.slice(8, 10)}/${date.slice(5, 7)}, date modifiable).`);
  }
  db.prepare('UPDATE idea_banks SET data = ? WHERE id = ?').run(JSON.stringify(bank.data), bank.id);
  res.redirect(back);
});
// Lundi entre 7 h et 9 h (Paris) : 10 idées pour chaque client actif qui n'en a pas encore cette semaine. IDEAS_AUTO=0 pour couper.
function ideasWeekly() {
  if (process.env.IDEAS_AUTO === '0') return;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  if (parts.weekday !== 'lun.' || Number(parts.hour) < 7 || Number(parts.hour) >= 9) return;
  if (db.prepare("SELECT 1 FROM jobs WHERE kind = 'ideas' AND status = 'running'").get()) return;
  const ids = activeBrandIds(db.prepare('SELECT blog_id FROM brands').all().map((r) => r.blog_id));
  const todo = ids.filter((id) => !db.prepare('SELECT 1 FROM idea_banks WHERE blog_id = ? AND week = ?').get(id, weekOf())).map(getBrand).filter(Boolean);
  if (todo.length) startIdeas(todo, null, `Banque d'idées de la semaine · ${todo.length} clients`);
}
setInterval(() => { try { ideasWeekly(); } catch (e) { console.error('idées', e.message); } }, 15 * 60 * 1000);

app.get('/temps-forts', auth, (req, res) => {
  const brands = visibleBrands(req.user); const ids = brands.map((b) => b.blog_id);
  const ph = ids.map(() => '?').join(',') || "''";
  const active = ids.length ? db.prepare(`SELECT DISTINCT p.blog_id FROM posts p WHERE p.blog_id IN (${ph}) AND p.publication_date >= ?`).all(...ids, new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10)).map((r) => r.blog_id) : [];
  const activeBrands = brands.filter((b) => active.includes(b.blog_id));
  const events = upcomingSeasons(60).map((e) => {
    const day = e.date.toISOString().slice(0, 10);
    const covered = new Set(ids.length ? db.prepare(`SELECT DISTINCT blog_id FROM posts WHERE blog_id IN (${ph}) AND substr(publication_date,1,10) BETWEEN ? AND ?`)
      .all(...ids, new Date(e.date.getTime() - 3 * 864e5).toISOString().slice(0, 10), day).map((r) => r.blog_id) : []);
    return { ...e, date: day, dateLabel: e.date.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }),
      missing: activeBrands.filter((b) => !covered.has(b.blog_id) && (!e.sector || sectorsOf(b).includes(e.sector))),
      covered: activeBrands.filter((b) => covered.has(b.blog_id) && (!e.sector || sectorsOf(b).includes(e.sector))) };
  }).filter((e) => !e.sector || e.missing.length || e.covered.length);
  res.send(seasonsPage({ user: req.user, events, brands, flash: res.locals.flash, jobs: recentJobs({ blogIds: ids, kinds: ['seasons'] }) }));
});
app.post('/temps-forts/creer', auth, (req, res) => {
  const ids = [].concat(req.body.ids || []).filter((b) => canSee(req.user, b)).slice(0, 50);
  const theme = String(req.body.theme || '').slice(0, 120); const date = /^\d{4}-\d{2}-\d{2}$/.test(req.body.date || '') ? req.body.date : null; const uid = req.user.id;
  if (!ids.length || !theme) { flash(req, 'Cochez au moins un client.'); return res.redirect('/temps-forts'); }
  const brands = ids.map(getBrand).filter(Boolean);
  const jid = startJob({ kind: 'seasons', label: `${theme} : post pour ${brands.length} client(s)`, userId: uid, units: brands.length, steps: brands.map((b) => b.label) }, async (job) => {
    const made = [];
    for (const [k, b] of brands.entries()) {
      job.start(k);
      try { const sid = await runStudio({ blogId: b.blog_id, theme, count: 1, assetIds: [], useLibrary: true, date, uid, rep: (key, st, d) => { if (st === 'doing') job.start(k, key === 'ia' ? 'proposition…' : `visuel… ${d || ''}`); } }); made.push(sid); job.done(k, `session #${sid}`); }
      catch (e) { job.fail(k, e.message.slice(0, 140)); }
    }
    return { message: `${made.length} proposition(s) prête(s) dans le studio.`, redirect: made.length === 1 ? `/studio/${made[0]}` : '/studio' };
  });
  res.redirect(`/temps-forts?job=${jid}`);
});

// ---------- Commentaires ----------
async function syncComments(brand, rep = () => {}) {
  const nets = brandNets(brand).filter((n) => COMMENT_NETWORKS.includes(n));
  let added = 0; const errors = [];
  const ins = db.prepare(`INSERT OR IGNORE INTO comments (blog_id, network, ext_id, author, text, created, post_text, post_url, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const n of nets) {
    try { const list = (await fetchComments(brand, n)).filter((c) => c.status !== 'RESOLVED'); for (const c of list) added += ins.run(brand.blog_id, n, c.ext_id, c.author, c.text, c.created, c.post_text, c.post_url, now()).changes; rep(`${n} : ${list.length}`); }
    catch (e) { errors.push(`${n} : ${e.message.slice(0, 80)}`); }
  }
  const todo = db.prepare("SELECT * FROM comments WHERE blog_id = ? AND categorie IS NULL ORDER BY id DESC LIMIT 60").all(brand.blog_id);
  if (todo.length) {
    const sug = await suggestReplies({ brand, profile: fullProfile(brand.blog_id), comments: todo });
    const up = db.prepare('UPDATE comments SET categorie = ?, priorite = ?, reponse = ?, status = CASE WHEN ? = \'spam\' THEN \'ignore\' ELSE status END WHERE id = ?');
    for (const s of sug) up.run(s.categorie, s.priorite, s.reponse, s.categorie, s.id);
  }
  return { added, errors, analysed: todo.length };
}
const listComments = (ids, status = 'nouveau') => (ids.length ? db.prepare(`SELECT c.*, b.label AS brand_label FROM comments c JOIN brands b ON b.blog_id = c.blog_id
  WHERE c.blog_id IN (${ids.map(() => '?').join(',')}) AND c.status = ? ORDER BY CASE c.priorite WHEN 'haute' THEN 0 WHEN 'moyenne' THEN 1 ELSE 2 END, c.id DESC LIMIT 300`).all(...ids, status) : []);
app.get('/commentaires', auth, (req, res) => {
  const brands = visibleBrands(req.user); const filter = brands.some((b) => b.blog_id === req.query.brand) ? req.query.brand : '';
  const ids = filter ? [filter] : brands.map((b) => b.blog_id);
  const comments = listComments(ids);
  res.send(commentsPage({ user: req.user, comments, brands, brandFilter: filter, counts: { nouveau: comments.length, haute: comments.filter((c) => c.priorite === 'haute').length },
    jobs: recentJobs({ blogIds: ids, kinds: ['comments'] }), flash: res.locals.flash }));
});
app.post('/commentaires/sync', auth, (req, res) => {
  const brands = visibleBrands(req.user).filter((b) => !req.body.brand || b.blog_id === req.body.brand).filter((b) => brandNets(b).some((n) => COMMENT_NETWORKS.includes(n)));
  const uid = req.user.id;
  const jid = startJob({ kind: 'comments', label: `Commentaires · ${brands.length === 1 ? brands[0].label : `${brands.length} clients`}`, userId: uid, blogId: brands.length === 1 ? brands[0].blog_id : null, units: Math.max(1, Math.round(brands.length / 4)), steps: brands.map((b) => b.label) }, async (job) => {
    let total = 0;
    for (const [k, b] of brands.entries()) {
      job.start(k);
      try { const r = await syncComments(b, (d) => job.start(k, d)); total += r.added; job.done(k, `${r.added} nouveau(x)${r.errors.length ? ` · ${r.errors.join(' ; ')}` : ''}`); }
      catch (e) { job.fail(k, e.message.slice(0, 140)); }
    }
    return { message: `${total} nouveau(x) commentaire(s).`, redirect: `/commentaires${req.body.brand ? `?brand=${encodeURIComponent(req.body.brand)}` : ''}` };
  });
  res.redirect(`/commentaires?${req.body.brand ? `brand=${encodeURIComponent(req.body.brand)}&` : ''}job=${jid}`);
});
app.post('/commentaires/:id', auth, (req, res) => {
  const c = db.prepare('SELECT * FROM comments WHERE id = ?').get(req.params.id);
  if (!c || !canSee(req.user, c.blog_id)) return res.status(404).send('Commentaire introuvable');
  const status = { traite: 'traite', ignore: 'ignore' }[req.body.action] || c.status;
  db.prepare('UPDATE comments SET reponse = ?, status = ?, updated_at = ?, updated_by = ? WHERE id = ?').run(String(req.body.reponse ?? c.reponse ?? '').slice(0, 3000), status, now(), req.user.id, c.id);
  res.redirect(req.get('referer')?.includes('/clients/') ? `/clients/${encodeURIComponent(c.blog_id)}?tab=commentaires` : '/commentaires');
});

app.get('/clients/:blogId', auth, clientGuard, (req, res) => renderClient(req, res));
app.post('/clients/:blogId', auth, clientGuard, (req, res) => {
  const data = Object.fromEntries(PROFILE_FIELDS.map(([k]) => [k, String(req.body[k] || '').slice(0, 6000)]));
  saveProfile(req.params.blogId, data, req.user.id);
  flash(req, 'Fiche enregistrée.');
  res.redirect(back(req, 'fiche'));
});

// Remplir / compléter la fiche avec l'IA (recherche web + site + posts) : proposition à valider.
app.post('/clients/:blogId/research', auth, clientGuard, (req, res) => {
  const blogId = req.params.blogId; const brand = getBrand(blogId);
  const running = runningJob('research', blogId);
  const id = running?.id || startJob({ kind: 'research', label: `Remplissage de la fiche par l'IA · ${brand.label}`, blogId, userId: req.user.id,
    steps: ['Recherche web : site, réseaux, avis', 'Lecture technique du site : couleurs, polices', 'Lecture des posts existants', 'Rédaction de la proposition de fiche'] }, async (job) => {
    const keys = { web: 0, site: 1, posts: 2, redaction: 3 };
    const step = (k, state, detail) => job.set(keys[k], state, detail);
    const posts = db.prepare('SELECT text FROM posts WHERE blog_id = ? ORDER BY publication_date DESC LIMIT 30').all(blogId);
    const result = await researchProfile({ brand, profile: getProfile(blogId), posts, step });
    return { result, redirect: `/clients/${encodeURIComponent(blogId)}?tab=fiche&proposal=${job.id}` };
  });
  res.redirect(`${back(req, 'fiche')}&job=${id}`);
});

// Analyse de l'historique : posts publiés + stats, validations, refus et commentaires du client.
const HISTORY_STEPS = ['Posts et retours client sur la période (Metricool)', 'Statistiques des posts publiés', 'Décisions internes et contestations', 'Sélection des posts marquants et de leurs visuels', 'Analyse IA : ce que le client aime / n’aime pas', 'Enregistrement des apprentissages'];

/** Analyse de l'historique d'un client. `rep(i, state, detail)` reçoit l'avancement des étapes HISTORY_STEPS. */
async function runHistory(blogId, months, userId, rep) {
  const brand = getBrand(blogId);
  rep(0, 'doing');
  const sched = storePosts(blogId, await fetchScheduled(blogId, { pastDays: Math.round(months * 30.5), days: 0 }));
  rep(0, 'done', `${sched.posts} post(s), ${sched.newFeedback} nouveau(x) retour(s)`);
  rep(1, 'doing');
  const { posts: published, errors } = await fetchPublished(brand, months, (net, type, n) => rep(1, 'doing', `${net}/${type} : ${n < 0 ? 'indisponible' : `${n} post(s)`}`));
  rep(1, 'done', `${published.length} post(s) publié(s) avec statistiques${errors.length ? ` · ${errors.length} source(s) indisponible(s)` : ''}`);
  rep(2, 'doing');
  const since = new Date(Date.now() - months * 30.5 * 864e5).toISOString();
  const internal = {
    decisions: db.prepare(`SELECT l.created_at date, l.status, l.comment, p.text FROM status_log l JOIN posts p ON p.id = l.post_id WHERE p.blog_id = ? AND l.created_at >= ? ORDER BY l.id DESC LIMIT 60`).all(blogId, since),
    feedback: db.prepare(`SELECT created_at date, verdict, comment, post_text text FROM feedback WHERE blog_id = ? AND is_client = 1 AND created_at >= ? ORDER BY created_at DESC LIMIT 120`).all(blogId, since),
    contests: db.prepare(`SELECT c.criterion, c.comment FROM contestations c JOIN analyses a ON a.id = c.analysis_id JOIN posts p ON p.id = a.post_id WHERE p.blog_id = ? AND c.created_at >= ? LIMIT 40`).all(blogId, since),
  };
  rep(2, 'done', `${internal.feedback.length} retour(s) client, ${internal.decisions.length} décision(s), ${internal.contests.length} contestation(s)`);
  const keys = { selection: 3, ia: 4 };
  const data = await learnHistory({ brand, profile: getProfile(blogId), months, published, internal, step: (k, st, d) => rep(keys[k], st, d) });
  rep(5, 'doing');
  const stats = { months, published: published.length, feedback: internal.feedback.length, refusals: internal.feedback.filter((f) => f.verdict === 'refuse').length, errors };
  db.prepare('INSERT INTO insights (blog_id, months, data, stats, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)').run(blogId, months, JSON.stringify(data), JSON.stringify(stats), now(), userId);
  const n = await learnPending(blogId);
  rep(5, 'done', `${n} enseignement(s) tiré(s) des retours`);
  return { published: published.length, data };
}

app.post('/clients/:blogId/history', auth, clientGuard, (req, res) => {
  const blogId = req.params.blogId; const brand = getBrand(blogId);
  const months = [1, 3, 6, 12].includes(Number(req.body.months)) ? Number(req.body.months) : 3;
  const running = runningJob('history', blogId);
  const uid = req.user.id;
  const id = running?.id || startJob({ kind: 'history', label: `Analyse de l'historique sur ${months} mois · ${brand.label}`, blogId, userId: uid, units: Math.max(1, months / 3),
    steps: HISTORY_STEPS }, async (job) => {
    await runHistory(blogId, months, uid, (i, st, d) => job.set(i, st, d));
    return { message: 'Apprentissages mis à jour.', redirect: `/clients/${encodeURIComponent(blogId)}?tab=apprentissages` };
  });
  res.redirect(`${back(req, 'apprentissages')}&job=${id}`);
});

// Analyse complète de tous les clients (historique + fiche si presque vide), un client après l'autre.
app.post('/connaissance/analyse-tout', auth, role('admin', 'responsable'), (req, res) => {
  const months = [3, 6, 12].includes(Number(req.body.months)) ? Number(req.body.months) : 12;
  const onlyMissing = req.body.only_missing === '1';
  if (runningJob('history_all', null) || db.prepare("SELECT id FROM jobs WHERE kind = 'history_all' AND status = 'running'").get()) { flash(req, 'Une analyse complète est déjà en cours.'); return res.redirect('/connaissance'); }
  const brands = visibleBrands(req.user).filter((b) => !onlyMissing || !latestInsight(b.blog_id));
  const uid = req.user.id;
  const id = startJob({ kind: 'history_all', label: `Analyse ${months} mois de ${brands.length} client(s)`, userId: uid, units: brands.length, steps: brands.map((b) => b.label) }, async (job) => {
    let ok = 0, ko = 0;
    for (const [i, b] of brands.entries()) {
      job.start(i, 'historique…');
      try {
        const r = await runHistory(b.blog_id, months, uid, (k, st, d) => { if (st === 'doing') job.start(i, `${HISTORY_STEPS[k]}${d ? ` · ${d}` : ''}`); });
        const profile = getProfile(b.blog_id);
        const filled = PROFILE_FIELDS.filter(([k]) => String(profile[k] || '').trim()).length;
        let extra = '';
        if (filled < 3) {
          job.start(i, 'fiche : recherche web…');
          const posts = db.prepare('SELECT text FROM posts WHERE blog_id = ? ORDER BY publication_date DESC LIMIT 30').all(b.blog_id);
          const prop = await researchProfile({ brand: b, profile, posts, step: (k, st, d) => { if (st === 'doing') job.start(i, `fiche : ${k}${d ? ` · ${d}` : ''}`); } });
          const merged = { ...profile };
          for (const [k] of PROFILE_FIELDS) if (!String(merged[k] || '').trim() && String(prop.champs?.[k] || '').trim()) merged[k] = prop.champs[k];
          saveProfile(b.blog_id, merged, uid);
          extra = ' · fiche pré-remplie (à relire)';
        }
        ok++; job.done(i, `${r.published} post(s) publiés analysés${extra}`);
      } catch (e) { ko++; job.fail(i, e.message.slice(0, 140)); }
    }
    return { message: `${ok} client(s) analysé(s)${ko ? `, ${ko} en erreur` : ''}.`, redirect: '/connaissance' };
  });
  res.redirect(`/connaissance?job=${id}`);
});

// Ajouter une suggestion de l'IA à un champ de la fiche.
app.post('/clients/:blogId/append', auth, clientGuard, (req, res) => {
  const field = PROFILE_FIELDS.find(([k]) => k === req.body.field)?.[0];
  const text = String(req.body.text || '').trim();
  if (field && text) {
    const p = getProfile(req.params.blogId);
    if (!String(p[field] || '').includes(text)) p[field] = [p[field], text].filter((x) => String(x || '').trim()).join('\n');
    saveProfile(req.params.blogId, p, req.user.id);
    flash(req, 'Ajouté à la fiche.');
  }
  res.redirect(back(req, req.body.tab || 'apprentissages'));
});

// Journal d'apprentissage : ajout manuel, archivage.
app.post('/clients/:blogId/learnings', auth, clientGuard, (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 1000);
  const kind = ['aime', 'aime_pas', 'regle', 'info'].includes(req.body.kind) ? req.body.kind : 'info';
  if (text) db.prepare(`INSERT INTO learnings (blog_id, kind, text, why, source, created_at, created_by) VALUES (?, ?, ?, ?, 'CM', ?, ?)`)
    .run(req.params.blogId, kind, text, String(req.body.why || '').trim() || null, now(), req.user.id);
  res.redirect(back(req, 'apprentissages'));
});
app.post('/clients/:blogId/learnings/:id/archive', auth, clientGuard, (req, res) => {
  db.prepare('UPDATE learnings SET active = 0 WHERE id = ? AND blog_id = ?').run(req.params.id, req.params.blogId);
  res.redirect(back(req, 'apprentissages'));
});

// Export Markdown (compatible Obsidian) de tout ce que l'on sait du client.
app.get('/clients/:blogId/export.md', auth, clientGuard, (req, res) => {
  const brand = getBrand(req.params.blogId); const p = getProfile(brand.blog_id); const ins = latestInsight(brand.blog_id);
  const L = activeLearnings(brand.blog_id); const F = clientFeedback(brand.blog_id, 300).filter((f) => f.is_client);
  const day = (d) => String(d || '').slice(0, 10);
  const md = `---
client: "${brand.label.replace(/"/g, "'")}"
metricool_blog_id: ${brand.blog_id}
exporte_le: ${day(now())}
tags: [client, control-cm]
---
# ${brand.label}

## Fiche écosystème
${PROFILE_FIELDS.map(([k, label]) => `### ${label}\n${String(p[k] || '').trim() || '_à compléter_'}`).join('\n\n')}

## Ce que le client aime
${[...(ins?.data.aime || []).map((x) => `- ${x.point} — _${x.preuve}_`), ...L.filter((l) => l.kind === 'aime').map((l) => `- ${l.text}${l.why ? ` — _${l.why}_` : ''}`)].join('\n') || '_rien encore_'}

## Ce que le client n'aime pas
${[...(ins?.data.aime_pas || []).map((x) => `- ${x.point} — _${x.preuve}_`), ...L.filter((l) => l.kind === 'aime_pas').map((l) => `- ${l.text}${l.why ? ` — _${l.why}_` : ''}`)].join('\n') || '_rien encore_'}

## Règles apprises
${L.filter((l) => ['regle', 'info'].includes(l.kind)).map((l) => `- ${l.text} (${l.source}, ${day(l.created_at)})`).join('\n') || '_aucune_'}

${ins ? `## Dernière analyse de l'historique (${ins.months} mois, ${day(ins.created_at)})\n${ins.data.synthese}\n\n**Recommandations**\n${ins.data.recommandations.map((r) => `- ${r}`).join('\n')}\n` : ''}
## Journal des retours client
${F.map((f) => `- ${day(f.created_at)} · **${f.verdict}**${f.comment ? ` : ${f.comment.replace(/\n/g, ' ')}` : ''}${f.post_text ? `\n  > ${f.post_text.slice(0, 160).replace(/\n/g, ' ')}` : ''}`).join('\n') || '_aucun_'}
`;
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${brand.label.replace(/[^\w\- ]+/g, '').trim() || 'client'}.md"`);
  res.send(md);
});

// ---------- Administration ----------
const ROLES = ['cm', 'responsable', 'admin'];
const INVITE_DAYS = 7;
const baseUrl = (req) => (process.env.DOMAIN ? `https://${process.env.DOMAIN}` : `${req.protocol}://${req.get('host')}`);
const adminCount = () => db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'admin' AND active = 1").get().n;

/** Crée un lien à usage unique (invitation ou réinitialisation) et renvoie son URL. */
function createLink(req, { kind, email, name = null, role: r = null, brands = [], userId = null }) {
  const token = crypto.randomBytes(24).toString('base64url');
  db.prepare(`INSERT INTO invitations (token_hash, kind, email, name, role, brands, user_id, created_by, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(hashToken(token), kind, email, name, r, JSON.stringify(brands), userId, req.user.id, now(),
    new Date(Date.now() + INVITE_DAYS * 864e5).toISOString());
  return `${baseUrl(req)}/invite/${token}`;
}
const findLink = (token) => db.prepare('SELECT * FROM invitations WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?')
  .get(hashToken(String(token)), now());

function renderUsers(req, res, link) {
  const users = db.prepare('SELECT id, name, email, role, active FROM users ORDER BY active DESC, name').all()
    .map((u) => ({ ...u, brands: db.prepare('SELECT blog_id FROM user_brands WHERE user_id = ?').all(u.id).map((x) => x.blog_id) }));
  const invitations = db.prepare("SELECT * FROM invitations WHERE kind = 'invite' AND used_at IS NULL AND expires_at > ? ORDER BY id DESC").all(now());
  res.send(usersPage({ user: req.user, users, invitations, link, brands: db.prepare('SELECT * FROM brands ORDER BY label').all(), flash: res.locals.flash }));
}
app.get('/admin/users', auth, role('admin'), (req, res) => renderUsers(req, res));

// Ajout direct avec mot de passe.
app.post('/admin/users', auth, role('admin'), (req, res) => {
  const { name, email, password, role: r } = req.body;
  if (!ROLES.includes(r) || String(password || '').length < 10) { flash(req, 'Données invalides (mot de passe : 10 caractères min.).'); return res.redirect('/admin/users'); }
  try {
    const u = db.prepare('INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)').run(String(email).toLowerCase().trim(), String(name).trim(), bcrypt.hashSync(password, 12), r);
    for (const b of [].concat(req.body.brands || [])) db.prepare('INSERT OR IGNORE INTO user_brands (user_id, blog_id) VALUES (?, ?)').run(u.lastInsertRowid, b);
    flash(req, `${name} ajouté(e). Transmettez-lui son mot de passe.`);
  } catch { flash(req, 'Cet email existe déjà.'); }
  res.redirect('/admin/users');
});

// Invitation par lien.
app.post('/admin/invitations', auth, role('admin'), (req, res) => {
  const email = String(req.body.email || '').toLowerCase().trim();
  const r = req.body.role;
  if (!email.includes('@') || !ROLES.includes(r)) { flash(req, 'Email ou rôle invalide.'); return res.redirect('/admin/users'); }
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) { flash(req, 'Un compte existe déjà avec cet email.'); return res.redirect('/admin/users'); }
  const link = createLink(req, { kind: 'invite', email, name: String(req.body.name || '').trim() || null, role: r, brands: [].concat(req.body.brands || []) });
  renderUsers(req, res, { email, url: link, kind: 'invite' });
});
app.post('/admin/invitations/:id/revoke', auth, role('admin'), (req, res) => {
  db.prepare('DELETE FROM invitations WHERE id = ? AND used_at IS NULL').run(req.params.id);
  flash(req, 'Invitation annulée.');
  res.redirect('/admin/users');
});

// Gestion d'un membre.
app.post('/admin/users/:id/brands', auth, role('admin'), (req, res) => {
  const list = [].concat(req.body.brands || []);
  db.transaction(() => {
    db.prepare('DELETE FROM user_brands WHERE user_id = ?').run(req.params.id);
    for (const b of list) db.prepare('INSERT OR IGNORE INTO user_brands (user_id, blog_id) VALUES (?, ?)').run(req.params.id, b);
  })();
  flash(req, 'Affectations enregistrées.');
  res.redirect('/admin/users');
});
app.post('/admin/users/:id/role', auth, role('admin'), (req, res) => {
  const u = findUser.get(req.params.id);
  if (!u || !ROLES.includes(req.body.role)) return res.redirect('/admin/users');
  if (u.role === 'admin' && req.body.role !== 'admin' && adminCount() <= 1) { flash(req, 'Il doit rester au moins un admin.'); return res.redirect('/admin/users'); }
  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(req.body.role, u.id);
  flash(req, `Rôle de ${u.name} mis à jour.`);
  res.redirect('/admin/users');
});
app.post('/admin/users/:id/active', auth, role('admin'), (req, res) => {
  const u = findUser.get(req.params.id);
  if (!u) return res.redirect('/admin/users');
  if (u.id === req.user.id) { flash(req, 'Vous ne pouvez pas désactiver votre propre compte.'); return res.redirect('/admin/users'); }
  const active = u.active ? 0 : 1;
  if (!active && u.role === 'admin' && adminCount() <= 1) { flash(req, 'Il doit rester au moins un admin.'); return res.redirect('/admin/users'); }
  db.prepare('UPDATE users SET active = ? WHERE id = ?').run(active, u.id);
  flash(req, `${u.name} ${active ? 'réactivé(e)' : 'désactivé(e) : plus d’accès à l’app'}.`);
  res.redirect('/admin/users');
});
app.post('/admin/users/:id/reset', auth, role('admin'), (req, res) => {
  const u = findUser.get(req.params.id);
  if (!u) return res.redirect('/admin/users');
  const link = createLink(req, { kind: 'reset', email: u.email, userId: u.id });
  renderUsers(req, res, { email: u.email, url: link, kind: 'reset' });
});

// Page publique du lien (création du compte ou nouveau mot de passe).
app.get('/invite/:token', (req, res) => {
  const inv = findLink(req.params.token);
  res.status(inv ? 200 : 410).send(invitePage({ inv }));
});
app.post('/invite/:token', (req, res) => {
  const inv = findLink(req.params.token);
  if (!inv) return res.status(410).send(invitePage({ inv: null }));
  const { password, password2 } = req.body;
  const name = String(req.body.name || inv.name || '').trim();
  if (String(password || '').length < 10) return res.status(400).send(invitePage({ inv, error: 'Mot de passe : 10 caractères minimum.' }));
  if (password !== password2) return res.status(400).send(invitePage({ inv, error: 'Les deux mots de passe ne correspondent pas.' }));
  let uid;
  try {
    db.transaction(() => {
      if (inv.kind === 'reset') {
        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 12), inv.user_id);
        uid = inv.user_id;
      } else {
        if (!name) throw new Error('nom');
        uid = db.prepare('INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)').run(inv.email, name, bcrypt.hashSync(password, 12), inv.role).lastInsertRowid;
        for (const b of JSON.parse(inv.brands || '[]')) db.prepare('INSERT OR IGNORE INTO user_brands (user_id, blog_id) SELECT ?, blog_id FROM brands WHERE blog_id = ?').run(uid, b);
      }
      db.prepare('UPDATE invitations SET used_at = ? WHERE id = ?').run(now(), inv.id);
    })();
  } catch (e) {
    return res.status(400).send(invitePage({ inv, error: e.message === 'nom' ? 'Indiquez votre nom.' : 'Un compte existe déjà avec cet email.' }));
  }
  req.session.uid = uid;
  flash(req, inv.kind === 'reset' ? 'Mot de passe mis à jour.' : 'Bienvenue sur Control CM !');
  res.redirect('/');
});

// Mon compte : changer son mot de passe.
// Point du matin : les points de contrôle urgents de chaque CM, envoyés sur son webhook Slack (jours ouvrés, 8h30 heure de Paris).
function morningText(user) {
  const items = controlIssues(user, { days: 7 }).items.filter((i) => i.level !== 'normale');
  const urgent = items.filter((i) => i.level === 'urgent').length;
  if (!items.length) return `☀️ Point du matin Control : rien d'urgent sur vos posts des 7 prochains jours. ${APP_URL}/controle`;
  const cat = { faute: 'Faute', image: 'Image', texte: 'Texte', client: 'Client', non: 'Non contrôlé' };
  return [`☀️ *Point du matin Control* : ${items.length} point(s) à reprendre, dont ${urgent} urgent(s).`,
    ...items.slice(0, 8).map((i) => `• ${i.level === 'urgent' ? '🔴' : '🟠'} ${cat[i.cat]} · ${i.p.brand_label} · ${String(i.p.publication_date).slice(5, 16).replace('T', ' ')} : ${String(i.fix || i.text).slice(0, 120)} <${APP_URL}/posts/${encodeURIComponent(i.p.id)}|ouvrir>`),
    `Tout voir : ${APP_URL}/controle`].join('\n');
}
async function sendSlack(url, text) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
  if (!r.ok) throw new Error(`Slack : HTTP ${r.status}`);
}
async function morningRound() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'short', hour: '2-digit', minute: '2-digit', year: 'numeric', month: '2-digit', day: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  if (['sam.', 'dim.'].includes(parts.weekday) || minutes < 8 * 60 + 30 || minutes > 11 * 60) return;
  const day = `${parts.year}-${parts.month}-${parts.day}`;
  for (const u of db.prepare("SELECT * FROM users WHERE active = 1 AND slack_webhook LIKE 'https://hooks.slack.com/%'").all()) {
    if (db.prepare('SELECT 1 FROM morning_sent WHERE user_id = ? AND day = ?').get(u.id, day)) continue;
    try { await sendSlack(u.slack_webhook, morningText(u)); db.prepare('INSERT OR IGNORE INTO morning_sent (user_id, day) VALUES (?, ?)').run(u.id, day); }
    catch (e) { console.error('point du matin', u.email, e.message); }
  }
}
setInterval(() => morningRound().catch((e) => console.error('point du matin', e.message)), 10 * 60 * 1000);
app.post('/account/slack', auth, async (req, res) => {
  const url = String(req.body.slack_webhook || '').trim();
  if (url && !/^https:\/\/hooks\.slack\.com\/[\w/-]+$/.test(url)) { flash(req, 'Adresse invalide : elle doit commencer par https://hooks.slack.com/'); return res.redirect('/account'); }
  db.prepare('UPDATE users SET slack_webhook = ? WHERE id = ?').run(url || null, req.user.id);
  if (req.body.test && url) {
    try { await sendSlack(url, morningText({ ...req.user, slack_webhook: url })); flash(req, 'Test envoyé sur Slack.'); }
    catch (e) { flash(req, `Envoi impossible : ${e.message}`); }
  } else flash(req, url ? 'Point du matin activé.' : 'Point du matin désactivé.');
  res.redirect('/account');
});
app.get('/account', auth, (req, res) => res.send(accountPage({ user: req.user, flash: res.locals.flash })));
app.post('/account', auth, (req, res) => {
  const { current, password, password2 } = req.body;
  if (!bcrypt.compareSync(String(current || ''), req.user.password_hash)) return res.status(400).send(accountPage({ user: req.user, error: 'Mot de passe actuel incorrect.' }));
  if (String(password || '').length < 10 || password !== password2) return res.status(400).send(accountPage({ user: req.user, error: 'Nouveau mot de passe : 10 caractères min., identique dans les deux champs.' }));
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 12), req.user.id);
  flash(req, 'Mot de passe modifié.');
  res.redirect('/account');
});

// ---------- Échéances Asana ----------
registerAsana(app, { auth, role, visibleBrands, flash });
registerPe(app, { auth, role, flash, visibleBrands });

app.get('/health', (req, res) => res.json({ ok: true, metricool: DEMO ? 'demo' : 'api', ai: AI_DEMO ? 'demo' : 'claude', images: process.env.FAL_KEY ? 'fal' : 'absent' }));

// Synchronisation automatique toutes les 15 minutes.
const SYNC_MIN = Number(process.env.SYNC_INTERVAL_MINUTES || 15);
if (SYNC_MIN > 0) setInterval(() => syncAll().then(() => learnPending()).then(() => startAutoRecheck()).catch((e) => console.error('sync', e.message)).then(() => syncAllPe()), SYNC_MIN * 60 * 1000);

const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
  console.log(`Control CM sur http://localhost:${port} (Metricool: ${DEMO ? 'démo' : 'API'}, IA: ${AI_DEMO ? 'démo' : 'Claude'})`);
  if (!db.prepare('SELECT COUNT(*) n FROM users').get().n) {
    const { ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME } = process.env;
    if (ADMIN_EMAIL && ADMIN_PASSWORD && ADMIN_PASSWORD.length >= 10) {
      db.prepare("INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, 'admin')")
        .run(ADMIN_EMAIL.toLowerCase().trim(), ADMIN_NAME || 'Admin', bcrypt.hashSync(ADMIN_PASSWORD, 12));
      console.log(`Compte admin ${ADMIN_EMAIL} créé au premier démarrage.`);
    } else {
      setupCode = crypto.randomBytes(4).toString('hex').toUpperCase();
      console.log(`Aucun compte. Ouvrez /setup et saisissez le code d'installation : ${setupCode} (usage unique)`);
    }
  }
  syncBrands().catch((e) => console.error('sync marques', e.message));
});
