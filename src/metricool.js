// Lecture des posts planifiés via l'API REST Metricool (plan Advanced ou Custom requis).
// Doc : https://help.metricool.com/basic-guide-for-api-integration-r97af
import { db, now } from './db.js';

const BASE = 'https://app.metricool.com/api';
const TOKEN = process.env.METRICOOL_API_TOKEN;
const USER_ID = process.env.METRICOOL_USER_ID;
export const DEMO = !TOKEN || !USER_ID;

async function mc(pathname, params = {}) {
  const url = new URL(BASE + pathname);
  url.searchParams.set('userId', USER_ID);
  url.searchParams.set('integrationSource', 'control-cm');
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { 'X-Mc-Auth': TOKEN, accept: 'application/json' } });
  if (!res.ok) throw new Error(`Metricool ${pathname} : HTTP ${res.status} ${await res.text().catch(() => '')}`.slice(0, 400));
  return res.json();
}

/** Extrait les URLs des médias quelle que soit la forme renvoyée par l'API. */
function mediaUrls(p) {
  const out = [];
  for (const m of p.media || p.mediaList || []) {
    if (typeof m === 'string') out.push(m);
    else if (m && typeof m === 'object') out.push(m.url || m.mediaUrl || m.originalUrl || m.thumbnailUrl);
  }
  return out.filter(Boolean);
}

export function normalizePost(p, blogId) {
  const date = p.publicationDate?.dateTime || p.publicationDate || p.date || null;
  const networks = (p.providers || []).map((x) => x.network || x).filter(Boolean);
  return {
    id: String(p.id ?? p.uuid),
    blog_id: String(blogId),
    publication_date: typeof date === 'string' ? date : null,
    networks: JSON.stringify(networks),
    text: p.text || '',
    media: JSON.stringify(mediaUrls(p)),
    raw: JSON.stringify(p),
  };
}

const upsertBrand = db.prepare(`INSERT INTO brands (blog_id, label, timezone, networks, synced_at)
  VALUES (@blog_id, @label, @timezone, @networks, @synced_at)
  ON CONFLICT(blog_id) DO UPDATE SET label=excluded.label, timezone=excluded.timezone, networks=excluded.networks, synced_at=excluded.synced_at`);
const upsertPost = db.prepare(`INSERT INTO posts (id, blog_id, publication_date, networks, text, media, raw, synced_at)
  VALUES (@id, @blog_id, @publication_date, @networks, @text, @media, @raw, @synced_at)
  ON CONFLICT(id) DO UPDATE SET publication_date=excluded.publication_date, networks=excluded.networks,
    text=excluded.text, media=excluded.media, raw=excluded.raw, synced_at=excluded.synced_at,
    status = CASE WHEN posts.text <> excluded.text OR posts.media <> excluded.media
                  THEN 'a_controler' ELSE posts.status END`);

export async function syncBrands() {
  const t = now();
  const brands = DEMO ? DEMO_BRANDS : (await mc('/v2/settings/brands')).data.map((b) => ({
    blog_id: String(b.id), label: b.label, timezone: b.timezone || 'Europe/Paris',
    networks: JSON.stringify(Object.keys(b.networksData || {})),
  }));
  for (const b of brands) upsertBrand.run({ ...b, synced_at: t });
  // Passage en mode réel : on retire les marques et posts de démonstration.
  if (!DEMO) db.prepare("DELETE FROM brands WHERE blog_id LIKE 'demo-%'").run();
  return brands.length;
}

/** Importe les posts planifiés des `days` prochains jours pour une marque. */
export async function syncPosts(blogId, days = 14) {
  const brand = db.prepare('SELECT * FROM brands WHERE blog_id = ?').get(blogId);
  if (!brand) throw new Error('Marque inconnue');
  const t = now();
  let posts;
  if (DEMO) {
    posts = DEMO_POSTS.filter((p) => p.blogId === blogId);
  } else {
    const start = new Date(); const end = new Date(Date.now() + days * 864e5);
    const d = (x) => x.toISOString().slice(0, 10);
    const res = await mc('/v2/scheduler/posts', {
      blogId, start: `${d(start)}T00:00:00`, end: `${d(end)}T23:59:59`,
      timezone: brand.timezone || 'Europe/Paris', extendedRange: 'false',
    });
    posts = res.data || res || [];
  }
  const tx = db.transaction((list) => { for (const p of list) upsertPost.run({ ...normalizePost(p, blogId), synced_at: t }); });
  tx(posts);
  return posts.length;
}

export async function syncAll() {
  await syncBrands();
  const brands = db.prepare('SELECT blog_id FROM brands').all();
  let n = 0;
  for (const b of brands) n += await syncPosts(b.blog_id);
  return n;
}

// ---------- Données de démonstration (sans clé Metricool) ----------
const inDays = (n, h) => { const d = new Date(Date.now() + n * 864e5); d.setHours(h, 0, 0, 0); return d.toISOString().slice(0, 19); };
const DEMO_BRANDS = [
  { blog_id: 'demo-resto', label: 'Maison Lumière (restaurant, démo)', timezone: 'Europe/Paris', networks: '["instagram","facebook"]' },
  { blog_id: 'demo-hotel', label: 'Hôtel des Quais (démo)', timezone: 'Europe/Paris', networks: '["instagram","linkedin"]' },
];
const DEMO_POSTS = [
  { blogId: 'demo-resto', id: 'demo-1', publicationDate: { dateTime: inDays(1, 11) }, providers: [{ network: 'instagram' }, { network: 'facebook' }],
    text: "Notre salle vous attend pour un déjeuner au calme 🍽️ Réservez votre table dès maintenant, lien en bio ! #MaisonLumiere #Lyon #Bistronomie",
    media: ['https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=1200'] },
  { blogId: 'demo-resto', id: 'demo-2', publicationDate: { dateTime: inDays(3, 18) }, providers: [{ network: 'instagram' }],
    text: "Nouvelle carte d'hiver : velouté de potimaron et noisettes torréfiées. A découvrir des ce soir !! #MaisonLumiere",
    media: ['https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=1200'] },
  { blogId: 'demo-hotel', id: 'demo-3', publicationDate: { dateTime: inDays(2, 9) }, providers: [{ network: 'linkedin' }],
    text: "Vos séminaires au bord du Rhône : 6 salles modulables, lumière naturelle et cuisine maison. Contactez notre équipe événementiel.",
    media: ['https://images.unsplash.com/photo-1497366216548-37526070297c?w=1200'] },
];
