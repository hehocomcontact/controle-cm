import 'dotenv/config';
import express from 'express';
import cookieSession from 'cookie-session';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { db, now } from './db.js';
import { updateScheduledPost } from './metricool.js';
import { FAL_KEY, FAL_MODELS, MEDIA_DIR, planRetouch, falEdit, verifyRetouch } from './retouch.js';
import { DEMO, syncAll, syncPosts, syncBrands, fetchScheduled, storePosts, fetchPublished } from './metricool.js';
import { AI_DEMO, analyzePost } from './analyze.js';
import { researchProfile, learnHistory, learnFromFeedback } from './insights.js';
import { runLynx, toolLabel, lastText } from './lynx.js';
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
  job?.done(offset + 1, `${ctx.insight ? 'goûts appris' : 'pas encore d’apprentissage'} · ${ctx.feedback.length} retour(s) · ${ctx.references.length} visuel(s) de référence`);
  const step = (k, state, detail) => { if (!job) return; if (state === 'doing') job.start(map[k], detail); else job.done(map[k], detail); };
  const r = await analyzePost(post, brand, getProfile(post.blog_id), { ...ctx, step });
  db.prepare(`INSERT INTO analyses (post_id, created_at, created_by, model, score, color, blocking, result) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(post.id, now(), userId, r.model, r.score, r.color, r.blocking, JSON.stringify(r));
  if (r.color !== 'vert' && post.status === 'a_controler') db.prepare("UPDATE posts SET status = 'a_corriger' WHERE id = ?").run(post.id);
  return r;
}

// ---------- Posts ----------
app.get('/', auth, (req, res) => {
  const brands = visibleBrands(req.user);
  const ids = brands.map((b) => b.blog_id);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const in7 = new Date(today.getTime() + 7 * 864e5), in14 = new Date(today.getTime() + 14 * 864e5);
  const monday = new Date(today); monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const sunday = new Date(monday.getTime() + 7 * 864e5);
  const ph = ids.map(() => '?').join(',') || "''";
  const rows = ids.length ? db.prepare(`SELECT p.*, b.label AS brand_label, a.score, a.color, a.blocking, a.id AS aid FROM posts p JOIN brands b ON b.blog_id = p.blog_id ${LATEST}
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
  res.send(homePage({ user: req.user, k, todo, days, clientsAttention, feedback, demo: DEMO, aiDemo: AI_DEMO, jobs, flash: res.locals.flash }));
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
  const all = ids.length ? db.prepare(`SELECT p.*, b.label AS brand_label, a.score, a.color, a.blocking, a.id AS aid FROM posts p
    JOIN brands b ON b.blog_id = p.blog_id ${LATEST}
    WHERE p.blog_id IN (${ids.map(() => '?').join(',')}) AND p.publication_date >= ? ${range.to ? 'AND p.publication_date < ?' : ''}
    ORDER BY p.publication_date`).all(...ids, range.from, ...(range.to ? [range.to] : [])) : [];
  const isTodo = (p) => p.client_status === 'refuse' || p.color === 'rouge' || p.unread_notes > 0 || (!p.aid && p.client_status !== 'publie');
  const counts = { all: all.length, todo: all.filter(isTodo).length, unchecked: all.filter((p) => !p.aid && p.client_status !== 'publie').length };
  for (const k of Object.keys(CLIENT_STATUS)) counts[k] = all.filter((p) => p.client_status === k).length;
  const posts = all.filter((p) => (view ? isTodo(p) : cs ? p.client_status === cs : true));
  const jobs = recentJobs({ blogIds: ids, kinds: ['sync', 'analyze_batch'] });
  res.send(dashboard({ user: req.user, posts, brands, brandFilter, clientFilter: cs, view, period, o, range, q: req.query.q || '', counts, demo: DEMO, aiDemo: AI_DEMO, jobs, flash: res.locals.flash }));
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
    const profile = getProfile(post.blog_id);
    const ptext = Object.entries(profile).filter(([, v]) => String(v || '').trim()).map(([k, v]) => `${PROFILE_FIELDS.find(([f]) => f === k)?.[1] || k} : ${v}`).join('\n');
    const pl = await planRetouch({ post, brand, profileText: ptext, learnings: activeLearnings(post.blog_id).slice(0, 30), points, instruction, media });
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
      return { client: b.label, fiche: getProfile(b.blog_id), apprentissages: activeLearnings(b.blog_id).map((l) => ({ type: l.kind, texte: l.text, pourquoi: l.why, source: l.source })),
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
  res.send(postPage({ retouches: db.prepare('SELECT * FROM retouches WHERE post_id = ? ORDER BY id DESC LIMIT 5').all(post.id), falReady: !!FAL_KEY, user: req.user, post, brand, analysis, contestations, log, feedback, jobs, flash: res.locals.flash }));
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
  res.send(planningPage({ user: req.user, brands, brandFilter, posts, monday, week, flash: res.locals.flash }));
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
const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');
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
app.get('/account', auth, (req, res) => res.send(accountPage({ user: req.user, flash: res.locals.flash })));
app.post('/account', auth, (req, res) => {
  const { current, password, password2 } = req.body;
  if (!bcrypt.compareSync(String(current || ''), req.user.password_hash)) return res.status(400).send(accountPage({ user: req.user, error: 'Mot de passe actuel incorrect.' }));
  if (String(password || '').length < 10 || password !== password2) return res.status(400).send(accountPage({ user: req.user, error: 'Nouveau mot de passe : 10 caractères min., identique dans les deux champs.' }));
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 12), req.user.id);
  flash(req, 'Mot de passe modifié.');
  res.redirect('/account');
});

app.get('/health', (req, res) => res.json({ ok: true, metricool: DEMO ? 'demo' : 'api', ai: AI_DEMO ? 'demo' : 'claude', images: process.env.FAL_KEY ? 'fal' : 'absent' }));

// Synchronisation automatique toutes les 15 minutes.
const SYNC_MIN = Number(process.env.SYNC_INTERVAL_MINUTES || 15);
if (SYNC_MIN > 0) setInterval(() => syncAll().then(() => learnPending()).catch((e) => console.error('sync', e.message)), SYNC_MIN * 60 * 1000);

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
