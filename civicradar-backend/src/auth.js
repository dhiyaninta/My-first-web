const jwt = require('jsonwebtoken');
const db = require('./db');
const { HttpError } = require('./utils');

const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 32) {
  console.error('FATAL: JWT_SECRET wajib diisi (minimal 32 karakter). Lihat .env.example');
  process.exit(1);
}

const signToken = (user) =>
  jwt.sign({ sub: user.id }, SECRET, { algorithm: 'HS256', expiresIn: process.env.JWT_EXPIRES_IN || '7d' });

const getUser = db.prepare('SELECT id, name, domicile, email, role FROM users WHERE id = ?');

function loadUser(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return null;
  try {
    const payload = jwt.verify(h.slice(7), SECRET, { algorithms: ['HS256'] });
    // Ambil dari DB: perubahan role / akun terhapus langsung berlaku
    return getUser.get(payload.sub) || null;
  } catch {
    return null;
  }
}

function optionalAuth(req, _res, next) {
  req.user = loadUser(req);
  next();
}

function requireAuth(req, _res, next) {
  req.user = loadUser(req);
  if (!req.user) return next(new HttpError(401, 'Silakan masuk terlebih dahulu'));
  next();
}

const requireRole = (role) => (req, _res, next) =>
  req.user && req.user.role === role ? next() : next(new HttpError(403, 'Akses ditolak'));

module.exports = { signToken, optionalAuth, requireAuth, requireRole };
