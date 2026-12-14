// Médiathèque client + studio de création : l'IA décrit les médias, propose les posts réseau par réseau,
// et génère visuels (texte → image) ou vidéos (image → vidéo) sur fal.ai quand il n'y a pas de média.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { betaJSONSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/beta/json-schema';
import { client, MODEL, AI_DEMO } from './analyze.js';
import { FAL_KEY, MEDIA_DIR } from './retouch.js';

export const LIB_DIR = path.join(MEDIA_DIR, 'lib');
fs.mkdirSync(LIB_DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FALLBACK = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
async function call(params) {
  try { return await client.beta.messages.parse({ ...params, ...FALLBACK }); } catch (e) {
    if (e?.status === 400 && /fallback/i.test(e.message || '')) return client.beta.messages.parse(params);
    throw e;
  }
}
const check = (r) => {
  if (r.stop_reason === 'refusal') throw new Error("L'IA a refusé cette demande.");
  if (r.stop_reason === 'max_tokens') throw new Error("Réponse de l'IA trop longue, relancez avec moins de médias.");
};
const ficheText = (p) => Object.entries(p || {}).filter(([, v]) => String(v || '').trim()).map(([k, v]) => `- ${k} : ${v}`).join('\n') || '(fiche vide)';

/** Modèles fal.ai de création (pas d'édition) : image à partir d'un texte, vidéo à partir d'une image. */
export const FAL_CREATE = {
  image: { id: 'fal-ai/flux-2-pro', label: 'FLUX.2 Pro' },
  video: { id: 'fal-ai/kling-video/v3/pro/image-to-video', label: 'Kling 3.0 Pro' },
};

// ---------------------------------------------------------------------------
// Fichiers
// ---------------------------------------------------------------------------
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };
export const kindOf = (mime) => (String(mime).startsWith('video/') ? 'video' : 'image');
export const isAllowed = (mime) => Object.keys(EXT).includes(String(mime).split(';')[0]);

/** Range un fichier (buffer ou chemin temporaire) dans la médiathèque du client et renvoie son URL publique. */
export function storeFile(blogId, { buffer, tmpPath, mime }) {
  const dir = path.join(LIB_DIR, String(blogId).replace(/[^\w-]/g, '_'));
  fs.mkdirSync(dir, { recursive: true });
  const name = `${crypto.randomUUID()}.${EXT[mime] || 'bin'}`;
  const dest = path.join(dir, name);
  if (tmpPath) fs.renameSync(tmpPath, dest); else fs.writeFileSync(dest, buffer);
  return { file: dest, url: `/media/lib/${path.basename(dir)}/${name}`, size: fs.statSync(dest).size };
}

/** Image d'aperçu d'une vidéo (ffmpeg), pour l'affichage et pour que l'IA « voie » la vidéo. */
export function videoThumb(file) {
  return new Promise((resolve) => {
    const out = file.replace(/\.\w+$/, '.thumb.jpg');
    execFile('ffmpeg', ['-y', '-ss', '1', '-i', file, '-frames:v', '1', '-vf', 'scale=720:-2', out], { timeout: 60e3 }, (err) => resolve(err || !fs.existsSync(out) ? null : out));
  });
}
export const fileFromUrl = (url) => (String(url).startsWith('/media/') ? path.join(MEDIA_DIR, String(url).slice('/media/'.length)) : null);

/** Télécharge un média depuis un lien (Frame.io « download », Drive, Dropbox, WeTransfer direct…). */
export async function downloadToLibrary(blogId, url) {
  const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(5 * 60e3) });
  if (!r.ok) throw new Error(`Téléchargement : HTTP ${r.status}`);
  const mime = (r.headers.get('content-type') || '').split(';')[0];
  if (!isAllowed(mime)) throw new Error(`Format non pris en charge (${mime || 'inconnu'}) : il faut un lien direct vers le fichier (image ou vidéo).`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > 500 * 1024 * 1024) throw new Error('Fichier trop lourd (500 Mo max).');
  return { ...storeFile(blogId, { buffer: buf, mime }), mime };
}

function imageBlock(file) {
  if (!file || !fs.existsSync(file)) return null;
  const ext = path.extname(file).slice(1).toLowerCase();
  const media = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' }[ext];
  if (!media) return null;
  const buf = fs.readFileSync(file);
  if (buf.length > 4.5 * 1024 * 1024) return null;
  return { type: 'image', source: { type: 'base64', media_type: media, data: buf.toString('base64') } };
}

// ---------------------------------------------------------------------------
// 1. Description d'un média par l'IA (tags, qualité, réseaux conseillés)
// ---------------------------------------------------------------------------
const DESC_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['description', 'tags', 'qualite', 'remarques', 'reseaux', 'idees'],
  properties: {
    description: { type: 'string', description: 'Ce que montre le média, 1-2 phrases.' },
    tags: { type: 'array', items: { type: 'string' }, description: '3 à 8 mots-clés (sujet, ambiance, saison).' },
    qualite: { type: 'integer', description: 'Qualité pour une publication, sur 10.' },
    remarques: { type: 'string', description: 'Défauts à corriger avant publication (vide si rien).' },
    reseaux: { type: 'array', items: { type: 'string' }, description: 'Réseaux où ce média a le plus de sens.' },
    idees: { type: 'array', items: { type: 'string' }, description: '2 idées de post avec ce média.' },
  },
};
export async function describeAsset({ brand, profile, file, kind, name }) {
  if (AI_DEMO) { await sleep(500); return { description: `${kind === 'video' ? 'Vidéo' : 'Photo'} « ${name} » (mode démo).`, tags: ['démo'], qualite: 7, remarques: '', reseaux: ['instagram'], idees: ['Post coulisses', 'Story'] }; }
  const block = imageBlock(file);
  if (!block) return { description: `${kind === 'video' ? 'Vidéo' : 'Fichier'} « ${name} » (aperçu indisponible).`, tags: [], qualite: 0, remarques: '', reseaux: [], idees: [] };
  const r = await call({
    model: MODEL, max_tokens: 3000, output_config: { effort: 'low', format: betaJSONSchemaOutputFormat(DESC_SCHEMA) },
    system: 'Tu es directeur artistique social media. Tu décris un média de la banque d’images d’un client pour que l’équipe le retrouve et l’utilise au bon endroit. En français, concis.',
    messages: [{ role: 'user', content: [block, { type: 'text', text: `Client : ${brand.label}. ${kind === 'video' ? 'Ceci est une image extraite d’une VIDÉO.' : ''} Nom du fichier : ${name}.\nFiche : ${ficheText(profile).slice(0, 2500)}` }] }],
  });
  check(r);
  return r.parsed_output;
}

// ---------------------------------------------------------------------------
// 2. Studio : propositions de posts multi-réseaux
// ---------------------------------------------------------------------------
const PROP_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['propositions'],
  properties: { propositions: { type: 'array', items: { type: 'object', additionalProperties: false,
    required: ['titre', 'medias', 'date_conseillee', 'reseaux', 'retouche', 'creation_ia'],
    properties: {
      titre: { type: 'string' },
      medias: { type: 'array', items: { type: 'integer' }, description: 'Numéros des médias utilisés (vide si création IA).' },
      date_conseillee: { type: 'string', description: 'YYYY-MM-DD' },
      reseaux: { type: 'array', description: 'Un élément par réseau où publier ce post (seulement ceux où il a du sens).', items: { type: 'object', additionalProperties: false,
        required: ['reseau', 'format', 'objectif', 'heure', 'texte', 'pourquoi'],
        properties: { reseau: { type: 'string' }, format: { type: 'string', enum: ['post', 'carrousel', 'reel', 'story', 'video', 'article'] },
          objectif: { type: 'string', enum: ['notoriete', 'engagement', 'conversion', 'communaute', 'recrutement'] }, heure: { type: 'string', description: 'HH:MM' },
          texte: { type: 'string', description: 'Légende adaptée à ce réseau (longueur, ton, hashtags, CTA)' }, pourquoi: { type: 'string' } } } },
      retouche: { type: 'object', additionalProperties: false, required: ['necessaire', 'consigne'], properties: { necessaire: { type: 'boolean' }, consigne: { type: 'string', description: 'En anglais, pour un modèle d’édition d’image (vide si rien)' } } },
      creation_ia: { type: 'object', additionalProperties: false, required: ['necessaire', 'prompt', 'video'], properties: {
        necessaire: { type: 'boolean', description: 'true si aucun média ne convient : visuel à générer' },
        prompt: { type: 'string', description: 'Prompt en anglais, photo réaliste dans la charte du client (vide si pas de création)' },
        video: { type: 'boolean', description: 'true si une courte vidéo animée serait plus forte (reel)' } } },
    } } } },
};
const STUDIO_SYSTEM = `Tu es le meilleur community manager de France. À partir des médias fournis par l'agence (photos, vidéos) et de tout ce qu'on sait du client, tu prépares des posts prêts à valider.
- Pour chaque post, choisis les réseaux où il a du sens (pas tous par défaut) et adapte vraiment chaque légende au réseau : Instagram (accroche, emojis, hashtags), Facebook (plus conversationnel), LinkedIn (angle professionnel, sans hashtags en masse), TikTok (très court), X (concis).
- Explique l'objectif et le pourquoi (ce qui a marché dans l'historique, temps fort, pilier de la stratégie).
- Si un média a un défaut corrigeable (lumière, objet parasite), propose une consigne de retouche.
- S'il n'y a pas de média adapté au sujet demandé, propose une création IA (prompt photo réaliste, fidèle à la charte, sans texte incrusté sauf demande) et dis si une courte vidéo serait plus forte.
- Ne publie rien d'inventé sur les offres ou les prix : [à compléter] si une info manque. En français (sauf les prompts, en anglais).`;

export async function proposePosts({ brand, profile, strategy, insight, learnings, assets, theme, count, networks, step }) {
  if (AI_DEMO) {
    step('ia', 'doing'); await sleep(1200); step('ia', 'done', 'mode démo');
    const base = assets.length ? assets : [null];
    return { propositions: base.slice(0, count).map((a, i) => ({ titre: theme || `Proposition ${i + 1}`, medias: a ? [1 + i] : [], date_conseillee: new Date(Date.now() + (i + 2) * 864e5).toISOString().slice(0, 10),
      reseaux: networks.slice(0, 2).map((n) => ({ reseau: n, format: 'post', objectif: 'engagement', heure: '18:30', texte: `(démo) Légende ${n} : ${theme || 'nouveau post'} ✨ #demo`, pourquoi: 'Mode démo' })),
      retouche: { necessaire: false, consigne: '' }, creation_ia: { necessaire: !a, prompt: a ? '' : 'Festive restaurant table for New Year, warm light, realistic photo', video: false } })) };
  }
  step('ia', 'doing', `${assets.length} média(s)`);
  const content = [];
  for (const [i, a] of assets.entries()) {
    const b = imageBlock(a.thumb ? fileFromUrl(a.thumb) : fileFromUrl(a.url));
    content.push({ type: 'text', text: `MÉDIA ${i + 1} · ${a.kind}${a.kind === 'video' ? ' (image extraite)' : ''} · ${a.name} · ${a.description || ''}` });
    if (b) content.push(b);
  }
  content.push({ type: 'text', text: `CLIENT : ${brand.label}
RÉSEAUX DU CLIENT : ${networks.join(', ')}
DEMANDE : ${theme ? `posts sur le thème « ${theme} »` : 'tirer le meilleur de ces médias'} · ${count} proposition(s) maximum · à partir du ${new Date(Date.now() + 864e5).toISOString().slice(0, 10)}

FICHE :
${ficheText(profile).slice(0, 5000)}

STRATÉGIE : ${strategy ? JSON.stringify({ positionnement: strategy.positionnement, piliers: strategy.piliers, par_reseau: strategy.par_reseau }).slice(0, 4000) : '(pas encore de stratégie)'}

CE QUI MARCHE (historique) : ${insight ? JSON.stringify({ par_reseau: insight.par_reseau, formats_gagnants: insight.formats_gagnants, sujets_gagnants: insight.sujets_gagnants, moments: insight.moments }).slice(0, 5000) : '(non analysé)'}

GOÛTS DU CLIENT : ${learnings.map((l) => `[${l.kind}] ${l.text}`).join(' ; ').slice(0, 3000) || '(aucun)'}` });
  const r = await call({ model: MODEL, max_tokens: 16000, system: STUDIO_SYSTEM, output_config: { effort: 'medium', format: betaJSONSchemaOutputFormat(PROP_SCHEMA) }, messages: [{ role: 'user', content }] });
  check(r);
  step('ia', 'done', `${r.parsed_output.propositions.length} proposition(s)`);
  return r.parsed_output;
}

// ---------------------------------------------------------------------------
// 3. fal.ai : création d'image / de vidéo
// ---------------------------------------------------------------------------
async function falRun(modelId, input, onStatus = () => {}, timeoutMin = 8) {
  if (!FAL_KEY) throw new Error('Clé fal.ai absente (variable FAL_KEY).');
  const headers = { Authorization: `Key ${FAL_KEY}`, 'content-type': 'application/json' };
  const sub = await fetch(`https://queue.fal.run/${modelId}`, { method: 'POST', headers, body: JSON.stringify(input) });
  if (!sub.ok) throw new Error(`fal.ai ${modelId} : HTTP ${sub.status} ${(await sub.text()).slice(0, 300)}`);
  const { status_url: statusUrl, response_url: responseUrl } = await sub.json();
  const t0 = Date.now();
  for (;;) {
    await sleep(3000);
    const st = await (await fetch(statusUrl, { headers })).json();
    if (st.status === 'COMPLETED') break;
    onStatus(st.status === 'IN_QUEUE' ? 'file d’attente' : 'génération en cours');
    if (Date.now() - t0 > timeoutMin * 60e3) throw new Error(`fal.ai : délai dépassé (${timeoutMin} min).`);
  }
  const res = await fetch(responseUrl, { headers });
  if (!res.ok) throw new Error(`fal.ai résultat : HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

const RATIO = { story: 'portrait_16_9', reel: 'portrait_16_9', video: 'portrait_16_9', post: 'portrait_4_3', carrousel: 'portrait_4_3', article: 'landscape_16_9' };
/** Génère une image et la range dans la médiathèque du client. */
export async function generateImage(blogId, prompt, format = 'post', onStatus) {
  if (!FAL_KEY) throw new Error('Clé fal.ai absente (variable FAL_KEY).');
  const out = await falRun(FAL_CREATE.image.id, { prompt, image_size: RATIO[format] || 'portrait_4_3', num_images: 1, output_format: 'jpeg' }, onStatus);
  const url = out.images?.[0]?.url; if (!url) throw new Error('fal.ai : aucune image renvoyée.');
  const r = await fetch(url); const mime = (r.headers.get('content-type') || 'image/jpeg').split(';')[0];
  return { ...storeFile(blogId, { buffer: Buffer.from(await r.arrayBuffer()), mime: isAllowed(mime) ? mime : 'image/jpeg' }), mime, model: FAL_CREATE.image.label };
}
/** Anime une image (URL publique) en courte vidéo et la range dans la médiathèque. */
export async function generateVideo(blogId, imagePublicUrl, prompt, onStatus) {
  if (!FAL_KEY) throw new Error('Clé fal.ai absente (variable FAL_KEY).');
  const out = await falRun(FAL_CREATE.video.id, { prompt, start_image_url: imagePublicUrl, image_url: imagePublicUrl, duration: '5' }, onStatus, 12);
  const url = out.video?.url || out.videos?.[0]?.url; if (!url) throw new Error('fal.ai : aucune vidéo renvoyée.');
  const r = await fetch(url);
  return { ...storeFile(blogId, { buffer: Buffer.from(await r.arrayBuffer()), mime: 'video/mp4' }), mime: 'video/mp4', model: FAL_CREATE.video.label };
}

// ---------------------------------------------------------------------------
// 4. Commentaires : réponses proposées par l'IA
// ---------------------------------------------------------------------------
const REPLY_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['reponses'],
  properties: { reponses: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'categorie', 'priorite', 'reponse'],
    properties: { id: { type: 'integer' }, categorie: { type: 'string', enum: ['question', 'compliment', 'reclamation', 'avis_negatif', 'spam', 'mention', 'autre'] },
      priorite: { type: 'string', enum: ['haute', 'moyenne', 'basse'] }, reponse: { type: 'string', description: 'Réponse prête à publier, au ton de la marque (vide pour spam)' } } } } },
};
export async function suggestReplies({ brand, profile, comments }) {
  if (AI_DEMO) { await sleep(600); return comments.map((c) => ({ id: c.id, categorie: /\?/.test(c.text) ? 'question' : 'compliment', priorite: /\?/.test(c.text) ? 'haute' : 'basse', reponse: `Merci beaucoup ${c.author || ''} ! (réponse démo)` })); }
  const r = await call({
    model: MODEL, max_tokens: 12000, output_config: { effort: 'low', format: betaJSONSchemaOutputFormat(REPLY_SCHEMA) },
    system: `Tu es le community manager de la marque. Tu proposes une réponse à chaque commentaire : au ton de la marque (tutoiement/vouvoiement, emojis comme dans la fiche), chaleureuse, courte, personnalisée (prénom si connu). Question : réponds si l'info est dans la fiche, sinon invite à écrire en message privé. Réclamation ou avis négatif : empathie, pas de promesse, proposition de poursuivre en privé, priorité haute. Spam : pas de réponse. N'invente aucune info (prix, horaires). En français, sauf si le commentaire est dans une autre langue : réponds alors dans sa langue.`,
    messages: [{ role: 'user', content: `MARQUE : ${brand.label}\nFICHE :\n${ficheText(profile).slice(0, 4000)}\n\nCOMMENTAIRES :\n${comments.map((c) => `#${c.id} [${c.network}] ${c.author || 'anonyme'} sur « ${String(c.post_text || '').slice(0, 80)} » : ${c.text}`).join('\n')}` }],
  });
  check(r);
  return r.parsed_output.reponses;
}
