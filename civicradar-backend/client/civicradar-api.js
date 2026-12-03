// Letakkan di folder frontend, muat sebelum <script> utama:  <script src="./civicradar-api.js"></script>
const API_BASE = 'http://localhost:3000'; // ganti saat deploy
const TOKEN_KEY = 'civicRadarToken';

async function api(path, { method = 'GET', body } = {}) {
  const token = localStorage.getItem(TOKEN_KEY);
  const res = await fetch(API_BASE + '/api' + path, {
    method,
    headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: 'Bearer ' + token }) },
    body: body ? JSON.stringify(body) : undefined
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Permintaan gagal'), { status: res.status, details: data.details });
  return data;
}

const CivicAPI = {
  async register(p) { const d = await api('/auth/register', { method: 'POST', body: p }); localStorage.setItem(TOKEN_KEY, d.token); return d.user; },
  async login(email, password) { const d = await api('/auth/login', { method: 'POST', body: { email, password } }); localStorage.setItem(TOKEN_KEY, d.token); return d.user; },
  logout() { localStorage.removeItem(TOKEN_KEY); },
  me: () => api('/auth/me').then((d) => d.user),
  list: (params = {}) => api('/reports?' + new URLSearchParams(params)),
  create: (r) => api('/reports', { method: 'POST', body: r }).then((d) => d.data),
  vote: (id) => api(`/reports/${id}/vote`, { method: 'POST' }),
  setStatus: (id, status, note) => api(`/reports/${id}/status`, { method: 'PATCH', body: { status, note } }).then((d) => d.data),
  remove: (id) => api(`/reports/${id}`, { method: 'DELETE' }),
  stats: () => api('/reports/stats')
};
// Foto: kirim pendingPhotos (data URL dari resizeImage) apa adanya di field "photos".
// Foto dari server berupa path "/uploads/xxx.jpg" -> awali dengan API_BASE saat dipakai di <img>.
