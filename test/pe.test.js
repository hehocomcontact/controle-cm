// Synchro Metricool → plannings Google Sheets, sur des classeurs fictifs en mémoire.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pe-')), 'test.db');
const { db } = await import('../src/db.js');
const P = await import('../src/pe.js');
const { setFile, syncPe, peLinks, peLog, linkByHand, suggestFiles } = await import('../src/pesync.js');

// ---------- Faux Google Sheets ----------
const cell = (v) => (v === null || v === undefined || v === '' ? {} : { userEnteredValue: typeof v === 'number' ? { numberValue: v } : typeof v === 'boolean' ? { boolValue: v } : { stringValue: v } });
const sheet = (title, rows, i = 0, extra = {}) => ({ sheetId: i, title, index: i, hidden: false, merges: [], rows: rows.map((r) => r.map(cell)), ...extra });
function fakeApi(sheets) {
  const at = (id) => sheets.find((s) => s.sheetId === id);
  const api = {
    writes: 0, beforeRead: null,
    async readWorkbook() { return structuredClone({ title: 'PE test', sheets }); },
    async readRanges(_id, ranges) {
      api.beforeRead?.();
      return structuredClone(ranges.map((r) => at(r.sheetId).rows.slice(r.startRowIndex, r.endRowIndex).map((row) => row.slice(r.startColumnIndex, r.endColumnIndex))));
    },
    async writeBatch(_id, requests) {
      api.writes++;
      for (const { updateCells: u } of requests) u.rows.forEach((row, i) => row.values.forEach((v, k) => {
        const line = at(u.range.sheetId).rows[u.range.startRowIndex + i]; const c = { ...(line[u.range.startColumnIndex + k] || {}) };
        for (const f of u.fields.split(',')) { if (v[f] === undefined) delete c[f]; else c[f] = v[f]; }
        line[u.range.startColumnIndex + k] = c;
      }));
    },
  };
  return api;
}
const read = (s, r, c) => { const v = s.rows[r][c]?.userEnteredValue; return v ? v.stringValue ?? v.numberValue ?? v.boolValue : null; };

// Dates relatives à aujourd'hui : deux semaines pleines à venir.
const today = new Date().toISOString().slice(0, 10);
const W1 = P.addDays(P.mondayOf(today), 7), W2 = P.addDays(W1, 7);
const fr = (iso) => iso.split('-').reverse().join('/');
const S = P.toSerial;

let n = 0;
function client(sheets) {
  const blog = `b${++n}`;
  db.prepare('INSERT INTO brands (blog_id, label) VALUES (?, ?)').run(blog, `Client ${n}`);
  setFile(blog, `fichier-${n}`, null, 1);
  const post = (id, date, text, { networks = ['instagram'], type = 'POST' } = {}) => db.prepare(`INSERT INTO posts (id, blog_id, publication_date, networks, text, media, post_type, synced_at) VALUES (?, ?, ?, ?, ?, '[]', ?, ?)
    ON CONFLICT(id) DO UPDATE SET publication_date = excluded.publication_date, synced_at = excluded.synced_at`).run(`${blog}-${id}`, blog, `${date}T18:00:00`, JSON.stringify(networks), text, type, new Date().toISOString());
  const api = fakeApi(sheets);
  return { blog, post, api, sync: (o) => syncPe(blog, { api, ...o }), link: (id) => peLinks(blog).find((l) => l.post_id === `${blog}-${id}`) };
}

const HEAD = [['Date', 'Jour', 'Sujet', 'Message', 'Plateforme', '', 'Type Post', '', '', '', 'Infos complémentaires', 'Statut'], ['', '', '', '', 'Facebook', 'Instagram', 'Post classique', 'Carroussel', 'Vidéo', 'Storie', '', '']];
const line = (date, subject, message = '', { story = false } = {}) => [S(date), P.dayName(date), subject, message, true, true, !story, false, false, story, '', 'En attente de validation'];
const free = ['', '', '', '', false, false, false, false, false, false, '', ''];
const weekly = (l1, l2) => [[`SEMAINE DU ${fr(W1)}`], ...HEAD, ...l1, free, ['', ''], [`SEMAINE DU ${fr(W2)}`], ...HEAD, ...l2, free];
const TEXT = 'Notre nouvelle carte de printemps arrive enfin, venez découvrir les asperges et les fraises du marché.';
const TEXT2 = 'Portrait de Camille, notre cheffe pâtissière, qui prépare chaque matin les tartes de la maison.';

const DAYS = ['', 'LUNDI', 'MARDI', 'MERCREDI', 'JEUDI', 'VENDREDI', 'SAMEDI', 'DIMANCHE'];
const calendar = (weeks) => weeks.flatMap(([monday, contents]) => {
  const row = (label, k) => [label, ...Array.from({ length: 7 }, (_, i) => contents[i]?.[k] || '')];
  return [[`SEMAINE DU ${fr(monday)}`], DAYS, row('THÈME', 0), row('SUJETS', 1), row('TYPE DE POST', 2), row('INFO', 3), ['', '', '', '', '', '', '', ''], row('STATUT', 4), ['']];
});

test('liste : la date change dans la semaine, seules Date et Jour sont écrites', async () => {
  const s = sheet('PLANNING', weekly([line(P.addDays(W1, 1), 'Carte de printemps', TEXT)], []));
  const c = client([s]); c.post(1, P.addDays(W1, 1), TEXT);
  assert.deepEqual(await c.sync(), { moved: 0, issues: 0, pending: 0 });
  assert.equal(c.api.writes, 0);
  const before = structuredClone(s.rows);
  c.post(1, P.addDays(W1, 3), TEXT);
  assert.equal((await c.sync()).moved, 1);
  assert.equal(read(s, 3, 0), S(P.addDays(W1, 3))); assert.equal(read(s, 3, 1), 'Jeudi');
  before[3][0] = s.rows[3][0]; before[3][1] = s.rows[3][1]; assert.deepEqual(s.rows, before);
  assert.equal(peLog(c.blog).length, 1);
  assert.equal((await c.sync()).moved, 0);
});

test('liste : changement de semaine, la ligne passe dans la ligne libre de la bonne semaine', async () => {
  const s = sheet('PLANNING', weekly([line(P.addDays(W1, 1), 'Carte de printemps', TEXT)], []));
  const c = client([s]); c.post(1, P.addDays(W1, 1), TEXT); await c.sync();
  c.post(1, P.addDays(W2, 2), TEXT); assert.equal((await c.sync()).moved, 1);
  const row = s.rows.findIndex((_, r) => read(s, r, 2) === 'Carte de printemps');
  assert.equal(row, 9); assert.equal(read(s, row, 0), S(P.addDays(W2, 2))); assert.equal(read(s, row, 1), 'Mercredi'); assert.equal(read(s, row, 11), 'En attente de validation');
  assert.equal(read(s, 3, 2), null); assert.equal(read(s, 3, 4), false);
  assert.equal((await c.sync()).issues, 0);
});

test('calendrier : le contenu change de colonne, une case occupée n’est jamais écrasée', async () => {
  const s = sheet('PLANNING', calendar([[W1, { 1: ['PRODUIT', 'Carte de printemps', 'RÉEL', 'info A', 'Programmé'], 3: ['ÉQUIPE', 'Portrait Camille', 'POST CLASSIQUE', '', ''] }], [W2, {}]]));
  s.rows[2][2].userEnteredFormat = { backgroundColor: { red: 1 } };
  const c = client([s]); c.post(1, P.addDays(W1, 1), TEXT); c.post(2, P.addDays(W1, 3), TEXT2);
  assert.equal((await c.sync()).pending, 0);
  c.post(1, P.addDays(W2, 4), TEXT); assert.equal((await c.sync()).moved, 1);
  assert.equal(read(s, 12, 5), 'Carte de printemps'); assert.equal(read(s, 14, 5), 'info A'); assert.deepEqual(s.rows[11][5].userEnteredFormat, { backgroundColor: { red: 1 } });
  assert.equal(read(s, 3, 2), null); assert.equal(s.rows[2][2].userEnteredFormat, undefined);
  s.rows[3][6] = cell('Ajout de la CM');
  const before = structuredClone(s.rows);
  c.post(2, P.addDays(W1, 5), TEXT2); const r = await c.sync();
  assert.equal(r.moved, 0); assert.equal(c.link(2).state, 'bloque'); assert.deepEqual(s.rows, before);
});

test('calendrier : deux posts qui échangent leurs jours', async () => {
  const s = sheet('PLANNING', calendar([[W1, { 1: ['', 'Carte de printemps', 'RÉEL', '', ''], 3: ['', 'Portrait Camille', 'RÉEL', '', ''] }]]));
  const c = client([s]); c.post(1, P.addDays(W1, 1), TEXT); c.post(2, P.addDays(W1, 3), TEXT2); await c.sync();
  c.post(1, P.addDays(W1, 3), TEXT); c.post(2, P.addDays(W1, 1), TEXT2); await c.sync();
  assert.equal(read(s, 3, 4), 'Carte de printemps'); assert.equal(read(s, 3, 2), 'Portrait Camille');
  assert.equal(c.link(1).state, 'ok'); assert.equal(c.link(2).state, 'ok');
});

test('une date changée à la main dans le planning est signalée, puis reportée sur demande', async () => {
  const s = sheet('PLANNING', weekly([line(P.addDays(W1, 1), 'Carte de printemps', TEXT)], []));
  const c = client([s]); c.post(1, P.addDays(W1, 1), TEXT); await c.sync();
  s.rows[3][0] = cell(S(P.addDays(W1, 4)));
  const r = await c.sync(); assert.equal(r.moved, 0); assert.equal(c.api.writes, 0); assert.equal(c.link(1).state, 'ecart');
  await c.sync({ force: [`${c.blog}-1`] });
  assert.equal(read(s, 3, 0), S(P.addDays(W1, 1))); assert.equal(c.link(1).state, 'ok');
});

test('en pause : rien n’est écrit, le changement est repris à la réactivation', async () => {
  const s = sheet('PLANNING', weekly([line(P.addDays(W1, 1), 'Carte de printemps', TEXT)], []));
  const c = client([s]); c.post(1, P.addDays(W1, 1), TEXT); await c.sync();
  db.prepare('UPDATE pe_files SET auto = 0 WHERE blog_id = ?').run(c.blog);
  c.post(1, P.addDays(W1, 2), TEXT); await c.sync(); assert.equal(c.api.writes, 0); assert.equal(c.link(1).state, 'attente');
  db.prepare('UPDATE pe_files SET auto = 1 WHERE blog_id = ?').run(c.blog);
  assert.equal((await c.sync()).moved, 1);
});

test('planning modifié pendant la synchro : aucune écriture, nouvel essai ensuite', async () => {
  const s = sheet('PLANNING', weekly([line(P.addDays(W1, 1), 'Carte de printemps', TEXT)], []));
  const c = client([s]); c.post(1, P.addDays(W1, 1), TEXT); await c.sync();
  c.post(1, P.addDays(W1, 2), TEXT);
  c.api.beforeRead = () => { s.rows.splice(3, 0, free.map(cell)); c.api.beforeRead = null; };
  await c.sync(); assert.equal(c.api.writes, 0);
  assert.equal((await c.sync()).moved, 1); assert.equal(read(s, 4, 0), S(P.addDays(W1, 2)));
});

test('en cas de doute, rien n’est relié ; le choix à la main suffit ensuite', async () => {
  const d = P.addDays(W1, 1);
  const s = sheet('PLANNING', weekly([line(d, 'Idée une'), line(d, 'Idée deux')], []));
  const c = client([s]); c.post(1, d, TEXT);
  assert.equal((await c.sync()).pending, 1); assert.equal(c.link(1), undefined);
  const { pending } = JSON.parse(db.prepare('SELECT report FROM pe_files WHERE blog_id = ?').get(c.blog).report);
  linkByHand(db.prepare('SELECT * FROM posts WHERE id = ?').get(`${c.blog}-1`), pending[0].options.find((o) => o.subject === 'Idée deux'));
  c.post(1, P.addDays(W1, 2), TEXT); assert.equal((await c.sync()).moved, 1);
  assert.equal(read(s, 4, 0), S(P.addDays(W1, 2))); assert.equal(read(s, 3, 0), S(d));
});

test('une story ne se relie pas à la ligne d’un post, et deux réseaux à des dates différentes bloquent', async () => {
  const d = P.addDays(W1, 1);
  const s = sheet('PLANNING', weekly([line(d, 'Carte de printemps', TEXT), line(d, 'Coulisses', '', { story: true })], []));
  const c = client([s]); c.post(1, d, TEXT); c.post(2, d, TEXT, { networks: ['facebook'] }); c.post(3, d, '', { type: 'STORY' });
  await c.sync();
  assert.equal(c.link(1).subject, 'Carte de printemps'); assert.equal(c.link(2).subject, 'Carte de printemps'); assert.equal(c.link(3).subject, 'Coulisses');
  c.post(1, P.addDays(W1, 2), TEXT); await c.sync(); assert.equal(c.link(1).state, 'bloque'); assert.equal(c.api.writes, 0);
  c.post(2, P.addDays(W1, 2), TEXT); assert.equal((await c.sync()).moved, 1);
});

test('dates écrites en texte et années fausses', () => {
  assert.equal(P.parseTextDate('19/04', '2026-04-15').iso, '2026-04-19');
  assert.equal(P.parseTextDate('jeudi 24 decembre  ', '2026-12-20').iso, '2026-12-24');
  assert.equal(P.parseTextDate('1er janvier', '2026-12-28').iso, '2027-01-01');
  assert.equal(P.parseTextDate('à définir', '2026-12-28'), null);
  const s = sheet('DECEMBRE 2026', [['SEMAINE DU 28/12/2026'], ...HEAD, [S('2026-01-01'), 'Vendredi', 'Bonne année', '', true, true, true, false, false, false, '', '']]);
  assert.equal(P.parseWorkbook([s], '2026-12-23').entries[0].date, '2027-01-01');
});

test('versions d’un même mois : la plus récente sert, les mois différents sont gardés', () => {
  const rows = weekly([line(W1, 'A'), line(P.addDays(W1, 1), 'B')], [line(W2, 'C')]);
  const wb = P.parseWorkbook([sheet('DEC-JAN', rows, 0), sheet('DEC-JAN V2', rows, 1), sheet('TRAME', rows, 2)], today);
  assert.deepEqual(wb.tabs, ['DEC-JAN V2']); assert.equal(wb.notices.length, 1);
  assert.equal(P.parseWorkbook([sheet('OCTOBRE 2026', rows, 0), sheet('NOVEMBRE 2026', rows, 1)], today).tabs.length, 2);
});

test('plannings reconnus d’après le nom du client', () => {
  const files = [{ id: 'a', name: 'PLANNING ÉDITORIAL l Maison Lumière' }, { id: 'b', name: 'PE HOTEL DES QUAIS' }, { id: 'c', name: 'Planning éditorial blog - Maison Lumière' }, { id: 'd', name: 'Devis Hôtel des Quais' }];
  assert.deepEqual(suggestFiles([{ blog_id: '1', label: 'Maison Lumière' }, { blog_id: '2', label: 'Hôtel des Quais' }, { blog_id: '3', label: 'Autre' }], files), { 1: 'a', 2: 'b' });
});
