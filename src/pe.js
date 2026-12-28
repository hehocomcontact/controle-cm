// Lecture des plannings éditoriaux (PE) tenus dans Google Sheets, rapprochement avec les posts Metricool
// et calcul des modifications à écrire. Aucun accès réseau ici : tout se teste avec des grilles en mémoire.
// Deux formats existent à l'agence :
//  - « liste » : une ligne par post (Date, Jour, Sujet, Message…), souvent découpée en « SEMAINE DU jj/mm/aaaa » ;
//  - « calendrier » : une colonne par jour (LUNDI → DIMANCHE), un bloc par semaine (THÈME, SUJETS, TYPE DE POST…, STATUT).

export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
const DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const MONTHS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const NETWORKS = { facebook: 'facebook', instagram: 'instagram', tiktok: 'tiktok', linkedin: 'linkedin', pinterest: 'pinterest', youtube: 'youtube', threads: 'threads', gmb: 'gmb', 'google my business': 'gmb' };

// ---------- Dates (toujours « aaaa-mm-jj ») ----------
const EPOCH = Date.UTC(1899, 11, 30);
const pad = (n) => String(n).padStart(2, '0');
const ms = (iso) => Date.parse(`${iso}T00:00:00Z`);
export const toSerial = (iso) => Math.round((ms(iso) - EPOCH) / 864e5);
const fromSerial = (n) => new Date(EPOCH + Math.floor(n) * 864e5).toISOString().slice(0, 10);
export const addDays = (iso, n) => new Date(ms(iso) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / 864e5);
const dayIndex = (iso) => (new Date(ms(iso)).getUTCDay() + 6) % 7;
export const dayName = (iso) => { const d = DAYS[dayIndex(iso)]; return d[0].toUpperCase() + d.slice(1); };
export const mondayOf = (iso) => addDays(iso, -dayIndex(iso));
const makeDate = (y, m, d) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};
/** Garde le jour et le mois, choisit l'année la plus proche de la référence (les PE saisis en jj/mm ont souvent la mauvaise année). */
function nearestYear(m, d, ref) {
  const y = Number(ref.slice(0, 4));
  return [y - 1, y, y + 1].map((x) => makeDate(x, m, d)).filter(Boolean)
    .sort((a, b) => Math.abs(daysBetween(ref, a)) - Math.abs(daysBetween(ref, b)))[0] || null;
}
/** Lit une date écrite en texte : 19/04, 19/04/2026, « jeudi 24 décembre ». Renvoie { iso, style } ou null. */
export function parseTextDate(text, ref) {
  const s = norm(text);
  let m = s.match(/^(?:[a-z]+\.? )?(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/);
  if (m) {
    const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : null;
    const iso = y ? makeDate(y, Number(m[2]), Number(m[1])) : nearestYear(Number(m[2]), Number(m[1]), ref);
    return iso && { iso, style: y ? 'dmy' : 'dm' };
  }
  m = s.match(/^(?:(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche) )?(\d{1,2})(?:er)? ([a-z]+)(?: (\d{4}))?$/);
  if (m && MONTHS.includes(m[3])) {
    const mo = MONTHS.indexOf(m[3]) + 1;
    const iso = m[4] ? makeDate(Number(m[4]), mo, Number(m[2])) : nearestYear(mo, Number(m[2]), ref);
    return iso && { iso, style: `long${m[1] ? '-jour' : ''}${m[4] ? '-annee' : ''}` };
  }
  return null;
}
/** Valeur à écrire dans la cellule Date, dans le même style que l'existant. */
function dateValue(iso, style) {
  const [y, m, d] = iso.split('-');
  if (style === 'dm') return { stringValue: `${d}/${m}` };
  if (style === 'dmy') return { stringValue: `${d}/${m}/${y}` };
  if (style?.startsWith('long')) return { stringValue: `${style.includes('jour') ? `${dayName(iso).toLowerCase()} ` : ''}${Number(d)} ${MONTHS_FR[m - 1]}${style.includes('annee') ? ` ${y}` : ''}` };
  return { numberValue: toSerial(iso) };
}

// ---------- Lecture d'un onglet ----------
const val = (cell) => { const v = cell?.effectiveValue ?? cell?.userEnteredValue; return v ? v.stringValue ?? v.numberValue ?? v.boolValue ?? null : null; };
const txt = (cell) => { const v = val(cell); return typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(cell.formattedValue ?? v) : ''; };
const isBlank = (cell) => { const v = val(cell); return v === null || v === false || (typeof v === 'string' && !v.trim()); };
const weekStart = (cells) => {
  for (const c of cells) { const m = norm(txt(c)).match(/^semaine du (\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/); if (m) return makeDate(Number(m[3]), Number(m[2]), Number(m[1])); }
  return null;
};
/** Mois de l'onglet (« DÉCEMBRE 2026 »), pour deviner l'année des dates incomplètes. */
function sheetRef(title, today) {
  const m = norm(title).match(/([a-z]+) (\d{4})/);
  return m && MONTHS.includes(m[1]) ? `${m[2]}-${pad(MONTHS.indexOf(m[1]) + 1)}-15` : today;
}
const IGNORED_TAB = /^(trame|modele|old|archive|copie de trame|idees)/;
const kindOf = (labels) => {
  const l = labels.map(norm);
  const story = l.some((x) => /^stor(y|ie|ies)/.test(x));
  const feed = l.some((x) => /class|static|statiq|carr?ou|video|reel|photo|post/.test(x));
  return story && !feed ? 'story' : feed ? 'feed' : null;
};

function parseList(sheet, today) {
  const rows = sheet.rows; const entries = [], slots = [];
  const ref0 = sheetRef(sheet.title, today);
  let week = null, cols = null, monthRef = null, weekRow = null;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] || [];
    const w = weekStart(row);
    if (w) { week = w; cols = null; weekRow = row; continue; }
    const names = row.map((c) => norm(txt(c)));
    if (names.includes('date') && names.includes('sujet')) {
      const at = (...keys) => { const i = names.findIndex((n) => keys.includes(n)); return i < 0 ? null : i; };
      const type = names.findIndex((n) => /^type( de)? post/.test(n));
      cols = { date: at('date'), day: at('jour'), subject: at('sujet'), message: at('message', 'legende', 'texte'), status: at('statut'), type: type < 0 ? null : type, info: at('infos complementaires', 'infos ?', 'infos', 'commentaires', 'description'), nets: [], types: [] };
      // Dans un des formats, « Statut » est écrit sur la ligne « SEMAINE DU ».
      if (cols.status === null && weekRow) { const i = weekRow.findIndex((c) => norm(txt(c)) === 'statut'); if (i >= 0) cols.status = i; }
      cols.valid = names.includes('plateforme') || cols.status !== null || cols.type !== null;
      const sub = (rows[r + 1] || []).map((c) => norm(txt(c)));
      if (sub.some((n) => NETWORKS[n])) {
        const end = Math.min(...[cols.info, cols.status].filter((x) => x !== null && x > (cols.type ?? 0)), sub.length);
        sub.forEach((n, i) => { if (NETWORKS[n]) cols.nets.push([i, NETWORKS[n]]); else if (n && cols.type !== null && i >= cols.type && i < end) cols.types.push([i, n]); });
        r++;
      }
      cols.last = Math.max(...[cols.date, cols.subject, cols.message, cols.status, cols.type, cols.info, ...cols.nets.map((x) => x[0]), ...cols.types.map((x) => x[0])].filter((x) => x !== null));
      cols.signature = `L|${[cols.date, cols.day, cols.subject, cols.message, cols.status, cols.type, cols.info].join(',')}|${cols.nets.join(';')}|${cols.types.join(';')}`;
      continue;
    }
    if (!cols?.valid) continue;
    const c = (i) => (i === null ? undefined : row[i]);
    const alone = names.filter(Boolean).length === 1 && MONTHS.includes(names.find(Boolean).split(' ')[0]);
    if (alone) {
      const m = MONTHS.indexOf(names.find(Boolean).split(' ')[0]) + 1;
      monthRef = nearestYear(m, 15, monthRef || ref0); week = null; continue;
    }
    const subject = txt(c(cols.subject)), message = txt(c(cols.message));
    const boxes = [...cols.nets, ...cols.types].map(([i]) => i);
    if (!subject && !message) {
      // Ligne vide prête à l'emploi : uniquement si elle porte déjà les cases à cocher du modèle.
      const used = row.slice(cols.date, cols.last + 1).some((x) => !isBlank(x));
      if (week && !used && boxes.length && boxes.every((i) => val(row[i]) === false)) slots.push({ sheetId: sheet.sheetId, row: r, week, signature: cols.signature, cols });
      continue;
    }
    const ref = week ? addDays(week, 3) : monthRef || ref0;
    const raw = val(c(cols.date));
    let date = null, style = null;
    if (typeof raw === 'number') { const iso = fromSerial(raw); date = Math.abs(daysBetween(ref, iso)) > 200 ? nearestYear(Number(iso.slice(5, 7)), Number(iso.slice(8)), ref) : iso; style = 'serial'; }
    else if (typeof raw === 'string' && raw.trim()) { const p = parseTextDate(raw, ref); if (p) { date = p.iso; style = p.style; } else style = 'illisible'; }
    entries.push({
      layout: 'liste', sheetId: sheet.sheetId, sheetTitle: sheet.title, row: r, col: cols.date, date, dateStyle: style, formula: !!c(cols.date)?.userEnteredValue?.formulaValue, dayFormula: !!c(cols.day)?.userEnteredValue?.formulaValue,
      week, subject, message, status: txt(c(cols.status)), cols, signature: cols.signature,
      networks: cols.nets.filter(([i]) => val(row[i]) === true).map(([, n]) => n),
      kind: kindOf(cols.types.length ? cols.types.filter(([i]) => val(row[i]) === true).map(([, n]) => n) : [txt(c(cols.type))]),
    });
  }
  return { entries, slots };
}

function parseCalendar(sheet) {
  const rows = sheet.rows; const entries = [], slots = [];
  let week = null;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] || [];
    const w = weekStart(row); if (w) { week = w; continue; }
    const names = row.map((c) => norm(txt(c)));
    const first = names.indexOf('lundi');
    if (first < 1 || !DAYS.every((d, i) => names[first + i] === d) || !week) continue;
    // Le bloc va jusqu'à la ligne STATUT (ou la dernière ligne libellée avant la semaine suivante).
    const labels = {}; let end = r;
    for (let k = r + 1; k < rows.length && !weekStart(rows[k] || []); k++) {
      const l = norm(txt(rows[k]?.[first - 1])); if (!l) continue;
      if (/^themes?$/.test(l)) labels.theme = k; else if (/^sujets?$/.test(l)) labels.subject = k; else if (/^type/.test(l)) labels.type = k;
      else if (/^(info|description|message|legende)/.test(l)) labels.info ??= k; else if (/^statut/.test(l)) labels.status = k;
      end = k; if (labels.status === k) break;
    }
    if (labels.subject === undefined) continue;
    const height = end - r;
    DAYS.forEach((_, i) => {
      const col = first + i; const at = (k) => (k === undefined ? undefined : rows[k]?.[col]);
      const base = { sheetId: sheet.sheetId, row: r + 1, col, height, week, date: addDays(week, i), signature: `C|${height}|${Object.entries(labels).map(([k, v]) => `${k}${v - r}`).join(',')}` };
      const used = Array.from({ length: height }, (_x, k) => rows[r + 1 + k]?.[col]).some((x) => !isBlank(x));
      if (!used) return slots.push(base);
      const subject = txt(at(labels.subject));
      if (!subject) return;
      entries.push({ ...base, layout: 'calendrier', sheetTitle: sheet.title, dateStyle: 'colonne', subject, message: '', info: txt(at(labels.info)), status: txt(at(labels.status)), networks: [], kind: kindOf([txt(at(labels.type))]) });
    });
    r = end;
  }
  return { entries, slots };
}

/**
 * Lit tout le classeur. Quand deux onglets couvrent la même période (V1, V2, V3…), un seul sert :
 * le numéro de version le plus élevé, sinon l'onglet le plus à gauche.
 */
export function parseWorkbook(sheets, today) {
  const tabs = sheets.filter((s) => !s.hidden && !IGNORED_TAB.test(norm(s.title))).map((s) => {
    const l = parseList(s, today), c = parseCalendar(s);
    const entries = [...l.entries, ...c.entries];
    const dates = entries.map((e) => e.week || e.date).filter(Boolean).sort();
    const v = norm(s.title).match(/\bv ?(\d+)\b/);
    return { title: s.title, index: s.index, month: MONTHS.find((m) => norm(s.title).split(' ')[0] === m) || null, version: v ? Number(v[1]) : 0, entries, slots: [...l.slots, ...c.slots], dates };
  }).filter((t) => t.entries.length || t.slots.length);
  const kept = [], notices = [];
  for (const t of [...tabs].sort((a, b) => b.version - a.version || a.index - b.index)) {
    const over = t.dates.length > 1 && kept.find((k) => k.dates.length > 1 && !(k.month && t.month && k.month !== t.month) && t.dates.filter((d) => d >= k.dates[0] && d <= k.dates.at(-1)).length * 2 > t.dates.length);
    if (over) notices.push(`L’onglet « ${t.title.trim()} » couvre la même période que « ${over.title.trim()} » : il est ignoré.`);
    else kept.push(t);
  }
  kept.sort((a, b) => a.index - b.index);
  return { entries: kept.flatMap((t) => t.entries), slots: kept.flatMap((t) => t.slots), tabs: kept.map((t) => t.title), notices };
}

// ---------- Rapprochement ----------
const STOP = new Set('les des une pour avec dans sur par que qui vos votre nos notre est sont aux son ses the and you post posts story stories reel reels video carrousel carroussel photo visuel vous nous plus tout tous toute'.split(' '));
const tokens = (s) => [...new Set(norm(s).replace(/https?:\S+/g, ' ').split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)))];
const flat = (s) => norm(s).replace(/[^a-z0-9]+/g, ' ').trim();
const share = (a, b) => { if (!a.length) return 0; const set = new Set(b); return a.filter((w) => set.has(w)).length / a.length; };
/** Le texte prévu au PE et celui du post sont-ils le même (à quelques retouches près) ? */
export function sameMessage(a, b) {
  const x = flat(a), y = flat(b);
  if (x.length < 25 || y.length < 25) return false;
  if (x.slice(0, 50) === y.slice(0, 50)) return true;
  const tx = tokens(a), ty = tokens(b);
  return Math.min(tx.length, ty.length) >= 6 && share(tx, ty) >= 0.7 && share(ty, tx) >= 0.5;
}
export const subjectScore = (entry, post) => { const t = tokens(entry.subject); const hit = share(t, tokens(post.text)); return t.length >= 2 ? hit : hit * 0.5; };
const compatible = (e, p) => {
  if ((e.kind === 'story') !== (p.kind === 'story')) return false;
  return !e.networks.length || !p.networks.length || p.networks.some((n) => e.networks.includes(n));
};
export const entryKey = (e) => `${flat(e.subject).slice(0, 80)}|${flat(e.message).slice(0, 80)}`;
export const slotId = (e) => `${e.sheetId}:${e.row}:${e.col}`;

/** Écart en jours ; une ligne sans date compte à partir de sa semaine. */
const gap = (e, p) => (e.date ? Math.abs(daysBetween(e.date, p.date)) : e.week ? Math.abs(daysBetween(e.week, mondayOf(p.date))) + 1 : 999);

/** Retrouve la ligne déjà reliée à un post, même si des lignes ont été ajoutées ou déplacées. */
export function locate(entries, link) {
  const near = (list) => list.sort((a, b) => Math.abs(a.date && link.pe_date ? daysBetween(a.date, link.pe_date) : 999) - Math.abs(b.date && link.pe_date ? daysBetween(b.date, link.pe_date) : 999) || Math.abs(a.row - link.row) - Math.abs(b.row - link.row))[0];
  const same = entries.filter((e) => entryKey(e) === link.entry_key);
  return near(same.filter((e) => e.sheetId === link.sheet_id)) || near(same)
    || entries.find((e) => e.sheetId === link.sheet_id && e.row === link.row && e.col === link.col && e.date === link.pe_date) || null;
}

/**
 * Relie les posts sans ligne. `taken` : ids de lignes déjà reliées → textes des posts reliés.
 * On ne relie que si c'est sûr ; le reste est renvoyé avec des propositions pour un choix à la main.
 */
export function matchPosts(posts, entries, taken = new Map()) {
  const links = [], pending = [];
  const add = (post, entry, how) => { links.push({ post, entry, how }); const id = slotId(entry); taken.set(id, [...(taken.get(id) || []), post]); };
  const joins = (post, entry) => (taken.get(slotId(entry)) || []).every((o) => o.date === post.date && (sameMessage(o.text, post.text) || flat(o.text) === flat(post.text)));
  let rest = [...posts].sort((a, b) => a.date.localeCompare(b.date));
  const pass = (fn) => { rest = rest.filter((p) => { const hit = fn(p); if (hit) add(p, hit.entry, hit.how); return !hit; }); };
  // 1. Même texte : la ligne du jour d'abord, sinon la plus proche encore libre.
  pass((p) => {
    const same = entries.filter((e) => e.date && compatible(e, p) && sameMessage(e.message, p.text) && Math.abs(daysBetween(e.date, p.date)) <= 45);
    const day = same.filter((e) => e.date === p.date && joins(p, e)); if (day.length === 1) return { entry: day[0], how: 'texte' };
    if (day.length > 1) return null;
    // Une autre ligne au même jour prouve que ce texte est déjà prévu ailleurs : on ne relie pas à distance.
    const free = same.filter((e) => !taken.has(slotId(e)) && !posts.some((o) => o !== p && o.date === e.date && sameMessage(e.message, o.text)));
    return free.length === 1 ? { entry: free[0], how: 'texte' } : null;
  });
  // 2. Même jour et sujet reconnaissable dans le texte du post.
  pass((p) => {
    const day = entries.filter((e) => e.date === p.date && compatible(e, p) && joins(p, e)).map((entry) => ({ entry, s: subjectScore(entry, p) })).sort((a, b) => b.s - a.s);
    return day[0]?.s >= 0.5 && (day[1]?.s || 0) < day[0].s ? { entry: day[0].entry, how: 'sujet' } : null;
  });
  // 3. Seul contenu du jour des deux côtés (hors textes manifestement différents).
  const alone = new Map();
  for (const p of rest) {
    const day = entries.filter((e) => e.date === p.date && compatible(e, p));
    const others = posts.filter((o) => o.date === p.date && o.kind === p.kind && !(sameMessage(o.text, p.text) || flat(o.text) === flat(p.text)));
    if (day.length === 1 && !others.length && joins(p, day[0]) && !(day[0].message.length >= 25 && flat(p.text).length >= 25)) alone.set(p, day[0]);
  }
  pass((p) => (alone.has(p) ? { entry: alone.get(p), how: 'date' } : null));
  for (const p of rest) {
    const options = entries.filter((e) => !taken.has(slotId(e)) && compatible(e, p) && gap(e, p) <= 21)
      .map((e) => ({ e, s: subjectScore(e, p) * 2 + (sameMessage(e.message, p.text) ? 2 : 0) - gap(e, p) / 21 })).sort((a, b) => b.s - a.s).slice(0, 12).map((x) => x.e);
    pending.push({ post: p, options });
  }
  return { links, pending };
}

// ---------- Écriture ----------
/** Champs relus et réécrits quand un contenu change de case. */
export const SWAP_FIELDS = 'userEnteredValue,userEnteredFormat,textFormatRuns,note';
/**
 * Décide comment amener `entry` à la date `target`.
 * { type: 'date' } : la date (et le jour) changent sur place ; { type: 'swap', to } : le contenu passe dans une case vide ;
 * { type: 'bloque', reason } : à faire à la main.
 */
export function planMove(entry, target, slots) {
  if (entry.date === target) return { type: 'ok' };
  if (entry.formula) return { type: 'bloque', reason: 'La date est calculée par une formule.' };
  if (entry.layout === 'calendrier') {
    const same = slots.filter((s) => s.date === target && s.height);
    const free = same.find((s) => s.signature === entry.signature && s.sheetId === entry.sheetId) || same.find((s) => s.signature === entry.signature);
    return free ? { type: 'swap', to: free } : { type: 'bloque', reason: same.length ? 'La semaine d’arrivée n’a pas les mêmes lignes.' : 'La case de ce jour est déjà occupée, ou la semaine n’existe pas encore dans le planning.' };
  }
  if (entry.dateStyle === 'illisible') return { type: 'bloque', reason: 'La date actuelle du planning est illisible.' };
  const monday = mondayOf(target);
  if (entry.week && monday !== entry.week) {
    const free = slots.filter((s) => s.cols && s.week === monday && s.signature === entry.signature);
    const to = free.find((s) => s.sheetId === entry.sheetId) || free[0];
    if (to) return { type: 'swap', to };
    return { type: 'date', note: 'Pas de ligne libre dans la semaine d’arrivée : la date est changée, la ligne reste dans son bloc.' };
  }
  return { type: 'date' };
}

/** Cellules de la ligne/colonne à échanger, en repères Sheets (fin exclue). */
export const rangeOf = (e, width) => (e.height
  ? { sheetId: e.sheetId, startRowIndex: e.row, endRowIndex: e.row + e.height, startColumnIndex: e.col, endColumnIndex: e.col + 1 }
  : { sheetId: e.sheetId, startRowIndex: e.row, endRowIndex: e.row + 1, startColumnIndex: 0, endColumnIndex: width });
export const swapWidth = (entry) => (entry.height ? 1 : entry.cols.last + 1);

const cut = (cell, fields) => Object.fromEntries(fields.split(',').filter((f) => cell?.[f] !== undefined).map((f) => [f, cell[f]]));
/** Fusions d'une zone, relatives à son coin : deux zones ne s'échangent que si elles sont fusionnées pareil. */
export function mergesIn(range, merges = []) {
  return merges.filter((m) => m.startRowIndex < range.endRowIndex && m.endRowIndex > range.startRowIndex && m.startColumnIndex < range.endColumnIndex && m.endColumnIndex > range.startColumnIndex)
    .map((m) => [m.startRowIndex - range.startRowIndex, m.endRowIndex - range.startRowIndex, m.startColumnIndex - range.startColumnIndex, m.endColumnIndex - range.startColumnIndex].join(',')).sort().join(';');
}
const cellAt = (sheetId, row, col, value) => ({ updateCells: { range: { sheetId, startRowIndex: row, endRowIndex: row + 1, startColumnIndex: col, endColumnIndex: col + 1 }, rows: [{ values: [{ userEnteredValue: value }] }], fields: 'userEnteredValue' } });
function dateRequests(entry, row, sheetId, target) {
  const out = [cellAt(sheetId, row, entry.cols.date, dateValue(target, entry.dateStyle))];
  if (entry.cols.day !== null && !entry.dayFormula) out.push(cellAt(sheetId, row, entry.cols.day, { stringValue: dayName(target) }));
  return out;
}
/** Requêtes batchUpdate d'un déplacement. `from` et `to` : cellules complètes des deux zones (pour un échange). */
export function moveRequests(entry, target, plan, from, to) {
  if (plan.type === 'date') return dateRequests(entry, entry.row, entry.sheetId, target);
  const w = swapWidth(entry); const a = rangeOf(entry, w), b = rangeOf(plan.to, w);
  const h = a.endRowIndex - a.startRowIndex;
  const grid = (src) => Array.from({ length: h }, (_, r) => ({ values: Array.from({ length: w }, (_x, c) => cut(src[r]?.[c], SWAP_FIELDS)) }));
  const out = [{ updateCells: { range: b, rows: grid(from), fields: SWAP_FIELDS } }, { updateCells: { range: a, rows: grid(to), fields: SWAP_FIELDS } }];
  return entry.height ? out : [...out, ...dateRequests(entry, plan.to.row, plan.to.sheetId, target)];
}
