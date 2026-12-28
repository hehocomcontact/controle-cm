// Tâches de fond avec étapes et progression, pour suivre les actions longues (analyses IA, synchro…).
import { db, now } from './db.js';

db.exec(`CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, label TEXT NOT NULL, blog_id TEXT, post_id TEXT, user_id INTEGER,
  status TEXT NOT NULL DEFAULT 'running', steps TEXT NOT NULL DEFAULT '[]', units INTEGER NOT NULL DEFAULT 1,
  result TEXT, error TEXT, redirect TEXT, created_at TEXT NOT NULL, finished_at TEXT
)`);
// Une tâche en cours au moment d'un redémarrage ne reprendra pas.
db.prepare("UPDATE jobs SET status = 'error', error = 'Interrompue par un redémarrage du serveur, relancez-la.', finished_at = ? WHERE status = 'running'").run(now());

/** Durée par défaut (secondes, par unité) tant qu'on n'a pas d'historique. */
const DEFAULT_SECONDS = { analyze: 50, analyze_batch: 50, sync: 8, research: 150, history: 120, lynx: 90, retouch: 90, history_all: 200, pe: 6, editorial: 240, deja: 180, deja_captures: 40 };

/** Durée moyenne observée par unité pour ce type de tâche (10 dernières réussies). */
function secondsPerUnit(kind) {
  const rows = db.prepare(`SELECT (julianday(finished_at) - julianday(created_at)) * 86400.0 / MAX(units, 1) AS s
    FROM jobs WHERE kind = ? AND status = 'done' ORDER BY id DESC LIMIT 10`).all(kind);
  if (!rows.length) return DEFAULT_SECONDS[kind] || 30;
  return rows.reduce((a, r) => a + r.s, 0) / rows.length;
}

const save = db.prepare('UPDATE jobs SET steps = ? WHERE id = ?');

class Job {
  constructor(id, steps) { this.id = id; this.steps = steps.map((label) => ({ label, state: 'todo', detail: '' })); this.flush(); }
  flush() { save.run(JSON.stringify(this.steps), this.id); }
  add(label) { this.steps.push({ label, state: 'todo', detail: '' }); this.flush(); return this.steps.length - 1; }
  set(i, state, detail) { const s = this.steps[i]; if (!s) return; s.state = state; if (detail !== undefined) s.detail = detail; if (state === 'doing') s.at = now(); this.flush(); }
  start(i, detail) { this.set(i, 'doing', detail); }
  done(i, detail) { this.set(i, 'done', detail); }
  fail(i, detail) { this.set(i, 'error', detail); }
  skip(i, detail) { this.set(i, 'skip', detail); }
  setUnits(n) { db.prepare('UPDATE jobs SET units = ? WHERE id = ?').run(Math.max(1, n), this.id); }
}

/**
 * Lance `fn(job)` en arrière-plan et renvoie l'id de la tâche.
 * `fn` peut renvoyer { result, redirect, message }.
 */
export function startJob({ kind, label, blogId = null, postId = null, userId = null, steps = [], units = 1 }, fn) {
  const id = db.prepare(`INSERT INTO jobs (kind, label, blog_id, post_id, user_id, units, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(kind, label, blogId, postId, userId, units, now()).lastInsertRowid;
  const job = new Job(id, steps);
  setImmediate(async () => {
    try {
      const out = (await fn(job)) || {};
      db.prepare(`UPDATE jobs SET status = 'done', result = ?, redirect = ?, finished_at = ? WHERE id = ?`)
        .run(JSON.stringify(out.result ?? out.message ?? null), out.redirect || null, now(), id);
    } catch (e) {
      for (const s of job.steps) if (s.state === 'doing') s.state = 'error';
      job.flush();
      console.error(`tâche ${kind} #${id}`, e);
      db.prepare(`UPDATE jobs SET status = 'error', error = ?, finished_at = ? WHERE id = ?`).run(String(e.message || e).slice(0, 500), now(), id);
    }
  });
  return Number(id);
}

/** État d'une tâche pour l'affichage : étapes, progression (%), temps écoulé et estimé. */
export function jobView(row) {
  if (!row) return null;
  const steps = JSON.parse(row.steps || '[]');
  const elapsed = ((row.finished_at ? new Date(row.finished_at) : new Date()) - new Date(row.created_at)) / 1000;
  const estimate = secondsPerUnit(row.kind) * (row.units || 1);
  const total = steps.length || 1;
  const finished = steps.filter((s) => ['done', 'skip', 'error'].includes(s.state)).length;
  let progress;
  if (row.status !== 'running') progress = 100;
  else {
    // Les étapes terminées donnent un plancher ; le temps écoulé fait avancer la barre dans l'étape en cours.
    const byTime = Math.min(elapsed / estimate, 0.97);
    progress = Math.round(100 * Math.min(Math.max(finished / total, byTime), (finished + 0.95) / total));
  }
  const remaining = row.status === 'running' ? Math.max(5, Math.round(estimate - elapsed)) : 0;
  return {
    id: row.id, kind: row.kind, label: row.label, status: row.status, steps, progress,
    elapsed: Math.round(elapsed), remaining, error: row.error, redirect: row.redirect,
    result: row.result ? JSON.parse(row.result) : null, blog_id: row.blog_id, post_id: row.post_id, user_id: row.user_id,
  };
}

export const getJob = (id) => db.prepare('SELECT * FROM jobs WHERE id = ?').get(id);

/** Tâches en cours ou finies il y a moins de 2 minutes, pour un client ou un post. */
export function recentJobs({ blogIds = null, postId = null, kinds = null } = {}) {
  const since = new Date(Date.now() - 120e3).toISOString();
  let rows = db.prepare(`SELECT * FROM jobs WHERE (status = 'running' OR finished_at > ?) ORDER BY id DESC LIMIT 30`).all(since);
  if (postId) rows = rows.filter((r) => r.post_id === postId);
  if (blogIds) rows = rows.filter((r) => !r.blog_id || blogIds.includes(r.blog_id));
  if (kinds) rows = rows.filter((r) => kinds.includes(r.kind));
  return rows.map(jobView);
}

export const runningJob = (kind, key) => db.prepare(`SELECT id FROM jobs WHERE status = 'running' AND kind = ? AND (blog_id = ? OR post_id = ?)`).get(kind, key, key);
