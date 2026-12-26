// Règles de la synchro Asana : reconnaissance des tâches, avance de programmation et calcul des échéances.
// Aucun accès réseau ni base ici : tout est testable (npm test).

/** Étapes dans l'ordre du travail. `match` porte sur ce qui suit le nom du client dans « 🥂 CLIENT - Étape ». */
export const STAGES = [
  { id: 'pe', label: 'Planning éditorial', match: /^(planning [ée]ditorial|pr[ée]pa(ration)?\b|pe\b)/i, search: 'Planning éditorial', days: 21 },
  { id: 'presentation', label: 'Présentation au client', match: /^pr[ée]sent(ation|er)\b/i, search: 'Présentation', days: 17 },
  { id: 'validation', label: 'Validation client', match: /^valid(ation|er)\b/i, search: 'Validation', days: 14 },
  { id: 'creation', label: 'Création des contenus', match: /^cr[ée]ation (des )?posts?\b/i, search: 'Création posts', days: 10 },
  { id: 'programmation', label: 'Programmation', match: /^programmation (des )?(visuels?|posts?)\b/i, search: 'Programmation visuels', days: 4 },
];
export const DEFAULT_GAP = 10;
export const HORIZON_DAYS = 120;

/** « 🥂 LE BAÏA - Planning éditorial » → { client: 'LE BAÏA', stage: 'pe' } ; null si la tâche n'est pas une étape de production. */
export function parseTask(name) {
  const m = /^(.*\S)\s*[-–—]\s+(\S.*)$/u.exec(String(name || '').trim());
  if (!m) return null;
  const stage = STAGES.find((s) => s.match.test(m[2]));
  const client = m[1].replace(/^[^\p{L}\p{N}]+/u, '').trim();
  return stage && client ? { client, stage: stage.id } : null;
}

const STOP = new Set(['le', 'la', 'les', 'l', 'de', 'du', 'des', 'd', 'et', 'and', 'the']);
const words = (s) => String(s || '').replace(/\([^)]*\)/g, ' ').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w));
/** Clé de comparaison d'un nom de client, sans accents, emojis, articles ni ponctuation. */
export const clientKey = (s) => words(s).join('');

/** Marque Metricool portant exactement le même nom (à la clé près), si elle est unique. */
export function exactBrand(client, brands) {
  const hits = brands.filter((b) => clientKey(b.label) === clientKey(client));
  return hits.length === 1 ? hits[0] : null;
}
/** Marque la plus ressemblante, seulement proposée : c'est à l'équipe de confirmer. */
export function suggestBrand(client, brands) {
  const a = new Set(words(client)); let best = null, score = 0;
  for (const b of brands) {
    const w = words(b.label); const common = w.filter((x) => a.has(x)).length;
    const s = common / Math.max(1, Math.min(a.size, new Set(w).size));
    if (s > score) { score = s; best = b; }
  }
  return score >= 0.5 ? best : null;
}

// ---------- Dates (chaînes AAAA-MM-JJ, calculs en UTC pour ignorer l'heure d'été) ----------
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const diffDays = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
export const parisToday = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${y}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}
export function isWorkday(day) {
  if ([0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay())) return false;
  if (['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25'].includes(day.slice(5))) return false;
  const e = easter(Number(day.slice(0, 4)));
  return ![1, 39, 50].some((n) => addDays(e, n) === day);
}
/** Jour ouvré le plus proche, en arrière (step -1) ou en avant (step 1). */
export function workday(day, step = -1) { let d = day; while (!isWorkday(d)) d = addDays(d, step); return d; }

/**
 * Dernier jour programmé sans trou de plus de `gap` jours à partir d'aujourd'hui.
 * `days` : jours de publication des posts programmés. Un post isolé loin devant (Noël…) ne compte pas.
 */
export function coveredUntil(days, today, gap = DEFAULT_GAP) {
  let last = null, prev = today;
  for (const d of [...new Set(days)].filter((x) => x >= today).sort()) {
    if (diffDays(prev, d) > gap) break;
    last = prev = d;
  }
  return last;
}

/** Échéance d'une étape : `lead` jours avant le premier jour non programmé, ramenée au jour ouvré précédent. */
export const dueFor = (covered, lead) => workday(addDays(covered, 1 - lead), -1);

/**
 * Décision pour une tâche. `memo` = dernière date écrite par l'app et avance de programmation à ce moment-là.
 * status : inconnu | vide | ok | decaler | manuel | retard
 */
export function decide({ due, covered, lead, today, memo = null }) {
  if (covered === undefined) return { status: 'inconnu' };
  if (!covered) return { status: 'vide' };
  let target = dueFor(covered, lead);
  if (target < today) {
    // La date idéale est déjà passée : on ne repousse pas une tâche en retard, on ramène à aujourd'hui une tâche prévue trop tard.
    if (due && due <= today) return { status: 'retard', target };
    target = workday(today, 1);
  }
  if (due === target) return { status: 'ok', target };
  if (memo && memo.covered === covered && memo.due_on !== due) return { status: 'manuel', target };
  return { status: 'decaler', target };
}
