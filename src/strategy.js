// Stratégie par compte (social, SEO local, GEO) et rapport mensuel client.
import { betaJSONSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/beta/json-schema';
import { client, MODEL, AI_DEMO } from './analyze.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FALLBACK = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
async function call(params, parse = false) {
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
const ficheText = (p) => Object.entries(p || {}).filter(([, v]) => String(v || '').trim()).map(([k, v]) => `- ${k} : ${v}`).join('\n') || '(fiche vide)';
const PRIO = { type: 'string', enum: ['haute', 'moyenne', 'basse'] };

// ---------------------------------------------------------------------------
// Stratégie par compte
// ---------------------------------------------------------------------------
const STRATEGY_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['positionnement', 'diagnostic', 'objectifs', 'piliers', 'par_reseau', 'viralite', 'conversion', 'seo_local', 'geo', 'quick_wins', 'a_eviter'],
  properties: {
    positionnement: { type: 'string', description: 'Promesse de la marque et territoire de prise de parole, 2-3 phrases.' },
    diagnostic: { type: 'string', description: "État actuel : forces, faiblesses, ce qui a marché / moins marché sur 12 mois, 4-6 phrases." },
    objectifs: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['objectif', 'kpi', 'cible_3_mois'],
      properties: { objectif: { type: 'string' }, kpi: { type: 'string' }, cible_3_mois: { type: 'string' } } } },
    piliers: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['nom', 'description', 'part'],
      properties: { nom: { type: 'string' }, description: { type: 'string' }, part: { type: 'integer' } } } },
    par_reseau: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['reseau', 'role', 'frequence', 'formats', 'a_faire'],
      properties: { reseau: { type: 'string' }, role: { type: 'string' }, frequence: { type: 'string' }, formats: { type: 'string' }, a_faire: { type: 'string' } } } },
    viralite: { type: 'array', description: 'Idées à fort potentiel de portée, adaptées à la marque.', items: { type: 'object', additionalProperties: false, required: ['idee', 'format', 'pourquoi'],
      properties: { idee: { type: 'string' }, format: { type: 'string' }, pourquoi: { type: 'string' } } } },
    conversion: { type: 'array', items: { type: 'string' }, description: 'Leviers pour transformer l’audience en clients (CTA, offres, lien en bio, DM, avis…).' },
    seo_local: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['action', 'priorite', 'detail'],
      properties: { action: { type: 'string' }, priorite: PRIO, detail: { type: 'string' } } }, description: 'Fiche Google, avis, cohérence NAP, contenus, liens.' },
    geo: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['constat', 'action', 'priorite'],
      properties: { constat: { type: 'string' }, action: { type: 'string' }, priorite: PRIO } }, description: 'Visibilité dans les réponses des IA (ChatGPT, Gemini, Perplexity, Google AI).' },
    quick_wins: { type: 'array', items: { type: 'string' }, description: 'À faire cette semaine.' },
    a_eviter: { type: 'array', items: { type: 'string' } },
  },
};

export async function generateStrategy({ brand, profile, insight, learnings, stats, step }) {
  if (AI_DEMO) {
    step('web', 'doing'); await sleep(800); step('web', 'done', 'mode démo'); step('redaction', 'doing'); await sleep(1000); step('redaction', 'done');
    return { positionnement: 'Mode démo.', diagnostic: 'Stratégie fictive pour tester l’écran.', objectifs: [{ objectif: 'Notoriété locale', kpi: 'Portée mensuelle', cible_3_mois: '+20 %' }],
      piliers: [{ nom: 'Coulisses', description: 'Montrer l’équipe', part: 30 }], par_reseau: [{ reseau: 'instagram', role: 'Vitrine', frequence: '3 / semaine', formats: 'reels, carrousels', a_faire: 'Plus de reels' }],
      viralite: [{ idee: 'Avant / après', format: 'reel', pourquoi: 'Format qui retient' }], conversion: ['Lien de réservation en bio'],
      seo_local: [{ action: 'Compléter la fiche Google', priorite: 'haute', detail: 'Horaires, photos récentes' }], geo: [{ constat: 'Marque peu citée', action: 'Pages FAQ sur le site', priorite: 'moyenne' }],
      quick_wins: ['Répondre aux avis Google'], a_eviter: ['Visuels sombres'], sources: [] };
  }
  step('web', 'doing', 'présence en ligne, avis, visibilité dans les IA');
  const tools = [
    { type: 'web_search_20260318', name: 'web_search', max_uses: 6, user_location: { type: 'approximate', country: 'FR' } },
    { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 4 },
  ];
  const messages = [{ role: 'user', content: `Audit de présence en ligne de « ${brand.label} ».
Fiche connue :
${ficheText(profile)}

Vérifie : 1) fiche Google / avis (note, volume, reproches fréquents) ; 2) cohérence nom/adresse/téléphone entre les sources ; 3) site officiel (titre, description, contenus utiles au référencement local) ; 4) GEO : fais 2 recherches comme le ferait un client qui ne connaît pas la marque (ex. « meilleur [activité] à [ville] ») et note si la marque ressort et qui ressort à sa place ; 5) concurrents visibles.
Rédige une note factuelle en français avec les URLs.` }];
  const notes = [], sources = new Set();
  let response, container, n = 0;
  for (let i = 0; i < 5; i++) {
    response = await call({ model: MODEL, max_tokens: 12000, tools, messages, output_config: { effort: 'medium' }, ...(container ? { container } : {}) });
    if (response.container?.id) container = response.container.id;
    for (const b of response.content) {
      if (b.type === 'text') notes.push(b.text);
      if (b.type === 'server_tool_use') { n++; if (b.input?.url) sources.add(b.input.url); }
      if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const r of b.content.slice(0, 3)) if (r.url) sources.add(r.url);
    }
    step('web', 'doing', `${n} recherche(s) / page(s)`);
    if (response.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: response.content });
  }
  check(response);
  step('web', 'done', `${n} recherche(s) / page(s), ${sources.size} source(s)`);

  step('redaction', 'doing');
  const ins = insight ? JSON.stringify(insight).slice(0, 14000) : "(pas encore d'analyse de l'historique)";
  const r = await call({
    model: MODEL, max_tokens: 16000,
    system: `Tu es le meilleur stratège social media de France, aussi expert SEO local et GEO (visibilité dans les réponses des IA génératives). Tu écris la stratégie d'un compte client pour l'équipe de CM d'une agence : concrète, priorisée, fondée sur les données fournies (historique de performance, goûts du client, audit web). Pas de généralités : chaque recommandation doit pouvoir être exécutée par une CM. N'invente pas de chiffres. En français.`,
    output_config: { effort: 'high', format: betaJSONSchemaOutputFormat(STRATEGY_SCHEMA) },
    messages: [{ role: 'user', content: `CLIENT : ${brand.label}
RÉSEAUX GÉRÉS : ${JSON.parse(brand.networks || '[]').join(', ')}

FICHE :
${ficheText(profile)}

ANALYSE DE L'HISTORIQUE (posts publiés + statistiques + retours client) :
${ins}

JOURNAL D'APPRENTISSAGE :
${learnings.map((l) => `- [${l.kind}] ${l.text}`).join('\n') || '(vide)'}

ACTIVITÉ DANS CONTROL : ${JSON.stringify(stats)}

AUDIT WEB :
${notes.join('\n').slice(0, 25000)}` }],
  }, true);
  check(r);
  if (!r.parsed_output) throw new Error("Stratégie de l'IA illisible, relancez.");
  step('redaction', 'done');
  return { ...r.parsed_output, sources: [...sources].slice(0, 20) };
}

// ---------------------------------------------------------------------------
// Rapport client (mensuel ou trimestriel), sur le modèle des reportings Hehocom
// ---------------------------------------------------------------------------
const REPORT_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['titre', 'objectifs', 'resume', 'par_reseau', 'commentaire_top', 'reco_top', 'top_posts', 'axes_amelioration', 'objectifs_suivants', 'mot_agence'],
  properties: {
    titre: { type: 'string' },
    objectifs: { type: 'array', description: 'Les 2 objectifs de la stratégie social media du client (titre court en majuscules + 1-2 phrases).',
      items: { type: 'object', additionalProperties: false, required: ['titre', 'texte'], properties: { titre: { type: 'string' }, texte: { type: 'string' } } } },
    resume: { type: 'string', description: 'Synthèse de la période pour le client, 3-4 phrases.' },
    par_reseau: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['reseau', 'portee', 'engagement', 'interactions'],
      properties: { reseau: { type: 'string' },
        portee: { type: 'string', description: 'Commentaire sur la portée et les vues (chiffres fournis uniquement), ce que ça veut dire.' },
        engagement: { type: 'string', description: 'Commentaire sur le taux d’engagement (par mois si plusieurs mois), avec ce qui a fait monter l’engagement.' },
        interactions: { type: 'string', description: 'Dynamique des interactions et pics notables (dates, contenus).' } } } },
    commentaire_top: { type: 'string', description: 'Commentaire sur les meilleures publications.' },
    reco_top: { type: 'string', description: 'Recommandation tirée des meilleures publications, une phrase commençant par « Reco : ».' },
    top_posts: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['numero', 'pourquoi'], properties: { numero: { type: 'integer' }, pourquoi: { type: 'string' } } } },
    axes_amelioration: { type: 'array', items: { type: 'string' }, description: '3 axes concrets.' },
    objectifs_suivants: { type: 'array', items: { type: 'string' }, description: 'Objectifs pour la période suivante.' },
    mot_agence: { type: 'string', description: 'Une phrase de conclusion.' },
  },
};

const sumKeys = (m, re) => Object.entries(m || {}).filter(([k]) => re.test(k) && !/rate|ratio|percent/i.test(k)).reduce((a, [, v]) => a + (Number(v) || 0), 0);
const maxKey = (m, re) => Math.max(0, ...Object.entries(m || {}).filter(([k]) => re.test(k) && !/rate|ratio|percent/i.test(k)).map(([, v]) => Number(v) || 0));
const rate = (i, r) => (r ? Math.round((i / r) * 1000) / 10 : null);

/** Statistiques d'une période (liste de mois YYYY-MM) à partir des posts publiés normalisés. */
export function periodStats(posts, months) {
  const list = posts.filter((p) => months.some((m) => String(p.date).startsWith(m)))
    .map((p) => ({ ...p, portee: maxKey(p.metrics, /reach/i) || maxKey(p.metrics, /impression/i), vues: maxKey(p.metrics, /view|play/i) }))
    .map((p) => ({ ...p, taux: rate(p.interactions, p.portee) }));
  const agg = (arr) => { const t = arr.reduce((a, p) => ({ posts: a.posts + 1, interactions: a.interactions + (Number(p.interactions) || 0), portee: a.portee + p.portee, vues: a.vues + p.vues }), { posts: 0, interactions: 0, portee: 0, vues: 0 });
    return { ...t, portee_moy: t.posts ? Math.round(t.portee / t.posts) : 0, taux: rate(t.interactions, t.portee) }; };
  const nets = [...new Set(list.map((p) => p.network))];
  const dayMap = (arr) => { const o = {}; for (const p of arr) { const d = String(p.date).slice(0, 10); o[d] = (o[d] || 0) + (Number(p.interactions) || 0); } return o; };
  const per = nets.map((n) => { const l = list.filter((p) => p.network === n); return { reseau: n, ...agg(l), days: dayMap(l), mois: months.map((m) => ({ month: m, ...agg(l.filter((p) => String(p.date).startsWith(m))) })) }; });
  const days = {};
  for (const p of list) { const d = String(p.date).slice(0, 10); days[d] = (days[d] || 0) + (Number(p.interactions) || 0); }
  return { months, total: agg(list), per, list, days };
}
/** Compat : stats d'un seul mois. */
export const monthStats = (posts, month) => periodStats(posts, [month]);

export async function generateReport({ brand, profile, insight, strategy, periodLabel, cur, prev, top, feedback, step }) {
  step('redaction', 'doing');
  if (AI_DEMO) {
    await sleep(1000); step('redaction', 'done');
    return { titre: `Reporting ${periodLabel}`, objectifs: [{ titre: 'RENFORCER L’IMAGE', texte: 'Exemple (mode démo).' }, { titre: 'DÉVELOPPER LA COMMUNAUTÉ', texte: 'Exemple (mode démo).' }],
      resume: 'Rapport fictif (mode démo).', par_reseau: cur.per.map((p) => ({ reseau: p.reseau, portee: `${p.portee_moy} personnes touchées en moyenne.`, engagement: `Taux d’engagement ${p.taux ?? '—'} %.`, interactions: 'Dynamique régulière.' })),
      commentaire_top: 'Les posts humains performent le mieux.', reco_top: 'Reco : continuer les posts humains.', top_posts: top.map((_, i) => ({ numero: i + 1, pourquoi: 'Visuel fort' })),
      axes_amelioration: ['Plus d’humain', 'Rythme régulier', 'Stories quotidiennes'], objectifs_suivants: ['+10 % d’interactions'], mot_agence: 'Merci pour votre confiance.' };
  }
  const slim = (s) => ({ total: s.total, par_reseau: s.per.map(({ reseau, posts, interactions, portee, portee_moy, vues, taux, mois }) => ({ reseau, posts, interactions, portee, portee_moy, vues, taux_engagement: taux, mois: mois.map(({ month, posts: n, interactions: i, taux: t }) => ({ month, posts: n, interactions: i, taux_engagement: t })) })) });
  const peaks = Object.entries(cur.days).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([d, n]) => `${d} : ${n} interactions (${cur.list.filter((p) => String(p.date).startsWith(d)).map((p) => String(p.text).slice(0, 60)).join(' / ')})`);
  const r = await call({
    model: MODEL, max_tokens: 12000,
    system: `Tu rédiges le reporting social media qu'une agence (Héhocom) envoie à son client, dans le style de ses reportings habituels : phrases courtes et enthousiastes quand c'est mérité, pédagogiques (expliquer ce que veut dire un chiffre : portée = personnes touchées, vues = nombre de visionnages), honnêtes sur ce qui marche moins, avec des recommandations concrètes (« Reco : … »). Repère : un bon taux d'engagement est de 3 %, au-delà de 4 % c'est excellent. Vouvoiement. N'utilise QUE les chiffres fournis, n'invente rien (abonnés, non-followers : n'en parle pas s'ils ne sont pas fournis). En français.`,
    output_config: { effort: 'medium', format: betaJSONSchemaOutputFormat(REPORT_SCHEMA) },
    messages: [{ role: 'user', content: `CLIENT : ${brand.label}
PÉRIODE : ${periodLabel}
CHIFFRES DE LA PÉRIODE : ${JSON.stringify(slim(cur))}
PÉRIODE PRÉCÉDENTE : ${JSON.stringify(slim(prev))}
PICS D'INTERACTIONS : ${peaks.join(' | ') || '(aucun)'}
MEILLEURES PUBLICATIONS (numérotées) :
${top.map((p, i) => `${i + 1}. ${p.network} ${String(p.date).slice(0, 10)} · portée ${p.portee} · vues ${p.vues} · ${p.interactions} interactions · taux ${p.taux ?? '—'} % · « ${String(p.text).slice(0, 200)} »`).join('\n') || '(aucune)'}
RETOURS DU CLIENT SUR LA PÉRIODE : ${feedback.map((f) => `${f.verdict || ''} ${f.comment || ''}`).join(' | ').slice(0, 2000) || '(aucun)'}
STRATÉGIE / OBJECTIFS CONNUS : ${strategy ? JSON.stringify({ positionnement: strategy.positionnement, objectifs: strategy.objectifs }).slice(0, 2500) : String(profile.objectifs || '(non renseignés : déduis 2 objectifs cohérents avec la marque)')}
FICHE : ${ficheText(profile).slice(0, 2500)}
${insight ? `APPRENTISSAGES : ${(insight.recommandations || []).join(' ; ').slice(0, 1500)}` : ''}` }],
  }, true);
  check(r);
  if (!r.parsed_output) throw new Error("Rapport de l'IA illisible, relancez.");
  step('redaction', 'done');
  return r.parsed_output;
}

// ---------------------------------------------------------------------------
// Benchmark de 3 concurrents par client (recherche web puis synthèse structurée).
const BENCH_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['synthese', 'concurrents', 'opportunites', 'a_tester', 'a_eviter'],
  properties: {
    synthese: { type: 'string', description: 'Trois phrases : où se situe le client face à ses concurrents sur les réseaux' },
    concurrents: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['nom', 'positionnement', 'reseaux', 'frequence', 'formats', 'ce_qui_marche', 'points_faibles', 'note'],
      properties: { nom: { type: 'string' }, positionnement: { type: 'string' }, reseaux: { type: 'string', description: 'Comptes trouvés et taille d’audience si visible' },
        frequence: { type: 'string' }, formats: { type: 'string' }, ce_qui_marche: { type: 'array', items: { type: 'string' } }, points_faibles: { type: 'array', items: { type: 'string' } },
        note: { type: 'integer', description: 'Force sur les réseaux de 1 à 5 (5 = très fort)' } } } },
    opportunites: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['action', 'priorite', 'pourquoi'], properties: { action: { type: 'string' }, priorite: PRIO, pourquoi: { type: 'string' } } } },
    a_tester: { type: 'array', items: { type: 'string' }, description: 'Formats ou idées vus chez les concurrents à adapter, pas copier' },
    a_eviter: { type: 'array', items: { type: 'string' } },
  },
};
export async function benchmarkCompetitors({ brand, profile, competitors, insight, step }) {
  if (AI_DEMO) {
    step('web', 'doing'); await sleep(600); step('web', 'done', 'mode démo'); step('redaction', 'doing'); await sleep(600); step('redaction', 'done');
    return { synthese: 'Mode démo : benchmark fictif pour tester l’écran.', concurrents: competitors.map((c, i) => ({ nom: c.nom, positionnement: 'Exemple', reseaux: 'Instagram ~2 000 abonnés', frequence: '3 posts / semaine', formats: 'reels, carrousels',
      ce_qui_marche: ['Reels coulisses'], points_faibles: ['Peu de réponses aux commentaires'], note: 3 + (i % 2) })), opportunites: [{ action: 'Publier plus de reels courts', priorite: 'haute', pourquoi: 'Les concurrents y prennent l’audience' }],
      a_tester: ['Série hebdomadaire « 1 question à l’équipe »'], a_eviter: ['Visuels promo trop chargés'], sources: [] };
  }
  step('web', 'doing', 'comptes et contenus des concurrents');
  const tools = [
    { type: 'web_search_20260318', name: 'web_search', max_uses: 9, user_location: { type: 'approximate', country: 'FR' } },
    { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 6 },
  ];
  const messages = [{ role: 'user', content: `Benchmark social media pour « ${brand.label} » face à ces concurrents :
${competitors.map((c) => `- ${c.nom}${c.lien ? ` (${c.lien})` : ''}`).join('\n')}

Pour chaque concurrent, trouve ses comptes (Instagram, Facebook, TikTok, LinkedIn selon le secteur), la taille d'audience visible, le rythme de publication, les formats et thèmes récurrents, ce qui semble bien marcher (posts mis en avant, avis, presse) et les faiblesses. Note factuelle en français avec les URLs. N'invente rien : écris « non trouvé » si besoin.` }];
  const notes = [], sources = new Set();
  let response, container, n = 0;
  for (let i = 0; i < 6; i++) {
    response = await call({ model: MODEL, max_tokens: 12000, tools, messages, output_config: { effort: 'medium' }, ...(container ? { container } : {}) });
    if (response.container?.id) container = response.container.id;
    for (const b of response.content) {
      if (b.type === 'text') notes.push(b.text);
      if (b.type === 'server_tool_use') { n++; if (b.input?.url) sources.add(b.input.url); }
      if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const r of b.content.slice(0, 3)) if (r.url) sources.add(r.url);
    }
    step('web', 'doing', `${n} recherche(s) / page(s)`);
    if (response.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: response.content });
  }
  check(response);
  step('web', 'done', `${n} recherche(s) / page(s), ${sources.size} source(s)`);
  step('redaction', 'doing');
  const r = await call({
    model: MODEL, max_tokens: 12000,
    system: "Tu es le meilleur stratège social media de France. À partir de la note de recherche, écris un benchmark concurrentiel court et actionnable pour l'équipe de CM : où le client se situe, ce que les concurrents font mieux ou moins bien, et des opportunités concrètes. Appuie-toi uniquement sur la note ; n'invente pas de chiffres. En français.",
    output_config: { effort: 'medium', format: betaJSONSchemaOutputFormat(BENCH_SCHEMA) },
    messages: [{ role: 'user', content: `CLIENT : ${brand.label}\nRÉSEAUX : ${JSON.parse(brand.networks || '[]').join(', ')}\nFICHE :\n${ficheText(profile)}\n\nCE QUI MARCHE CHEZ LE CLIENT (historique) :\n${insight ? JSON.stringify(insight).slice(0, 6000) : '(pas d’analyse)'}\n\nNOTE DE RECHERCHE :\n${notes.join('\n').slice(0, 25000)}` }],
  }, true);
  check(r);
  if (!r.parsed_output) throw new Error('Benchmark illisible, relancez.');
  step('redaction', 'done');
  return { ...r.parsed_output, sources: [...sources].slice(0, 30) };
}
