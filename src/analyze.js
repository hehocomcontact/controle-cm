// Analyse IA d'un post : visuel(s) + texte + fiche écosystème client -> checklist.
import Anthropic from '@anthropic-ai/sdk';
import { betaJSONSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/beta/json-schema';
import { CRITERIA, computeScore } from './criteria.js';

export const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';
export const AI_DEMO = !process.env.ANTHROPIC_API_KEY;
/**
 * Textes coupés au milieu d'un emoji (slice) = « surrogate » isolé, que l'API refuse (« not valid JSON »).
 * Toutes les requêtes passent par wellFormed() avant l'envoi.
 */
export const wellFormed = (v) => (typeof v === 'string' ? v.toWellFormed() : Array.isArray(v) ? v.map(wellFormed)
  : v && typeof v === 'object' && v.constructor === Object ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, wellFormed(x)])) : v);
function makeClient() {
  const c = new Anthropic();
  const m = c.beta.messages;
  const create = m.create.bind(m), parse = m.parse.bind(m);
  // Au-delà de ~21 000 jetons de sortie, le SDK exige le streaming (réponse possiblement > 10 min) :
  // on passe alors par stream() et on attend le message complet, de façon transparente pour l'appelant.
  m.create = (p, o) => (!p.stream && p.max_tokens > 16000 ? m.stream(wellFormed(p), o).finalMessage() : create(wellFormed(p), o));
  m.parse = (p, o) => parse(wellFormed(p), o);
  return c;
}
export const client = AI_DEMO ? null : makeClient();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const MAX_IMAGES = 4;
const MAX_BYTES = 5 * 1024 * 1024;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['resume', 'objectif_detecte', 'criteres', 'points_forts', 'priorite', 'plan_action', 'infos_manquantes'],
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
    plan_action: {
      type: 'array', description: 'Ce que la CM doit modifier AVANT d’envoyer au client, du plus important au moins important. Vide si le post est prêt.',
      items: { type: 'object', additionalProperties: false, required: ['action', 'niveau', 'ou'], properties: {
        action: { type: 'string', description: 'Modification concrète, à l’impératif (« Remplacer “A découvrir” par “À découvrir” »).' },
        niveau: { type: 'string', enum: ['bloquant', 'important', 'mineur'] },
        ou: { type: 'string', description: 'Où : visuel 2, texte, hashtags, première ligne…' },
      } },
    },
    infos_manquantes: { type: 'string', description: 'En UNE phrase, les informations de la fiche client qui auraient permis un contrôle plus sûr. Chaîne vide si rien ne manque.' },
  },
};

const SYSTEM = `Tu es le contrôleur qualité d'une agence de social media. Tu relis un post planifié AVANT qu'il soit envoyé au client pour validation.
Ton rôle : éviter qu'un post soit refusé par le client ou nuise à la marque. Tu n'es pas un directeur artistique qui impose ses goûts : tu juges par rapport à CE client.

Méthode :
1. Regarde chaque visuel en détail : défauts objectifs (objet parasite, prise électrique, doigts coupés, miettes, mobilier désaligné, coussins de travers, flou non voulu, horizon penché, texte illisible, faute dans le texte incrusté, logo déformé).
2. Confronte le post à la fiche client, à ce qu'on a appris de ses goûts et de ses refus, et aux visuels qu'il a déjà validés (fournis comme référence quand ils existent) : le style habituellement validé par ce client est la norme.
3. Vérifie le texte (orthographe, accents, ton, mentions obligatoires, CTA, hashtags) et l'adéquation avec l'objectif du post. Les mots du « dictionnaire » de la fiche client (noms propres, produits, graphies voulues) ne sont jamais des fautes. Pour une faute, donne dans « correction » le texte corrigé exact, sous la forme « ancien → nouveau ».

Calibrage :
- Les choix de style cohérents avec le métier et l'habitude du client sont OK (lumière chaude en restauration, dressage volontairement généreux, ambiance sombre assumée d'un bar, flou d'arrière-plan voulu…). Ne pénalise que ce qu'un client exigeant remarquerait ou que sa fiche / son historique interdit.
- Juge uniquement ce qui est réellement visible ou écrit dans CE post. Ne signale jamais un défaut que tu ne vois pas. Un critère qui ne s'applique pas au post (pas de décor ni d'objets mis en scène, pas de texte incrusté, pas de logo attendu, etc.) est "na".
- "pas_bon" = défaut objectif visible ou contraire à la fiche / aux refus passés. "ameliorer" = acceptable mais une retouche simple rendrait le post meilleur. "ok" = rien à redire. "na" = sans objet.
- Si une information de la fiche manque, le critère concerné est "na" (pas "ameliorer") : tu ne pénalises pas le post pour une fiche incomplète. Tu le signales UNE seule fois dans infos_manquantes.
- Évalue chaque critère de la checklist, une entrée par identifiant. Explications courtes, factuelles et localisées (« visuel 2, en bas à gauche : prise électrique visible »).
- plan_action : la liste exacte de ce que la CM doit corriger avant l'envoi au client, actionnable, sans doublon, vide si le post est prêt.
- Écris en français.`;

export async function loadImage(url) {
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

/** Apprentissages (analyse de l'historique) et retours client récents, en texte pour le prompt. */
function learningsText(insight, feedback) {
  const parts = [];
  if (insight) {
    const l = (arr) => (arr || []).map((x) => `  • ${typeof x === 'string' ? x : x.point}`).join('\n');
    parts.push(`Synthèse : ${insight.synthese}`);
    if (insight.aime?.length) parts.push(`Le client / son audience aime :\n${l(insight.aime)}`);
    if (insight.aime_pas?.length) parts.push(`Le client / son audience n'aime pas :\n${l(insight.aime_pas)}`);
    if (insight.recommandations?.length) parts.push(`Recommandations :\n${l(insight.recommandations)}`);
  }
  if (feedback?.length) parts.push(`Derniers retours du client (ceux marqués « SUR CE POST » concernent le post contrôlé : vérifie qu'ils ont bien été pris en compte, sinon c'est un point bloquant) :\n${feedback.map((f) => `  • ${f.verdict} : ${f.comment || '(sans commentaire)'}`).join('\n')}`);
  return parts.join('\n');
}

/**
 * Analyse un post. `steps` (facultatif) reçoit l'avancement : images, ia, score.
 */
export async function analyzePost(post, brand, profile, { insight = null, feedback = [], references = [], step = () => {} } = {}) {
  const media = JSON.parse(post.media || '[]');
  const networks = JSON.parse(post.networks || '[]');
  if (AI_DEMO) {
    step('images', 'doing'); await sleep(600); step('images', 'done', `${media.length} visuel(s)`);
    step('ia', 'doing'); await sleep(2500); step('ia', 'done');
    step('score', 'doing'); const r = demoAnalysis(post, media); step('score', 'done', `${r.score}/100`); return r;
  }

  step('images', 'doing');
  const images = [], skipped = [];
  for (const url of media.slice(0, MAX_IMAGES)) {
    const r = await loadImage(url);
    if (r.block) images.push(r.block); else skipped.push(r.skipped);
  }
  if (media.length > MAX_IMAGES) skipped.push(`${media.length - MAX_IMAGES} média(s) au-delà des ${MAX_IMAGES} premiers`);
  const refBlocks = [];
  for (const url of references.filter((u) => !media.includes(u)).slice(0, 3)) {
    const r = await loadImage(url);
    if (r.block) refBlocks.push(r.block);
  }
  step('images', 'done', `${images.length} visuel(s) du post${skipped.length ? `, ${skipped.length} ignoré(s)` : ''} · ${refBlocks.length} visuel(s) validé(s) en référence`);
  const learnings = learningsText(insight, feedback);

  const checklist = CRITERIA.map((c) => `${c.id}${c.blocking ? ' [bloquant]' : ''} : ${c.label}`).join('\n');
  const userText = `CLIENT : ${brand.label}
FICHE ÉCOSYSTÈME CLIENT :
${profileText(profile)}
${learnings ? `\nCE QUE L'ON SAIT DES GOÛTS DU CLIENT (à utiliser surtout pour E1-E4 et les corrections) :\n${learnings}\n` : ''}
POST À CONTRÔLER
Réseaux : ${networks.join(', ') || 'non précisé'}
Format : ${post.post_type ? String(post.post_type).toLowerCase() : 'post'}${/story/i.test(post.post_type || '') ? " (story : pas de légende publiée, un texte vide est normal ; ne juge que le visuel et le texte incrusté éventuel)" : ''}
Date de publication prévue : ${post.publication_date || 'non précisée'}
Nombre de visuels joints : ${images.length}${skipped.length ? ` (non analysés : ${skipped.join(' ; ')})` : ''}
Texte du post :
"""
${post.text || '(vide)'}
"""

CHECKLIST À ÉVALUER :
${checklist}`;

  step('ia', 'doing', `${images.length} visuel(s) + texte, 20 critères`);
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    output_config: { effort: 'medium', format: betaJSONSchemaOutputFormat(SCHEMA) },
    messages: [{ role: 'user', content: [
      ...(refBlocks.length ? [{ type: 'text', text: `RÉFÉRENCES : ${refBlocks.length} visuel(s) de posts récents de ce client qu'il a VALIDÉS (son style habituel, pas à contrôler) :` }, ...refBlocks] : []),
      { type: 'text', text: `VISUELS DU POST À CONTRÔLER (${images.length}) :` }, ...images,
      { type: 'text', text: userText }] }],
  });
  if (response.stop_reason === 'refusal') throw new Error("L'IA a refusé d'analyser ce post.");
  const out = response.parsed_output;
  if (!out) throw new Error("Réponse de l'IA illisible, relancez l'analyse.");
  step('ia', 'done');
  step('score', 'doing');
  const result = finalize(out, { model: response.model, skipped, usage: response.usage });
  step('score', 'done', `${result.score}/100`);
  return result;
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
    plan_action: [{ action: 'Refaire ou recadrer la photo pour masquer les coussins décalés', niveau: 'bloquant', ou: 'visuel 1' },
      { action: 'Corriger « A découvrir des ce soir » en « À découvrir dès ce soir »', niveau: 'important', ou: 'texte' }],
    infos_manquantes: 'Ajouter la palette de couleurs du client dans la fiche.',
  }, { model: 'démo', skipped: media.length ? [] : ['aucun visuel'], usage: null });
}
