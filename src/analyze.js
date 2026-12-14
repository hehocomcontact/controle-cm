// Analyse IA d'un post : visuel(s) + texte + fiche écosystème client -> checklist.
import Anthropic from '@anthropic-ai/sdk';
import { betaJSONSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/beta/json-schema';
import { CRITERIA, computeScore } from './criteria.js';

export const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';
export const AI_DEMO = !process.env.ANTHROPIC_API_KEY;
const client = AI_DEMO ? null : new Anthropic();

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const MAX_IMAGES = 4;
const MAX_BYTES = 5 * 1024 * 1024;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['resume', 'objectif_detecte', 'criteres', 'points_forts', 'priorite'],
  properties: {
    resume: { type: 'string', description: 'Verdict global en 1 à 2 phrases, en français.' },
    objectif_detecte: { type: 'string', description: 'Objectif du post tel que compris (notoriété, réservation, événement...).' },
    criteres: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'status', 'explication', 'correction'],
        properties: {
          id: { type: 'string', enum: CRITERIA.map((c) => c.id) },
          status: { type: 'string', enum: ['ok', 'ameliorer', 'pas_bon', 'na'] },
          explication: { type: 'string', description: 'Une phrase précise : ce qui est vu, où dans le visuel.' },
          correction: { type: 'string', description: 'Correction concrète proposée, ou chaîne vide si OK.' },
        },
      },
    },
    points_forts: { type: 'array', items: { type: 'string' } },
    priorite: { type: 'string', description: 'La correction la plus importante à faire en premier, ou chaîne vide.' },
  },
};

const SYSTEM = `Tu es le contrôleur qualité d'une agence de social media. Tu relis un post planifié AVANT qu'il soit montré au client.
Tu es exigeant comme un directeur artistique : tu regardes chaque détail du visuel (alignement du mobilier, coussins, couverts, nappes, propreté, reflets, horizon, netteté, éléments parasites, texte incrusté) et tu le confrontes à la fiche écosystème du client et à l'objectif du post.
Règles :
- Évalue CHAQUE critère de la checklist fournie, une entrée par identifiant, statut parmi ok / ameliorer / pas_bon / na.
- "pas_bon" = défaut que le client remarquerait ou contraire à la fiche. "ameliorer" = acceptable mais perfectible. "na" = sans objet (ex. pas de texte incrusté, pas de logo attendu, information absente de la fiche).
- Si la fiche client ne renseigne pas une information, ne l'invente pas : mets "na" ou "ameliorer" et dis ce qu'il faudrait compléter dans la fiche.
- Explications courtes, factuelles, localisées ("banquette de gauche : 2 coussins décalés"). Corrections actionnables.
- Écris en français.`;

async function loadImage(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return { skipped: `${url} (HTTP ${res.status})` };
    const type = (res.headers.get('content-type') || '').split(';')[0].trim();
    if (!IMAGE_TYPES.includes(type)) return { skipped: `${url} (format ${type || 'inconnu'}, ex. vidéo non analysée)` };
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) return { block: { type: 'image', source: { type: 'url', url } } };
    return { block: { type: 'image', source: { type: 'base64', media_type: type, data: buf.toString('base64') } } };
  } catch (e) {
    return { skipped: `${url} (${e.message})` };
  }
}

function profileText(profile) {
  const entries = Object.entries(profile || {}).filter(([, v]) => v && String(v).trim());
  if (!entries.length) return '(Fiche client vide : signale les informations manquantes.)';
  return entries.map(([k, v]) => `- ${k} : ${v}`).join('\n');
}

export async function analyzePost(post, brand, profile) {
  const media = JSON.parse(post.media || '[]');
  const networks = JSON.parse(post.networks || '[]');
  if (AI_DEMO) return demoAnalysis(post, media);

  const images = [], skipped = [];
  for (const url of media.slice(0, MAX_IMAGES)) {
    const r = await loadImage(url);
    if (r.block) images.push(r.block); else skipped.push(r.skipped);
  }
  if (media.length > MAX_IMAGES) skipped.push(`${media.length - MAX_IMAGES} média(s) au-delà des ${MAX_IMAGES} premiers`);

  const checklist = CRITERIA.map((c) => `${c.id}${c.blocking ? ' [bloquant]' : ''} : ${c.label}`).join('\n');
  const userText = `CLIENT : ${brand.label}
FICHE ÉCOSYSTÈME CLIENT :
${profileText(profile)}

POST À CONTRÔLER
Réseaux : ${networks.join(', ') || 'non précisé'}
Date de publication prévue : ${post.publication_date || 'non précisée'}
Nombre de visuels joints : ${images.length}${skipped.length ? ` (non analysés : ${skipped.join(' ; ')})` : ''}
Texte du post :
"""
${post.text || '(vide)'}
"""

CHECKLIST À ÉVALUER :
${checklist}`;

  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    output_config: { effort: 'medium', format: betaJSONSchemaOutputFormat(SCHEMA) },
    messages: [{ role: 'user', content: [...images, { type: 'text', text: userText }] }],
  });
  if (response.stop_reason === 'refusal') throw new Error("L'IA a refusé d'analyser ce post.");
  const out = response.parsed_output;
  if (!out) throw new Error("Réponse de l'IA illisible, relancez l'analyse.");
  return finalize(out, { model: response.model, skipped, usage: response.usage });
}

function finalize(out, meta) {
  // Garantit une entrée par critère, dans l'ordre du référentiel.
  const byId = Object.fromEntries(out.criteres.map((c) => [c.id, c]));
  out.criteres = CRITERIA.map((c) => byId[c.id] || { id: c.id, status: 'na', explication: 'Non évalué.', correction: '' });
  const { score, blocking, color } = computeScore(out.criteres);
  return { ...out, score, blocking, color, model: meta.model, skipped: meta.skipped, usage: meta.usage };
}

function demoAnalysis(post, media) {
  const statuses = { V2: 'pas_bon', T1: post.text.includes('A découvrir') ? 'pas_bon' : 'ok', C1: 'ameliorer', O3: 'ameliorer', C2: 'na', V5: 'na' };
  const criteres = CRITERIA.map((c) => ({
    id: c.id, status: statuses[c.id] || 'ok',
    explication: statuses[c.id] === 'pas_bon' ? (c.id === 'V2' ? 'Exemple démo : coussins de la banquette du fond décalés et chaise non alignée à droite.' : 'Exemple démo : « A découvrir des ce soir » → « À découvrir dès ce soir ».')
      : statuses[c.id] === 'ameliorer' ? 'Exemple démo : point perfectible.' : statuses[c.id] === 'na' ? 'Sans objet sur ce visuel.' : 'Conforme.',
    correction: statuses[c.id] === 'pas_bon' ? 'Refaire la photo après alignement, ou recadrer.' : '',
  }));
  return finalize({
    resume: "MODE DÉMO (aucune clé ANTHROPIC_API_KEY) : résultat fictif pour montrer l'interface.",
    objectif_detecte: 'Réservation', criteres, points_forts: ['Lumière chaleureuse', 'Hashtags de marque présents'],
    priorite: 'Aligner le mobilier visible avant publication.',
  }, { model: 'démo', skipped: media.length ? [] : ['aucun visuel'], usage: null });
}
