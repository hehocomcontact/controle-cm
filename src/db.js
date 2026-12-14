import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const file = process.env.DB_PATH || './data/control.db';
fs.mkdirSync(path.dirname(file), { recursive: true });
export const db = new Database(file);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'cm' -- cm | responsable | admin
);
CREATE TABLE IF NOT EXISTS brands (
  blog_id TEXT PRIMARY KEY, label TEXT NOT NULL, timezone TEXT, networks TEXT, synced_at TEXT
);
CREATE TABLE IF NOT EXISTS user_brands (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blog_id TEXT NOT NULL REFERENCES brands(blog_id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, blog_id)
);
CREATE TABLE IF NOT EXISTS client_profiles (
  blog_id TEXT PRIMARY KEY REFERENCES brands(blog_id) ON DELETE CASCADE,
  data TEXT NOT NULL DEFAULT '{}', updated_at TEXT, updated_by INTEGER
);
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY, blog_id TEXT NOT NULL REFERENCES brands(blog_id) ON DELETE CASCADE,
  publication_date TEXT, networks TEXT, text TEXT, media TEXT, raw TEXT, synced_at TEXT,
  status TEXT NOT NULL DEFAULT 'a_controler' -- a_controler | a_corriger | pret_client | valide
);
CREATE TABLE IF NOT EXISTS analyses (
  id INTEGER PRIMARY KEY, post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL, created_by INTEGER, model TEXT, score INTEGER, color TEXT,
  blocking INTEGER, result TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS contestations (
  id INTEGER PRIMARY KEY, analysis_id INTEGER NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  criterion TEXT NOT NULL, user_id INTEGER, comment TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS invitations (
  id INTEGER PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, -- invite | reset
  email TEXT NOT NULL, name TEXT, role TEXT, brands TEXT, user_id INTEGER,
  created_by INTEGER, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT
);
CREATE TABLE IF NOT EXISTS status_log (
  id INTEGER PRIMARY KEY, post_id TEXT NOT NULL, user_id INTEGER, status TEXT NOT NULL,
  comment TEXT, created_at TEXT NOT NULL
);
`);

db.exec(`
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY, ext_id TEXT UNIQUE, blog_id TEXT NOT NULL, post_id TEXT,
  source TEXT NOT NULL,            -- metricool_note | metricool_review | cm
  is_client INTEGER NOT NULL DEFAULT 1,
  verdict TEXT,                    -- refuse | valide | commentaire | modifs
  author TEXT, comment TEXT, post_text TEXT, post_media TEXT,
  created_at TEXT NOT NULL, learned INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS feedback_blog ON feedback(blog_id, created_at);
CREATE TABLE IF NOT EXISTS learnings (
  id INTEGER PRIMARY KEY, blog_id TEXT NOT NULL, kind TEXT NOT NULL, -- aime | aime_pas | regle | info
  text TEXT NOT NULL, why TEXT, source TEXT, feedback_ids TEXT, post_id TEXT,
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, created_by INTEGER
);
CREATE INDEX IF NOT EXISTS learnings_blog ON learnings(blog_id, active);
CREATE TABLE IF NOT EXISTS insights (
  id INTEGER PRIMARY KEY, blog_id TEXT NOT NULL, months INTEGER NOT NULL, data TEXT NOT NULL,
  stats TEXT, created_at TEXT NOT NULL, created_by INTEGER
);
`);
const addCol = (table, col, def) => {
  if (!db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`).get(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
};
addCol('posts', 'client_status', "TEXT NOT NULL DEFAULT 'aucun'"); // aucun | brouillon | attente | refuse | valide | publie
addCol('posts', 'post_type', 'TEXT');
addCol('posts', 'notes_count', 'INTEGER NOT NULL DEFAULT 0');
addCol('posts', 'unread_notes', 'INTEGER NOT NULL DEFAULT 0');
addCol('posts', 'public_url', 'TEXT');
addCol('posts', 'author', 'TEXT');
addCol('posts', 'changed_at', 'TEXT');
addCol('users', 'slack_webhook', 'TEXT');
db.exec(`CREATE TABLE IF NOT EXISTS morning_sent (user_id INTEGER NOT NULL, day TEXT NOT NULL, PRIMARY KEY (user_id, day));`);
db.exec(`CREATE TABLE IF NOT EXISTS idea_banks (id INTEGER PRIMARY KEY, blog_id TEXT NOT NULL, week TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL, created_by INTEGER);
CREATE INDEX IF NOT EXISTS idea_banks_blog ON idea_banks (blog_id, week);`);
db.exec(`CREATE TABLE IF NOT EXISTS control_marks (
  id INTEGER PRIMARY KEY, post_id TEXT NOT NULL, item_key TEXT NOT NULL, action TEXT NOT NULL, -- corrige | ignore
  user_id INTEGER, created_at TEXT NOT NULL, UNIQUE(post_id, item_key));`);

// Migration : comptes désactivables.
if (!db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'active'").get()) {
  db.exec('ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
}

export const now = () => new Date().toISOString();
