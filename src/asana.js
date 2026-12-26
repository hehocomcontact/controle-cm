// Client Asana : lecture des tâches de production et modification des échéances.
// Doc : https://developers.asana.com/reference/searchtasksforworkspace (recherche réservée aux espaces payants).
import { DEMO as METRICOOL_DEMO } from './metricool.js';
import { STAGES, parseTask, addDays, parisToday } from './asana-rules.js';

const BASE = 'https://app.asana.com/api/1.0';
const TOKEN = process.env.ASANA_ACCESS_TOKEN;
export const ASANA_READY = Boolean(TOKEN);
/** Tâches fictives, uniquement quand toute l'app est en démo. */
export const ASANA_DEMO = !TOKEN && METRICOOL_DEMO;

const FIELDS = 'name,due_on,completed,created_at,assignee.name,permalink_url';

async function api(pathname, { params = {}, method = 'GET', data } = {}) {
  const url = new URL(BASE + pathname);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { method, signal: AbortSignal.timeout(30e3),
      headers: { authorization: `Bearer ${TOKEN}`, accept: 'application/json', ...(data ? { 'content-type': 'application/json' } : {}) },
      ...(data ? { body: JSON.stringify({ data }) } : {}) });
    if (res.status === 429 && attempt < 4) { await new Promise((r) => setTimeout(r, (Number(res.headers.get('retry-after')) || 10) * 1000)); continue; }
    const body = await res.json().catch(() => ({}));
    if (res.ok) return body.data;
    const why = { 401: 'jeton refusé ou expiré', 402: 'la recherche demande un espace Asana payant', 403: 'accès interdit à cette tâche', 404: 'tâche introuvable ou non partagée avec ce compte' }[res.status];
    throw new Error(`Asana : ${why || body.errors?.[0]?.message || `HTTP ${res.status}`}`.slice(0, 300));
  }
}

const clean = (t) => ({ gid: t.gid, name: t.name, due_on: t.due_on || null, created_at: t.created_at, assignee: t.assignee?.name || null, url: t.permalink_url || null });

/** Compte utilisé et espace de travail. */
export async function asanaAccount() {
  if (ASANA_DEMO) return { name: 'Démo', workspace: 'demo' };
  const me = await api('/users/me', { params: { opt_fields: 'name,workspaces.name' } });
  const wanted = process.env.ASANA_WORKSPACE_GID;
  const ws = wanted ? me.workspaces.find((w) => w.gid === wanted) : me.workspaces[0];
  if (!ws) throw new Error('Asana : espace de travail introuvable pour ce compte');
  return { name: me.name, workspace: ws.gid };
}

/** Toutes les tâches ouvertes « CLIENT - Étape », avec client et étape reconnus. */
export async function fetchStageTasks(workspace) {
  if (ASANA_DEMO) return demoTasks;
  const found = new Map();
  for (const s of STAGES) {
    // La recherche Asana n'a pas de pagination : on remonte le temps par date de création.
    let before = null;
    for (let page = 0; page < 10; page++) {
      const list = await api(`/workspaces/${workspace}/tasks/search`, { params: { text: s.search, completed: 'false', sort_by: 'created_at', sort_ascending: 'false', limit: 100, opt_fields: FIELDS, ...(before ? { 'created_at.before': before } : {}) } });
      for (const t of list) { const p = parseTask(t.name); if (p) found.set(t.gid, { ...clean(t), ...p }); }
      if (list.length < 100) break;
      before = list.at(-1).created_at;
    }
  }
  return [...found.values()];
}

/** Change l'échéance si la tâche est encore ouverte et porte toujours la date `expected`. */
export async function setDue(gid, expected, due) {
  if (ASANA_DEMO) { const t = demoTasks.find((x) => x.gid === gid); if (t) t.due_on = due; return; }
  const t = await api(`/tasks/${gid}`, { params: { opt_fields: 'due_on,completed' } });
  if (t.completed) throw new Error('tâche terminée entre-temps');
  if ((t.due_on || null) !== (expected || null)) throw new Error('date changée dans Asana entre-temps, actualisez');
  await api(`/tasks/${gid}`, { method: 'PUT', data: { due_on: due } });
}

const demo = (gid, name, days, assignee) => ({ gid, name, due_on: addDays(parisToday(), days), created_at: new Date().toISOString(), assignee, url: null, ...parseTask(name) });
const demoTasks = ASANA_DEMO ? [
  demo('d1', '🍽 MAISON LUMIÈRE - Planning éditorial', 20, 'Camille'), demo('d2', '🍽 MAISON LUMIÈRE - Création posts + déclinaison stories', 20, 'Camille'),
  demo('d3', '🍽 MAISON LUMIÈRE - Programmation visuels', 20, 'Camille'), demo('d4', 'QUAIS - Planning éditorial', 9, 'Louis'), demo('d5', 'QUAIS - Programmation visuels', -3, 'Louis'),
] : [];
