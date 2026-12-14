import 'dotenv/config';
import express from 'express';
import cookieSession from 'cookie-session';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { db, now } from './db.js';
import { DEMO, syncAll, syncPosts, syncBrands } from './metricool.js';
import { AI_DEMO, analyzePost } from './analyze.js';
import { dashboard, loginPage, setupPage, postPage, clientsPage, clientPage, usersPage, invitePage, accountPage, PROFILE_FIELDS, POST_STATUS } from './views.js';

const app = express();
app.set('trust proxy', 1);
app.use(express.urlencoded({ extended: false }));
app.use((req, res, next) => { req.body ??= {}; next(); });
app.use(express.static(new URL('../public', import.meta.url).pathname));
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
const auth = (req, res, next) => (req.user ? next() : res.redirect('/login'));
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

// ---------- Posts ----------
const LATEST = `LEFT JOIN analyses a ON a.id = (SELECT id FROM analyses WHERE post_id = p.id ORDER BY id DESC LIMIT 1)`;

app.get('/', auth, (req, res) => {
  const brands = visibleBrands(req.user);
  const brandFilter = brands.some((b) => b.blog_id === req.query.brand) ? req.query.brand : '';
  const ids = brandFilter ? [brandFilter] : brands.map((b) => b.blog_id);
  const posts = ids.length ? db.prepare(`SELECT p.*, b.label AS brand_label, a.score, a.color, a.blocking FROM posts p
    JOIN brands b ON b.blog_id = p.blog_id ${LATEST}
    WHERE p.blog_id IN (${ids.map(() => '?').join(',')}) AND (p.publication_date IS NULL OR p.publication_date >= ?)
    ORDER BY p.publication_date`).all(...ids, new Date(Date.now() - 864e5).toISOString().slice(0, 19)) : [];
  res.send(dashboard({ user: req.user, posts, brands, brandFilter, demo: DEMO, aiDemo: AI_DEMO, flash: res.locals.flash }));
});

app.post('/sync', auth, async (req, res) => {
  try {
    await syncBrands();
    const brands = visibleBrands(req.user).filter((b) => !req.body.brand || b.blog_id === req.body.brand);
    let n = 0; for (const b of brands) n += await syncPosts(b.blog_id);
    flash(req, `${n} post(s) synchronisé(s) depuis Metricool.`);
  } catch (e) { flash(req, `Erreur de synchronisation : ${e.message}`); }
  res.redirect('/' + (req.body.brand ? `?brand=${encodeURIComponent(req.body.brand)}` : ''));
});

function loadPost(req, res) {
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!post || !canSee(req.user, post.blog_id)) { res.status(404).send('Post introuvable'); return null; }
  return post;
}
const getProfile = (blogId) => JSON.parse(db.prepare('SELECT data FROM client_profiles WHERE blog_id = ?').get(blogId)?.data || '{}');
const insertAnalysis = db.prepare(`INSERT INTO analyses (post_id, created_at, created_by, model, score, color, blocking, result)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);

async function runAnalysis(post, userId) {
  const brand = db.prepare('SELECT * FROM brands WHERE blog_id = ?').get(post.blog_id);
  const r = await analyzePost(post, brand, getProfile(post.blog_id));
  insertAnalysis.run(post.id, now(), userId, r.model, r.score, r.color, r.blocking, JSON.stringify(r));
  if (r.color !== 'vert' && post.status === 'a_controler') db.prepare("UPDATE posts SET status = 'a_corriger' WHERE id = ?").run(post.id);
  return r;
}

app.get('/posts/:id', auth, (req, res) => {
  const post = loadPost(req, res); if (!post) return;
  const brand = db.prepare('SELECT * FROM brands WHERE blog_id = ?').get(post.blog_id);
  const analysis = db.prepare('SELECT * FROM analyses WHERE post_id = ? ORDER BY id DESC LIMIT 1').get(post.id);
  const contestations = analysis ? db.prepare('SELECT c.*, u.name AS user_name FROM contestations c LEFT JOIN users u ON u.id = c.user_id WHERE analysis_id = ?').all(analysis.id) : [];
  const log = db.prepare('SELECT l.*, u.name AS user_name FROM status_log l LEFT JOIN users u ON u.id = l.user_id WHERE post_id = ? ORDER BY l.id DESC').all(post.id);
  res.send(postPage({ user: req.user, post, brand, analysis, contestations, log, flash: res.locals.flash }));
});

app.post('/posts/:id/analyze', auth, async (req, res) => {
  const post = loadPost(req, res); if (!post) return;
  try { const r = await runAnalysis(post, req.user.id); flash(req, `Analyse terminée : ${r.score}/100 (${r.color}).`); }
  catch (e) { flash(req, `Analyse impossible : ${e.message}`); }
  res.redirect(`/posts/${encodeURIComponent(post.id)}`);
});

app.post('/analyze-pending', auth, async (req, res) => {
  const ids = visibleBrands(req.user).map((b) => b.blog_id).filter((id) => !req.body.brand || id === req.body.brand);
  const pending = ids.length ? db.prepare(`SELECT p.* FROM posts p WHERE p.blog_id IN (${ids.map(() => '?').join(',')})
    AND NOT EXISTS (SELECT 1 FROM analyses a WHERE a.post_id = p.id) LIMIT 20`).all(...ids) : [];
  let ok = 0, ko = 0;
  for (const p of pending) { try { await runAnalysis(p, req.user.id); ok++; } catch { ko++; } }
  flash(req, `${ok} post(s) analysé(s)${ko ? `, ${ko} en erreur` : ''}.`);
  res.redirect('/' + (req.body.brand ? `?brand=${encodeURIComponent(req.body.brand)}` : ''));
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
  flash(req, 'Contestation enregistrée, elle sera revue lors de la revue mensuelle.');
  res.redirect(`/posts/${encodeURIComponent(post.id)}`);
});

// ---------- Fiches clients ----------
app.get('/clients', auth, (req, res) => {
  const brands = visibleBrands(req.user).map((b) => {
    const row = db.prepare('SELECT * FROM client_profiles WHERE blog_id = ?').get(b.blog_id);
    const data = JSON.parse(row?.data || '{}');
    const filled = PROFILE_FIELDS.filter(([k]) => String(data[k] || '').trim()).length;
    return { ...b, updated_at: row?.updated_at, completion: Math.round((filled / PROFILE_FIELDS.length) * 100) };
  });
  res.send(clientsPage({ user: req.user, brands }));
});
app.get('/clients/:blogId', auth, (req, res) => {
  if (!canSee(req.user, req.params.blogId)) return res.status(404).send('Client introuvable');
  const brand = db.prepare('SELECT * FROM brands WHERE blog_id = ?').get(req.params.blogId);
  res.send(clientPage({ user: req.user, brand, profile: getProfile(brand.blog_id), flash: res.locals.flash }));
});
app.post('/clients/:blogId', auth, (req, res) => {
  if (!canSee(req.user, req.params.blogId)) return res.status(404).send('Client introuvable');
  const data = Object.fromEntries(PROFILE_FIELDS.map(([k]) => [k, String(req.body[k] || '').slice(0, 4000)]));
  db.prepare(`INSERT INTO client_profiles (blog_id, data, updated_at, updated_by) VALUES (?, ?, ?, ?)
    ON CONFLICT(blog_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(req.params.blogId, JSON.stringify(data), now(), req.user.id);
  flash(req, 'Fiche enregistrée.');
  res.redirect(`/clients/${encodeURIComponent(req.params.blogId)}`);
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

app.get('/health', (req, res) => res.json({ ok: true, metricool: DEMO ? 'demo' : 'api', ai: AI_DEMO ? 'demo' : 'claude' }));

// Synchronisation automatique toutes les 15 minutes.
const SYNC_MIN = Number(process.env.SYNC_INTERVAL_MINUTES || 15);
if (SYNC_MIN > 0) setInterval(() => syncAll().catch((e) => console.error('sync', e.message)), SYNC_MIN * 60 * 1000);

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
