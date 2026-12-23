// Écrans « PE Google Sheets » : liaison des plannings, écarts, posts à relier, journal.
import { db } from './db.js';
import { SHEETS_READY, SHEETS_EMAIL, SHEETS_ERROR, listSpreadsheets } from './sheets.js';
import { peFile, peLinks, peLog, setFile, linkByHand, syncPe, suggestFiles } from './pesync.js';
import { startJob, recentJobs } from './jobs.js';
import { peListPage, peClientPage } from './views4.js';

const BASE = '/plannings-google';
const sheetIdOf = (s) => String(s || '').match(/\/d\/([\w-]{20,})/)?.[1] || (/^[\w-]{20,}$/.test(String(s || '').trim()) ? String(s).trim() : null);

export function registerPe(app, { auth, role, flash, visibleBrands }) {
  const manager = role('admin', 'responsable');
  const url = (blogId) => `${BASE}/${encodeURIComponent(blogId)}`;
  const guard = (req, res, next) => {
    req.brand = visibleBrands(req.user).find((b) => b.blog_id === req.params.blogId);
    if (!req.brand) return res.status(404).send('Client introuvable');
    next();
  };
  const run = (brands, userId, force = []) => startJob({ kind: 'pe', label: brands.length === 1 ? `Planning Google · ${brands[0].label}` : `Plannings Google · ${brands.length} clients`, blogId: brands.length === 1 ? brands[0].blog_id : null, userId, steps: brands.map((b) => b.label), units: Math.max(1, brands.length) }, async (job) => {
    let moved = 0;
    for (const [i, b] of brands.entries()) {
      job.start(i);
      try { const r = await syncPe(b.blog_id, { userId, force }); moved += r.moved; job.done(i, r.busy ? 'déjà en cours' : `${r.moved} date(s) mise(s) à jour, ${r.issues} écart(s), ${r.pending} à relier`); }
      catch (e) { job.fail(i, e.message.slice(0, 160)); }
    }
    return { message: `${moved} date(s) mise(s) à jour.`, redirect: brands.length === 1 ? url(brands[0].blog_id) : BASE };
  });

  app.get(BASE, auth, async (req, res) => {
    const brands = visibleBrands(req.user); const canSet = req.user.role !== 'cm';
    let files = [], error = null;
    if (SHEETS_READY && canSet) { try { files = await listSpreadsheets(); } catch (e) { error = e.message; } }
    const counts = Object.fromEntries(db.prepare("SELECT blog_id, SUM(state = 'ok') ok, SUM(state NOT IN ('ok', 'ignore')) issues FROM pe_links GROUP BY blog_id").all().map((r) => [r.blog_id, r]));
    const items = brands.map((b) => ({ brand: b, file: peFile(b.blog_id), counts: counts[b.blog_id] || { ok: 0, issues: 0 } }));
    const suggestions = suggestFiles(items.filter((i) => !i.file).map((i) => i.brand), files.filter((f) => !items.some((i) => i.file?.spreadsheet_id === f.id)));
    res.send(peListPage({ user: req.user, items, files, suggestions, canSet, ready: SHEETS_READY, email: SHEETS_EMAIL, error: error || SHEETS_ERROR, jobs: recentJobs({ blogIds: brands.map((b) => b.blog_id), kinds: ['pe'] }), flash: res.locals.flash }));
  });
  app.post(`${BASE}/relier`, auth, manager, (req, res) => {
    const added = [];
    for (const b of visibleBrands(req.user)) {
      const raw = String(req.body[`file_${b.blog_id}`] || '').trim(); if (!raw) continue;
      const id = sheetIdOf(raw); if (!id || peFile(b.blog_id)) continue;
      if (db.prepare('SELECT 1 FROM pe_files WHERE spreadsheet_id = ?').get(id)) continue;
      setFile(b.blog_id, id, null, req.user.id); added.push(b);
    }
    if (!added.length) { flash(req, 'Aucun nouveau planning à relier.'); return res.redirect(BASE); }
    res.redirect(`${BASE}?job=${run(added, req.user.id)}`);
  });
  app.post(`${BASE}/synchroniser`, auth, (req, res) => {
    const brands = visibleBrands(req.user).filter((b) => peFile(b.blog_id));
    if (!brands.length) { flash(req, 'Aucun planning relié pour le moment.'); return res.redirect(BASE); }
    res.redirect(`${BASE}?job=${run(brands, req.user.id)}`);
  });

  app.get(`${BASE}/:blogId`, auth, guard, (req, res) => {
    const file = peFile(req.brand.blog_id); if (!file) return res.redirect(BASE);
    const report = JSON.parse(file.report || '{}');
    const known = new Set(db.prepare('SELECT post_id FROM pe_links WHERE blog_id = ?').all(req.brand.blog_id).map((l) => l.post_id));
    const pending = (report.pending || []).filter((p) => !known.has(p.post_id)).map((p) => ({ ...p, post: db.prepare('SELECT * FROM posts WHERE id = ?').get(p.post_id) })).filter((p) => p.post);
    res.send(peClientPage({ user: req.user, brand: req.brand, file, report, links: peLinks(req.brand.blog_id), pending, ignored: db.prepare("SELECT COUNT(*) n FROM pe_links WHERE blog_id = ? AND state = 'ignore'").get(req.brand.blog_id).n, log: peLog(req.brand.blog_id), canSet: req.user.role !== 'cm',
      jobs: recentJobs({ blogIds: [req.brand.blog_id], kinds: ['pe'] }), flash: res.locals.flash }));
  });
  app.post(`${BASE}/:blogId/synchroniser`, auth, guard, (req, res) => res.redirect(`${url(req.brand.blog_id)}?job=${run([req.brand], req.user.id)}`));
  app.post(`${BASE}/:blogId/auto`, auth, guard, manager, (req, res) => {
    db.prepare('UPDATE pe_files SET auto = ? WHERE blog_id = ?').run(req.body.auto === '1' ? 1 : 0, req.brand.blog_id);
    flash(req, req.body.auto === '1' ? 'Mise à jour automatique activée.' : 'Mise à jour automatique en pause : les changements sont signalés, rien n’est écrit.');
    res.redirect(url(req.brand.blog_id));
  });
  app.post(`${BASE}/:blogId/detacher`, auth, guard, manager, (req, res) => { setFile(req.brand.blog_id, null); flash(req, 'Planning détaché. Le fichier Google n’a pas été touché.'); res.redirect(BASE); });

  const post = (req, res, next) => {
    req.post = db.prepare('SELECT * FROM posts WHERE id = ? AND blog_id = ?').get(String(req.body.post_id || ''), req.brand.blog_id);
    if (!req.post) return res.status(404).send('Post introuvable');
    next();
  };
  app.post(`${BASE}/:blogId/lier`, auth, guard, post, (req, res) => {
    if (req.body.action === 'ignorer') linkByHand(req.post, null);
    else {
      const pending = JSON.parse(peFile(req.brand.blog_id)?.report || '{}').pending || [];
      const option = pending.find((p) => p.post_id === req.post.id)?.options.find((o) => o.id === req.body.option);
      if (!option) { flash(req, 'Choisissez une ligne du planning.'); return res.redirect(url(req.brand.blog_id)); }
      linkByHand(req.post, option);
    }
    res.redirect(`${url(req.brand.blog_id)}?job=${run([req.brand], req.user.id)}`);
  });
  app.post(`${BASE}/:blogId/delier`, auth, guard, post, (req, res) => { linkByHand(req.post, null); flash(req, 'Post délié du planning.'); res.redirect(url(req.brand.blog_id)); });
  app.post(`${BASE}/:blogId/reprendre`, auth, guard, (req, res) => {
    db.prepare("DELETE FROM pe_links WHERE blog_id = ? AND state = 'ignore'").run(req.brand.blog_id);
    res.redirect(`${url(req.brand.blog_id)}?job=${run([req.brand], req.user.id)}`);
  });
  app.post(`${BASE}/:blogId/reporter`, auth, guard, post, (req, res) => res.redirect(`${url(req.brand.blog_id)}?job=${run([req.brand], req.user.id, [req.post.id])}`));
}
