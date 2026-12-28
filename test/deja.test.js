// Mémoire « déjà publié » : regroupement des sources, retraits, empreintes visuelles. Données fictives.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'deja-')), 'test.db');
for (const k of ['ANTHROPIC_API_KEY', 'METRICOOL_API_TOKEN', 'METRICOOL_USER_ID']) delete process.env[k];
const { db } = await import('../src/db.js');
const D = await import('../src/deja.js');
const { checkRepeats } = await import('../src/deja-ai.js');
const { imageHash, sameImage, shrink } = await import('../src/image-hash.js');

const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const TEXT = 'Le brunch du dimanche revient avec ses pancakes maison et son buffet de saison';
const pub = (network, n, text, extra = {}) => D.fromPublished({ network, type: 'posts', date: `${day(n)}T10:00`, text, url: `https://exemple.test/${network}/${n}/${text.length}`, image: null, engagement: 10, ...extra });
const mc = (id, n, text, extra = {}) => D.fromScheduled({ id, publicationDate: { dateTime: `${day(n)}T10:00:00` }, providers: [{ network: 'instagram' }], text, media: [], ...extra }, 'b');

test('le même post sur trois réseaux et dans Metricool ne compte qu’une fois', () => {
  D.storeContents('a', [pub('instagram', -10, TEXT), pub('facebook', -10, `${TEXT} !`), pub('tiktok', -8, TEXT), mc('1', -10, TEXT, { providers: [{ network: 'instagram', status: 'PUBLISHED' }] })]);
  const rows = D.listContents('a');
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].networks.sort(), ['facebook', 'instagram', 'tiktok']);
  assert.deepEqual(rows[0].stats, { instagram: 10, facebook: 10, tiktok: 10 });
});

test('le même texte republié des mois plus tard est un autre contenu', () => {
  D.storeContents('b1', [pub('instagram', -10, TEXT), pub('instagram', -100, TEXT)]);
  assert.equal(D.listContents('b1').length, 2);
});

test('une ligne du planning rejoint son post, une ligne annulée est ignorée', () => {
  const line = (subject, status = '') => D.fromPlanning({ date: day(-10), subject, message: '', status, networks: [], kind: 'feed' });
  assert.equal(line('Brunch', 'Annulé'), null);
  D.storeContents('c', [line('Brunch dimanche pancakes'), pub('instagram', -10, TEXT)]);
  const [row, ...rest] = D.listContents('c');
  assert.equal(rest.length, 0);
  assert.equal(row.statut, 'publie');
  assert.equal(row.pe_subject, 'Brunch dimanche pancakes');
});

test('un brouillon passé jamais publié n’est pas un sujet traité', () => {
  assert.equal(mc('2', -5, TEXT, { draft: true }), null);
});

test('un post à venir supprimé disparaît, sauf si la source n’a pas répondu', () => {
  D.storeContents('d', [mc('3', 5, TEXT), mc('4', 9, 'Notre équipe vous présente la nouvelle terrasse')], ['mc:']);
  D.storeContents('d', []);
  assert.equal(D.listContents('d').length, 2);
  D.storeContents('d', [mc('3', 6, TEXT)], ['mc:']);
  assert.deepEqual(D.listContents('d').map((r) => r.date), [day(6)]);
});

test('un contenu lu n’est relu que si son texte ou son visuel change', () => {
  const items = [pub('instagram', -10, TEXT), pub('facebook', -10, `${TEXT}, réservez vite votre table pour ce week-end`)];
  D.storeContents('e', items);
  db.prepare("UPDATE contents SET read_at = 'x' WHERE blog_id = 'e'").run();
  D.storeContents('e', [{ ...items[0], image: null }, items[1]]);
  assert.equal(D.listContents('e')[0].read_at, 'x');
  D.storeContents('e', [{ ...items[0], image: 'https://exemple.test/i.jpg' }]);
  assert.equal(D.listContents('e')[0].read_at, null);
  db.prepare("UPDATE contents SET read_at = 'x' WHERE blog_id = 'e'").run();
  D.storeContents('e', [{ ...items[0], image: 'https://exemple.test/i.jpg?signature=2' }]);
  assert.equal(D.listContents('e')[0].read_at, 'x');
});

test('les sujets sont regroupés avec leur dernière date et leur résultat', () => {
  const rows = [1, 2, 3, 4, 5, 6].map((i) => ({ id: i, date: day(-i * 10), statut: 'publie', networks: ['instagram'], stats: { instagram: i === 1 ? 100 : 10 }, sujet: i < 3 ? (i === 1 ? 'Équipe' : 'equipe') : `S${i}`, text: '' }));
  const [t] = D.topics(rows);
  assert.equal(t.n, 2); assert.equal(t.last, day(-10)); assert.ok(t.perf > 1.5);
  assert.match(D.memoryText(rows).split('\n')[0], /^#1 \| .*Équipe.*a bien marché$/);
});

test('contrôle des redites : le contenu passé le plus proche est cité', async () => {
  const found = await checkRepeats({ brand: { label: 'Démo' }, posts: [{ id: 1, sujet: 'equipe', titre: 'x' }, { id: 2, sujet: 'Neuf', titre: 'y' }], rows: [{ id: 7, sujet: 'Équipe' }], memory: '' });
  assert.equal(found.get(1).id, 7); assert.equal(found.get(2).verdict, 'nouveau');
});

test('un visuel redimensionné est reconnu, un autre non, une image unie est ignorée', async () => {
  const img = (src) => execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', src, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', 'pipe:1'], { maxBuffer: 1e8 });
  const a = img('mandelbrot=size=900x900'), b = img('testsrc=size=900x900');
  const small = await shrink(a, 300);
  assert.ok(sameImage(await imageHash(a), await imageHash(small)));
  assert.ok(!sameImage(await imageHash(a), await imageHash(b)));
  assert.equal(await imageHash(img('color=red:size=300x300')), null);
  assert.equal(await imageHash(Buffer.from('pas une image')), null);
  // Médiathèque : la photo déjà publiée est cochée « utilisé ».
  db.exec('CREATE TABLE media_assets (id INTEGER PRIMARY KEY, blog_id TEXT, url TEXT, thumb TEXT, used INTEGER DEFAULT 0, hash TEXT)');
  const { MEDIA_DIR } = await import('../src/retouch.js');
  fs.writeFileSync(path.join(MEDIA_DIR, 'a.png'), a); fs.writeFileSync(path.join(MEDIA_DIR, 'b.png'), b);
  db.exec("INSERT INTO media_assets (id, blog_id, url) VALUES (1, 'f', '/media/a.png'), (2, 'f', '/media/b.png')");
  D.storeContents('f', [pub('instagram', -10, TEXT)]);
  db.prepare("UPDATE contents SET hash = ? WHERE blog_id = 'f'").run(await imageHash(small));
  await D.markUsedAssets('f');
  assert.deepEqual(db.prepare('SELECT used FROM media_assets ORDER BY id').all().map((r) => r.used), [1, 0]);
});
