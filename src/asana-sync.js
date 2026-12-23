// Synchro des échéances Asana avec l'avance de programmation Metricool : données, tâches de fond et routes.
import { db, now } from './db.js';
import { startJob, recentJobs } from './jobs.js';
import { fetchScheduled, normalizePost } from './metricool.js';
import { ASANA_READY, ASANA_DEMO, asanaAccount, fetchStageTasks, setDue } from './asana.js';
import { STAGES, DEFAULT_GAP, HORIZON_DAYS, clientKey, coveredUntil, decide, exactBrand, parisToday, suggestBrand, isWorkday } from './asana-rules.js';
import { deadlinesPage } from './views-asana.js';

db.exec(`
CREATE TABLE IF NOT EXISTS asana_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS asana_links (client_key TEXT PRIMARY KEY, blog_id TEXT NOT NULL); -- blog_id vide = client ignoré
CREATE TABLE IF NOT EXISTS asana_rules (blog_id TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS asana_memo (task_gid TEXT PRIMARY KEY, due_on TEXT, covered TEXT);
CREATE TABLE IF NOT EXISTS asana_log (
  id INTEGER PRIMARY KEY, task_gid TEXT NOT NULL, task_name TEXT NOT NULL, blog_id TEXT NOT NULL, old_due TEXT, new_due TEXT,
  covered TEXT, user_id INTEGER, auto INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, undone_at TEXT
);`);

const getSetting = (k, def = null) => { const r = db.prepare('SELECT value FROM asana_settings WHERE key = ?').get(k); return r ? JSON.parse(r.value) : def; };
const setSetting = (k, v) => db.prepare('INSERT INTO asana_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, JSON.stringify(v));

/** Délais de l'agence ; `saved` = faux tant que personne ne les a validés (rien n'est alors écrit dans Asana). */
function agencyRules() {
  const saved = getSetting('rules');
  return { saved: Boolean(saved), rules: saved || { gap: DEFAULT_GAP, ...Object.fromEntries(STAGES.map((s) => [s.id, s.days])) } };
}
const brandRules = (blogId) => JSON.parse(db.prepare('SELECT data FROM asana_rules WHERE blog_id = ?').get(blogId)?.data || '{}');

/** Champs numériques d'un formulaire de délais ; un champ vide est absent du résultat. */
function readRules(body) {
  const out = {};
  for (const k of ['gap', ...STAGES.map((s) => s.id)]) {
    const v = String(body[k] ?? '').trim(); const n = Number(v);
    if (v && Number.isInteger(n) && n >= (k === 'gap' ? 1 : 0) && n <= 120) out[k] = n;
  }
  return out;
}

const allBrands = () => db.prepare('SELECT blog_id, label FROM brands ORDER BY label').all();

/** Associe chaque nom de client Asana à une marque : choix de l'équipe, sinon nom identique. */
function linker(brands) {
  const links = new Map(db.prepare('SELECT * FROM asana_links').all().map((l) => [l.client_key, l.blog_id]));
  const byId = new Map(brands.map((b) => [b.blog_id, b]));
  return (client) => {
    const k = clientKey(client);
    if (links.has(k)) return links.get(k) === '' ? { ignored: true } : { brand: byId.get(links.get(k)) || null };
    return { brand: exactBrand(client, brands) };
  };
}

/** Plan complet à partir du dernier relevé : une ligne par tâche suivie, et les clients à associer. */
function buildPlan() {
  const snap = getSetting('snapshot'); const brands = allBrands(); const link = linker(brands);
  const { rules } = agencyRules(); const today = parisToday();
  const rows = [], unlinked = new Map(), ignored = new Map(), latest = new Map();
  for (const t of snap?.tasks || []) {
    const l = link(t.client);
    if (l.ignored) { ignored.set(clientKey(t.client), t.client); continue; }
    if (!l.brand) { unlinked.set(clientKey(t.client), { client: t.client, suggestion: suggestBrand(t.client, brands)?.blog_id || '' }); continue; }
    // Plusieurs tâches ouvertes pour la même étape : seule la plus récente est le cycle en cours.
    const key = `${l.brand.blog_id}|${t.stage}`; const prev = latest.get(key);
    if (!prev || t.created_at > prev.created_at) latest.set(key, { ...t, brand: l.brand });
  }
  const memo = db.prepare('SELECT due_on, covered FROM asana_memo WHERE task_gid = ?');
  for (const t of latest.values()) {
    const r = { ...rules, ...brandRules(t.brand.blog_id) };
    if (r[t.stage] === undefined) continue;
    const days = snap.days[t.brand.blog_id];
    const covered = days ? coveredUntil(days, today, r.gap ?? DEFAULT_GAP) : undefined;
    rows.push({ ...t, covered, lead: r[t.stage], ...decide({ due: t.due_on, covered, lead: r[t.stage], today, memo: memo.get(t.gid) }) });
  }
  const order = Object.fromEntries(STAGES.map((s, i) => [s.id, i]));
  rows.sort((a, b) => a.brand.label.localeCompare(b.brand.label, 'fr') || order[a.stage] - order[b.stage]);
  return { at: snap?.at, account: snap?.account, rows, unlinked: [...unlinked.values()].sort((a, b) => a.client.localeCompare(b.client, 'fr')), ignored: [...ignored.values()] };
}

/** Relit Asana et l'avance de programmation Metricool des clients associés. */
async function refresh(job) {
  job.start(0); const account = await asanaAccount(); const tasks = await fetchStageTasks(account.workspace); job.done(0, `${tasks.length} tâche(s) de production ouvertes`);
  const link = linker(allBrands());
  const ids = [...new Set(tasks.map((t) => link(t.client).brand?.blog_id).filter(Boolean))];
  const days = {}; let errors = 0;
  job.setUnits(ids.length);
  for (const [i, id] of ids.entries()) {
    job.start(1, `${i + 1}/${ids.length}`);
    try {
      const posts = (await fetchScheduled(id, { pastDays: 0, days: HORIZON_DAYS })).map((p) => normalizePost(p, id));
      // Ni les brouillons (pas encore programmés) ni les stories quotidiennes ne font avancer le planning.
      days[id] = [...new Set(posts.filter((p) => p.publication_date && p.client_status !== 'brouillon' && !/story/i.test(p.post_type || '')).map((p) => p.publication_date.slice(0, 10)))].sort();
    } catch (e) { errors++; console.error('asana, avance Metricool', id, e.message); }
  }
  job.done(1, `${ids.length - errors} client(s)${errors ? `, ${errors} en erreur (laissés tels quels)` : ''}`);
  setSetting('snapshot', { at: now(), account: account.name, tasks, days });
}

/** Écrit dans Asana les échéances des lignes données. */
async function apply(rows, { userId = null, auto = false, onError = () => {} } = {}) {
  let ok = 0;
  for (const r of rows) {
    try {
      await setDue(r.gid, r.due_on, r.target);
      db.transaction(() => {
        db.prepare('INSERT INTO asana_log (task_gid, task_name, blog_id, old_due, new_due, covered, user_id, auto, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(r.gid, r.name, r.brand.blog_id, r.due_on, r.target, r.covered, userId, auto ? 1 : 0, now());
        db.prepare('INSERT INTO asana_memo (task_gid, due_on, covered) VALUES (?, ?, ?) ON CONFLICT(task_gid) DO UPDATE SET due_on = excluded.due_on, covered = excluded.covered').run(r.gid, r.target, r.covered);
        patchSnapshot(r.gid, r.target);
      })();
      ok++;
    } catch (e) { onError(r, e); }
  }
  return ok;
}
function patchSnapshot(gid, due) {
  const snap = getSetting('snapshot'); const t = snap?.tasks.find((x) => x.gid === gid);
  if (t) { t.due_on = due; setSetting('snapshot', snap); }
}

const running = () => db.prepare("SELECT id FROM jobs WHERE kind = 'asana' AND status = 'running'").get()?.id;
const STEPS = ['Lecture des tâches Asana', 'Avance de programmation dans Metricool'];
const startRefresh = (userId) => running() || startJob({ kind: 'asana', label: 'Échéances Asana : actualisation', userId, steps: STEPS }, async (job) => {
  await refresh(job);
  return { message: `${buildPlan().rows.filter((r) => r.status === 'decaler').length} échéance(s) à décaler.`, redirect: '/echeances' };
});

/** Mode automatique : une fois par jour ouvré, entre 6 h et 9 h (Paris). */
function dailyRun() {
  const today = parisToday();
  const hour = Number(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).find((p) => p.type === 'hour').value);
  if (!ASANA_READY || !getSetting('auto', false) || !agencyRules().saved || !isWorkday(today) || hour < 6 || hour >= 9 || getSetting('auto_day') === today || running()) return;
  setSetting('auto_day', today);
  startJob({ kind: 'asana', label: 'Échéances Asana : ajustement du matin', steps: [...STEPS, 'Mise à jour des échéances'] }, async (job) => {
    await refresh(job);
    job.start(2); const rows = buildPlan().rows.filter((r) => r.status === 'decaler'); let ko = 0;
    const ok = await apply(rows, { auto: true, onError: (r, e) => { ko++; console.error('asana', r.name, e.message); } });
    job.done(2, `${ok} décalée(s)${ko ? `, ${ko} en erreur` : ''}`);
    return { message: `${ok} échéance(s) décalée(s).`, redirect: '/echeances' };
  });
}

export function registerAsana(app, { auth, role, visibleBrands, flash }) {
  const lead = role('admin', 'responsable');
  const PATH = '/echeances';

  app.get(PATH, auth, (req, res) => {
    const brands = visibleBrands(req.user); const seen = new Set(brands.map((b) => b.blog_id)); const plan = buildPlan();
    const log = db.prepare(`SELECT l.*, b.label AS brand_label, u.name AS user_name FROM asana_log l LEFT JOIN brands b ON b.blog_id = l.blog_id LEFT JOIN users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT 200`).all().filter((l) => seen.has(l.blog_id)).slice(0, 30);
    const manager = req.user.role !== 'cm';
    res.send(deadlinesPage({ user: req.user, manager, connected: ASANA_READY || ASANA_DEMO, demo: ASANA_DEMO, plan: { ...plan, rows: plan.rows.filter((r) => seen.has(r.brand.blog_id)) },
      brands, filter: String(req.query.vue || ''), agency: agencyRules(), overrides: manager ? Object.fromEntries(brands.map((b) => [b.blog_id, brandRules(b.blog_id)])) : {},
      auto: getSetting('auto', false), log, jobs: recentJobs({ kinds: ['asana'] }), flash: res.locals.flash }));
  });

  app.post(`${PATH}/actualiser`, auth, (req, res) => {
    if (!ASANA_READY && !ASANA_DEMO) { flash(req, 'Asana n’est pas encore connecté.'); return res.redirect(PATH); }
    res.redirect(`${PATH}?job=${startRefresh(req.user.id)}`);
  });

  app.post(`${PATH}/appliquer`, auth, (req, res) => {
    if (!agencyRules().saved) { flash(req, 'Enregistrez d’abord les délais de l’agence.'); return res.redirect(PATH); }
    if (running()) { flash(req, 'Une mise à jour est déjà en cours.'); return res.redirect(PATH); }
    // Chaque case porte « tâche|date affichée » : on n'écrit que ce que la personne a vu.
    const picked = new Set([].concat(req.body.ids || []));
    const seen = new Set(visibleBrands(req.user).map((b) => b.blog_id));
    const rows = buildPlan().rows.filter((r) => ['decaler', 'manuel'].includes(r.status) && seen.has(r.brand.blog_id) && picked.has(`${r.gid}|${r.target}`));
    if (!rows.length) { flash(req, 'Cochez au moins une échéance.'); return res.redirect(PATH); }
    const userId = req.user.id;
    const id = startJob({ kind: 'asana', label: `Échéances Asana : ${rows.length} à décaler`, userId, steps: ['Mise à jour des échéances'] }, async (job) => {
      job.start(0); const errors = [];
      const ok = await apply(rows, { userId, onError: (r, e) => errors.push(`${r.name} : ${e.message}`) });
      for (const e of errors.slice(0, 10)) job.fail(job.add(e.slice(0, 160)));
      if (!ok) throw new Error('Aucune échéance n’a pu être modifiée.');
      job.done(0, `${ok} décalée(s)${errors.length ? `, ${errors.length} en erreur` : ''}`);
      return { message: `${ok} échéance(s) décalée(s).`, redirect: PATH };
    });
    res.redirect(`${PATH}?job=${id}`);
  });

  app.post(`${PATH}/annuler/:id`, auth, async (req, res) => {
    const l = db.prepare('SELECT * FROM asana_log WHERE id = ? AND undone_at IS NULL').get(req.params.id);
    if (!l || !visibleBrands(req.user).some((b) => b.blog_id === l.blog_id)) return res.status(404).send('Introuvable');
    // La mémoire garde la date posée par l'app : la tâche passe donc en « modifiée à la main » et n'est pas redécalée aussitôt.
    try { await setDue(l.task_gid, l.new_due, l.old_due); db.prepare('UPDATE asana_log SET undone_at = ? WHERE id = ?').run(now(), l.id); patchSnapshot(l.task_gid, l.old_due); flash(req, 'Ancienne échéance rétablie dans Asana.'); }
    catch (e) { flash(req, `Annulation impossible : ${e.message}`); }
    res.redirect(PATH);
  });

  app.post(`${PATH}/delais`, auth, lead, (req, res) => {
    const rules = readRules(req.body);
    if (!STAGES.some((s) => rules[s.id] !== undefined)) { flash(req, 'Indiquez le délai d’au moins une étape.'); return res.redirect(PATH); }
    setSetting('rules', { gap: DEFAULT_GAP, ...rules });
    flash(req, 'Délais enregistrés, les échéances proposées sont recalculées.');
    res.redirect(PATH);
  });
  app.post(`${PATH}/delais/:blogId`, auth, lead, (req, res) => {
    if (!visibleBrands(req.user).some((b) => b.blog_id === req.params.blogId)) return res.status(404).send('Client introuvable');
    const rules = readRules(req.body);
    if (Object.keys(rules).length) db.prepare('INSERT INTO asana_rules (blog_id, data) VALUES (?, ?) ON CONFLICT(blog_id) DO UPDATE SET data = excluded.data').run(req.params.blogId, JSON.stringify(rules));
    else db.prepare('DELETE FROM asana_rules WHERE blog_id = ?').run(req.params.blogId);
    flash(req, 'Délais du client enregistrés.');
    res.redirect(PATH);
  });
  app.post(`${PATH}/auto`, auth, lead, (req, res) => {
    const on = req.body.auto === '1';
    if (on && !(ASANA_READY && agencyRules().saved)) flash(req, 'Connectez Asana et enregistrez les délais avant d’activer le mode automatique.');
    else { setSetting('auto', on); flash(req, on ? 'Mode automatique activé : ajustement chaque matin ouvré.' : 'Mode automatique coupé.'); }
    res.redirect(PATH);
  });
  app.post(`${PATH}/associer`, auth, lead, (req, res) => {
    const names = [].concat(req.body.client || []), ids = [].concat(req.body.blog || []); const known = new Set(allBrands().map((b) => b.blog_id)); let n = 0;
    const save = db.prepare('INSERT INTO asana_links (client_key, blog_id) VALUES (?, ?) ON CONFLICT(client_key) DO UPDATE SET blog_id = excluded.blog_id');
    names.forEach((name, i) => {
      const v = ids[i] === '-' ? '' : ids[i];
      if (clientKey(name) && (v === '' ? ids[i] === '-' : known.has(v))) { save.run(clientKey(name), v); n++; }
    });
    flash(req, `${n} client(s) associé(s).`);
    res.redirect(n && (ASANA_READY || ASANA_DEMO) ? `${PATH}?job=${startRefresh(req.user.id)}` : PATH);
  });
  app.post(`${PATH}/reprendre`, auth, lead, (req, res) => {
    db.prepare('DELETE FROM asana_links WHERE client_key = ?').run(clientKey(req.body.client));
    res.redirect(PATH);
  });

  setInterval(() => { try { dailyRun(); } catch (e) { console.error('asana', e.message); } }, 10 * 60 * 1000);
}
