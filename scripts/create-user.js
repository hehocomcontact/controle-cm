// Usage : npm run create-user -- email@agence.fr "Prénom Nom" "motdepasse" [cm|responsable|admin]
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { db } from '../src/db.js';
const [email, name, password, role = 'cm'] = process.argv.slice(2);
if (!email || !name || !password || password.length < 10 || !['cm', 'responsable', 'admin'].includes(role)) {
  console.error('Usage : npm run create-user -- email "Nom" motdepasse(10+ caractères) [cm|responsable|admin]');
  process.exit(1);
}
db.prepare(`INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)
  ON CONFLICT(email) DO UPDATE SET name = excluded.name, password_hash = excluded.password_hash, role = excluded.role`)
  .run(email.toLowerCase().trim(), name, bcrypt.hashSync(password, 12), role);
console.log(`Compte ${email} (${role}) prêt.`);
