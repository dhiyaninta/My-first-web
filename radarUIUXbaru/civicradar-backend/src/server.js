require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const rateLimit = require('express-rate-limit');

const db = require('./db');
const { UPLOAD_DIR } = require('./photos');
const { HttpError } = require('./utils');

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);

// Foto harus bisa dimuat dari origin frontend -> izinkan cross-origin resource
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
}));
app.use(compression());
app.use((req, _res, next) => {
  console.log(new Date().toLocaleTimeString(), req.method, req.url, '| origin:', req.headers.origin || '-');
  next();
});

const allowed = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use(cors({
  origin: true,
  methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  maxAge: 600
}));

app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Terlalu banyak permintaan. Coba lagi nanti.' } }));
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Terlalu banyak percobaan. Coba lagi dalam 15 menit.' } });

// Parser global kecil (20 KB). POST /api/reports memakai parser 6 MB sendiri.
app.post('/api/reports', express.json({ limit: '6mb' }));
app.use(express.json({ limit: '20kb' }));

app.use('/uploads', express.static(UPLOAD_DIR, {
  maxAge: '30d', immutable: true, index: false, dotfiles: 'deny',
  setHeaders: (res) => res.set('X-Content-Type-Options', 'nosniff')
}));

app.use(express.static(require('path').join(__dirname, '..', 'public')));
app.get('/api/health', (_req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ status: 'ok', uptime: process.uptime() });
});
app.use('/api/auth', authLimiter, require('./routes/auth'));
app.use('/api/reports', require('./routes/reports'));

app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Endpoint tidak ditemukan')));

// Error handler terpusat: detail internal tidak pernah bocor ke klien
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Data terlalu besar' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON tidak valid' });
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, details: err.details });
  console.error(err);
  res.status(500).json({ error: 'Terjadi kesalahan pada server' });
});

const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, () => console.log(`CivicRadar API berjalan di http://localhost:${port}`));

function shutdown() {
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
