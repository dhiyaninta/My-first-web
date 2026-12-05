const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { HttpError } = require('./utils');

const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads'));
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const MAX_BYTES = 1.5 * 1024 * 1024; // frontend sudah mengecilkan ke ~1000px
const DATA_URL = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

// Cek tipe asli lewat magic bytes, bukan percaya header dari klien
function sniffExt(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'webp';
  return null;
}

function savePhotos(dataUrls) {
  const saved = [];
  try {
    for (const url of dataUrls) {
      const m = DATA_URL.exec(url);
      if (!m) throw new HttpError(400, 'Format foto tidak valid (JPG/PNG/WebP base64)');
      const buf = Buffer.from(m[1], 'base64');
      if (buf.length > MAX_BYTES) throw new HttpError(413, 'Ukuran foto terlalu besar (maks. 1,5 MB setelah kompres)');
      const ext = sniffExt(buf);
      if (!ext) throw new HttpError(400, 'Isi file bukan gambar yang valid');
      const name = `${crypto.randomUUID()}.${ext}`;
      fs.writeFileSync(path.join(UPLOAD_DIR, name), buf, { flag: 'wx' });
      saved.push(name);
    }
    return saved;
  } catch (e) {
    deleteFiles(saved);
    throw e;
  }
}

function deleteFiles(names) {
  for (const n of names) {
    try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(n))); } catch { /* sudah hilang */ }
  }
}

const photoUrl = (name) => `/uploads/${name}`;

module.exports = { UPLOAD_DIR, savePhotos, deleteFiles, photoUrl };
