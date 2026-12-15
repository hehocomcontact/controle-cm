// Référentiel de la checklist (cf. cahier des charges, section « Checklist de contrôle »).
export const CATEGORIES = {
  visuel: { label: 'Qualité visuelle', weight: 0.30 },
  charte: { label: 'Charte graphique', weight: 0.20 },
  ecosysteme: { label: 'Écosystème client', weight: 0.20 },
  objectif: { label: 'Objectif du post', weight: 0.15 },
  texte: { label: 'Texte et technique', weight: 0.15 },
};

export const CRITERIA = [
  { id: 'V1', cat: 'visuel', blocking: true, short: 'Netteté', label: 'Image nette, bien exposée, ni pixelisée ni déformée' },
  { id: 'V2', cat: 'visuel', blocking: true, short: 'Mise en scène', label: 'Mise en scène soignée : rien de désordonné, mal placé, froissé ou taché dans le décor' },
  { id: 'V3', cat: 'visuel', blocking: false, short: 'Cadrage', label: 'Cadrage et horizon droits, sujet lisible au format du réseau' },
  { id: 'V4', cat: 'visuel', blocking: true, short: 'Élément parasite', label: 'Aucun élément parasite (personne reconnaissable non autorisée, marque concurrente, déchet, reflet)' },
  { id: 'V5', cat: 'visuel', blocking: true, short: 'Texte sur le visuel', label: 'Texte incrusté lisible, sans faute, contraste suffisant' },
  { id: 'C1', cat: 'charte', blocking: false, short: 'Couleurs', label: 'Couleurs conformes à la palette du client' },
  { id: 'C2', cat: 'charte', blocking: true, short: 'Police / logo', label: 'Police(s) et logo conformes, logo bien placé et non déformé' },
  { id: 'C3', cat: 'charte', blocking: false, short: 'Style photo', label: 'Style photo cohérent avec les références (lumière, filtre, ambiance)' },
  { id: 'C4', cat: 'charte', blocking: false, short: 'Cohérence du feed', label: "Cohérence avec la grille / l'identité du compte" },
  { id: 'E1', cat: 'ecosysteme', blocking: true, short: 'Ce que vend le client', label: 'Le visuel montre ce que le client vend vraiment (lieu, produit, saison)' },
  { id: 'E2', cat: 'ecosysteme', blocking: false, short: 'Ton', label: 'Le ton du texte respecte la fiche (vouvoiement, registre, emojis)' },
  { id: 'E3', cat: 'ecosysteme', blocking: false, short: 'Cible', label: 'Le post parle à la cible définie' },
  { id: 'E4', cat: 'ecosysteme', blocking: true, short: 'Interdit client', label: 'Aucun interdit du client (sujet, mot, visuel)' },
  { id: 'O1', cat: 'objectif', blocking: false, short: 'Objectif', label: "L'objectif du post est identifiable" },
  { id: 'O2', cat: 'objectif', blocking: true, short: 'Visuel ↔ message', label: 'Le visuel illustre le message du texte' },
  { id: 'O3', cat: 'objectif', blocking: false, short: 'Appel à l’action', label: "Appel à l'action présent et adapté" },
  { id: 'T1', cat: 'texte', blocking: true, short: 'Orthographe', label: 'Orthographe et grammaire sans faute' },
  { id: 'T2', cat: 'texte', blocking: false, short: 'Hashtags', label: 'Hashtags : nombre adapté au réseau, hashtags de marque présents' },
  { id: 'T3', cat: 'texte', blocking: false, short: 'Mentions et liens', label: 'Mentions et liens plausibles et bien formés' },
  { id: 'T4', cat: 'texte', blocking: true, short: 'Mentions légales', label: 'Mentions légales présentes si nécessaires (alcool, jeu concours, partenariat)' },
];

export const STATUS_LABELS = { ok: 'OK', ameliorer: 'À améliorer', pas_bon: 'Pas bon', na: 'Non applicable' };
const POINTS = { ok: 1, ameliorer: 0.5, pas_bon: 0 };

/** Calcule score /100, nombre de bloquants et pastille (vert / orange / rouge). */
export function computeScore(results) {
  const byId = Object.fromEntries(results.map((r) => [r.id, r]));
  let total = 0, weights = 0, blocking = 0;
  for (const [cat, { weight }] of Object.entries(CATEGORIES)) {
    const items = CRITERIA.filter((c) => c.cat === cat)
      .map((c) => ({ c, r: byId[c.id] }))
      .filter(({ r }) => r && r.status !== 'na');
    if (!items.length) continue;
    const avg = items.reduce((s, { r }) => s + (POINTS[r.status] ?? 0), 0) / items.length;
    total += avg * weight;
    weights += weight;
  }
  for (const c of CRITERIA) if (c.blocking && byId[c.id]?.status === 'pas_bon') blocking++;
  const score = weights ? Math.round((total / weights) * 100) : 0;
  let color = 'vert';
  if (score < 60 || blocking >= 2) color = 'rouge';
  else if (score < 80 || blocking === 1) color = 'orange';
  return { score, blocking, color };
}
