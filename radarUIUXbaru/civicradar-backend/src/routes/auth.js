const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const db = require('../db');
const { signToken, requireAuth } = require('../auth');
const { HttpError, asyncHandler, parse } = require('../utils');

const router = express.Router();
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const DUMMY_HASH = bcrypt.hashSync('dummy-password', 12); // anti user-enumeration via timing

const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  domicile: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(120),
  password: z.string().min(8, 'Kata sandi minimal 8 karakter').max(72)
});
const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(72)
});

const publicUser = (u) => ({ id: u.id, name: u.name, domicile: u.domicile, email: u.email, role: u.role });

router.post('/register', asyncHandler(async (req, res) => {
  const d = parse(registerSchema, req.body);
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(d.email)) {
    throw new HttpError(409, 'Email sudah terdaftar. Silakan masuk.');
  }
  const hash = await bcrypt.hash(d.password, 12);
  // Role selalu 'warga'; admin hanya dibuat lewat script server
  const info = db.prepare(
    'INSERT INTO users (name, domicile, email, password_hash) VALUES (?,?,?,?)'
  ).run(d.name, d.domicile, d.email, hash);
  const user = db.prepare('SELECT id,name,domicile,email,role FROM users WHERE id=?').get(info.lastInsertRowid);
  res.status(201).json({ token: signToken(user), user: publicUser(user) });
}));

router.post('/login', asyncHandler(async (req, res) => {
  const d = parse(loginSchema, req.body);
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(d.email);
  const generic = new HttpError(401, 'Email atau kata sandi salah');

  if (user && user.locked_until > Date.now()) {
    const menit = Math.ceil((user.locked_until - Date.now()) / 60000);
    throw new HttpError(429, `Akun dikunci sementara. Coba lagi dalam ${menit} menit.`);
  }

  const ok = await bcrypt.compare(d.password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) {
    if (user) {
      const fails = user.failed_logins + 1;
      db.prepare('UPDATE users SET failed_logins=?, locked_until=? WHERE id=?')
        .run(fails >= MAX_FAILS ? 0 : fails, fails >= MAX_FAILS ? Date.now() + LOCK_MS : 0, user.id);
    }
    throw generic;
  }
  db.prepare('UPDATE users SET failed_logins=0, locked_until=0 WHERE id=?').run(user.id);
  res.json({ token: signToken(user), user: publicUser(user) });
}));

router.get('/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

module.exports = router;
