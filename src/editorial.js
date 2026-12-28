// Planning éditorial IA (calendrier d'un mois pour un client) et revue du feed Instagram.
import { betaJSONSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/beta/json-schema';
import { client, MODEL, AI_DEMO, loadImage } from './analyze.js';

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
  if (r.stop_reason === 'max_tokens') throw new Error("Réponse de l'IA trop longue, relancez avec moins de posts.");
};

export const FORMATS = ['post', 'carrousel', 'reel', 'story', 'video', 'article'];
export const OBJECTIFS = ['notoriete', 'engagement', 'conversion', 'communaute', 'recrutement'];
export const TYPES_CONTENU = ['promo', 'coulisses', 'preuve_sociale', 'engagement', 'information', 'inspiration'];

const PLAN_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['strategie', 'piliers', 'temps_forts', 'posts', 'idees_bonus'],
  properties: {
    strategie: { type: 'string', description: "Axe du mois en 3 phrases : objectif, angle, ce qu'on capitalise de l'historique." },
    piliers: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['nom', 'part', 'pourquoi'],
      properties: { nom: { type: 'string' }, part: { type: 'integer', description: '% des posts' }, pourquoi: { type: 'string' } } } },
    temps_forts: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['date', 'evenement', 'idee'],
      properties: { date: { type: 'string', description: 'YYYY-MM-DD' }, evenement: { type: 'string' }, idee: { type: 'string' } } } },
    posts: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['date', 'heure', 'reseau', 'format', 'pilier', 'objectif', 'type_contenu', 'sujet', 'titre', 'texte', 'brief_visuel', 'media', 'pourquoi'],
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD, dans le mois demandé' },
        heure: { type: 'string', description: 'HH:MM, créneau qui marche le mieux pour ce réseau et ce client' },
        reseau: { type: 'string', description: 'Un des réseaux gérés (instagram, facebook, linkedin, tiktok…)' },
        format: { type: 'string', enum: FORMATS },
        pilier: { type: 'string' },
        objectif: { type: 'string', enum: OBJECTIFS },
        type_contenu: { type: 'string', enum: TYPES_CONTENU, description: 'promo (offre, produit, prix), coulisses (équipe, fabrication), preuve_sociale (avis, clients, chiffres), engagement (question, jeu, sondage), information (actualité, conseil), inspiration (ambiance, lifestyle)' },
        sujet: { type: 'string', description: 'De quoi parle le post, en 2 à 6 mots ; reprends le nom exact si le sujet est déjà dans la liste des contenus publiés' },
        titre: { type: 'string', description: 'Idée en 6 mots max' },
        texte: { type: 'string', description: 'Légende prête à publier, au ton du client, avec emojis et hashtags si le client en utilise' },
        brief_visuel: { type: 'string', description: 'Ce que le visuel doit montrer : sujet, cadrage, lumière, texte incrusté éventuel, à éviter' },
        media: { type: 'integer', description: 'Numéro du média de la médiathèque qui convient vraiment à ce post, 0 si aucun' },
        pourquoi: { type: 'string', description: "Pourquoi ce post, en s'appuyant sur l'historique ou un temps fort" },
      } } },
    idees_bonus: { type: 'array', items: { type: 'string' }, description: 'Idées en réserve (tendances, formats viraux adaptés à la marque).' },
  },
};

const SYSTEM = `Tu es le meilleur community manager de France, stratège social media d'une agence. Tu construis le planning éditorial d'un mois pour un client.
Principes :
- Tu t'appuies sur ce qui a réellement marché pour ce client (historique, goûts appris, retours client) et tu évites ce qui a été refusé ou a sous-performé.
- Mix de piliers et de formats adapté à chaque réseau (reels et carrousels sur Instagram, posts plus longs sur LinkedIn, etc.). Varie les sujets : pas deux posts identiques d'affilée.
- Mix de contenus équilibré : au plus 30 % de promo, au moins un post coulisses et un post preuve sociale dans le mois, de l'engagement chaque semaine.
- Tu exploites les temps forts du mois (fêtes, saisons, événements du secteur ou de la ville) quand ils servent la marque.
- Chaque légende est prête à publier, au ton du client (tutoiement/vouvoiement, emojis, hashtags comme dans la fiche), sans faute, avec un appel à l'action quand c'est pertinent. Rien d'inventé sur les offres ou les prix : si une info manque, écris [à compléter].
- Tu connais les contenus déjà publiés ou prévus. Va d'abord vers des sujets jamais traités. Un sujet connu ne revient que s'il a bien marché ou s'il est attendu (fête, événement annuel), avec un message et une mise en scène vraiment différents. Un visuel décrit dans la liste ne resert pas : le brief visuel propose une autre image.
- Un média de la médiathèque ne sert qu'une fois dans le mois (sauf même post adapté à plusieurs réseaux).
- Tu ne programmes rien sur des dates où un post existe déjà pour le même réseau, sauf si le rythme le demande.
Écris en français.`;

const libraryText = (library) => library.map((a) => `- n° ${a.id} (${a.kind === 'video' ? 'vidéo' : 'photo'}) : ${a.description}`).join('\n') || '(aucun)';
/** Remplace le numéro de média choisi par l'IA par le fichier de la médiathèque. */
function withMedia({ media, ...post }, library) {
  const a = library.find((x) => x.id === media);
  return { ...post, media: a ? [a.url] : [], media_asset: a?.id || null, media_thumb: a ? a.thumb || (a.kind === 'video' ? null : a.url) : null };
}

/** Génère un planning. step(key, state, detail) : contexte, temps_forts, redaction. */
export async function generateEditorial({ brand, profile, insight, learnings, feedback, existing, memory = '', refused = [], library = [], month, perWeek, networks, brief, step }) {
  if (AI_DEMO) return demoPlan({ month, networks, perWeek, step });
  const [y, m] = month.split('-').map(Number);
  const monthLabel = new Date(y, m - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

  step('temps_forts', 'doing', 'recherche des temps forts du mois');
  let events = '';
  try {
    const r = await call({
      model: MODEL, max_tokens: 6000, output_config: { effort: 'low' },
      tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 3, user_location: { type: 'approximate', country: 'FR' } }],
      messages: [{ role: 'user', content: `Liste les temps forts de ${monthLabel} utiles pour la communication de « ${brand.label} » (identité : ${String(profile.identite || '').slice(0, 300) || 'à déduire du nom'} ; cibles : ${String(profile.cibles || '').slice(0, 150) || '?'}). Fêtes, journées mondiales pertinentes, événements locaux ou du secteur, saisonnalité. Liste courte avec dates, en français.` }],
    });
    events = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').slice(0, 6000);
    step('temps_forts', 'done', `${(events.match(/\n/g) || []).length} ligne(s)`);
  } catch (e) { step('temps_forts', 'skip', `recherche indisponible (${e.message.slice(0, 60)})`); }

  step('redaction', 'doing', `${perWeek} post(s) / semaine sur ${networks.join(', ')}`);
  const fiche = Object.entries(profile || {}).filter(([, v]) => String(v || '').trim()).map(([k, v]) => `- ${k} : ${v}`).join('\n') || '(fiche vide)';
  const ins = insight ? JSON.stringify({ synthese: insight.synthese, par_reseau: insight.par_reseau, aime: insight.aime, aime_pas: insight.aime_pas,
    formats_gagnants: insight.formats_gagnants, sujets_gagnants: insight.sujets_gagnants, moments: insight.moments, recommandations: insight.recommandations }).slice(0, 14000) : "(pas encore d'analyse de l'historique)";
  const r = await call({
    model: MODEL, max_tokens: 32000, system: SYSTEM,
    output_config: { effort: 'medium', format: betaJSONSchemaOutputFormat(PLAN_SCHEMA) },
    messages: [{ role: 'user', content: `CLIENT : ${brand.label}
MOIS : ${monthLabel} (${month})
RÉSEAUX À COUVRIR : ${networks.join(', ')}
RYTHME : environ ${perWeek} post(s) par semaine au total
CONSIGNE DE LA CM : ${brief || '(aucune)'}

FICHE CLIENT :
${fiche}

ANALYSE DE L'HISTORIQUE :
${ins}

APPRENTISSAGES (journal) :
${learnings.map((l) => `- [${l.kind}] ${l.text}`).join('\n') || '(aucun)'}

DERNIERS RETOURS CLIENT :
${feedback.map((f) => `- ${f.verdict || ''} : ${f.comment || ''}`).join('\n') || '(aucun)'}

POSTS DÉJÀ PROGRAMMÉS CE MOIS-CI :
${existing.map((p) => `- ${p.publication_date?.slice(0, 16)} ${p.networks} : ${String(p.text || '').slice(0, 120)}`).join('\n') || '(aucun)'}

CONTENUS DÉJÀ PUBLIÉS OU PRÉVUS (12 mois, du plus récent au plus ancien) :
${memory || '(aucun historique : client nouveau ou comptes pas encore connectés ; appuie-toi sur la fiche et pose les sujets fondateurs de la marque)'}

IDÉES DÉJÀ ÉCARTÉES PAR LA CM (ne pas les reproposer) :
${refused.map((t) => `- ${t}`).join('\n') || '(aucune)'}

MÉDIATHÈQUE, MÉDIAS JAMAIS UTILISÉS :
${libraryText(library)}

TEMPS FORTS TROUVÉS :
${events || '(non disponibles, utilise le calendrier français)'}` }],
  }, true);
  check(r);
  if (!r.parsed_output) throw new Error("Planning de l'IA illisible, relancez.");
  const plan = r.parsed_output;
  plan.posts = plan.posts.filter((p) => p.date?.startsWith(month)).sort((a, b) => (a.date + a.heure).localeCompare(b.date + b.heure))
    .map((p, i) => ({ ...withMedia(p, library), id: i + 1, statut: 'propose' }));
  step('redaction', 'done', `${plan.posts.length} post(s) proposés`);
  return plan;
}

async function demoPlan({ month, networks, perWeek, step }) {
  step('temps_forts', 'doing'); await sleep(600); step('temps_forts', 'done', 'mode démo');
  step('redaction', 'doing'); await sleep(1200);
  const [y, m] = month.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  const n = Math.round(perWeek * days / 7);
  const ideas = [['Coulisses du matin', 'coulisses', 'reel', 'engagement'], ['Produit star en gros plan', 'produit', 'post', 'conversion'],
    ['Portrait de l’équipe', 'humain', 'carrousel', 'communaute'], ['Avis client du mois', 'preuve sociale', 'post', 'notoriete']];
  const posts = Array.from({ length: n }, (_, i) => {
    const [titre, pilier, format, objectif] = ideas[i % ideas.length];
    const d = Math.min(days, 1 + Math.round(i * days / n));
    return { id: i + 1, statut: 'propose', date: `${month}-${String(d).padStart(2, '0')}`, heure: i % 2 ? '18:30' : '11:45', reseau: networks[i % networks.length],
      format, pilier, objectif, sujet: titre, type_contenu: ['promo', 'coulisses', 'engagement', 'preuve_sociale', 'inspiration'][i % 5], titre, texte: `${titre} ✨ Un exemple de légende générée en mode démo. Dites-nous en commentaire ce que vous en pensez ! #demo`,
      brief_visuel: 'Photo lumineuse, lumière naturelle, sujet centré, pas de texte incrusté.', pourquoi: 'Mode démo : pilier qui marche dans l’historique.' };
  });
  step('redaction', 'done', `${posts.length} post(s) proposés`);
  return { strategie: 'Mode démo : planning fictif pour tester l’écran.', piliers: [{ nom: 'coulisses', part: 30, pourquoi: 'meilleur engagement' }, { nom: 'produit', part: 40, pourquoi: 'conversion' }, { nom: 'humain', part: 30, pourquoi: 'communauté' }],
    temps_forts: [{ date: `${month}-25`, evenement: 'Exemple de temps fort', idee: 'Post dédié' }], posts, idees_bonus: ['Tendance reel « avant / après »', 'Jeu concours de fin de mois'] };
}

/** Régénère une seule idée du planning à partir d'une consigne. */
const ONE_SCHEMA = { type: 'object', additionalProperties: false, required: PLAN_SCHEMA.properties.posts.items.required, properties: PLAN_SCHEMA.properties.posts.items.properties };
export async function regenerateItem({ brand, profile, plan, item, instruction, memory = '', library = [] }) {
  const { deja, verif, media, media_asset, media_thumb, ...idea } = item;
  if (AI_DEMO) { await sleep(800); return { ...item, verif: undefined, texte: `${item.texte}\n(Version retravaillée en mode démo : ${instruction || 'sans consigne'})` }; }
  const r = await call({
    model: MODEL, max_tokens: 8000, system: SYSTEM,
    output_config: { effort: 'medium', format: betaJSONSchemaOutputFormat(ONE_SCHEMA) },
    messages: [{ role: 'user', content: `CLIENT : ${brand.label}
FICHE : ${JSON.stringify(profile).slice(0, 6000)}
STRATÉGIE DU MOIS : ${plan.strategie}
AUTRES POSTS DU PLANNING : ${plan.posts.filter((p) => p.id !== item.id).map((p) => `${p.date} ${p.reseau} ${p.titre}`).join(' ; ').slice(0, 4000)}

CONTENUS DÉJÀ PUBLIÉS OU PRÉVUS (à ne pas répéter) :
${memory || '(aucun)'}

MÉDIATHÈQUE, MÉDIAS JAMAIS UTILISÉS :
${libraryText(library)}

POST À RETRAVAILLER : ${JSON.stringify({ ...idea, media: media_asset || 0 })}
CONSIGNE DE LA CM : ${instruction || 'propose une meilleure idée pour ce créneau'}

Rends le post retravaillé (même date sauf si la consigne dit autre chose).` }],
  }, true);
  check(r);
  return { ...withMedia(r.parsed_output, library), id: item.id, statut: 'propose' };
}

// ---------------------------------------------------------------------------
// Revue du feed Instagram
// ---------------------------------------------------------------------------
const FEED_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['note', 'verdict', 'palette', 'rythme', 'points_forts', 'problemes', 'recommandations'],
  properties: {
    note: { type: 'integer', description: 'Cohérence du feed sur 100' },
    verdict: { type: 'string', description: '2 phrases' },
    palette: { type: 'string', description: 'Couleurs dominantes observées et écart avec la charte' },
    rythme: { type: 'string', description: 'Alternance des types de visuels (produit, humain, texte, ambiance)' },
    points_forts: { type: 'array', items: { type: 'string' } },
    problemes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['probleme', 'cases'],
      properties: { probleme: { type: 'string' }, cases: { type: 'array', items: { type: 'integer' }, description: 'Numéros des cases concernées (1 = en haut à gauche)' } } } },
    recommandations: { type: 'array', items: { type: 'string' }, description: 'Actions concrètes, en priorité sur les posts à venir' },
  },
};

/** Revue visuelle du feed : `tiles` = [{ image, upcoming, label }] dans l'ordre d'affichage (plus récent en haut à gauche). */
export async function reviewFeed({ brand, profile, tiles }) {
  if (AI_DEMO) { await sleep(1000); return { note: 72, verdict: 'Mode démo : revue fictive.', palette: 'Tons chauds', rythme: 'Bonne alternance', points_forts: ['Lumière naturelle'], problemes: [{ probleme: 'Deux visuels texte côte à côte', cases: [1, 2] }], recommandations: ['Intercaler une photo humaine'], images: 0 }; }
  const content = [{ type: 'text', text: `Feed Instagram de « ${brand.label} », affiché en grille de 3 colonnes. Les cases sont numérotées de gauche à droite et de haut en bas ; la case 1 est la plus récente. Les cases marquées « À VENIR » ne sont pas encore publiées : ce sont elles qu'on peut encore changer.
Charte et fiche : ${['identite', 'charte', 'regles_visuelles', 'interdits', 'references', 'memoire_client'].map((k) => profile[k] ? `${k} : ${profile[k]}` : '').filter(Boolean).join(' | ').slice(0, 3000) || '(fiche vide)'}` }];
  let n = 0;
  for (const [i, t] of tiles.entries()) {
    if (!t.image) continue;
    const img = await loadImage(t.image);
    if (!img.block) continue;
    content.push({ type: 'text', text: `Case ${i + 1}${t.upcoming ? ' (À VENIR)' : ''} · ${t.label || ''}` }, img.block);
    if (++n >= 15) break;
  }
  if (!n) throw new Error('Aucun visuel lisible dans le feed.');
  const r = await call({
    model: MODEL, max_tokens: 8000,
    system: "Tu es directeur artistique social media. Tu juges la cohérence visuelle d'un feed Instagram vu comme une grille : palette, alternance, répétitions, lisibilité, respect de la charte. Sois concret et cite les cases. En français.",
    output_config: { effort: 'medium', format: betaJSONSchemaOutputFormat(FEED_SCHEMA) },
    messages: [{ role: 'user', content }],
  }, true);
  check(r);
  return { ...r.parsed_output, images: n };
}

// ---------- Vérification des textes avant envoi (planning éditorial, studio) ----------
const CHECK_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['textes'],
  properties: { textes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['ref', 'ok', 'fautes', 'remarques'],
    properties: {
      ref: { type: 'string', description: 'La référence reçue, recopiée telle quelle.' },
      ok: { type: 'boolean', description: 'true si le texte peut partir tel quel.' },
      fautes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['avant', 'apres'],
        properties: { avant: { type: 'string', description: 'Passage exact tel qu’il est écrit (copie conforme).' }, apres: { type: 'string', description: 'Passage corrigé.' } } } },
      remarques: { type: 'array', items: { type: 'string' }, description: 'Ton, mentions obligatoires, hashtags, CTA : 0 à 3 remarques courtes.' },
    } } } },
};
/** Vérifie une liste de textes [{ ref, texte, reseau }] : fautes (avant → après) et remarques de ton / mentions. */
export async function checkTexts({ brand, profile, texts }) {
  if (AI_DEMO) return texts.map((t) => {
    const m = /\b(des ce soir|a découvrir)\b/i.exec(t.texte || '');
    return { ref: t.ref, ok: !m, fautes: m ? [{ avant: m[0], apres: m[0].toLowerCase() === 'des ce soir' ? 'dès ce soir' : 'À découvrir' }] : [], remarques: [] };
  });
  const fiche = ['ton', 'mentions', 'interdits', 'dictionnaire', 'memoire_client'].map((k) => (profile?.[k] ? `- ${k} : ${profile[k]}` : '')).filter(Boolean).join('\n') || '(fiche vide)';
  const r = await call({
    model: MODEL, max_tokens: 12000,
    system: "Tu es correcteur pour une agence de community management. Pour chaque texte : relève les fautes d'orthographe, de grammaire, d'accents et de typographie française (avec le passage exact « avant » et sa correction « après »), puis au plus 3 remarques courtes sur le ton, les mentions obligatoires et les hashtags au regard de la fiche client. Les mots du dictionnaire de marque ne sont jamais des fautes. Ne réécris pas le texte. En français.",
    output_config: { effort: 'low', format: betaJSONSchemaOutputFormat(CHECK_SCHEMA) },
    messages: [{ role: 'user', content: `CLIENT : ${brand.label}\nFICHE :\n${fiche}\n\nTEXTES :\n${texts.map((t) => `### ref=${t.ref} (${t.reseau || 'réseau ?'})\n${t.texte}`).join('\n\n')}` }],
  }, true);
  check(r);
  return r.parsed_output.textes;
}
/** Applique les corrections « avant → après » à un texte (seulement les passages trouvés tels quels). */
export function applyFixes(texte, fautes = []) {
  let out = String(texte || '');
  for (const f of fautes) if (f.avant && out.includes(f.avant)) out = out.split(f.avant).join(f.apres);
  return out;
}

// ---------------------------------------------------------------------------
// Brief de tournage : regroupe les briefs visuels du mois en séances de prise de vue.
const SHOOT_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['resume', 'materiel', 'seances', 'a_eviter'],
  properties: {
    resume: { type: 'string', description: 'Deux phrases : ce qu’il faut ramener du tournage et dans quel style' },
    materiel: { type: 'array', items: { type: 'string' }, description: 'Matériel, accessoires, tenues, produits à prévoir' },
    seances: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['titre', 'lieu', 'moment', 'duree', 'plans'],
      properties: {
        titre: { type: 'string' }, lieu: { type: 'string' }, moment: { type: 'string', description: 'Moment idéal (lumière, affluence)' }, duree: { type: 'string' },
        plans: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['refs', 'plan', 'cadrage', 'format', 'notes'],
          properties: { refs: { type: 'array', items: { type: 'string' }, description: 'Identifiants des posts du planning servis par ce plan' }, plan: { type: 'string', description: 'Ce qu’on filme ou photographie' },
            cadrage: { type: 'string' }, format: { type: 'string', description: 'photo, vidéo verticale 9:16, carré 1:1, 4:5…' }, notes: { type: 'string' } } } },
      } } },
    a_eviter: { type: 'array', items: { type: 'string' } },
  },
};
export async function shootBrief({ brand, profile, posts }) {
  if (AI_DEMO) {
    const byFormat = {};
    for (const p of posts) (byFormat[['reel', 'video', 'story'].includes(p.format) ? 'Vidéo' : 'Photo'] ||= []).push(p);
    return { resume: 'Mode démo : brief fictif regroupant les visuels du mois par type de prise de vue.', materiel: ['Smartphone récent ou hybride', 'Stabilisateur', 'Réflecteur'],
      seances: Object.entries(byFormat).map(([k, l]) => ({ titre: `Séance ${k.toLowerCase()}`, lieu: 'Sur place', moment: 'Fin de matinée, lumière naturelle', duree: `${30 + l.length * 10} min`,
        plans: l.map((p) => ({ refs: [String(p.id)], plan: p.titre, cadrage: 'Plan moyen', format: k === 'Vidéo' ? 'vidéo verticale 9:16' : 'photo 4:5', notes: p.brief_visuel })) })),
      a_eviter: ['Contre-jour', 'Arrière-plan encombré'] };
  }
  const fiche = ['identite', 'ton', 'visuel', 'interdits', 'memoire_client'].map((k) => (profile?.[k] ? `- ${k} : ${profile[k]}` : '')).filter(Boolean).join('\n') || '(fiche vide)';
  const r = await call({
    model: MODEL, max_tokens: 12000,
    system: "Tu es directeur de production photo/vidéo pour une agence de community management. À partir des posts prévus ce mois-ci et de leur brief visuel, prépare un brief de tournage concret pour le CM ou le photographe : regroupe les prises de vue en séances (par lieu et moment), liste les plans à ramener avec cadrage et format, le matériel et ce qu'il faut éviter. Un même plan peut servir plusieurs posts. Sois bref et actionnable. En français.",
    output_config: { effort: 'low', format: betaJSONSchemaOutputFormat(SHOOT_SCHEMA) },
    messages: [{ role: 'user', content: `CLIENT : ${brand.label}\nFICHE :\n${fiche}\n\nPOSTS DU MOIS :\n${posts.map((p) => `- id=${p.id} · ${p.date} · ${p.reseau} · ${p.format} · ${p.titre}\n  Visuel : ${p.brief_visuel}`).join('\n')}` }],
  }, true);
  check(r);
  return r.parsed_output;
}

// ---------------------------------------------------------------------------
// Banque d'idées : 10 idées de posts par client et par semaine.
const IDEAS_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['idees'],
  properties: { idees: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['titre', 'accroche', 'format', 'reseau', 'type_contenu', 'visuel', 'pourquoi'],
    properties: { titre: { type: 'string' }, accroche: { type: 'string', description: 'Première ligne de la légende, prête à l’emploi' },
      format: { type: 'string', enum: FORMATS }, reseau: { type: 'string' }, type_contenu: { type: 'string', enum: TYPES_CONTENU },
      visuel: { type: 'string', description: 'Ce que montre le visuel, en une phrase' }, pourquoi: { type: 'string', description: 'Pourquoi ça marcherait pour ce client (historique, saison, tendance)' } } } } },
};
export async function generateIdeas({ brand, profile, insight, learnings, seasons, recent, networks }) {
  if (AI_DEMO) {
    const base = [['Avant / après en 10 secondes', 'reel', 'inspiration'], ['La question de la semaine', 'post', 'engagement'], ['Une journée avec l’équipe', 'reel', 'coulisses'], ['Le chiffre qui surprend', 'carrousel', 'information'],
      ['Avis client en vidéo', 'reel', 'preuve_sociale'], ['Offre de la semaine', 'post', 'promo'], ['3 erreurs à éviter', 'carrousel', 'information'], ['Sondage en story', 'story', 'engagement'], ['Le produit vu de près', 'post', 'inspiration'], ['Les coulisses d’une commande', 'reel', 'coulisses']];
    return base.map(([titre, format, type_contenu], i) => ({ titre, accroche: `${titre} : mode démo, accroche d’exemple.`, format, reseau: networks[i % networks.length] || 'instagram', type_contenu, visuel: 'Visuel lumineux, sujet centré.', pourquoi: 'Mode démo.' }));
  }
  const fiche = ['identite', 'cible', 'ton', 'piliers', 'interdits', 'memoire_client'].map((k) => (profile?.[k] ? `- ${k} : ${profile[k]}` : '')).filter(Boolean).join('\n') || '(fiche vide)';
  const r = await call({
    model: MODEL, max_tokens: 10000,
    system: "Tu es le meilleur community manager de France. Propose 10 idées de posts nouvelles et concrètes pour la semaine à venir pour ce client : variées (formats, types de contenu), adaptées à son secteur, à ce qui a marché dans son historique, aux temps forts proches et aux tendances actuelles des réseaux. Pas de redite des posts récents. Respecte les interdits de la fiche. En français.",
    output_config: { effort: 'low', format: betaJSONSchemaOutputFormat(IDEAS_SCHEMA) },
    messages: [{ role: 'user', content: `CLIENT : ${brand.label}\nRÉSEAUX : ${networks.join(', ') || 'instagram'}\nFICHE :\n${fiche}\n\n`
      + `CE QUI MARCHE (historique) :\n${insight ? JSON.stringify(insight).slice(0, 4000) : '(pas d’analyse)'}\n\nAPPRENTISSAGES :\n${learnings.map((l) => `- ${l.rule || l.text || ''}`).join('\n').slice(0, 2500) || '(aucun)'}\n\n`
      + `TEMPS FORTS PROCHES :\n${seasons.map((s) => `- ${s}`).join('\n') || '(aucun)'}\n\nPOSTS RÉCENTS (ne pas répéter) :\n${recent.map((t) => `- ${String(t).slice(0, 120)}`).join('\n') || '(aucun)'}` }],
  }, true);
  check(r);
  return r.parsed_output.idees.slice(0, 10);
}
