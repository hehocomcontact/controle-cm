// Retouche IA d'un post : à partir des points validés par la CM, Claude réécrit le texte et prépare
// une consigne d'image ; fal.ai régénère le visuel avec le modèle le plus adapté ; Claude vérifie le résultat.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { betaJSONSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/beta/json-schema';
import { client, MODEL, AI_DEMO, loadImage } from './analyze.js';

export const FAL_KEY = process.env.FAL_KEY || process.env.FAL_API_KEY || '';
export const MEDIA_DIR = path.join(path.dirname(process.env.DB_PATH || './data/control.db'), 'media');
fs.mkdirSync(MEDIA_DIR, { recursive: true });

/** Modèles d'édition d'image fal.ai, choisis par Claude selon la retouche. */
export const FAL_MODELS = {
  flux: { id: 'fal-ai/flux-2-pro/edit', label: 'FLUX.2 Pro Edit', usage: 'retouche photo réaliste qui conserve la scène (recadrage, objets à aligner, lumière, éléments parasites à retirer)' },
  gpt: { id: 'fal-ai/gpt-image-2.6-flare/edit', label: 'GPT Image 2.6 Edit', usage: 'texte incrusté, typographie, mise en page, logo, visuel graphique' },
  qwen: { id: 'fal-ai/qwen-image-2/pro/edit', label: 'Qwen Image 2 Pro Edit', usage: 'changement d’ambiance ou de style, transformation plus libre de la scène' },
};

const FALLBACK = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
async function call(params, parse = true) {
  const f = (p) => (parse ? client.beta.messages.parse(p) : client.beta.messages.create(p));
  try { return await f({ ...params, ...FALLBACK }); } catch (e) {
    if (e?.status === 400 && /fallback/i.test(e.message || '')) return f(params);
    throw e;
  }
}
const check = (r) => {
  if (r.stop_reason === 'refusal') throw new Error("L'IA a refusé cette demande.");
  if (r.stop_reason === 'max_tokens') throw new Error("Réponse de l'IA trop longue, relancez.");
};

const PLAN_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['modifier_texte', 'nouveau_texte', 'modifier_image', 'image_index', 'modele', 'prompt_image', 'raison_modele', 'changements'],
  properties: {
    modifier_texte: { type: 'boolean' },
    nouveau_texte: { type: 'string', description: 'Texte complet corrigé (vide si modifier_texte = false)' },
    modifier_image: { type: 'boolean' },
    image_index: { type: 'integer', description: 'Index (0 = premier) du visuel à retoucher' },
    modele: { type: 'string', enum: Object.keys(FAL_MODELS) },
    prompt_image: { type: 'string', description: 'Consigne d’édition en anglais, précise, qui demande de garder tout le reste identique' },
    raison_modele: { type: 'string' },
    changements: { type: 'array', items: { type: 'string' }, description: 'Ce qui a été changé, en français, une ligne par point' },
  },
};

/** Étape 1 : Claude prépare le nouveau texte et la consigne d'image. */
export async function planRetouch({ post, brand, profileText, learnings, points, instruction, media, postFeedback = [] }) {
  if (AI_DEMO) return { modifier_texte: true, nouveau_texte: `${post.text || ''}`.replace('des ce soir', 'dès ce soir'), modifier_image: media.length > 0, image_index: 0, modele: 'flux',
    prompt_image: 'Align the cushions on the back bench, keep everything else identical.', raison_modele: 'Démo : retouche photo réaliste.', changements: ['(démo) Correction de l’accent sur « dès »', '(démo) Coussins réalignés'] };
  const imgs = [];
  for (const u of media.slice(0, 4)) { const r = await loadImage(u); if (r.block) imgs.push(r.block); }
  const r = await call({
    model: MODEL, max_tokens: 8000, thinking: { type: 'adaptive' }, output_config: { effort: 'medium', format: betaJSONSchemaOutputFormat(PLAN_SCHEMA) },
    system: `Tu es directeur artistique et correcteur pour une agence de social media. On te donne un post, les points de correction validés par la community manager et ce qu'on sait du client.
Applique UNIQUEMENT les points validés (et la consigne libre éventuelle), rien d'autre. Les retours du client sur ce post priment : ta correction ne doit jamais aller contre ce qu'il a demandé ou refusé.
Texte : garde le ton, la longueur, les emojis et hashtags du client ; corrige seulement ce qui est demandé. Si aucun point ne concerne le texte, modifier_texte = false.
Image : si un point concerne le visuel, rédige une consigne d'édition en anglais pour un modèle d'édition d'image : décris précisément le changement, puis demande explicitement de conserver à l'identique le cadrage, les personnes, les produits, les couleurs de marque et tout le reste. Choisis le modèle :
${Object.entries(FAL_MODELS).map(([k, m]) => `- ${k} : ${m.usage}`).join('\n')}
Si aucun point ne concerne l'image, modifier_image = false.`,
    messages: [{ role: 'user', content: [...imgs, { type: 'text', text: `CLIENT : ${brand.label}
CE QU'ON SAIT DU CLIENT :
${profileText || '(fiche vide)'}
${learnings.length ? `GOÛTS APPRIS :\n${learnings.map((l) => `- [${l.kind}] ${l.text}`).join('\n')}` : ''}

${postFeedback.length ? `RETOURS DU CLIENT SUR CE POST (à respecter en priorité) :\n${postFeedback.map((f) => `- ${f.created_at.slice(0, 10)} · ${f.verdict === 'refuse' ? 'REFUSÉ' : f.verdict === 'modifs' ? 'modification demandée' : f.verdict || 'commentaire'}${f.comment ? ` : « ${f.comment} »` : ''}`).join('\n')}\n` : ''}
TEXTE ACTUEL DU POST :
${post.text || '(aucun texte)'}

POINTS DE CORRECTION VALIDÉS :
${points.map((p, i) => `${i + 1}. [${p.niveau}] ${p.ou ? `${p.ou} : ` : ''}${p.action}`).join('\n') || '(aucun)'}
${instruction ? `\nCONSIGNE LIBRE DE LA CM : ${instruction}` : ''}
Les visuels sont joints dans l'ordre (index 0, 1, …).` }] }],
  });
  check(r);
  return r.parsed_output;
}

/** Étape 2 : édition de l'image sur fal.ai (file d'attente), puis copie locale. */
export async function falEdit(modelKey, prompt, imageUrl, onStatus = () => {}) {
  if (!FAL_KEY) throw new Error('Clé fal.ai absente (variable FAL_KEY).');
  const m = FAL_MODELS[modelKey] || FAL_MODELS.flux;
  const headers = { Authorization: `Key ${FAL_KEY}`, 'content-type': 'application/json' };
  const sub = await fetch(`https://queue.fal.run/${m.id}`, { method: 'POST', headers, body: JSON.stringify({ prompt, image_urls: [imageUrl] }) });
  if (!sub.ok) throw new Error(`fal.ai ${m.id} : HTTP ${sub.status} ${(await sub.text()).slice(0, 300)}`);
  const { status_url: statusUrl, response_url: responseUrl } = await sub.json();
  const t0 = Date.now();
  for (;;) {
    await new Promise((r) => setTimeout(r, 2500));
    const st = await (await fetch(statusUrl, { headers })).json();
    if (st.status === 'COMPLETED') break;
    onStatus(st.status === 'IN_QUEUE' ? `file d’attente${st.queue_position != null ? ` (position ${st.queue_position})` : ''}` : 'génération en cours');
    if (Date.now() - t0 > 6 * 60e3) throw new Error('fal.ai : délai dépassé (6 min).');
  }
  const res = await fetch(responseUrl, { headers });
  if (!res.ok) throw new Error(`fal.ai résultat : HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  const out = await res.json();
  const url = out.images?.[0]?.url;
  if (!url) throw new Error('fal.ai : aucune image renvoyée.');
  return { url: await saveLocal(url), model: m.label };
}

/** Copie l'image générée dans data/media (les URLs fal.ai ne sont pas permanentes). */
export async function saveLocal(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Téléchargement de l'image : HTTP ${r.status}`);
  const type = (r.headers.get('content-type') || 'image/png').split(';')[0];
  const ext = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png' }[type] || 'png';
  const name = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(MEDIA_DIR, name), Buffer.from(await r.arrayBuffer()));
  return `/media/${name}`;
}

const VERIFY_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['conforme', 'verdict', 'points', 'alertes'],
  properties: {
    conforme: { type: 'boolean' }, verdict: { type: 'string' },
    points: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['point', 'ok', 'note'], properties: { point: { type: 'string' }, ok: { type: 'boolean' }, note: { type: 'string' } } } },
    alertes: { type: 'array', items: { type: 'string' }, description: 'Nouveaux défauts introduits par la retouche (déformation, texte illisible, produit modifié…)' },
  },
};

/** Bloc image depuis un fichier de data/media (« /media/x.png »). */
export function localBlock(rel) {
  if (!String(rel).startsWith('/media/')) return null;
  const f = path.join(MEDIA_DIR, path.basename(rel));
  if (!fs.existsSync(f)) return null;
  const ext = path.extname(f).slice(1);
  return { block: { type: 'image', source: { type: 'base64', media_type: ext === 'jpg' ? 'image/jpeg' : `image/${ext}`, data: fs.readFileSync(f).toString('base64') } } };
}

/** Étape 3 : Claude vérifie que la nouvelle version applique bien les points, sans nouveaux défauts. */
export async function verifyRetouch({ points, instruction, oldText, newText, oldImage, newImageAbs }) {
  if (AI_DEMO) return { conforme: true, verdict: '(démo) Les corrections demandées sont appliquées.', points: points.map((p) => ({ point: p.action, ok: true, note: 'OK' })), alertes: [] };
  const blocks = [];
  if (oldImage) { const a = await loadImage(oldImage); if (a.block) blocks.push({ type: 'text', text: 'AVANT :' }, a.block); }
  if (newImageAbs) { const b = localBlock(newImageAbs) || await loadImage(newImageAbs); if (b.block) blocks.push({ type: 'text', text: 'APRÈS :' }, b.block); }
  const r = await call({
    model: MODEL, max_tokens: 6000, thinking: { type: 'adaptive' }, output_config: { effort: 'medium', format: betaJSONSchemaOutputFormat(VERIFY_SCHEMA) },
    system: 'Tu es contrôleur qualité. Vérifie point par point que la nouvelle version du post applique les corrections demandées, et signale tout nouveau défaut introduit (image déformée, mains, texte illisible, produit ou logo altéré, faute). Sois factuel et bref, en français.',
    messages: [{ role: 'user', content: [...blocks, { type: 'text', text: `CORRECTIONS DEMANDÉES :\n${points.map((p, i) => `${i + 1}. ${p.ou ? `${p.ou} : ` : ''}${p.action}`).join('\n')}${instruction ? `\nConsigne libre : ${instruction}` : ''}\n\nTEXTE AVANT :\n${oldText || '(aucun)'}\n\nTEXTE APRÈS :\n${newText || '(inchangé)'}` }] }],
  });
  check(r);
  return r.parsed_output;
}
