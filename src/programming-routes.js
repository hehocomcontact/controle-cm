// Écrans et actions « Programmation » : lots de posts à envoyer dans Metricool, responsable de chaque post,
// date et passage de brouillon à programmé.
import { db, now } from './db.js';
import { createPost, fetchPost, fetchApprovalConfig, sendToReview, updateScheduledPost, storePosts, syncPosts, DEMO } from './metricool.js';
import { startJob, recentJobs, runningJob } from './jobs.js';
import { isAllowed, storeFile } from './studio.js';
import { cleanNetwork, cleanFormat, checkRow, buildPost, matchMedia, readPasted, validDate, validTime, localNow } from './programming.js';
import { programmingListPage, programmingPage, reviewPage } from './views-programming.js';
import fs from 'node:fs';

db.exec(`
CREATE TABLE IF NOT EXISTS post_assignees (post_id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, assigned_by INTEGER, assigned_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS programming_batches (id INTEGER PRIMARY KEY, blog_id TEXT NOT NULL, label TEXT NOT NULL, asset_ids TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, created_by INTEGER);
CREATE TABLE IF NOT EXISTS programming_rows (id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL REFERENCES programming_batches(id) ON DELETE CASCADE, data TEXT NOT NULL, assignee INTEGER,
  statut TEXT NOT NULL DEFAULT 'pret', -- pret | envoi | brouillon | programme | inconnu
  metricool_id TEXT, error TEXT, sent_at TEXT, sent_by INTEGER);
CREATE INDEX IF NOT EXISTS programming_rows_batch ON programming_rows(batch_id);
`);
// Un envoi coupé par un redémarrage : on ne sait pas si Metricool a reçu le post, donc jamais de renvoi automatique.
const UNKNOWN = 'Envoi interrompu : vérifiez dans Metricool si le post existe avant de le renvoyer.';
db.prepare("UPDATE programming_rows SET statut = 'inconnu', error = ? WHERE statut = 'envoi'").run(UNKNOWN);

// ---------- Responsable d'un post ----------
/** Comptes qui peuvent être responsables d'un client. */
export const assignableUsers = (blogId) => db.prepare(`SELECT u.id, u.name FROM users u WHERE u.active = 1
  AND (u.role <> 'cm' OR EXISTS (SELECT 1 FROM user_brands ub WHERE ub.user_id = u.id AND ub.blog_id = ?)) ORDER BY u.name`).all(blogId);
export const postAssignee = (postId) => db.prepare('SELECT u.id, u.name FROM post_assignees pa JOIN users u ON u.id = pa.user_id WHERE pa.post_id = ?').get(postId) || null;
const setAssignee = (postId, userId, by) => (userId
  ? db.prepare(`INSERT INTO post_assignees (post_id, user_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(post_id) DO UPDATE SET user_id = excluded.user_id, assigned_by = excluded.assigned_by, assigned_at = excluded.assigned_at`).run(String(postId), userId, by, now())
  : db.prepare('DELETE FROM post_assignees WHERE post_id = ?').run(String(postId)));
/** Ajoute assignee_id et assignee_name à une liste de posts. */
export function withAssignees(posts) {
  const by = new Map(db.prepare('SELECT pa.post_id, u.id, u.name FROM post_assignees pa JOIN users u ON u.id = pa.user_id').all().map((r) => [r.post_id, r]));
  return posts.map((p) => ({ ...p, assignee_id: by.get(p.id)?.id || null, assignee_name: by.get(p.id)?.name || null }));
}
/** Posts d'une personne : ceux qui lui sont assignés, sinon ceux qu'elle a créés dans Metricool. */
export function minePosts(user, posts) {
  const email = String(user.email || '').toLowerCase();
  return withAssignees(posts).filter((p) => (p.assignee_id ? p.assignee_id === user.id : String(p.author || '').toLowerCase() === email));
}

export function registerProgramming(app, { auth, upload, flash, backTo, visibleBrands, canSee, getBrand, getPlan, savePlan, brandNets, assetRow, clientAssets, registerFile, describeAndSave, APP_URL }) {
  const list = (v) => [].concat(v ?? []);
  const parseRow = (r) => (r ? { ...r, data: JSON.parse(r.data) } : null);
  const getBatch = (id) => { const b = db.prepare('SELECT * FROM programming_batches WHERE id = ?').get(id); return b ? { ...b, asset_ids: JSON.parse(b.asset_ids) } : null; };
  const getRow = (id) => parseRow(db.prepare('SELECT * FROM programming_rows WHERE id = ?').get(id));
  const batchRows = (id) => db.prepare('SELECT * FROM programming_rows WHERE batch_id = ?').all(id).map(parseRow)
    .sort((a, b) => `${a.data.date || '9'}${a.data.heure}`.localeCompare(`${b.data.date || '9'}${b.data.heure}`) || a.id - b.id);
  const guard = (req, res, next) => { const b = getBatch(req.params.id); if (!b || !canSee(req.user, b.blog_id)) return res.status(404).send('Lot introuvable'); req.batch = b; next(); };
  const addRow = (batchId, data, assignee) => db.prepare('INSERT INTO programming_rows (batch_id, data, assignee) VALUES (?, ?, ?)').run(batchId, JSON.stringify(data), assignee || null);
  const assetsByIds = (blogId, ids) => ids.map((id) => assetRow(db.prepare('SELECT * FROM media_assets WHERE id = ? AND blog_id = ?').get(id, blogId))).filter(Boolean);
  const pickUser = (blogId, id) => assignableUsers(blogId).find((u) => u.id === Number(id))?.id || null;

  /** Contrôles d'une ligne, plus un simple avertissement si le client a déjà un post au même moment. */
  function rowState(row, brand) {
    const d = row.data; const media = assetsByIds(brand.blog_id, d.asset_ids);
    const checks = checkRow(d, { media, networks: brandNets(brand), timezone: brand.timezone });
    const same = d.date ? db.prepare("SELECT publication_date, networks FROM posts WHERE blog_id = ? AND substr(publication_date, 1, 10) = ? AND id <> COALESCE(?, '')").all(brand.blog_id, d.date, row.metricool_id)
      .find((p) => JSON.parse(p.networks || '[]').some((n) => d.reseaux.includes(n))) : null;
    return { media, checks, warn: same ? `Déjà un post ce jour-là à ${same.publication_date.slice(11, 16)} sur ${JSON.parse(same.networks).join(', ')}` : '' };
  }

  // ---------- Lots ----------
  app.get('/programmation', auth, (req, res) => {
    const brands = visibleBrands(req.user); const ids = brands.map((b) => b.blog_id); const ph = ids.map(() => '?').join(',');
    const batches = ids.length ? db.prepare(`SELECT pb.*, b.label AS brand_label, u.name AS author, COUNT(r.id) n, SUM(r.statut IN ('brouillon','programme')) sent
      FROM programming_batches pb JOIN brands b ON b.blog_id = pb.blog_id LEFT JOIN users u ON u.id = pb.created_by LEFT JOIN programming_rows r ON r.batch_id = pb.id
      WHERE pb.blog_id IN (${ph}) GROUP BY pb.id ORDER BY pb.id DESC LIMIT 100`).all(...ids) : [];
    const plans = ids.length ? db.prepare(`SELECT e.id, e.blog_id, e.month, e.data FROM editorial_plans e WHERE e.blog_id IN (${ph}) ORDER BY e.id DESC LIMIT 100`).all(...ids)
      .map((p) => ({ id: p.id, blog_id: p.blog_id, month: p.month, n: JSON.parse(p.data).posts.filter((x) => !['envoye', 'ecarte'].includes(x.statut)).length })).filter((p) => p.n) : [];
    res.send(programmingListPage({ user: req.user, brands, batches, plans, brand: ids.includes(req.query.brand) ? req.query.brand : '', jobs: recentJobs({ blogIds: ids, kinds: ['programming'] }), flash: res.locals.flash }));
  });

  app.post('/programmation', auth, upload.array('files', 50), (req, res) => {
    const blogId = String(req.body.blog_id || ''); const brand = getBrand(blogId); const uid = req.user.id;
    const files = (req.files || []).filter((f) => isAllowed(f.mimetype));
    const refuse = (msg) => { for (const f of req.files || []) fs.rmSync(f.path, { force: true }); flash(req, msg); res.redirect('/programmation'); };
    if (!brand || !canSee(req.user, blogId)) return refuse('Choisissez un client.');
    const pasted = String(req.body.pasted || '').trim();
    const plan = req.body.plan_id ? getPlan(req.body.plan_id) : null;
    if (plan && plan.blog_id !== blogId) return refuse('Ce planning appartient à un autre client.');
    if (!plan && !pasted) return refuse('Choisissez un planning ou collez votre PE.');
    if (!plan && pasted.length > 60000) return refuse('Planning trop long : collez un mois à la fois.');
    for (const f of req.files || []) if (!files.includes(f)) fs.rmSync(f.path, { force: true });
    const useLibrary = req.body.use_library === '1'; const assignee = pickUser(blogId, req.body.assignee) || uid;

    const id = startJob({ kind: 'programming', label: `Préparation des posts · ${brand.label}`, blogId, userId: uid, units: 1 + files.length,
      steps: ['Rangement et description des visuels', 'Lecture du planning et association des visuels'] }, async (job) => {
      const ids = []; const failed = [];
      if (files.length) job.start(0); else job.skip(0, 'aucun nouveau visuel');
      for (const [i, f] of files.entries()) {
        job.start(0, `${i + 1}/${files.length} · ${f.originalname.slice(0, 50)}`);
        try {
          // multer lit les noms de fichiers en latin1 : on rétablit les accents.
          const name = Buffer.from(f.originalname, 'latin1').toString('utf8');
          const aid = Number(await registerFile(blogId, { ...storeFile(blogId, { tmpPath: f.path, mime: f.mimetype }), mime: f.mimetype }, name, uid));
          ids.push(aid); await describeAndSave(aid).catch((e) => console.error('description visuel', e.message));
        } catch (e) { failed.push(f.originalname); }
      }
      if (files.length) job[failed.length ? 'fail' : 'done'](0, failed.length ? `non rangé(s) : ${failed.join(', ').slice(0, 120)}` : `${ids.length} visuel(s)`);
      if (useLibrary) ids.push(...clientAssets(blogId).filter((a) => !a.used && !ids.includes(a.id)).slice(0, 60).map((a) => a.id));
      job.start(1);
      const assets = assetsByIds(blogId, ids);
      const rows = plan
        ? await matchMedia({ brand, assets, rows: plan.data.posts.filter((p) => !['envoye', 'ecarte'].includes(p.statut)).map((p) => ({ date: p.date, heure: p.heure, reseaux: [cleanNetwork(p.reseau)], format: cleanFormat(p.format),
          titre: p.titre, texte: p.texte, brief: p.brief_visuel, asset_ids: [], note: '', plan: { id: plan.id, item: p.id } })) })
        : await readPasted({ brand, networks: brandNets(brand), pasted, assets });
      if (!rows.length) throw new Error('Aucun post trouvé dans ce planning.');
      const bid = db.transaction(() => {
        const b = db.prepare('INSERT INTO programming_batches (blog_id, label, asset_ids, created_at, created_by) VALUES (?, ?, ?, ?, ?)')
          .run(blogId, plan ? `Planning ${plan.month}` : 'PE collé', JSON.stringify(ids), now(), uid).lastInsertRowid;
        for (const r of rows) addRow(b, r, assignee);
        return b;
      })();
      job.done(1, `${rows.length} post(s), ${rows.filter((r) => r.asset_ids.length).length} avec visuel`);
      return { redirect: `/programmation/${bid}` };
    });
    res.redirect(`/programmation?job=${id}`);
  });

  app.get('/programmation/:id', auth, guard, (req, res) => {
    const b = req.batch; const brand = getBrand(b.blog_id);
    const rows = batchRows(b.id).map((r) => ({ ...r, ...rowState(r, brand) }));
    const used = rows.flatMap((r) => r.data.asset_ids);
    const assets = assetsByIds(b.blog_id, [...new Set([...b.asset_ids, ...used, ...clientAssets(b.blog_id).slice(0, 60).map((a) => a.id)])]);
    res.send(programmingPage({ user: req.user, batch: b, brand, rows, assets, networks: brandNets(brand), users: assignableUsers(b.blog_id), demo: DEMO,
      jobs: recentJobs({ kinds: ['programming_send'] }).filter((j) => j.post_id === `lot-${b.id}`), flash: res.locals.flash }));
  });
  app.post('/programmation/:id/lignes', auth, guard, (req, res) => {
    const r = addRow(req.batch.id, { date: '', heure: '12:00', reseaux: [], format: 'post', titre: 'Nouveau post', texte: '', asset_ids: [], note: '' }, pickUser(req.batch.blog_id, req.user.id));
    res.redirect(`/programmation/${req.batch.id}#ligne-${r.lastInsertRowid}`);
  });
  app.post('/programmation/:id/supprimer', auth, guard, (req, res) => {
    if (runningJob('programming_send', `lot-${req.batch.id}`)) { flash(req, 'Un envoi est en cours, attendez qu’il se termine.'); return res.redirect(`/programmation/${req.batch.id}`); }
    db.prepare('DELETE FROM programming_batches WHERE id = ?').run(req.batch.id);
    flash(req, 'Lot supprimé dans Control. Les posts déjà envoyés restent dans Metricool.'); res.redirect('/programmation');
  });

  // Enregistrement automatique d'une ligne (appelé par la page à chaque modification).
  app.post('/programmation/:id/lignes/:row', auth, guard, (req, res) => {
    const row = getRow(req.params.row); const b = req.body; const brand = getBrand(req.batch.blog_id);
    if (!row || row.batch_id !== req.batch.id) return res.status(404).json({ error: 'Ligne introuvable' });
    if (row.statut !== 'pret') return res.status(409).json({ error: 'Ce post est déjà parti dans Metricool.' });
    const wanted = String(b.asset_ids || '').split(',').map(Number).filter(Boolean);
    const data = { ...row.data, date: validDate(b.date) ? b.date : '', heure: validTime(b.heure) ? b.heure : '', format: cleanFormat(b.format),
      reseaux: [...new Set(list(b.reseaux).map(cleanNetwork))].filter((n) => brandNets(brand).includes(n)),
      texte: String(b.texte ?? '').replace(/\r\n/g, '\n').slice(0, 5000), asset_ids: assetsByIds(brand.blog_id, [...new Set(wanted)]).map((a) => a.id) };
    const saved = db.prepare("UPDATE programming_rows SET data = ?, assignee = ?, error = NULL WHERE id = ? AND statut = 'pret'").run(JSON.stringify(data), pickUser(brand.blog_id, b.assignee), row.id);
    if (!saved.changes) return res.status(409).json({ error: 'Ce post est déjà parti dans Metricool.' });
    const { checks, warn } = rowState({ ...row, data }, brand);
    res.json({ ...checks, warn });
  });
  app.post('/programmation/:id/lignes/:row/supprimer', auth, guard, (req, res) => {
    db.prepare("DELETE FROM programming_rows WHERE id = ? AND batch_id = ? AND statut IN ('pret', 'inconnu')").run(req.params.row, req.batch.id);
    res.redirect(`/programmation/${req.batch.id}`);
  });
  app.post('/programmation/:id/lignes/:row/reprendre', auth, guard, (req, res) => {
    db.prepare("UPDATE programming_rows SET statut = 'pret', error = NULL WHERE id = ? AND batch_id = ? AND statut = 'inconnu'").run(req.params.row, req.batch.id);
    res.redirect(`/programmation/${req.batch.id}#ligne-${req.params.row}`);
  });

  // Envoi dans Metricool, uniquement sur clic : ?mode=brouillon ou ?mode=programmer.
  app.post('/programmation/:id/envoyer', auth, guard, (req, res) => {
    const batch = req.batch; const brand = getBrand(batch.blog_id); const uid = req.user.id; const here = `/programmation/${batch.id}`;
    const mode = req.query.mode === 'programmer' ? 'programmer' : 'brouillon'; const draft = mode === 'brouillon';
    const ids = list(req.body.ids).map(Number);
    const picked = batchRows(batch.id).filter((r) => ids.includes(r.id) && r.statut === 'pret');
    const blocked = (r) => { const { checks } = rowState(r, brand); return draft ? checks.draft : [...checks.draft, ...checks.program]; };
    const ready = picked.filter((r) => !blocked(r).length);
    if (!ready.length) { flash(req, picked.length ? 'Aucun des posts cochés n’est complet : voyez ce qui manque sur chaque ligne.' : 'Cochez au moins un post.'); return res.redirect(here); }
    const skipped = picked.length - ready.length;
    const jid = startJob({ kind: 'programming_send', label: `${draft ? 'Brouillons' : 'Programmation'} Metricool · ${ready.length} post(s) · ${brand.label}`, blogId: batch.blog_id, postId: `lot-${batch.id}`, userId: uid, units: ready.length,
      steps: ready.map((r) => `${r.data.date} ${r.data.heure} · ${r.data.reseaux.join(', ')} · ${r.data.titre}`) }, async (job) => {
      let ok = 0;
      for (const [i, { id }] of ready.entries()) {
        const row = getRow(id); const missing = row ? blocked(row) : ['ligne supprimée'];
        if (missing.length) { job.skip(i, missing[0]); continue; }
        // Réservation : une même ligne ne peut pas partir deux fois (double clic, deux onglets).
        if (!db.prepare("UPDATE programming_rows SET statut = 'envoi', error = NULL WHERE id = ? AND statut = 'pret'").run(id).changes) { job.skip(i, 'déjà envoyé'); continue; }
        job.start(i);
        const media = assetsByIds(batch.blog_id, row.data.asset_ids);
        try {
          const out = await createPost(batch.blog_id, buildPost(row.data, { mediaUrls: media.map((m) => APP_URL + m.url), hasVideo: media.some((m) => m.kind === 'video'), timezone: brand.timezone, draft }));
          const mid = out?.id != null ? String(out.id) : null;
          db.prepare('UPDATE programming_rows SET statut = ?, metricool_id = ?, sent_at = ?, sent_by = ? WHERE id = ?').run(draft ? 'brouillon' : 'programme', mid, now(), uid, id);
          if (mid && row.assignee) setAssignee(mid, row.assignee, uid);
          for (const m of media) db.prepare('UPDATE media_assets SET used = 1 WHERE id = ?').run(m.id);
          const plan = row.data.plan && getPlan(row.data.plan.id); const item = plan?.data.posts.find((p) => p.id === row.data.plan.item);
          if (item) { Object.assign(item, { statut: 'envoye', metricool_id: mid || 'ok', sent_at: now(), sent_by: uid, error: null }); savePlan(plan); }
          ok++; job.done(i, out?.demo ? 'mode démo : rien envoyé' : draft ? 'brouillon créé' : 'programmé');
        } catch (e) {
          db.prepare('UPDATE programming_rows SET statut = ?, error = ? WHERE id = ?').run(e.sent ? 'inconnu' : 'pret', e.sent ? `${UNKNOWN} (${e.message.slice(0, 160)})` : e.message.slice(0, 300), id);
          job.fail(i, e.message.slice(0, 140));
        }
      }
      syncPosts(batch.blog_id).catch((e) => console.error('sync après programmation', e.message));
      return { message: `${ok} post(s) envoyé(s).`, redirect: here };
    });
    if (skipped) flash(req, `${skipped} post(s) coché(s) laissé(s) de côté car incomplets.`);
    res.redirect(`${here}?job=${jid}`);
  });

  // ---------- Posts déjà dans Metricool ----------
  const log = (post, uid, text) => db.prepare('INSERT INTO status_log (post_id, user_id, status, comment, created_at) VALUES (?, ?, ?, ?, ?)').run(post.id, uid, post.status, text, now());
  const visiblePost = (user, id) => { const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(String(id)); return p && canSee(user, p.blog_id) ? p : null; };

  app.post('/posts/assigner', auth, (req, res) => {
    const back = backTo(req, '/posts'); const target = Number(req.body.user_id) || null; let n = 0, refused = 0;
    if (!req.body.user_id) { flash(req, 'Choisissez à qui assigner les posts.'); return res.redirect(back); }
    for (const id of list(req.body.ids).slice(0, 200)) {
      const post = visiblePost(req.user, id); if (!post) continue;
      if (target && !pickUser(post.blog_id, target)) { refused++; continue; }
      setAssignee(post.id, target, req.user.id); n++;
    }
    flash(req, `${n} post(s) ${target ? 'assigné(s)' : 'sans responsable'}.${refused ? ` ${refused} ignoré(s) : cette personne ne suit pas le client.` : ''}`);
    res.redirect(back);
  });

  const isOut = (raw) => (raw.providers || []).some((x) => ['PUBLISHED', 'PUBLISHING', 'AWAITING_CONFIRMATION'].includes(x.status));

  /** Change la date et/ou l'état d'un post dans Metricool, à partir de sa version la plus récente. */
  async function reschedule(post, { date, heure, action }, uid) {
    const brand = getBrand(post.blog_id);
    const raw = structuredClone(await fetchPost(post.blog_id, post.id)); if (!raw) throw new Error('Post introuvable dans Metricool, resynchronisez.');
    if (isOut(raw)) throw new Error('Ce post est déjà publié ou en cours de publication.');
    const cur = String(raw.publicationDate?.dateTime || ''); const next = date ? `${date}T${heure}:00` : cur;
    const publishes = action === 'programmer' || (action !== 'brouillon' && !raw.draft);
    if (publishes && next.slice(0, 16) <= localNow(brand.timezone)) throw new Error('La date est déjà passée.');
    if (action === 'programmer') {
      if (raw.postApprovalData?.approvalStatus && raw.postApprovalData.approvalStatus !== 'approved') throw new Error('Le client n’a pas encore validé ce post.');
      if (!(raw.media || []).length && (raw.providers || []).some((x) => ['instagram', 'tiktok'].includes(x.network))) throw new Error('Visuel manquant.');
      Object.assign(raw, { draft: false, autoPublish: true });
    }
    if (action === 'brouillon') Object.assign(raw, { draft: true, autoPublish: false });
    raw.publicationDate = { ...raw.publicationDate, dateTime: next, timezone: raw.publicationDate?.timezone || brand.timezone || 'Europe/Paris' };
    await updateScheduledPost(post.blog_id, raw);
    if (DEMO) return;
    storePosts(post.blog_id, [raw]);
    log(post, uid, [next !== cur && `Date changée dans Metricool : ${cur.slice(0, 16).replace('T', ' ')} → ${next.slice(0, 16).replace('T', ' ')}`, action === 'programmer' && 'Programmé dans Metricool', action === 'brouillon' && 'Repassé en brouillon dans Metricool'].filter(Boolean).join(' · '));
  }

  app.post('/posts/:id/programmation', auth, async (req, res) => {
    const post = visiblePost(req.user, req.params.id); if (!post) return res.status(404).send('Post introuvable');
    const here = `/posts/${encodeURIComponent(post.id)}`; const { date, heure } = req.body;
    const action = ['programmer', 'brouillon'].includes(req.query.action) ? req.query.action : '';
    if (!validDate(date) || !validTime(heure)) { flash(req, 'Date ou heure invalide.'); return res.redirect(here); }
    if (!action && `${date}T${heure}` === String(post.publication_date).slice(0, 16)) { flash(req, 'Aucune modification.'); return res.redirect(here); }
    try {
      await reschedule(post, { date, heure, action }, req.user.id);
      flash(req, DEMO ? 'Mode démo : rien n’a été envoyé à Metricool.' : action === 'programmer' ? 'Post programmé dans Metricool.' : action === 'brouillon' ? 'Post repassé en brouillon.' : 'Date mise à jour dans Metricool.');
    } catch (e) { flash(req, `Échec : ${e.message.slice(0, 200)}`); }
    res.redirect(here);
  });

  // ---------- Envoi en validation client ----------
  const reviewable = (user, ids) => list(ids).slice(0, 60).map((id) => visiblePost(user, id)).filter((p) => p && ['aucun', 'brouillon', 'refuse', 'attente'].includes(p.client_status));
  app.get('/validation', auth, async (req, res) => {
    const posts = reviewable(req.user, req.query.ids); const from = /^\/(posts|programmation)/.test(req.query.back || '') ? req.query.back : '/posts';
    if (!posts.length) { flash(req, 'Aucun post à envoyer en validation dans la sélection.'); return res.redirect(from); }
    const groups = await Promise.all([...new Set(posts.map((p) => p.blog_id))].map(async (blogId) => {
      const g = { brand: getBrand(blogId), posts: posts.filter((p) => p.blog_id === blogId) };
      try { const c = await fetchApprovalConfig(blogId); return { ...g, config: c, error: !c.possibleReviewers?.length ? 'Aucun relecteur sur ce client : ajoutez-le une première fois dans Metricool.' : !c.approvalCriteria ? 'Règle de validation non définie : faites un premier envoi depuis Metricool.' : '' }; }
      catch (e) { return { ...g, error: e.message.slice(0, 200) }; }
    }));
    res.send(reviewPage({ user: req.user, groups, back: from, demo: DEMO, flash: res.locals.flash }));
  });

  app.post('/validation', auth, (req, res) => {
    req.body.back = req.body.retour;
    const blogId = String(req.body.blog_id || ''); const uid = req.user.id;
    const posts = reviewable(req.user, req.body.ids).filter((p) => p.blog_id === blogId); const chosen = list(req.body.reviewers).map(String);
    if (!posts.length || !chosen.length) { flash(req, posts.length ? 'Choisissez au moins un relecteur.' : 'Aucun post à envoyer en validation.'); return res.redirect('/posts'); }
    const brand = getBrand(blogId); const mail = req.body.mail === '1';
    const jid = startJob({ kind: 'programming_send', label: `Envoi en validation · ${posts.length} post(s) · ${brand.label}`, blogId, userId: uid, steps: ['Lecture des posts dans Metricool', 'Envoi aux relecteurs', 'Vérification'] }, async (job) => {
      job.start(0);
      const config = await fetchApprovalConfig(blogId);
      const reviewers = (config.possibleReviewers || []).filter((r) => chosen.includes(r.mail));
      if (!reviewers.length || !config.approvalCriteria) throw new Error('Relecteurs ou règle de validation introuvables dans Metricool.');
      const before = [], left = [];
      for (const p of posts) {
        const raw = await fetchPost(blogId, p.id);
        if (isOut(raw) || String(raw.publicationDate?.dateTime || '').slice(0, 16) <= localNow(brand.timezone)) left.push(p.id); else before.push(raw);
      }
      if (!before.length) throw new Error('Ces posts sont déjà publiés ou leur date est passée.');
      job.done(0, `${before.length} post(s)${left.length ? `, ${left.length} écarté(s) (publiés ou date passée)` : ''}`);
      job.start(1);
      // Même si l'envoi échoue, on vérifie ensuite l'état réel de chaque post.
      const failure = await sendToReview(blogId, {
        approvalStatus: 'pending', approvalCriteria: config.approvalCriteria, sendMailToReviewers: mail, saveData: false,
        ...(config.anonymousReviewerLanguage ? { anonymousReviewerLanguage: config.anonymousReviewerLanguage } : {}),
        approvalEvents: reviewers.map((r) => ({ reviewerMail: r.mail, status: 'pending', ...(r.agencyUserId ? { reviewerAgencyUserId: r.agencyUserId } : r.userId ? { reviewerId: r.userId } : {}) })),
      }, before.map((raw) => (raw.draft ? { ...raw, draft: false, autoPublish: true } : raw))).then(() => null, (e) => e);
      if (failure) job.fail(1, failure.message.slice(0, 140)); else job.done(1, `${reviewers.length} relecteur(s)${mail ? ', email envoyé par Metricool' : ', sans email'}`);
      job.start(2);
      if (DEMO) { job.done(2, 'mode démo : rien envoyé'); return { message: 'Mode démo.' }; }
      // Un brouillon ne doit jamais devenir publiable sans validation : si Metricool ne l'a pas mis en attente, on le remet en brouillon.
      let ok = 0; const bad = [];
      for (const raw of before) {
        const post = posts.find((p) => p.id === String(raw.id));
        try {
          const cur = await fetchPost(blogId, raw.id);
          if (cur.postApprovalData?.approvalStatus === 'pending') { ok++; storePosts(blogId, [cur]); log(post, uid, `Envoyé en validation à ${reviewers.map((r) => r.fullName || r.mail).join(', ')}`); continue; }
          if (raw.draft && !cur.draft) await updateScheduledPost(blogId, { ...cur, draft: true, autoPublish: false });
        } catch (e) { console.error('validation', raw.id, e.message); }
        bad.push(String(raw.publicationDate?.dateTime || '').slice(0, 16).replace('T', ' '));
      }
      if (bad.length) throw new Error(`${ok} post(s) en attente du client. À vérifier dans Metricool, sans validation demandée : ${bad.join(', ')}.${failure ? ` ${failure.message.slice(0, 160)}` : ''}`);
      job.done(2, `${ok} post(s) en attente du client`);
      return { message: `${ok} post(s) envoyé(s) en validation.` };
    });
    res.redirect(backTo(req, '/posts', `job=${jid}`));
  });

  app.post('/posts/programmer', auth, (req, res) => {
    const back = backTo(req, '/posts');
    const posts = list(req.body.ids).slice(0, 60).map((id) => visiblePost(req.user, id)).filter((p) => p?.client_status === 'brouillon');
    if (!posts.length) { flash(req, 'Aucun brouillon dans la sélection.'); return res.redirect(back); }
    const jid = startJob({ kind: 'programming_send', label: `Programmation de ${posts.length} brouillon(s)`, userId: req.user.id, units: posts.length,
      steps: posts.map((p) => `${getBrand(p.blog_id).label} · ${String(p.publication_date).slice(0, 16).replace('T', ' ')}`) }, async (job) => {
      let ok = 0;
      for (const [i, p] of posts.entries()) {
        job.start(i);
        try { await reschedule(p, { action: 'programmer' }, req.user.id); ok++; job.done(i, DEMO ? 'mode démo : rien envoyé' : 'programmé'); } catch (e) { job.fail(i, e.message.slice(0, 140)); }
      }
      return { message: `${ok} post(s) programmé(s).` };
    });
    res.redirect(backTo(req, '/posts', `job=${jid}`));
  });
}
