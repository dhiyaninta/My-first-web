const express = require('express');
const { z } = require('zod');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const { optionalAuth, requireAuth, requireRole } = require('../auth');
const { HttpError, asyncHandler, parse } = require('../utils');
const { savePhotos, deleteFiles, photoUrl } = require('../photos');

const router = express.Router();

const CATEGORIES = ['Jalan & Trotoar', 'Penerangan Jalan', 'Drainase & Banjir', 'Fasilitas Difabel', 'Kebersihan & Sampah'];
const STATUSES = ['Menunggu', 'Diproses', 'Selesai'];
const MAX_REPORTS_PER_DAY = 20;

const createSchema = z.object({
  title: z.string().trim().min(5, 'Judul minimal 5 karakter').max(120),
  category: z.enum(CATEGORIES),
  reporterName: z.string().trim().max(60).optional().default(''),
  description: z.string().trim().min(5, 'Deskripsi minimal 5 karakter').max(1000),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  photos: z.array(z.string()).max(3, 'Maksimal 3 foto').default([])
});

const listSchema = z.object({
  status: z.enum(STATUSES).optional(),
  category: z.enum(CATEGORIES).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  radius: z.coerce.number().min(50).max(50000).default(5000), // meter
  sort: z.enum(['newest', 'nearest', 'votes']).default('newest'),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  page: z.coerce.number().int().min(1).default(1)
});

const statusSchema = z.object({
  status: z.enum(STATUSES),
  note: z.string().trim().max(300).optional()
});

const createLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Terlalu banyak laporan dalam 1 jam. Coba lagi nanti.' }
});

// ---------- helper ----------
function hydrate(rows, userId) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const ph = ids.map(() => '?').join(',');

  const photoMap = {};
  db.prepare(`SELECT report_id, filename FROM report_photos WHERE report_id IN (${ph}) ORDER BY position`)
    .all(...ids).forEach((p) => (photoMap[p.report_id] ||= []).push(photoUrl(p.filename)));

  const voted = new Set();
  if (userId) {
    db.prepare(`SELECT report_id FROM report_votes WHERE user_id=? AND report_id IN (${ph})`)
      .all(userId, ...ids).forEach((v) => voted.add(v.report_id));
  }

  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    category: r.category,
    reporter: r.reporter_name,
    desc: r.description,
    status: r.status,
    lat: r.lat,
    lng: r.lng,
    votes: r.vote_count,
    photos: photoMap[r.id] || [],
    time: r.created_at,
    updatedAt: r.updated_at,
    ...(r.distance_m != null && { distanceM: Math.round(r.distance_m) }),
    hasVoted: voted.has(r.id)
  }));
}

const getReportRow = (id) => db.prepare('SELECT * FROM reports WHERE id = ?').get(id);
const parseId = (v) => {
  const id = Number(v);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'ID laporan tidak valid');
  return id;
};

// ---------- GET /api/reports ----------
router.get('/', optionalAuth, (req, res) => {
  const q = parse(listSchema, req.query);
  const where = [], params = [];
  const geo = q.lat != null && q.lng != null;

  if (q.status) { where.push('status = ?'); params.push(q.status); }
  if (q.category) { where.push('category = ?'); params.push(q.category); }

  let select = 'SELECT *';
  if (geo) {
    // bounding box memakai index (lat,lng), lalu haversine untuk jarak presisi
    const dLat = q.radius / 111320;
    const dLng = q.radius / (111320 * Math.max(Math.cos((q.lat * Math.PI) / 180), 0.01));
    where.push('lat BETWEEN ? AND ?', 'lng BETWEEN ? AND ?', 'haversine(?,?,lat,lng) <= ?');
    params.push(q.lat - dLat, q.lat + dLat, q.lng - dLng, q.lng + dLng, q.lat, q.lng, q.radius);
    select = 'SELECT *, haversine(?,?,lat,lng) AS distance_m';
  }
  const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const order = { newest: 'created_at DESC, id DESC', votes: 'vote_count DESC, id DESC',
                  nearest: geo ? 'distance_m ASC' : 'created_at DESC' }[q.sort];

  const total = db.prepare(`SELECT COUNT(*) AS n FROM reports ${W}`).get(...params).n;
  const rows = db.prepare(`${select} FROM reports ${W} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .all(...(geo ? [q.lat, q.lng] : []), ...params, q.limit, (q.page - 1) * q.limit);

  res.set('Cache-Control', 'public, max-age=10');
  res.json({
    data: hydrate(rows, req.user?.id),
    meta: { total, page: q.page, limit: q.limit, pages: Math.ceil(total / q.limit) }
  });
});

// ---------- GET /api/reports/stats ----------
router.get('/stats', (_req, res) => {
  const counts = { Menunggu: 0, Diproses: 0, Selesai: 0 };
  db.prepare('SELECT status, COUNT(*) n FROM reports GROUP BY status').all().forEach((r) => (counts[r.status] = r.n));
  res.set('Cache-Control', 'public, max-age=30');
  res.json({ total: counts.Menunggu + counts.Diproses + counts.Selesai, ...counts });
});

// ---------- GET /api/reports/mine ----------
router.get('/mine', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM reports WHERE user_id=? ORDER BY created_at DESC LIMIT 200').all(req.user.id);
  res.json({ data: hydrate(rows, req.user.id) });
});

// ---------- GET /api/reports/:id ----------
router.get('/:id', optionalAuth, (req, res) => {
  const row = getReportRow(parseId(req.params.id));
  if (!row) throw new HttpError(404, 'Laporan tidak ditemukan');
  res.json({ data: hydrate([row], req.user?.id)[0] });
});

// ---------- GET /api/reports/:id/history ----------
router.get('/:id/history', (req, res) => {
  const id = parseId(req.params.id);
  if (!getReportRow(id)) throw new HttpError(404, 'Laporan tidak ditemukan');
  const rows = db.prepare(`
    SELECT h.old_status AS "from", h.new_status AS "to", h.note, h.created_at AS time, u.name AS changedBy
    FROM status_history h LEFT JOIN users u ON u.id = h.changed_by
    WHERE h.report_id = ? ORDER BY h.id`).all(id);
  res.json({ data: rows });
});

// ---------- POST /api/reports ----------
// Parser khusus 6 MB untuk foto base64 (parser global hanya 20 KB)
router.post('/', express.json({ limit: '6mb' }), requireAuth, createLimiter, asyncHandler(async (req, res) => {
  const d = parse(createSchema, req.body);

  const today = db.prepare(
    "SELECT COUNT(*) n FROM reports WHERE user_id=? AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')"
  ).get(req.user.id).n;
  if (today >= MAX_REPORTS_PER_DAY) throw new HttpError(429, 'Batas laporan harian tercapai');

  const files = savePhotos(d.photos); // validasi + tulis ke disk
  try {
    const id = db.transaction(() => {
      const info = db.prepare(
        `INSERT INTO reports (user_id,title,category,reporter_name,description,lat,lng)
         VALUES (?,?,?,?,?,?,?)`
      ).run(req.user.id, d.title, d.category, d.reporterName || 'Warga Anonim', d.description, d.lat, d.lng);
      const rid = info.lastInsertRowid;
      const ins = db.prepare('INSERT INTO report_photos (report_id,filename,position) VALUES (?,?,?)');
      files.forEach((f, i) => ins.run(rid, f, i));
      db.prepare('INSERT INTO status_history (report_id,old_status,new_status,changed_by,note) VALUES (?,?,?,?,?)')
        .run(rid, null, 'Menunggu', req.user.id, 'Laporan dibuat');
      return rid;
    })();
    res.status(201).json({ data: hydrate([getReportRow(id)], req.user.id)[0] });
  } catch (e) {
    deleteFiles(files); // rollback file bila DB gagal
    throw e;
  }
}));

// ---------- POST /api/reports/:id/vote (toggle dukungan) ----------
const toggleVote = db.transaction((rid, uid) => {
  const del = db.prepare('DELETE FROM report_votes WHERE report_id=? AND user_id=?').run(rid, uid);
  if (del.changes) {
    db.prepare('UPDATE reports SET vote_count = vote_count - 1 WHERE id=?').run(rid);
    return false;
  }
  db.prepare('INSERT INTO report_votes (report_id,user_id) VALUES (?,?)').run(rid, uid);
  db.prepare('UPDATE reports SET vote_count = vote_count + 1 WHERE id=?').run(rid);
  return true;
});

router.post('/:id/vote', requireAuth, (req, res) => {
  const id = parseId(req.params.id);
  if (!getReportRow(id)) throw new HttpError(404, 'Laporan tidak ditemukan');
  const hasVoted = toggleVote(id, req.user.id);
  res.json({ hasVoted, votes: getReportRow(id).vote_count });
});

// ---------- PATCH /api/reports/:id/status (khusus admin/instansi) ----------
const changeStatus = db.transaction((id, status, note, adminId) => {
  const row = getReportRow(id);
  if (!row) throw new HttpError(404, 'Laporan tidak ditemukan');
  if (row.status === status) throw new HttpError(400, `Laporan sudah berstatus ${status}`);
  db.prepare("UPDATE reports SET status=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").run(status, id);
  db.prepare('INSERT INTO status_history (report_id,old_status,new_status,changed_by,note) VALUES (?,?,?,?,?)')
    .run(id, row.status, status, adminId, note || null);
});

router.patch('/:id/status', requireAuth, requireRole('admin'), (req, res) => {
  const id = parseId(req.params.id);
  const d = parse(statusSchema, req.body);
  changeStatus(id, d.status, d.note, req.user.id);
  res.json({ data: hydrate([getReportRow(id)], req.user.id)[0] });
});

// ---------- DELETE /api/reports/:id ----------
router.delete('/:id', requireAuth, (req, res) => {
  const id = parseId(req.params.id);
  const row = getReportRow(id);
  if (!row) throw new HttpError(404, 'Laporan tidak ditemukan');
  const isOwner = row.user_id === req.user.id && row.status === 'Menunggu';
  if (!isOwner && req.user.role !== 'admin') throw new HttpError(403, 'Anda tidak berhak menghapus laporan ini');
  const files = db.prepare('SELECT filename FROM report_photos WHERE report_id=?').all(id).map((p) => p.filename);
  db.prepare('DELETE FROM reports WHERE id=?').run(id); // photos/votes/history ikut terhapus (CASCADE)
  deleteFiles(files);
  res.status(204).end();
});

module.exports = router;
