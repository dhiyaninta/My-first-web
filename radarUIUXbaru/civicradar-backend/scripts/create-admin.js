// Pakai: npm run create-admin -- email@instansi.go.id "KataSandiKuat123" "Nama Petugas"
require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('../src/db');

const [email, password, name = 'Petugas Instansi'] = process.argv.slice(2);
if (!email || !password || password.length < 8) {
  console.error('Pakai: npm run create-admin -- <email> <password min 8 karakter> [nama]');
  process.exit(1);
}
const hash = bcrypt.hashSync(password, 12);
db.prepare(`INSERT INTO users (name, domicile, email, password_hash, role) VALUES (?, 'Instansi', ?, ?, 'admin')
            ON CONFLICT(email) DO UPDATE SET role='admin', password_hash=excluded.password_hash`)
  .run(name, email.toLowerCase(), hash);
console.log(`Admin siap: ${email}`);
