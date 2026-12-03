# CivicRadar Backend

Node.js + Express + SQLite (better-sqlite3, WAL).

## Menjalankan
    npm install
    cp .env.example .env        # isi JWT_SECRET (min. 32 karakter) dan CORS_ORIGINS
    npm run create-admin -- petugas@instansi.go.id "KataSandiKuat123" "Nama Petugas"
    npm start

## Endpoint
| Method | Path | Akses | Keterangan |
|---|---|---|---|
| POST | /api/auth/register | publik | Daftar warga (role selalu `warga`) |
| POST | /api/auth/login | publik | Login, kunci 15 mnt setelah 5x gagal |
| GET | /api/auth/me | login | Profil |
| GET | /api/reports | publik | Filter: status, category, lat, lng, radius, sort, page, limit |
| GET | /api/reports/stats | publik | Jumlah per status |
| GET | /api/reports/mine | login | Laporan milik sendiri |
| GET | /api/reports/:id | publik | Detail |
| GET | /api/reports/:id/history | publik | Riwayat status (audit) |
| POST | /api/reports | login | Buat laporan + maks. 3 foto (data URL base64) |
| POST | /api/reports/:id/vote | login | Toggle dukungan |
| PATCH | /api/reports/:id/status | admin | Ubah status + catatan |
| DELETE | /api/reports/:id | pemilik (saat Menunggu) / admin | Hapus |
| GET | /api/health | publik | Health check |
