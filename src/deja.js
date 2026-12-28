// « Déjà publié » : mémoire des sujets et des visuels d'un client, pour que l'IA propose des PE sans redite.
// Sources : posts publiés sur les réseaux et posts planifiés (Metricool), planning Google Sheets relié, captures d'écran du compte.
// Un même contenu publié sur plusieurs réseaux ne compte qu'une fois.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, now } from './db.js';
import { fetchPublished, fetchScheduled, normalizePost } from './metricool.js';
import { SHEETS_READY, readWorkbook } from './sheets.js';
import { parseWorkbook, sameMessage, subjectScore, norm } from './pe.js';
import { MEDIA_DIR } from './retouch.js';
import { fileFromUrl } from './studio.js';
import { shrink, imageHash, sameImage } from './image-hash.js';
import { readContents, readCaptures } from './deja-ai.js';

db.exec(`
CREATE TABLE IF NOT EXISTS contents (
  id INTEGER PRIMARY KEY, blog_id TEXT NOT NULL,
  date TEXT,                      -- aaaa-mm-jj, NULL si inconnue (captures)
  statut TEXT NOT NULL,           -- publie | prevu | planning (vu seulement dans le PE) | capture
  main_key TEXT NOT NULL,         -- source qui donne la date et le texte
  networks TEXT NOT NULL DEFAULT '[]', format TEXT, text TEXT NOT NULL DEFAULT '', pe_subject TEXT,
  image TEXT, thumb TEXT, hash TEXT, url TEXT, stats TEXT NOT NULL DEFAULT '{}',
  sujet TEXT, angle TEXT, visuel TEXT, read_at TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS contents_blog ON contents(blog_id, date);
CREATE TABLE IF NOT EXISTS content_keys (
  blog_id TEXT NOT NULL, key TEXT NOT NULL, content_id INTEGER NOT NULL REFERENCES contents(id) ON DELETE CASCADE, PRIMARY KEY (blog_id, key)
);
CREATE INDEX IF NOT EXISTS content_keys_content ON content_keys(content_id);
CREATE TABLE IF NOT EXISTS content_reads (blog_id TEXT PRIMARY KEY, at TEXT NOT NULL, sources TEXT NOT NULL);
`);

const MONTHS = 12;
const AHEAD_DAYS = 120;
const MAX_READS = 300;
const SAME_DAYS = 4; // au-delà, le même texte republié est une vraie redite et compte comme un autre contenu
const day = (offset = 0) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
const flat = (s) => norm(s).replace(/[^a-z0-9]+/g, ' ').trim();
const gapDays = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
const RANK = { publie: 3, prevu: 2, planning: 1, capture: 0 };
const best = (a, b) => (RANK[a] >= RANK[b] ? a : b);

// ---------- Normalisation des sources ----------
const isVideo = (u) => /\.(mp4|mov|webm|m4v)(\?|$)/i.test(String(u || ''));
export function fromPublished(p) {
  const id = p.url || `${p.date}|${flat(p.text).slice(0, 60)}`;
  return { key: `pub:${p.network}:${id}`, date: p.date?.slice(0, 10) || null, statut: 'publie', networks: [p.network], format: p.type === 'reels' ? 'reel' : p.network === 'tiktok' || p.network === 'youtube' ? 'video' : 'post',
    text: p.text || '', image: p.image || null, url: p.url || null, stats: { [p.network]: p.engagement || 0 } };
}
/** Post du planificateur Metricool. Un brouillon passé jamais publié n'est pas un sujet traité : null. */
export function fromScheduled(raw, blogId, today = day()) {
  const p = normalizePost(raw, blogId); const date = p.publication_date?.slice(0, 10) || null;
  if (!date || (date < today && p.client_status !== 'publie')) return null;
  const media = JSON.parse(p.media); const type = String(p.post_type || '').toLowerCase();
  return { key: `mc:${p.id}`, date, statut: p.client_status === 'publie' ? 'publie' : 'prevu', networks: JSON.parse(p.networks).map((n) => String(n).toLowerCase()),
    format: /reel|story/.test(type) ? type.match(/reel|story/)[0] : media.length > 1 ? 'carrousel' : isVideo(media[0]) ? 'video' : 'post',
    text: p.text || '', image: media.find((u) => !isVideo(u)) || raw.videoThumbnailUrl || null, url: p.public_url, stats: {} };
}
export function fromPlanning(e) {
  if (!e.date || /annul|refus|suppr/.test(norm(e.status))) return null;
  return { key: `pe:${e.date}|${flat(e.subject).slice(0, 80)}|${flat(e.message).slice(0, 40)}`, date: e.date, statut: 'planning', networks: e.networks || [], format: e.kind === 'story' ? 'story' : 'post',
    text: e.message || '', pe_subject: e.subject || null, image: null, url: null, stats: {} };
}

/** Contenu déjà connu qui est le même que `item` (autre réseau, ou ligne du planning correspondante), sinon null. */
export function findSame(rows, item) {
  const near = rows.filter((r) => (r.date && item.date ? gapDays(r.date, item.date) <= SAME_DAYS : true) && (r.format === 'story') === (item.format === 'story'));
  const text = flat(item.text);
  const same = near.find((r) => (item.image && r.image === item.image) || sameMessage(r.text, item.text) || (text.length >= 8 && flat(r.text) === text));
  if (same || !item.date) return same || null;
  const today = near.filter((r) => r.date === item.date);
  if (item.pe_subject) return today.find((r) => !r.pe_subject && subjectScore({ subject: item.pe_subject }, r) >= 0.5) || null;
  return today.find((r) => r.statut === 'planning' && r.pe_subject && subjectScore({ subject: r.pe_subject }, item) >= 0.5) || null;
}

// ---------- Enregistrement ----------
const parse = (r) => ({ ...r, networks: JSON.parse(r.networks), stats: JSON.parse(r.stats) });
export const listContents = (blogId) => db.prepare('SELECT * FROM contents WHERE blog_id = ? AND (date IS NULL OR date >= ?) ORDER BY date IS NULL, date DESC, id DESC').all(blogId, day(-MONTHS * 30.5)).map(parse);
export const lastRead = (blogId) => { const r = db.prepare('SELECT * FROM content_reads WHERE blog_id = ?').get(blogId); return r ? { at: r.at, sources: JSON.parse(r.sources) } : null; };

const insert = db.prepare(`INSERT INTO contents (blog_id, date, statut, main_key, networks, format, text, pe_subject, image, url, stats, created_at)
  VALUES (@blog_id, @date, @statut, @key, @networks, @format, @text, @pe_subject, @image, @url, @stats, @created_at)`);
const update = db.prepare(`UPDATE contents SET date = @date, statut = @statut, main_key = @main_key, networks = @networks, format = @format, text = @text, pe_subject = @pe_subject, image = @image, url = @url, stats = @stats, read_at = @read_at WHERE id = @id`);
const putKey = db.prepare('INSERT INTO content_keys (blog_id, key, content_id) VALUES (?, ?, ?) ON CONFLICT(blog_id, key) DO UPDATE SET content_id = excluded.content_id');

/** Range des contenus lus. `complete` : préfixes de clés lus en entier, dont les contenus à venir disparus sont retirés. */
export function storeContents(blogId, items, complete = []) {
  return db.transaction(() => {
    const rows = new Map(db.prepare('SELECT * FROM contents WHERE blog_id = ?').all(blogId).map((r) => [r.id, parse(r)]));
    const keys = new Map(db.prepare('SELECT key, content_id FROM content_keys WHERE blog_id = ?').all(blogId).map((k) => [k.key, k.content_id]));
    const seen = new Set(items.map((i) => i.key));
    // Un post à venir supprimé ou un sujet retiré du planning n'est plus « déjà traité ».
    for (const [key] of keys) {
      if (seen.has(key) || !complete.some((c) => key.startsWith(c))) continue;
      const row = rows.get(keys.get(key));
      if (!row || row.statut === 'publie' || (row.date && row.date < day() && row.statut !== 'planning')) continue;
      db.prepare('DELETE FROM content_keys WHERE blog_id = ? AND key = ?').run(blogId, key); keys.delete(key);
      const other = [...keys].find(([, id]) => id === row.id)?.[0];
      if (other && row.main_key === key) { row.main_key = other; db.prepare('UPDATE contents SET main_key = ? WHERE id = ?').run(other, row.id); }
      if (!other) { db.prepare('DELETE FROM contents WHERE id = ?').run(row.id); rows.delete(row.id); dropThumb(row); }
    }
    let added = 0;
    for (const item of [...items].sort((a, b) => RANK[b.statut] - RANK[a.statut])) {
      const known = rows.get(keys.get(item.key)); const row = known || findSame([...rows.values()], item);
      if (!row) {
        const next = { pe_subject: null, ...item };
        const id = Number(insert.run({ ...next, blog_id: blogId, networks: JSON.stringify(next.networks), stats: JSON.stringify(next.stats), created_at: now() }).lastInsertRowid);
        rows.set(id, { ...next, id, blog_id: blogId, main_key: item.key, read_at: null }); keys.set(item.key, id); putKey.run(blogId, item.key, id); added++;
        continue;
      }
      // La source la plus sûre (publié > prévu > planning) donne la date et le texte ; à égalité, la première garde la main.
      const lead = RANK[item.statut] > RANK[row.statut] || row.main_key === item.key;
      const next = { ...row, main_key: lead ? item.key : row.main_key, statut: best(item.statut, row.statut), networks: [...new Set([...row.networks, ...item.networks])], stats: { ...row.stats, ...item.stats },
        date: lead ? item.date || row.date : row.date, text: lead && item.text ? item.text : row.text || item.text, format: lead ? item.format : row.format,
        image: item.image && (lead || !row.image) ? item.image : row.image, url: row.url || item.url, pe_subject: item.pe_subject || row.pe_subject };
      // Texte réellement changé, visuel arrivé après coup ou remplacé avant publication : à relire par l'IA.
      const newImage = next.image && next.image !== row.image && (!row.image || next.statut === 'prevu');
      if (flat(next.text).slice(0, 200) !== flat(row.text).slice(0, 200) || newImage) next.read_at = null;
      update.run({ ...next, networks: JSON.stringify(next.networks), stats: JSON.stringify(next.stats) });
      rows.set(row.id, next); keys.set(item.key, row.id); putKey.run(blogId, item.key, row.id);
    }
    return added;
  })();
}

// ---------- Vignettes ----------
const DIR = path.join(MEDIA_DIR, 'deja');
const dropThumb = (row) => { const f = row.thumb && fileFromUrl(row.thumb); if (f) fs.rmSync(f, { force: true }); };
function saveThumb(blogId, buffer) {
  const sub = String(blogId).replace(/[^\w-]/g, '_'); const name = `${crypto.randomUUID()}.jpg`;
  fs.mkdirSync(path.join(DIR, sub), { recursive: true });
  fs.writeFileSync(path.join(DIR, sub, name), buffer);
  return `/media/deja/${sub}/${name}`;
}
async function fetchImage(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20e3) });
    return r.ok && /^image\//.test(r.headers.get('content-type') || '') ? Buffer.from(await r.arrayBuffer()) : null;
  } catch { return null; }
}

// ---------- Relevé ----------
const running = new Map();
/**
 * Met à jour la mémoire d'un client. `step(key, state, detail)` : sources, lecture.
 * Sans `force`, un relevé de moins de 12 h n'est pas refait (seuls les contenus pas encore lus par l'IA le sont).
 */
export function refreshMemory(brand, opts = {}) {
  const id = brand.blog_id;
  if (!running.has(id)) running.set(id, refresh(brand, opts).finally(() => running.delete(id)));
  return running.get(id);
}
async function refresh(brand, { step = () => {}, force = false } = {}) {
  const blogId = brand.blog_id; const last = lastRead(blogId);
  step('sources', 'doing');
  if (!force && last && Date.now() - Date.parse(last.at) < 12 * 3600e3 && !last.sources.some((s) => s.error)) step('sources', 'done', `${listContents(blogId).length} contenu(s), relevé du jour déjà fait`);
  else {
    const { items, complete, sources } = await collect(brand, (d) => step('sources', 'doing', d));
    const added = storeContents(blogId, items, complete);
    db.prepare('INSERT INTO content_reads (blog_id, at, sources) VALUES (?, ?, ?) ON CONFLICT(blog_id) DO UPDATE SET at = excluded.at, sources = excluded.sources').run(blogId, now(), JSON.stringify(sources));
    const failed = sources.filter((s) => s.error).length;
    step('sources', sources.length && failed === sources.length ? 'error' : 'done', `${listContents(blogId).length} contenu(s), dont ${added} nouveau(x)${failed ? ` · ${failed} source(s) indisponible(s)` : ''}`);
  }
  step('lecture', 'doing');
  const read = await readPending(brand, (d) => step('lecture', 'doing', d));
  await markUsedAssets(blogId);
  step('lecture', read.failed ? 'error' : 'done', read.total ? `${read.done}/${read.total} contenu(s) lus${read.left ? ` · ${read.left} restent pour la prochaine fois` : ''}` : 'rien de nouveau à lire');
}

async function collect(brand, tell) {
  const items = [], complete = [], sources = [];
  const counts = {};
  const { posts, errors } = await fetchPublished(brand, MONTHS, (net, type, n) => { counts[`${net}/${type}`] = n; tell(`${net}/${type} : ${n < 0 ? 'indisponible' : n}`); });
  items.push(...posts.map(fromPublished));
  if (!Object.keys(counts).length) for (const p of posts) counts[p.network] = (counts[p.network] || 0) + 1;
  for (const [name, n] of Object.entries(counts)) sources.push(n < 0 ? { name, n: 0, error: errors.find((e) => e.startsWith(name)) || 'indisponible' } : { name, n });
  try {
    tell('planificateur Metricool');
    const list = (await fetchScheduled(brand.blog_id, { pastDays: Math.round(MONTHS * 30.5), days: AHEAD_DAYS })).map((p) => fromScheduled(p, brand.blog_id)).filter(Boolean);
    items.push(...list); complete.push('mc:'); sources.push({ name: 'planificateur Metricool', n: list.length });
  } catch (e) { sources.push({ name: 'planificateur Metricool', n: 0, error: e.message.slice(0, 160) }); }
  const file = SHEETS_READY && db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'pe_files'").get() && db.prepare('SELECT spreadsheet_id FROM pe_files WHERE blog_id = ?').get(brand.blog_id);
  if (file) {
    try {
      tell('planning Google Sheets');
      const from = day(-MONTHS * 30.5);
      const list = parseWorkbook((await readWorkbook(file.spreadsheet_id)).sheets, day()).entries.map(fromPlanning).filter((e) => e && e.date >= from);
      items.push(...list); complete.push('pe:'); sources.push({ name: 'planning Google Sheets', n: list.length });
    } catch (e) { sources.push({ name: 'planning Google Sheets', n: 0, error: e.message.slice(0, 160) }); }
  }
  return { items, complete, sources };
}

/** Fait lire par l'IA les contenus nouveaux : sujet, angle, ce que montre le visuel. */
async function readPending(brand, tell) {
  const all = db.prepare('SELECT * FROM contents WHERE blog_id = ? AND read_at IS NULL ORDER BY date DESC').all(brand.blog_id).filter((r) => (r.text || r.image || r.pe_subject) && (!r.date || r.date >= day(-MONTHS * 30.5)));
  const todo = all.slice(0, MAX_READS); let done = 0, failed = 0;
  const save = db.prepare('UPDATE contents SET sujet = ?, angle = ?, visuel = ?, thumb = ?, hash = ?, read_at = ? WHERE id = ?');
  for (let i = 0; i < todo.length; i += 10) {
    tell(`${i}/${todo.length} contenu(s)`);
    const batch = await Promise.all(todo.slice(i, i + 10).map(async (row) => {
      const raw = row.image ? await fetchImage(row.image) : null;
      return { ...row, jpeg: raw && await shrink(raw, 512), hash: (raw && await imageHash(raw)) || row.hash, small: raw && await shrink(raw, 240) };
    }));
    const known = [...new Set(listContents(brand.blog_id).map((r) => r.sujet).filter(Boolean))].slice(0, 120);
    try {
      const out = new Map((await readContents({ brand, contents: batch, known })).map((x) => [x.id, x]));
      for (const row of batch) {
        const r = out.get(row.id); if (!r) continue;
        let thumb = row.thumb;
        if (row.small) { dropThumb(row); thumb = saveThumb(brand.blog_id, row.small); }
        save.run(r.sujet, r.angle, r.visuel, thumb, row.hash, now(), row.id); done++;
      }
    } catch (e) { failed++; console.error('déjà publié', brand.blog_id, e.message); if (failed >= 3) break; }
  }
  return { total: todo.length, done, failed, left: all.length - done };
}

/** Coche « utilisé » les photos de la médiathèque qui ont déjà servi dans un post. */
export async function markUsedAssets(blogId) {
  const hashes = db.prepare('SELECT hash FROM contents WHERE blog_id = ? AND hash IS NOT NULL').all(blogId).map((r) => r.hash);
  for (const a of hashes.length ? db.prepare('SELECT id, url, thumb, hash FROM media_assets WHERE blog_id = ? AND used = 0').all(blogId) : []) {
    let hash = a.hash;
    if (hash === null) {
      const file = fileFromUrl(a.thumb || a.url);
      hash = (file && fs.existsSync(file) && await imageHash(fs.readFileSync(file))) || '';
      db.prepare('UPDATE media_assets SET hash = ? WHERE id = ?').run(hash, a.id);
    }
    if (hash && hashes.some((h) => sameImage(h, hash))) db.prepare('UPDATE media_assets SET used = 1 WHERE id = ?').run(a.id);
  }
}

/** Nouveau client : lit des captures d'écran de ses comptes. Renvoie le nombre de contenus ajoutés. */
export async function addCaptures(brand, network, files) {
  const jpegs = (await Promise.all(files.map((f) => shrink(fs.readFileSync(f), 1568)))).filter(Boolean);
  if (!jpegs.length) throw new Error('Aucune capture lisible (JPG, PNG ou WEBP).');
  const found = await readCaptures({ brand, network, images: jpegs });
  const items = found.map((c) => ({ key: `cap:${crypto.createHash('sha1').update(`${network}|${c.date}|${flat(c.texte)}|${flat(c.sujet)}|${flat(c.visuel)}`).digest('hex')}`,
    date: /^\d{4}-\d{2}-\d{2}$/.test(c.date) && c.date <= day() ? c.date : null, statut: 'capture', networks: [network], format: c.format, text: c.texte, image: null, url: null, stats: {}, lu: c }));
  const added = storeContents(brand.blog_id, items);
  const mark = db.prepare('UPDATE contents SET sujet = ?, angle = ?, visuel = ?, read_at = ? WHERE read_at IS NULL AND id = (SELECT content_id FROM content_keys WHERE blog_id = ? AND key = ?)');
  for (const { key, lu } of items) mark.run(lu.sujet, lu.angle, lu.visuel, now(), brand.blog_id, key);
  return added;
}

// ---------- Synthèse ----------
/** Résultat d'un contenu par rapport à la médiane de son réseau : 1 = dans la moyenne. null si inconnu. */
export function withPerf(rows) {
  const by = {};
  for (const r of rows) for (const [n, v] of Object.entries(r.stats)) (by[n] ||= []).push(v);
  const med = Object.fromEntries(Object.entries(by).filter(([, l]) => l.length >= 5).map(([n, l]) => [n, l.sort((a, b) => a - b)[Math.floor(l.length / 2)]]));
  return rows.map((r) => { const x = Object.entries(r.stats).filter(([n]) => med[n]).map(([n, v]) => v / med[n]); return { ...r, perf: x.length ? x.reduce((a, b) => a + b, 0) / x.length : null }; });
}
export const perfLabel = (p) => (p === null || p === undefined ? '' : p >= 1.5 ? 'a bien marché' : p <= 0.5 ? 'a peu marché' : '');

/** Sujets traités, du plus récent au plus ancien. */
export function topics(rows) {
  const by = new Map();
  for (const r of withPerf(rows)) {
    if (!r.sujet) continue;
    const t = by.get(norm(r.sujet)) || { sujet: r.sujet, n: 0, last: null, networks: new Set(), perfs: [], angles: [] };
    t.n++; if (r.date && (!t.last || r.date > t.last)) t.last = r.date;
    r.networks.forEach((n) => t.networks.add(n)); if (r.perf !== null) t.perfs.push(r.perf); if (r.angle && t.angles.length < 4) t.angles.push(r.angle);
    by.set(norm(r.sujet), t);
  }
  return [...by.values()].map(({ perfs, networks, ...t }) => ({ ...t, networks: [...networks], perf: perfs.length ? perfs.reduce((a, b) => a + b, 0) / perfs.length : null }))
    .sort((a, b) => String(b.last || '').localeCompare(String(a.last || '')));
}

/** Une ligne par contenu, pour les prompts : l'IA cite le numéro du contenu dont elle se rapproche. */
export function memoryText(rows) {
  const cut = (s, n) => String(s || '').replace(/\s+/g, ' ').slice(0, n);
  return withPerf(rows).map((r) => [`#${r.id}`, r.date || 'date inconnue', r.statut === 'publie' ? '' : r.statut === 'prevu' ? 'À VENIR' : r.statut === 'planning' ? 'au planning' : '', r.networks.join('+'), r.format,
    r.sujet || r.pe_subject || cut(r.text, 60), cut(r.angle, 120), r.visuel ? `visuel : ${cut(r.visuel, 120)}` : '', perfLabel(r.perf)].filter(Boolean).join(' | ')).join('\n');
}
