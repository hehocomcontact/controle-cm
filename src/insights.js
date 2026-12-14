// IA « fiche client » : (1) remplissage par recherche web + lecture du site,
// (2) apprentissage des goûts du client à partir de l'historique des posts.
import { betaJSONSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/beta/json-schema';
import { client, MODEL, AI_DEMO, loadImage } from './analyze.js';
import { PROFILE_FIELDS } from './views.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FALLBACK = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
const FIELD_KEYS = PROFILE_FIELDS.map(([k]) => k);
const fieldList = PROFILE_FIELDS.map(([k, label, help]) => `- ${k} (${label}) : ${help}`).join('\n');
const profileText = (p) => FIELD_KEYS.map((k) => `- ${k} : ${String(p?.[k] || '').trim() || '(vide)'}`).join('\n');

/** Appel Messages qui retombe sans `fallbacks` si l'option est refusée avec ces outils. */
async function create(params, parse = false) {
  const call = (p) => (parse ? client.beta.messages.parse(p) : client.beta.messages.create(p));
  try { return await call({ ...params, ...FALLBACK }); } catch (e) {
    if (e?.status === 400 && /fallback/i.test(e.message || '')) return call(params);
    throw e;
  }
}
function checkStop(r) {
  if (r.stop_reason === 'refusal') throw new Error("L'IA a refusé cette demande.");
  if (r.stop_reason === 'max_tokens') throw new Error("Réponse de l'IA trop longue, relancez.");
}

// ---------------------------------------------------------------------------
// 1. Remplir la fiche avec l'IA
// ---------------------------------------------------------------------------

/** Indices techniques lus directement dans le code du site : couleurs, polices, titre. */
export async function siteHints(url) {
  const get = async (u) => {
    const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 (ControlCM)' }, signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return (await r.text()).slice(0, 600000);
  };
  const html = await get(url);
  let css = html.match(/<style[^>]*>[\s\S]*?<\/style>|style="[^"]*"/gi)?.join('\n') || '';
  const links = [...html.matchAll(/<link[^>]+rel=["']?stylesheet[^>]*>/gi)].map((m) => m[0].match(/href=["']([^"']+)/)?.[1]).filter(Boolean).slice(0, 3);
  for (const l of links) { try { css += '\n' + await get(new URL(l, url).href); } catch { /* feuille inaccessible */ } }
  const count = (re, src) => { const m = {}; for (const x of src.matchAll(re)) { const k = x[1].toLowerCase(); m[k] = (m[k] || 0) + 1; } return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  const colors = count(/#([0-9a-f]{6})\b/gi, css).filter(([c]) => !['ffffff', '000000'].includes(c)).slice(0, 12).map(([c, n]) => `#${c.toUpperCase()} (×${n})`);
  const fonts = count(/font-family\s*:\s*["']?([^;,"'}]+)/gi, css).filter(([f]) => !/inherit|var\(|sans-serif|serif|monospace|system-ui|-apple/i.test(f)).slice(0, 6).map(([f]) => f.trim());
  const meta = (n) => html.match(new RegExp(`<meta[^>]+(?:name|property)=["']${n}["'][^>]+content=["']([^"']+)`, 'i'))?.[1] || '';
  return {
    url, title: html.match(/<title[^>]*>([^<]*)/i)?.[1]?.trim() || '', description: meta('description') || meta('og:description'),
    theme: meta('theme-color'), image: meta('og:image'), colors, fonts,
  };
}

const RESEARCH_SYSTEM = `Tu es chargé de veille pour une agence de social media. Tu prépares la « fiche écosystème » d'un client à partir de sources publiques.
Utilise la recherche web et la lecture de pages : site officiel (accueil, à propos, carte/offres/services, contact), réseaux sociaux publics, fiche Google / avis, presse locale.
N'invente rien : chaque information doit venir d'une source consultée. Rédige en français une note de recherche détaillée et factuelle, puis la liste des URLs consultées.`;

const PROFILE_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['champs', 'a_verifier', 'resume'],
  properties: {
    champs: {
      type: 'object', additionalProperties: false, required: FIELD_KEYS,
      properties: Object.fromEntries(PROFILE_FIELDS.map(([k, label, help]) => [k, { type: 'string', description: `${label} : ${help}` }])),
    },
    a_verifier: { type: 'array', items: { type: 'string' }, description: 'Points incertains ou contradictions à faire valider par la CM.' },
    resume: { type: 'string', description: 'Ce qui a été trouvé, en 2 phrases.' },
  },
};

/**
 * Propose une fiche client complète. `step(key, state, detail)` suit les étapes :
 * web, site, posts, redaction.
 */
export async function researchProfile({ brand, profile, posts, step }) {
  if (AI_DEMO) return demoResearch({ brand, profile, step });
  const links = String(profile.liens || '').match(/https?:\/\/[^\s,;·]+|(?:www\.)?[a-z0-9-]+\.(?:fr|com|net|org|eu|io|co|restaurant|shop|store)(?:\/[^\s,;·]*)?/gi) || [];

  // 1. Recherche web (outils côté serveur Anthropic : recherche + lecture de pages).
  step('web', 'doing', links.length ? `à partir de ${links.length} lien(s)` : 'recherche par le nom');
  const tools = [
    { type: 'web_search_20260318', name: 'web_search', max_uses: 6, user_location: { type: 'approximate', country: 'FR' } },
    { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 8 },
  ];
  const messages = [{ role: 'user', content: `Client : « ${brand.label} »
Réseaux gérés : ${JSON.parse(brand.networks || '[]').join(', ') || 'inconnus'}
Liens connus : ${links.join(' , ') || 'aucun (trouve le site officiel)'}
Ce que l'agence sait déjà :
${profileText(profile)}

Fais la recherche puis rédige la note. Couvre : activité et positionnement, localisation, gamme de prix, offres phares, identité visuelle (couleurs, typographies, logo, style photo), ton employé par la marque, cibles, temps forts / saisonnalité, obligations légales du secteur, sujets sensibles ou à éviter, avis clients (ce qui est apprécié / reproché), URL du site officiel.` }];
  const notes = [], sources = new Set();
  let container, searches = 0, response;
  for (let i = 0; i < 6; i++) {
    response = await create({ model: MODEL, max_tokens: 16000, system: RESEARCH_SYSTEM, tools, messages, output_config: { effort: 'medium' }, ...(container ? { container } : {}) });
    if (response.container?.id) container = response.container.id;
    for (const b of response.content) {
      if (b.type === 'text') notes.push(b.text);
      if (b.type === 'server_tool_use') { searches++; if (b.input?.url) sources.add(b.input.url); }
      if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const r of b.content.slice(0, 3)) if (r.url) sources.add(r.url);
    }
    step('web', 'doing', `${searches} recherche(s) / page(s) consultée(s)`);
    if (response.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: response.content });
  }
  checkStop(response);
  step('web', 'done', `${searches} recherche(s) / page(s), ${sources.size} source(s)`);

  // 2. Lecture technique du site officiel (couleurs et polices réelles).
  step('site', 'doing');
  const site = [...links, ...sources].map((u) => (u.startsWith('http') ? u : `https://${u}`))
    .find((u) => !/instagram|facebook|tiktok|linkedin|google|tripadvisor|thefork|youtube|pinterest|wikipedia|pagesjaunes|x\.com|twitter/i.test(u));
  let hints = null;
  if (site) {
    try { hints = await siteHints(new URL(site).origin); step('site', 'done', `${new URL(site).host} · ${hints.colors.length} couleur(s), ${hints.fonts.length} police(s)`); }
    catch (e) { step('site', 'skip', `site illisible (${e.message})`); }
  } else step('site', 'skip', 'aucun site officiel trouvé');

  // 3. Posts déjà en base (ton réel des publications).
  step('posts', 'doing');
  const sample = posts.filter((p) => p.text).slice(0, 12);
  step('posts', 'done', `${sample.length} texte(s) de post`);

  // 4. Rédaction de la proposition structurée.
  step('redaction', 'doing');
  const r = await create({
    model: MODEL, max_tokens: 16000,
    system: `Tu remplis la fiche écosystème d'un client pour une agence de social media. Écris en français, de façon concise et directement utilisable par une CM et par un contrôleur qualité IA (règles concrètes, couleurs en hex, exemples).
Règles : garde tout ce que l'agence a déjà écrit (c'est la référence) et complète-le ; si une source le contredit, garde la version de l'agence et signale l'écart dans a_verifier. N'invente rien : laisse un champ vide plutôt que de deviner. Le champ « liens » liste les URLs officielles trouvées.`,
    output_config: { effort: 'medium', format: betaJSONSchemaOutputFormat(PROFILE_SCHEMA) },
    messages: [{ role: 'user', content: `CLIENT : ${brand.label}

CHAMPS DE LA FICHE :
${fieldList}

FICHE ACTUELLE (écrite par l'agence) :
${profileText(profile)}

NOTE DE RECHERCHE WEB :
${notes.join('\n').slice(0, 30000)}

SOURCES : ${[...sources].slice(0, 25).join(' , ')}

INDICES TECHNIQUES DU SITE : ${hints ? JSON.stringify(hints) : 'non disponibles'}

TEXTES DE POSTS RÉCENTS DE LA MARQUE :
${sample.map((p) => `« ${p.text.slice(0, 400)} »`).join('\n') || '(aucun)'}` }],
  }, true);
  checkStop(r);
  if (!r.parsed_output) throw new Error("Proposition de l'IA illisible, relancez.");
  step('redaction', 'done');
  return { ...r.parsed_output, sources: [...sources].slice(0, 25), site: hints?.url || null };
}

async function demoResearch({ brand, profile, step }) {
  step('web', 'doing'); await sleep(1500); step('web', 'done', 'mode démo (pas de clé Claude)');
  step('site', 'doing'); await sleep(500); step('site', 'skip', 'mode démo');
  step('posts', 'doing'); await sleep(300); step('posts', 'done', '3 textes');
  step('redaction', 'doing'); await sleep(1200); step('redaction', 'done');
  const champs = Object.fromEntries(FIELD_KEYS.map((k) => [k, profile[k] || '']));
  champs.identite ||= `${brand.label} : exemple de proposition (mode démo).`;
  champs.ton ||= 'Vouvoiement, ton chaleureux, 1 à 2 emojis.';
  return { champs, a_verifier: ['Mode démo : aucune recherche réelle effectuée.'], resume: 'Proposition fictive (mode démo).', sources: [], site: null };
}

// ---------------------------------------------------------------------------
// 2. Apprendre ce que le client aime à partir de l'historique
// ---------------------------------------------------------------------------

const POINT = { type: 'object', additionalProperties: false, required: ['point', 'preuve'], properties: {
  point: { type: 'string' }, preuve: { type: 'string', description: 'Sur quoi repose ce constat (posts, chiffres, retours).' } } };
const INSIGHT_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['synthese', 'par_reseau', 'aime', 'aime_pas', 'formats_gagnants', 'sujets_gagnants', 'moments', 'recommandations', 'ajouts_fiche', 'fiabilite', 'fiabilite_raison'],
  properties: {
    synthese: { type: 'string', description: '3 à 4 phrases.' },
    par_reseau: { type: 'array', description: 'Un bilan par réseau présent dans les données (Instagram, Facebook, LinkedIn, TikTok…).', items: { type: 'object', additionalProperties: false,
      required: ['reseau', 'posts', 'engagement_moyen', 'ce_qui_marche', 'ce_qui_marche_pas'], properties: { reseau: { type: 'string' }, posts: { type: 'integer' },
        engagement_moyen: { type: 'number' }, ce_qui_marche: { type: 'string' }, ce_qui_marche_pas: { type: 'string' } } } },
    aime: { type: 'array', items: POINT, description: 'Ce que le client et/ou son audience apprécient.' },
    aime_pas: { type: 'array', items: POINT, description: 'Ce qui déplaît, est refusé ou sous-performe.' },
    formats_gagnants: { type: 'array', items: { type: 'string' } },
    sujets_gagnants: { type: 'array', items: { type: 'string' } },
    moments: { type: 'string', description: 'Jours / heures / périodes qui fonctionnent, si les données le montrent, sinon chaîne vide.' },
    recommandations: { type: 'array', items: { type: 'string' }, description: 'Recommandations concrètes pour les prochains posts.' },
    ajouts_fiche: { type: 'array', description: 'Règles à ajouter à la fiche client.', items: { type: 'object', additionalProperties: false, required: ['champ', 'texte'],
      properties: { champ: { type: 'string', enum: FIELD_KEYS }, texte: { type: 'string' } } } },
    fiabilite: { type: 'string', enum: ['faible', 'moyenne', 'bonne'] },
    fiabilite_raison: { type: 'string' },
  },
};

/**
 * Analyse l'historique : posts publiés + stats (Metricool), décisions internes et retours client.
 * `step(key, state, detail)` : selection, ia.
 */
export async function learnHistory({ brand, profile, months, published, internal, step }) {
  const ranked = [...published].sort((a, b) => b.engagement - a.engagement);
  step('selection', 'doing');
  const top = ranked.slice(0, 15), flop = ranked.length > 20 ? ranked.slice(-10) : [];
  const median = ranked.length ? ranked[Math.floor(ranked.length / 2)].engagement : 0;
  const imgs = [];
  if (!AI_DEMO) {
    for (const [p, tag] of [...top.slice(0, 4).map((p) => [p, 'TOP']), ...flop.slice(-3).map((p) => [p, 'FLOP'])]) {
      if (!p.image) continue;
      const r = await loadImage(p.image);
      if (r.block) imgs.push({ type: 'text', text: `Visuel ${tag} (${p.network}, ${p.date}, engagement ${p.engagement}) :` }, r.block);
    }
  }
  step('selection', 'done', `${top.length} meilleurs, ${flop.length} moins bons, ${imgs.length / 2} visuel(s)`);

  step('ia', 'doing');
  if (AI_DEMO) { await sleep(2500); step('ia', 'done', 'mode démo'); return demoInsight(months, published, internal); }
  const line = (p) => `${p.date} | ${p.network}/${p.type} | eng. ${p.engagement} | ${Object.entries(p.metrics).slice(0, 8).map(([k, v]) => `${k}=${v}`).join(' ')} | « ${p.text.slice(0, 280).replace(/\s+/g, ' ')} »`;
  const r = await create({
    model: MODEL, max_tokens: 16000,
    system: `Tu es analyste social media dans une agence. À partir de l'historique d'un client, tu déduis ce que le client (validations, refus, remarques) et son audience (statistiques) aiment ou n'aiment pas, pour adapter les prochains posts et le contrôle qualité.
Distingue bien les goûts du CLIENT (retours, refus, corrections demandées) de ceux de l'AUDIENCE (engagement). Appuie chaque constat sur des données. Si les données sont maigres, dis-le et mets une fiabilité faible. Écris en français.`,
    output_config: { effort: 'medium', format: betaJSONSchemaOutputFormat(INSIGHT_SCHEMA) },
    messages: [{ role: 'user', content: [...imgs, { type: 'text', text: `CLIENT : ${brand.label} — période analysée : ${months} mois

FICHE CLIENT ACTUELLE :
${profileText(profile)}

POSTS PUBLIÉS (${published.length} au total, engagement médian ${median}) :
Les 15 plus engageants :
${top.map(line).join('\n') || '(aucun)'}
${flop.length ? `Les 10 moins engageants :\n${flop.map(line).join('\n')}` : ''}

DÉCISIONS INTERNES DE L'AGENCE (contrôle qualité) :
${internal.decisions.map((d) => `${d.date} | ${d.status} | ${d.comment || ''} | « ${(d.text || '').slice(0, 160)} »`).join('\n') || '(aucune)'}

RETOURS DU CLIENT SUR LES POSTS :
${internal.feedback.map((f) => `${f.date} | ${f.verdict} | ${f.comment || ''} | « ${(f.text || '').slice(0, 160)} »`).join('\n') || '(aucun)'}

VERDICTS IA CONTESTÉS PAR LES CM :
${internal.contests.map((c) => `${c.criterion} : ${c.comment}`).join('\n') || '(aucun)'}` }] }],
  }, true);
  checkStop(r);
  if (!r.parsed_output) throw new Error("Analyse de l'IA illisible, relancez.");
  step('ia', 'done');
  return { ...r.parsed_output, model: r.model };
}

function demoInsight(months, published, internal) {
  return {
    synthese: `MODE DÉMO : analyse fictive de ${published.length} posts sur ${months} mois. Les portraits et coulisses engagent 4 à 6 fois plus que les visuels promotionnels.`,
    aime: [{ point: "Les visages (chef, équipe) et les coulisses", preuve: 'Portraits du chef : ~260 interactions contre 40 en moyenne pour la salle vide.' },
      { point: 'Les plats en lumière naturelle', preuve: '~180 interactions, au-dessus de la médiane.' }],
    aime_pas: [{ point: 'Les promos avec texte incrusté', preuve: '~35 interactions, les plus faibles.' },
      { point: 'Les photos sombres', preuve: "Carte d'hiver sur fond sombre : ~55 interactions." }],
    formats_gagnants: ['Carrousel coulisses', 'Portrait'], sujets_gagnants: ['Équipe', 'Plats signatures'], moments: 'Jeudi et vendredi en fin de journée.',
    recommandations: ['Mettre un visage dans 1 post sur 3', 'Éviter le texte incrusté sur les visuels promo', 'Privilégier la lumière du jour'],
    ajouts_fiche: [{ champ: 'regles_visuelles', texte: 'Lumière naturelle, pas de photo sombre.' }, { champ: 'interdits', texte: 'Pas de gros texte promo incrusté sur la photo.' }],
    fiabilite: 'faible', fiabilite_raison: `Mode démo, ${internal.feedback.length} retour(s) client réel(s).`, model: 'démo',
  };
}

// ---------------------------------------------------------------------------
// 3. Enseignements tirés des retours client (journal d'apprentissage)
// ---------------------------------------------------------------------------
const LESSONS_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['enseignements'],
  properties: { enseignements: { type: 'array', items: { type: 'object', additionalProperties: false,
    required: ['type', 'enseignement', 'pourquoi', 'retours'],
    properties: {
      type: { type: 'string', enum: ['aime', 'aime_pas', 'regle', 'info'] },
      enseignement: { type: 'string', description: 'Règle réutilisable et concrète pour les prochains posts (une phrase).' },
      pourquoi: { type: 'string', description: 'Le retour qui l’a provoqué : « Refusé le 12/12 : “J’aime pas cette photo”, photo sombre ».' },
      retours: { type: 'array', items: { type: 'integer' }, description: 'Numéros des retours concernés.' },
    } } } },
};

/** Transforme une série de retours client en enseignements réutilisables (sans doublon avec l'existant). */
export async function learnFromFeedback({ brand, profile, feedback, existing }) {
  if (AI_DEMO) {
    return feedback.filter((f) => f.comment).map((f) => ({ type: f.verdict === 'valide' ? 'aime' : 'aime_pas',
      enseignement: `(démo) À retenir : ${f.comment.slice(0, 120)}`, pourquoi: `${f.verdict} le ${String(f.created_at).slice(0, 10)}`, retours: [f.id], post_id: f.post_id }));
  }
  const r = await create({
    model: MODEL, max_tokens: 8000,
    system: `Tu tiens le journal d'apprentissage d'une agence social media pour un client. À partir des retours du client (refus, validations, commentaires), écris des enseignements courts, concrets et réutilisables par une CM et par le contrôle qualité IA (ex. « Pas de photo en contre-jour : le client les refuse »).
Ignore les retours purement logistiques sans enseignement. Ne répète pas un enseignement déjà présent. Français.`,
    output_config: { effort: 'low', format: betaJSONSchemaOutputFormat(LESSONS_SCHEMA) },
    messages: [{ role: 'user', content: `CLIENT : ${brand.label}
FICHE : 
${profileText(profile)}

ENSEIGNEMENTS DÉJÀ CONNUS :
${existing.map((e) => `- ${e}`).join('\n') || '(aucun)'}

NOUVEAUX RETOURS :
${feedback.map((f) => `#${f.id} | ${String(f.created_at).slice(0, 10)} | ${f.verdict} | ${f.author || ''} | ${f.comment || '(sans commentaire)'} | post : « ${(f.post_text || '').slice(0, 200).replace(/\s+/g, ' ')} »`).join('\n')}` }],
  }, true);
  checkStop(r);
  const byId = Object.fromEntries(feedback.map((f) => [f.id, f]));
  return (r.parsed_output?.enseignements || []).map((l) => ({ ...l, post_id: byId[l.retours?.[0]]?.post_id || null }));
}
