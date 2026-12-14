// Lynx : l'assistant IA de Control CM. Il discute avec l'équipe et s'appuie sur des outils
// (liste des posts, contrôle IA, connaissance client, statistiques) pour produire ses réponses.
import { client, MODEL, AI_DEMO } from './analyze.js';

const FALLBACK = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
async function create(params) {
  try { return await client.beta.messages.create({ ...params, ...FALLBACK }); } catch (e) {
    if (e?.status === 400 && /fallback/i.test(e.message || '')) return client.beta.messages.create(params);
    throw e;
  }
}

const period = {
  from: { type: 'string', description: 'Date de début incluse, AAAA-MM-JJ' },
  to: { type: 'string', description: 'Date de fin exclue, AAAA-MM-JJ' },
  client: { type: 'string', description: 'Nom (ou partie du nom) du client. Laisser vide pour tous les clients.' },
};
export const TOOLS = [
  { name: 'list_posts', description: 'Liste les posts planifiés ou publiés dans Metricool sur une période, avec leur dernier score de contrôle IA, leur statut de validation client et le nombre de commentaires. Utilise-le avant tout contrôle pour savoir ce qui existe.',
    input_schema: { type: 'object', properties: { ...period, status: { type: 'string', enum: ['aucun', 'brouillon', 'attente', 'refuse', 'valide', 'publie'], description: 'Filtrer par statut de validation client' },
      only_unchecked: { type: 'boolean', description: 'Seulement les posts jamais contrôlés par l’IA' } }, required: ['from', 'to'] } },
  { name: 'analyze_posts', description: 'Lance le contrôle qualité IA complet (visuel, charte, écosystème client, objectif, texte) sur des posts et renvoie score, verdict et liste des modifications à faire. Prend environ 40 s par post : 25 posts maximum par appel. Sans post_ids, contrôle les posts jamais contrôlés de la période.',
    input_schema: { type: 'object', properties: { post_ids: { type: 'array', items: { type: 'string' } }, ...period, force: { type: 'boolean', description: 'Recontrôler même les posts déjà contrôlés' } } } },
  { name: 'get_post', description: 'Détail d’un post : texte complet, visuels, dernière analyse (20 critères, plan d’action), retours du client.',
    input_schema: { type: 'object', properties: { post_id: { type: 'string' } }, required: ['post_id'] } },
  { name: 'client_knowledge', description: 'Tout ce que l’on sait d’un client : fiche écosystème (charte, ton, cibles…), goûts appris (aime / n’aime pas), journal d’apprentissage, dernière analyse de l’historique.',
    input_schema: { type: 'object', properties: { client: { type: 'string' } }, required: ['client'] } },
  { name: 'client_feedback', description: 'Commentaires, validations et refus des clients sur une période.',
    input_schema: { type: 'object', properties: { ...period }, required: ['from', 'to'] } },
  { name: 'stats', description: 'Volumes par client sur une période : posts prévus, publiés, en attente, refusés, contrôlés, score moyen.',
    input_schema: { type: 'object', properties: { ...period }, required: ['from', 'to'] } },
  { name: 'save_learning', description: 'Ajoute un enseignement au journal d’apprentissage d’un client (il sera utilisé par tous les contrôles suivants). À utiliser quand l’utilisateur t’apprend une préférence du client.',
    input_schema: { type: 'object', properties: { client: { type: 'string' }, kind: { type: 'string', enum: ['aime', 'aime_pas', 'regle', 'info'] }, text: { type: 'string' }, why: { type: 'string' } }, required: ['client', 'kind', 'text'] } },
];

const LABELS = {
  list_posts: (i) => `Lecture des posts${i.client ? ` · ${i.client}` : ''} (${i.from} → ${i.to})`,
  analyze_posts: (i) => `Contrôle IA de ${i.post_ids?.length ? `${i.post_ids.length} post(s)` : 'la période'}`,
  get_post: () => 'Lecture détaillée d’un post',
  client_knowledge: (i) => `Connaissance client · ${i.client}`,
  client_feedback: () => 'Lecture des retours clients',
  stats: () => 'Calcul des statistiques',
  save_learning: (i) => `Nouvel enseignement · ${i.client}`,
};
export const toolLabel = (name, input) => (LABELS[name] ? LABELS[name](input || {}) : name);

function system({ today, userName, clients }) {
  return `Tu es Lynx, l'assistant IA de Control CM, l'outil interne de contrôle qualité des posts réseaux sociaux de l'agence Hehocom.
Tu travailles avec ${userName}, de l'équipe des community managers. Nous sommes le ${today} (fuseau Europe/Paris).
Clients accessibles : ${clients}.

Ton rôle : piloter la qualité. Tu contrôles les posts avant envoi au client (fautes, visuels inadaptés, charte, cohérence avec ce que le client aime), tu repères ce qui doit être revu et tu donnes des recommandations concrètes, fondées sur ce qu'on sait de chaque client.

Méthode :
- Appuie-toi sur les outils plutôt que sur des suppositions. Pour une période (« cette semaine », « ce mois »), calcule les dates toi-même (semaine du lundi au dimanche).
- Pour « analyse / vérifie les posts de … », liste d'abord les posts, puis lance analyze_posts sur ceux qui ne sont pas encore contrôlés (ou tous si on te demande de recontrôler). Par lots de 25 maximum.
- Livrable : commence par la conclusion en une ou deux phrases, puis la liste des posts à revoir, du plus urgent au moins urgent, groupés par client : date, lien markdown [voir le post](/posts/ID), ce qui ne va pas, quoi modifier. Termine par les posts OK en une ligne et, si utile, 2 ou 3 recommandations générales.
- Écris en français, phrases simples, sans jargon. Markdown léger (titres ###, listes, gras). Pas de tableaux larges.
- N'invente jamais un post, un chiffre ou un retour client. Si une information manque, dis-le.
- Tu ne modifies rien dans Metricool : tu signales et recommandes. Les corrections se font depuis la page du post.`;
}

/**
 * Exécute un tour de conversation. `history` est l'historique au format API (contenu des réponses conservé tel quel).
 * `impl` contient les implémentations des outils. Renvoie le nouvel historique et le texte final.
 */
export async function runLynx({ history, impl, onTool, ctx }) {
  if (AI_DEMO) return demoLynx({ history, impl, onTool });
  const messages = [...history];
  for (let turn = 0; turn < 14; turn++) {
    const r = await create({
      model: MODEL, max_tokens: 16000, thinking: { type: 'adaptive' }, output_config: { effort: 'medium' },
      system: system(ctx), tools: TOOLS, messages,
    });
    if (r.stop_reason === 'refusal') throw new Error('Lynx a refusé cette demande.');
    messages.push({ role: 'assistant', content: r.content });
    if (r.stop_reason === 'pause_turn') continue;
    if (r.stop_reason !== 'tool_use') break;
    const results = [];
    for (const b of r.content.filter((x) => x.type === 'tool_use')) {
      const step = onTool?.(b.name, b.input);
      let out, isError = false;
      try { out = await impl[b.name](b.input || {}, step); } catch (e) { out = { erreur: e.message }; isError = true; }
      step?.end?.(isError ? 'erreur' : '');
      results.push({ type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(out).slice(0, 80000), ...(isError ? { is_error: true } : {}) });
    }
    messages.push({ role: 'user', content: results });
  }
  return { messages, text: lastText(messages) };
}

export const lastText = (messages) => {
  const m = [...messages].reverse().find((x) => x.role === 'assistant');
  if (!m) return '';
  return typeof m.content === 'string' ? m.content : m.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n\n');
};

async function demoLynx({ history, impl, onTool }) {
  const today = new Date(); const mon = new Date(today); mon.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const iso = (d) => d.toISOString().slice(0, 10);
  const input = { from: iso(mon), to: iso(new Date(mon.getTime() + 7 * 864e5)) };
  const s = onTool?.('list_posts', input); const posts = await impl.list_posts(input); s?.end?.('');
  await new Promise((r) => setTimeout(r, 1500));
  const bad = posts.posts.filter((p) => p.couleur && p.couleur !== 'vert');
  const text = `**Mode démo** (pas de clé Anthropic) : réponse fictive construite à partir des vrais posts de la base.\n\n### Cette semaine : ${posts.posts.length} post(s), ${bad.length} à revoir\n\n${bad.map((p) => `- **${p.client}** · ${p.date} · score ${p.score}/100 · [voir le post](/posts/${p.id})`).join('\n') || '- Rien à signaler.'}`;
  return { messages: [...history, { role: 'assistant', content: [{ type: 'text', text }] }], text };
}
