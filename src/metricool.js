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

const AGENCY_DOMAIN = (process.env.AGENCY_EMAIL_DOMAIN || 'hehocom.fr').toLowerCase();
const decode = (t) => String(t || '')
  .replace(/&amp;/g, '&').replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim();
const dt = (x) => (typeof x === 'string' ? x : x?.dateTime || null);

/** Statut côté client d'un post Metricool (circuit de validation + publication). */
export function clientStatus(p) {
  const providers = p.providers || [];
  if (providers.length && providers.some((x) => x.status === 'PUBLISHED')) return 'publie';
  if (p.draft) return 'brouillon';
  const a = p.postApprovalData;
  if (!a || !a.approvalStatus) return 'aucun';
  if (a.approvalStatus === 'approved') return 'valide';
  // Un refus fait repasser le post en « pending » : on regarde le dernier avis.
  const events = (a.approvalEvents || []).filter((e) => !e.deleted && e.status !== 'pending')
    .sort((x, y) => String(dt(y.updatedDate)).localeCompare(String(dt(x.updatedDate))));
  if (events[0]?.status === 'rejected') return 'refuse';
  return 'attente';
}

export function normalizePost(p, blogId) {
  const date = p.publicationDate?.dateTime || p.publicationDate || p.date || null;
  const networks = (p.providers || []).map((x) => x.network || x).filter(Boolean);
  const notes = (p.notes || []).filter((n) => !n.deleted);
  const media = mediaUrls(p);
  if (!media.length && p.videoThumbnailUrl) media.push(p.videoThumbnailUrl);
  return {
    id: String(p.id ?? p.uuid),
    blog_id: String(blogId),
    publication_date: typeof date === 'string' ? date : null,
    networks: JSON.stringify(networks),
    text: p.text || p.content || p.message || p.caption || p.description || '',
    media: JSON.stringify(media),
    raw: JSON.stringify(p),
    client_status: clientStatus(p),
    post_type: p.instagramData?.type || p.facebookData?.type || p.linkedinData?.type || null,
    notes_count: notes.length,
    unread_notes: p.hasNotReadNotes ? 1 : 0,
    public_url: (p.providers || []).find((x) => x.publicUrl)?.publicUrl || null,
    author: p.creatorUserMail || null,
  };
}

/** Commentaires (notes) et avis de validation d'un post, prêts à enregistrer. */
export function feedbackFromPost(p, blogId) {
  const reviewers = new Set((p.postApprovalData?.approvalEvents || []).map((e) => String(e.reviewerMail || '').toLowerCase()).filter(Boolean));
  const isClient = (mail) => { const m = String(mail || '').toLowerCase(); return reviewers.has(m) || (m.includes('@') && !m.endsWith('@' + AGENCY_DOMAIN)); };
  const base = { blog_id: String(blogId), post_id: String(p.id ?? p.uuid), post_text: (p.text || '').slice(0, 1500), post_media: JSON.stringify(mediaUrls(p).slice(0, 4)) };
  const out = [];
  for (const n of p.notes || []) {
    if (n.deleted || !n.content) continue;
    out.push({ ...base, ext_id: `note-${n.id}`, source: 'metricool_note', is_client: isClient(n.userName) ? 1 : 0, verdict: 'commentaire',
      author: n.userName || '', comment: decode(n.content), created_at: dt(n.created) || dt(n.updated) || new Date().toISOString() });
  }
  for (const e of p.postApprovalData?.approvalEvents || []) {
    if (e.deleted || !['rejected', 'approved'].includes(e.status)) continue;
    const when = dt(e.updatedDate) || '';
    out.push({ ...base, ext_id: `review-${p.uuid || p.id}-${e.reviewerId || e.reviewerMail}-${when}-${e.status}`, source: 'metricool_review', is_client: 1,
      verdict: e.status === 'rejected' ? 'refuse' : 'valide', author: e.reviewerMail || '', comment: '', created_at: when || new Date().toISOString() });
  }
  return out;
}

const upsertBrand = db.prepare(`INSERT INTO brands (blog_id, label, timezone, networks, synced_at)
  VALUES (@blog_id, @label, @timezone, @networks, @synced_at)
  ON CONFLICT(blog_id) DO UPDATE SET label=excluded.label, timezone=excluded.timezone, networks=excluded.networks, synced_at=excluded.synced_at`);
const upsertPost = db.prepare(`INSERT INTO posts (id, blog_id, publication_date, networks, text, media, raw, synced_at,
    client_status, post_type, notes_count, unread_notes, public_url, author)
  VALUES (@id, @blog_id, @publication_date, @networks, @text, @media, @raw, @synced_at,
    @client_status, @post_type, @notes_count, @unread_notes, @public_url, @author)
  ON CONFLICT(id) DO UPDATE SET publication_date=excluded.publication_date, networks=excluded.networks,
    text=excluded.text, media=excluded.media, raw=excluded.raw, synced_at=excluded.synced_at,
    client_status=excluded.client_status, post_type=excluded.post_type, notes_count=excluded.notes_count,
    unread_notes=excluded.unread_notes, public_url=excluded.public_url, author=excluded.author,
    status = CASE WHEN posts.text <> excluded.text OR posts.media <> excluded.media
                  THEN 'a_controler' ELSE posts.status END,
    changed_at = CASE WHEN posts.text <> excluded.text OR posts.media <> excluded.media
                  THEN excluded.synced_at ELSE posts.changed_at END`);

// Metricool renvoie les réseaux connectés sous la forme { instagramData: {...}, facebookData: {...} } :
// on garde des noms simples (instagram, facebook…), ceux qu'attendent les endpoints d'analytics.
const NET_KEYS = { linkedinData: 'linkedin', linkedinCompany: 'linkedin', gbpData: 'gmb', gmbData: 'gmb', webData: 'web' };
export function cleanNetworks(list) {
  return [...new Set((list || []).map((k) => NET_KEYS[k] || String(k).replace(/Data$/, '')).filter(Boolean))];
}
// Remet d'aplomb les marques déjà enregistrées avec les anciens noms (instagramData…).
for (const b of db.prepare("SELECT blog_id, networks FROM brands WHERE networks LIKE '%Data%'").all()) {
  db.prepare('UPDATE brands SET networks = ? WHERE blog_id = ?').run(JSON.stringify(cleanNetworks(JSON.parse(b.networks || '[]'))), b.blog_id);
}

export async function syncBrands() {
  const t = now();
  const brands = DEMO ? DEMO_BRANDS : (await mc('/v2/settings/brands')).data.map((b) => ({
    blog_id: String(b.id), label: b.label, timezone: b.timezone || 'Europe/Paris',
    networks: JSON.stringify(cleanNetworks(Object.keys(b.networksData || {}))),
  }));
  for (const b of brands) upsertBrand.run({ ...b, synced_at: t });
  // Passage en mode réel : on retire les marques et posts de démonstration.
  if (!DEMO) db.prepare("DELETE FROM brands WHERE blog_id LIKE 'demo-%'").run();
  return brands.length;
}

const insertFeedback = db.prepare(`INSERT OR IGNORE INTO feedback (ext_id, blog_id, post_id, source, is_client, verdict, author, comment, post_text, post_media, created_at)
  VALUES (@ext_id, @blog_id, @post_id, @source, @is_client, @verdict, @author, @comment, @post_text, @post_media, @created_at)`);

/** Lit les posts Metricool d'une marque entre `pastDays` jours en arrière et `days` jours à venir. */
export async function fetchScheduled(blogId, { pastDays = 0, days = 14 } = {}) {
  const brand = db.prepare('SELECT * FROM brands WHERE blog_id = ?').get(blogId);
  if (!brand) throw new Error('Marque inconnue');
  if (DEMO) return DEMO_POSTS.filter((p) => p.blogId === blogId);
  const d = (x) => x.toISOString().slice(0, 10);
  const all = [];
  // Par tranches de 31 jours pour rester sous les limites de l'API.
  for (let t = Date.now() - pastDays * 864e5; t < Date.now() + days * 864e5; t += 31 * 864e5) {
    const end = Math.min(t + 31 * 864e5 - 864e5, Date.now() + days * 864e5);
    const res = await mc('/v2/scheduler/posts', { blogId, start: `${d(new Date(t))}T00:00:00`, end: `${d(new Date(end))}T23:59:59`,
      timezone: brand.timezone || 'Europe/Paris', extendedRange: 'false' });
    all.push(...(res.data || res || []));
  }
  return all;
}

/** Enregistre posts + retours client. Renvoie { posts, newFeedback }. */
export function storePosts(blogId, list) {
  const t = now(); let newFeedback = 0;
  db.transaction(() => {
    for (const p of list) {
      upsertPost.run({ ...normalizePost(p, blogId), synced_at: t });
      for (const f of feedbackFromPost(p, blogId)) newFeedback += insertFeedback.run(f).changes;
    }
  })();
  return { posts: list.length, newFeedback };
}

/** Synchronise une marque : 30 jours passés (retours client) + 45 jours à venir (planning). */
export async function syncPosts(blogId, opts = { pastDays: 30, days: 45 }) {
  return storePosts(blogId, await fetchScheduled(blogId, opts)).posts;
}

export async function syncAll() {
  await syncBrands();
  const brands = db.prepare('SELECT blog_id FROM brands').all();
  let n = 0;
  for (const b of brands) n += await syncPosts(b.blog_id);
  return n;
}

// ---------- Posts publiés et statistiques (analyse de l'historique) ----------
const ANALYTICS = {
  instagram: ['posts', 'reels'], facebook: ['posts', 'reels'], tiktok: ['posts'], linkedin: ['posts'],
  threads: ['posts'], pinterest: ['posts'], youtube: ['posts'], bluesky: ['posts'],
};
const pick = (o, keys) => { for (const k of keys) { const v = k.split('.').reduce((a, x) => a?.[x], o); if (v !== undefined && v !== null && v !== '') return v; } return null; };

/** Normalise un post publié quelle que soit la forme renvoyée par le réseau. */
export function normalizePublished(p, network, type) {
  const metrics = {};
  for (const [k, v] of Object.entries(p)) {
    if (typeof v === 'number' && !/id$|^id|timestamp|date|time$/i.test(k)) metrics[k] = v;
  }
  const inter = Object.entries(metrics).filter(([k]) => /like|comment|share|save|reaction|interaction|repost|retweet/i.test(k) && !/rate/i.test(k))
    .reduce((a, [, v]) => a + v, 0);
  const engagement = typeof metrics.engagement === 'number' ? metrics.engagement : inter;
  const date = pick(p, ['created.dateTime', 'publishedAt.dateTime', 'publicationDate.dateTime', 'created', 'publishedAt', 'date', 'timestamp']);
  return {
    network, type,
    date: typeof date === 'string' ? date.slice(0, 16) : (typeof date === 'number' ? new Date(date).toISOString().slice(0, 16) : ''),
    text: String(pick(p, ['text', 'content', 'caption', 'message', 'description', 'title']) || '').slice(0, 600),
    url: pick(p, ['url', 'permalink', 'link', 'postUrl']),
    image: pick(p, ['imageUrl', 'picture', 'fullPicture', 'thumbnailUrl', 'thumbnail', 'image', 'mediaUrl', 'coverImageUrl']),
    metrics, engagement, interactions: inter,
  };
}

/** Récupère les posts publiés d'une marque sur `months` mois, tous réseaux confondus. */
export async function fetchPublished(brand, months, onNetwork = () => {}) {
  if (DEMO) return { posts: demoPublished(brand, months), errors: [] };
  const to = new Date(); const from = new Date(Date.now() - months * 30.5 * 864e5);
  const d = (x) => x.toISOString().slice(0, 10);
  const networks = cleanNetworks(JSON.parse(brand.networks || '[]')).filter((n) => ANALYTICS[n]);
  const posts = [], errors = [];
  for (const net of networks) {
    for (const type of ANALYTICS[net]) {
      try {
        const res = await mc(`/v2/analytics/${type}/${net}`, { blogId: brand.blog_id, from: `${d(from)}T00:00:00`, to: `${d(to)}T23:59:59`, timezone: brand.timezone || 'Europe/Paris' });
        const list = Array.isArray(res) ? res : res.data || [];
        for (const p of list) posts.push(normalizePublished(p, net, type));
        onNetwork(net, type, list.length);
      } catch (e) { errors.push(`${net}/${type} : ${e.message.slice(0, 120)}`); onNetwork(net, type, -1); }
    }
  }
  return { posts, errors };
}

function demoPublished(brand, months) {
  const themes = [['Plat du jour en gros plan, lumière naturelle', 180], ['Équipe en cuisine, coulisses', 240], ['Salle vide le matin', 40],
    ['Promo -20 % texte incrusté', 35], ['Portrait du chef souriant', 260], ['Carte d\'hiver, photo sombre', 55], ['Vin et accords, ambiance soir', 120]];
  return Array.from({ length: Math.min(12 * months, 60) }, (_, i) => {
    const [text, base] = themes[i % themes.length];
    const likes = Math.round(base * (0.8 + ((i * 37) % 10) / 20));
    return { network: i % 3 ? 'instagram' : 'facebook', type: 'posts', date: new Date(Date.now() - i * 2.5 * 864e5).toISOString().slice(0, 16),
      text: `${text} #${brand.label.split(' ')[0]}`, url: null, image: null, metrics: { likes, comments: Math.round(likes / 12), saved: Math.round(likes / 20) },
      engagement: likes + Math.round(likes / 12), interactions: likes + Math.round(likes / 12) };
  });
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
    media: ['https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=1200'],
    postApprovalData: { approvalStatus: 'approved', approvalEvents: [{ status: 'approved', reviewerMail: 'client@maison-lumiere.fr', reviewerId: 9, updatedDate: { dateTime: inDays(0, 9) } }] } },
  { blogId: 'demo-resto', id: 'demo-2', publicationDate: { dateTime: inDays(3, 18) }, providers: [{ network: 'instagram' }],
    text: "Nouvelle carte d'hiver : velouté de potimaron et noisettes torréfiées. A découvrir des ce soir !! #MaisonLumiere",
    media: ['https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=1200'],
    postApprovalData: { approvalStatus: 'pending', approvalEvents: [{ status: 'rejected', reviewerMail: 'client@maison-lumiere.fr', reviewerId: 9, updatedDate: { dateTime: inDays(-1, 10) } }] },
    notes: [{ id: 901, userName: 'client@maison-lumiere.fr', content: 'J&amp;#39;aime pas cette photo, trop sombre. Et il manque l&amp;#39;accent sur « À découvrir ».', created: { dateTime: inDays(-1, 10) } }] },
  { blogId: 'demo-hotel', id: 'demo-3', publicationDate: { dateTime: inDays(2, 9) }, providers: [{ network: 'linkedin' }],
    text: "Vos séminaires au bord du Rhône : 6 salles modulables, lumière naturelle et cuisine maison. Contactez notre équipe événementiel.",
    media: ['https://images.unsplash.com/photo-1497366216548-37526070297c?w=1200'] },
];

/** Envoi vers Metricool. `sent` sur l'erreur : la requête est partie sans réponse claire, le post existe peut-être. */
async function mcWrite(method, pathname, blogId, body) {
  const url = new URL(BASE + pathname);
  url.searchParams.set('blogId', blogId);
  url.searchParams.set('userId', USER_ID);
  url.searchParams.set('integrationSource', 'control-cm');
  let res, out;
  try {
    res = await fetch(url, { method, headers: { 'X-Mc-Auth': TOKEN, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) });
    out = await res.text();
  } catch (e) { throw Object.assign(new Error(`Metricool ne répond pas : ${e.message}`), { sent: true }); }
  if (!res.ok) throw Object.assign(new Error(`Metricool : HTTP ${res.status} ${out.slice(0, 300)}`), { sent: res.status >= 500 });
  try { return JSON.parse(out); } catch { return { ok: true }; }
}

/**
 * Met à jour un post planifié dans Metricool (PUT /v2/scheduler/posts/{id}).
 * `raw` est l'objet complet renvoyé par Metricool, avec seulement les champs modifiés changés.
 */
export async function updateScheduledPost(blogId, raw) {
  if (DEMO) return { demo: true };
  return mcWrite('PUT', `/v2/scheduler/posts/${raw.id}`, blogId, raw);
}

/** Version actuelle d'un post dans Metricool, pour ne pas écraser une modification faite depuis la dernière synchronisation. */
export async function fetchPost(blogId, id) {
  if (DEMO) return DEMO_POSTS.find((p) => p.id === id);
  const res = await mc(`/v2/scheduler/posts/${encodeURIComponent(id)}`, { blogId });
  const post = res.data || res;
  if (String(post?.id) !== String(id)) throw new Error('Post introuvable dans Metricool, resynchronisez.');
  return post;
}

/** Relecteurs possibles et réglages de validation d'une marque, tels que définis dans Metricool. */
export async function fetchApprovalConfig(blogId) {
  if (DEMO) return { approvalCriteria: 'demo', sendMailToReviewers: true, possibleReviewers: [{ userId: 9, mail: 'client@maison-lumiere.fr', fullName: 'Client démo', selected: true }] };
  const res = await mc('/v2/scheduler/posts/approvals-config', { blogId });
  return res.data || res;
}

/** Envoie des posts d'une même marque en validation (PUT /v2/scheduler/posts). */
export async function sendToReview(blogId, approvalData, posts) {
  if (DEMO) return { demo: true };
  return mcWrite('PUT', '/v2/scheduler/posts', blogId, { approvalData, posts });
}

/** Crée un post complet (voir buildPost dans programming.js) : brouillon ou programmé selon `draft` et `autoPublish`. */
export async function createPost(blogId, body) {
  if (DEMO) return { demo: true, id: `demo-post-${Date.now()}` };
  const j = await mcWrite('POST', '/v2/scheduler/posts', blogId, body);
  return j.data || j;
}

/**
 * Crée un post dans Metricool (POST /v2/scheduler/posts). Utilisé pour envoyer les idées du planning éditorial
 * en BROUILLON (draft: true, autoPublish: false) : rien n'est publié, la CM finalise dans Metricool.
 */
export async function createDraftPost(blogId, { dateTime, timezone, text, network, media = [] }) {
  return createPost(blogId, { publicationDate: { dateTime, timezone: timezone || 'Europe/Paris' }, text, providers: [{ network }], autoPublish: false, draft: true, shortener: false,
    ...(media.length ? { media, saveExternalMediaFiles: true } : {}) });
}

// ---------- Commentaires (Inbox Metricool : GET /v2/inbox/post-comments, un appel par réseau) ----------
export const COMMENT_NETWORKS = ['instagram', 'facebook', 'linkedin', 'youtube', 'tiktok'];
export async function fetchComments(brand, network) {
  if (DEMO) {
    if (network !== 'instagram') return [];
    return [
      { ext_id: `demo-c1-${brand.blog_id}`, network, author: 'julie.m', text: 'Vous êtes ouverts le 31 au soir ? 😍', created: new Date(Date.now() - 3600e3).toISOString(), post_text: 'Notre salle vous attend…', post_url: null },
      { ext_id: `demo-c2-${brand.blog_id}`, network, author: 'marc_lyon', text: 'Super soirée hier, merci à toute l’équipe !', created: new Date(Date.now() - 7200e3).toISOString(), post_text: 'Nouvelle carte d’hiver…', post_url: null },
      { ext_id: `demo-c3-${brand.blog_id}`, network, author: 'client.mecontent', text: 'Service très long samedi, 45 min pour un plat…', created: new Date(Date.now() - 9000e3).toISOString(), post_text: 'Nouvelle carte d’hiver…', post_url: null },
    ];
  }
  // L'Inbox Metricool attend « provider » en majuscules et renvoie des fils : { id, status, creationDate, participants, root:{ text, element:{ text, link }, properties:{ permalink } } }.
  const provider = { tiktok: 'TIKTOKBUSINESS' }[network] || network.toUpperCase();
  const res = await mc('/v2/inbox/post-comments', { blogId: brand.blog_id, provider });
  const list = Array.isArray(res) ? res : res.data || [];
  const out = [];
  for (const t of list) {
    const root = t.root || {};
    const text = decode(root.text || pick(t, ['text', 'message']) || '');
    const id = t.id || root.id;
    if (!text || id == null) continue;
    out.push({ ext_id: `${network}-${id}`, network, text,
      author: String(t.participants?.[0]?.name || root.owner || '').slice(0, 80),
      created: String(t.creationDate || root.creationDate || ''),
      post_text: decode(root.element?.text || '').slice(0, 300),
      post_url: root.properties?.permalink || root.element?.link || null,
      status: t.status || '' });
  }
  return out;
}
