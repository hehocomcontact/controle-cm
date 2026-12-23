// Synchronisation Metricool → plannings éditoriaux Google Sheets.
// Règle : on n'écrit dans un planning que lorsqu'une date a changé DANS METRICOOL depuis la dernière synchro.
// Une différence déjà présente, ou une date changée à la main dans le planning, est signalée mais jamais écrasée toute seule.
import { db, now } from './db.js';
import * as google from './sheets.js';
import { parseWorkbook, matchPosts, locate, planMove, moveRequests, rangeOf, swapWidth, mergesIn, entryKey, slotId, norm, SWAP_FIELDS } from './pe.js';

db.exec(`
CREATE TABLE IF NOT EXISTS pe_files (
  blog_id TEXT PRIMARY KEY REFERENCES brands(blog_id) ON DELETE CASCADE,
  spreadsheet_id TEXT NOT NULL, title TEXT, auto INTEGER NOT NULL DEFAULT 1,
  checked_at TEXT, error TEXT, report TEXT, created_at TEXT NOT NULL, created_by INTEGER
);
CREATE TABLE IF NOT EXISTS pe_links (
  post_id TEXT PRIMARY KEY, blog_id TEXT NOT NULL, state TEXT NOT NULL, -- ok | ecart | attente | bloque | disparu | ignore
  sheet_id INTEGER, row INTEGER, col INTEGER, entry_key TEXT, subject TEXT, pe_date TEXT,
  mc_date TEXT,               -- date Metricool déjà prise en compte
  how TEXT, detail TEXT, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS pe_links_blog ON pe_links(blog_id);
CREATE TABLE IF NOT EXISTS pe_log (
  id INTEGER PRIMARY KEY, blog_id TEXT NOT NULL, subject TEXT, from_date TEXT, to_date TEXT, detail TEXT, created_at TEXT NOT NULL, user_id INTEGER
);
CREATE INDEX IF NOT EXISTS pe_log_blog ON pe_log(blog_id, id);
`);

const MAX_WRITES = 40;
const day = (offset = 0) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
export const peFile = (blogId) => db.prepare('SELECT * FROM pe_files WHERE blog_id = ?').get(blogId);
export const peLinks = (blogId) => db.prepare(`SELECT l.*, p.text, p.publication_date, p.networks FROM pe_links l JOIN posts p ON p.id = l.post_id WHERE l.blog_id = ? AND l.state <> 'ignore' ORDER BY p.publication_date`).all(blogId);
export const peLog = (blogId, n = 50) => db.prepare('SELECT * FROM pe_log WHERE blog_id = ? ORDER BY id DESC LIMIT ?').all(blogId, n);

export function setFile(blogId, spreadsheetId, title, userId) {
  const old = peFile(blogId);
  if (old?.spreadsheet_id === spreadsheetId) return;
  db.transaction(() => {
    db.prepare('DELETE FROM pe_links WHERE blog_id = ?').run(blogId);
    db.prepare('DELETE FROM pe_files WHERE blog_id = ?').run(blogId);
    if (spreadsheetId) db.prepare('INSERT INTO pe_files (blog_id, spreadsheet_id, title, created_at, created_by) VALUES (?, ?, ?, ?, ?)').run(blogId, spreadsheetId, title || null, now(), userId || null);
  })();
}

const putLink = db.prepare(`INSERT INTO pe_links (post_id, blog_id, state, sheet_id, row, col, entry_key, subject, pe_date, mc_date, how, detail, updated_at)
  VALUES (@post_id, @blog_id, @state, @sheet_id, @row, @col, @entry_key, @subject, @pe_date, @mc_date, @how, @detail, @updated_at)
  ON CONFLICT(post_id) DO UPDATE SET state=excluded.state, sheet_id=excluded.sheet_id, row=excluded.row, col=excluded.col, entry_key=excluded.entry_key,
    subject=excluded.subject, pe_date=excluded.pe_date, mc_date=excluded.mc_date, how=excluded.how, detail=excluded.detail, updated_at=excluded.updated_at`);
const saveLink = (l) => putLink.run({ sheet_id: null, row: null, col: null, entry_key: null, subject: null, pe_date: null, mc_date: null, how: null, detail: null, ...l, updated_at: now() });

/** Choix à la main : relier un post à une ligne proposée, ou l'écarter (il n'est pas au planning). */
export function linkByHand(post, option) {
  saveLink(option
    ? { post_id: post.id, blog_id: post.blog_id, state: 'ok', sheet_id: option.sheetId, row: option.row, col: option.col, entry_key: option.key, subject: option.subject, pe_date: option.date, mc_date: String(post.publication_date).slice(0, 10), how: 'manuel' }
    : { post_id: post.id, blog_id: post.blog_id, state: 'ignore' });
}
export const unlink = (postId) => db.prepare('DELETE FROM pe_links WHERE post_id = ?').run(postId);

function loadPosts(blogId) {
  const rows = db.prepare(`SELECT p.id, p.blog_id, p.text, p.publication_date, p.networks, p.post_type, p.synced_at FROM posts p LEFT JOIN pe_links l ON l.post_id = p.id
    WHERE p.blog_id = ? AND p.publication_date IS NOT NULL AND (p.publication_date >= ? OR (l.post_id IS NOT NULL AND l.mc_date >= ?))`).all(blogId, day(-1), day(-60));
  // Un post à venir que Metricool ne renvoie plus a été supprimé (ou repoussé au-delà de la période lue).
  const last = db.prepare('SELECT MAX(synced_at) t FROM posts WHERE blog_id = ?').get(blogId)?.t;
  const limit = last ? new Date(new Date(last).getTime() - 3600e3).toISOString() : '';
  return rows.map((p) => ({ id: p.id, text: p.text || '', date: p.publication_date.slice(0, 10), networks: JSON.parse(p.networks || '[]').map((n) => String(n).toLowerCase()),
    kind: /stor/i.test(p.post_type || '') ? 'story' : 'feed', gone: p.synced_at < limit && p.publication_date.slice(0, 10) >= day() }));
}

const hasContent = (rows) => rows.some((r) => (r || []).some((c) => { const v = c?.userEnteredValue; return v && !(v.boolValue === false || v.stringValue === ''); }));
const fragile = (rows) => rows.some((r) => (r || []).some((c) => c?.userEnteredValue?.formulaValue || (c?.chipRuns || []).some((x) => x.chip)));

/**
 * Écrit un déplacement. Les cases sont relues juste avant : si quelqu'un vient de modifier le planning, on renonce
 * et la prochaine synchro reprendra. Renvoie le détail à noter, ou { blocked }.
 */
async function writeMove(api, id, entry, target, plan, sheets) {
  const w = swapWidth(entry); const from = rangeOf(entry, w);
  const swap = plan.type === 'swap'; const to = swap ? rangeOf(plan.to, w) : null;
  const merges = (r) => mergesIn(r, sheets.find((s) => s.sheetId === r.sheetId)?.merges);
  const [src, dst] = await api.readRanges(id, swap ? [from, to] : [from], `${SWAP_FIELDS},chipRuns`);
  const still = (rows, subject) => rows.some((r) => r.some((c) => norm(c?.userEnteredValue?.stringValue) === norm(subject)));
  if (entry.subject && !entry.subjectFormula && !still(src, entry.subject)) throw new Error('Le planning vient d’être modifié, nouvel essai à la prochaine synchro.');
  if (swap) {
    if (plan.exchange ? !still(dst, plan.exchange) : hasContent(dst)) throw new Error('Le planning vient d’être modifié, nouvel essai à la prochaine synchro.');
    const why = merges(from) !== merges(to) ? 'Les cellules fusionnées ne sont pas les mêmes aux deux endroits.' : fragile(src) || fragile(dst) ? 'La case contient une formule ou une puce intelligente.' : null;
    if (why && entry.layout === 'calendrier') return { blocked: why };
    if (why) { await api.writeBatch(id, moveRequests(entry, target, { type: 'date' })); return { detail: 'Date changée, la ligne reste dans son bloc de semaine.' }; }
  }
  await api.writeBatch(id, moveRequests(entry, target, plan, src, dst));
  return { detail: plan.note || (plan.exchange ? `Échangé avec « ${plan.exchange} »` : swap && entry.layout === 'liste' ? 'Ligne déplacée dans la bonne semaine' : null) };
}

const running = new Set();
/**
 * Synchronise le planning d'un client. `force` : ids de posts dont la date Metricool doit être reportée même si elle n'a pas bougé.
 * Renvoie { moved, issues, pending }.
 */
export async function syncPe(blogId, { force = [], userId = null, api = google } = {}) {
  const file = peFile(blogId);
  if (!file) throw new Error('Aucun planning relié à ce client');
  if (running.has(blogId)) return { moved: 0, issues: 0, pending: 0, busy: true };
  running.add(blogId);
  try {
    const forced = new Set(force); const refused = new Map(); let moved = 0;
    for (;;) {
      const book = await api.readWorkbook(file.spreadsheet_id);
      const wb = parseWorkbook(book.sheets, day());
      const posts = loadPosts(blogId); const byId = new Map(posts.map((p) => [p.id, p]));
      const groups = new Map(), taken = new Map(), ignored = new Set();
      const attach = (post, entry, link) => {
        const id = slotId(entry); const g = groups.get(id) || { entry, items: [] };
        g.items.push({ post, link }); groups.set(id, g); taken.set(id, [...(taken.get(id) || []), post]);
      };
      for (const link of db.prepare('SELECT * FROM pe_links WHERE blog_id = ?').all(blogId)) {
        if (link.state === 'ignore') { ignored.add(link.post_id); continue; }
        const post = byId.get(link.post_id); if (!post) continue;
        const entry = locate(wb.entries, link);
        if (entry) attach(post, entry, link); else unlink(link.post_id);
      }
      const linked = new Set([...groups.values()].flatMap((g) => g.items.map((i) => i.post.id)));
      const open = posts.filter((p) => !linked.has(p.id) && !ignored.has(p.id) && !p.gone && p.date >= day(-1));
      const found = matchPosts(open, wb.entries, taken);
      for (const { post, entry, how } of found.links) { const g = groups.get(slotId(entry)) || { entry, items: [] }; g.items.push({ post, link: { post_id: post.id, mc_date: post.date, how } }); groups.set(slotId(entry), g); }

      // Ce que chaque ligne devrait devenir.
      const wants = [];
      for (const g of groups.values()) {
        const live = g.items.filter((i) => !i.post.gone);
        g.changed = live.some((i) => i.post.date !== i.link.mc_date || forced.has(i.post.id));
        g.dates = [...new Set(live.map((i) => i.post.date))];
        g.target = g.dates.length === 1 ? g.dates[0] : null;
        if (g.changed && g.target && g.target !== g.entry.date) wants.push(g);
      }
      const store = (g) => {
        for (const { post, link } of g.items) {
          let state = 'ok', detail = null, mc = g.changed ? link.mc_date : post.date;
          const refusal = refused.get(post.id);
          if (post.gone) { state = 'disparu'; detail = 'Ce post n’apparaît plus dans Metricool : supprimé, ou repoussé à plus de 45 jours.'; mc = link.mc_date; }
          else if (g.dates.length > 1) { state = 'bloque'; detail = 'Les posts reliés à cette ligne n’ont pas tous la même date dans Metricool.'; }
          else if (g.entry.date === post.date) mc = post.date;
          else if (refusal) { state = 'bloque'; detail = refusal; }
          else if (g.changed) { state = 'attente'; detail = file.auto ? 'Sera reporté à la prochaine synchro.' : 'Mise à jour automatique en pause.'; }
          else { state = 'ecart'; detail = 'Le planning et Metricool n’ont pas la même date.'; }
          saveLink({ post_id: post.id, blog_id: blogId, state, detail, mc_date: mc, how: link.how, sheet_id: g.entry.sheetId, row: g.entry.row, col: g.entry.col, entry_key: entryKey(g.entry), subject: g.entry.subject || g.entry.message.slice(0, 80), pe_date: g.entry.date });
        }
      };
      db.transaction(() => { for (const g of groups.values()) store(g); })();

      // Un seul déplacement par passage, puis relecture : les cases libres changent à chaque écriture.
      let wrote = false;
      for (const g of wants) {
        const ids = g.items.map((i) => i.post.id);
        if (moved >= MAX_WRITES || ids.some((i) => refused.has(i)) || !(file.auto || ids.some((i) => forced.has(i)))) continue;
        const refuse = (why) => ids.forEach((i) => refused.set(i, why));
        let plan = planMove(g.entry, g.target, wb.slots);
        if (plan.type === 'bloque' && g.entry.layout === 'calendrier') {
          // Deux posts qui échangent leurs jours : on échange les deux cases.
          const other = wants.find((o) => o !== g && o.entry.date === g.target && o.target === g.entry.date && o.entry.signature === g.entry.signature);
          if (other) plan = { type: 'swap', to: other.entry, exchange: other.entry.subject };
          // La case visée va se libérer : on la laisse partir d'abord.
          else if (wants.some((o) => o !== g && o.entry.date === g.target && !o.items.some((i) => refused.has(i.post.id)) && planMove(o.entry, o.target, wb.slots).type === 'swap')) continue;
        }
        if (plan.type === 'bloque') { refuse(plan.reason); continue; }
        let done;
        try { done = await writeMove(api, file.spreadsheet_id, g.entry, g.target, plan, book.sheets); }
        catch (e) { refuse(e.message.slice(0, 250)); continue; }
        if (done.blocked) { refuse(done.blocked); continue; }
        db.transaction(() => {
          const to = plan.type === 'swap' ? plan.to : g.entry;
          for (const { post, link } of g.items) saveLink({ post_id: post.id, blog_id: blogId, state: 'ok', mc_date: g.target, how: link.how, sheet_id: to.sheetId, row: to.row, col: to.col, entry_key: entryKey(g.entry), subject: g.entry.subject, pe_date: g.target });
          db.prepare('INSERT INTO pe_log (blog_id, subject, from_date, to_date, detail, created_at, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(blogId, g.entry.subject || g.entry.message.slice(0, 80), g.entry.date, g.target, done.detail, now(), userId);
        })();
        moved++; wrote = true; break;
      }
      if (wrote) continue;
      db.transaction(() => { for (const g of wants) store(g); })();
      const opt = (e) => ({ id: slotId(e), sheetId: e.sheetId, row: e.row, col: e.col, key: entryKey(e), date: e.date, subject: (e.subject || e.message).slice(0, 90), tab: e.sheetTitle });
      const pending = found.pending.map(({ post, options }) => ({ post_id: post.id, options: options.map(opt) }));
      const issues = db.prepare("SELECT COUNT(*) n FROM pe_links WHERE blog_id = ? AND state NOT IN ('ok', 'ignore')").get(blogId).n;
      const report = { rows: wb.entries.length, tabs: wb.tabs, notices: wb.notices, pending };
      db.prepare('UPDATE pe_files SET title = ?, checked_at = ?, error = NULL, report = ? WHERE blog_id = ?').run(book.title, now(), JSON.stringify(report), blogId);
      return { moved, issues, pending: pending.length };
    }
  } catch (e) {
    db.prepare('UPDATE pe_files SET checked_at = ?, error = ? WHERE blog_id = ?').run(now(), String(e.message || e).slice(0, 300), blogId);
    throw e;
  } finally { running.delete(blogId); }
}

/** Après chaque lecture de Metricool : tous les plannings reliés, l'un après l'autre. */
export async function syncAllPe() {
  if (!google.SHEETS_READY) return;
  for (const f of db.prepare('SELECT blog_id FROM pe_files').all()) {
    try { await syncPe(f.blog_id); } catch (e) { console.error('planning Google', f.blog_id, e.message); }
  }
}

/** Associe les classeurs partagés aux clients d'après leur nom. Ne propose rien en cas de doute. */
export function suggestFiles(brands, files) {
  const GENERIC = new Set(['planning', 'editorial', 'calendrier', 'pe', 'interne', 'l', 'de', 'du', 'des', 'la', 'le', 'les', 'd', 'the', 'by', 'demo']);
  const words = (s) => norm(s).split(/[^a-z0-9]+/).filter((w) => w && !GENERIC.has(w));
  const pe = files.filter((f) => /\bpe\b|planning editorial|calendrier editorial/.test(norm(f.name)) && !/^old|blog|article|actualites/.test(norm(f.name)));
  const out = {};
  for (const b of brands) {
    const bw = words(b.label); if (!bw.length) continue;
    const hits = pe.filter((f) => { const fw = words(f.name); return fw.length && (fw.every((w) => bw.includes(w)) || bw.every((w) => fw.includes(w))); });
    const exact = hits.filter((f) => words(f.name).join(' ') === bw.join(' '));
    const pick = exact.length ? exact[0] : hits.length === 1 ? hits[0] : null; // la liste est triée : le plus récent d'abord
    if (pick) out[b.blog_id] = pick.id;
  }
  // Un classeur ne sert qu'à un client.
  const count = {}; Object.values(out).forEach((id) => { count[id] = (count[id] || 0) + 1; });
  return Object.fromEntries(Object.entries(out).filter(([, id]) => count[id] === 1));
}
