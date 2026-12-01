// CampusTrace — HTTP server and REST API
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const QRCode = require('qrcode');

const { all, get, run, tx } = require('./lib/db');
const auth = require('./lib/auth');
const { matchLost, matchFound, rematchLost, rematchFound } = require('./lib/matching');
const { assessClaim, RULES } = require('./lib/fraud');
const { notify, notifyStaff } = require('./lib/notify');

const app = express();
const PORT = process.env.PORT || 3000;
const UPLOADS = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });

app.use(express.json({ limit: '30mb' }));
app.use(auth.attachUser);
app.use(express.static(path.join(__dirname, 'public')));
// photos are only served to signed-in users; claim proof photos only to desk staff
app.use('/uploads/proof', (req, res, next) => (req.user && ['staff', 'admin'].includes(req.user.role) ? next() : res.status(403).end()));
app.use('/uploads', (req, res, next) => (req.user ? next() : res.status(401).end()), express.static(UPLOADS, { maxAge: '1d' }));
app.use('/fonts', express.static(path.join(__dirname, 'node_modules', '@fontsource')));
app.use('/vendor/leaflet', express.static(path.join(__dirname, 'node_modules', 'leaflet', 'dist')));
app.get('/icons.svg', (_q, r) => r.sendFile(path.join(__dirname, 'node_modules', 'lucide-static', 'sprite.svg')));

// ---------- helpers ----------
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };
const wrap = fn => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined && !res.headersSent) res.json(out);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    if (e.code === 'ERR_SQLITE_ERROR') return res.status(400).json({ error: friendlySqlError(e.message) });
    console.error(e);
    res.status(500).json({ error: 'Something went wrong' });
  }
};
function friendlySqlError(msg) {
  if (/UNIQUE constraint failed: Users.email/.test(msg)) return 'An account with this email already exists';
  if (/UNIQUE constraint failed: Users.roll_no/.test(msg)) return 'This roll number is already registered';
  if (/UNIQUE constraint failed: Claims.found_id/.test(msg)) return 'You have already claimed this item';
  if (/UNIQUE constraint failed/.test(msg)) return 'That entry already exists';
  if (/CHECK constraint failed/.test(msg)) return 'Some fields have invalid values';
  if (/FOREIGN KEY constraint failed/.test(msg)) return 'This record is referenced elsewhere';
  return msg;
}
const isStaff = u => u && (u.role === 'staff' || u.role === 'admin');
const str = (v, max = 2000) => (v == null ? '' : String(v).trim().slice(0, max));
const num = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const required = (obj, fields) => { for (const f of fields) if (!str(obj[f])) fail(400, `${f.replace(/_id$/, '').replace(/_/g, ' ')} is required`); };
const todayStr = () => new Date().toISOString().slice(0, 10);

function saveImage(dataUrl, folder = '') {
  const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(dataUrl || '');
  if (!m) fail(400, 'Photos must be PNG, JPG or WEBP');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 5 * 1024 * 1024) fail(400, 'Each photo must be smaller than 5 MB');
  const name = `${crypto.randomUUID()}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  const dir = path.join(UPLOADS, folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), buf);
  return `/uploads/${folder ? folder + '/' : ''}${name}`;
}

// simple brute-force protection: 5 failed logins per email+IP in 15 minutes
const failedLogins = new Map();
const loginKey = req => `${str(req.body?.email).toLowerCase()}|${req.ip}`;
function loginBlocked(req) {
  const e = failedLogins.get(loginKey(req));
  return e && e.count >= 5 && Date.now() - e.first < 15 * 60 * 1000;
}
function noteFailedLogin(req) {
  const k = loginKey(req), e = failedLogins.get(k);
  if (!e || Date.now() - e.first > 15 * 60 * 1000) failedLogins.set(k, { count: 1, first: Date.now() });
  else e.count++;
}
function addImages(kind, id, images, userId) {
  const list = (Array.isArray(images) ? images : []).filter(Boolean);
  const have = get(`SELECT COUNT(*) AS n FROM Item_Images WHERE ${kind}_id = ?`, id).n;
  if (have + list.length > 6) fail(400, `A report can have at most 6 photos (${have} already added)`);
  const start = get(`SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM Item_Images WHERE ${kind}_id = ?`, id).n;
  list.forEach((img, i) => run(`INSERT INTO Item_Images (${kind}_id, file_path, uploaded_by, sort_order) VALUES (?, ?, ?, ?)`, id, saveImage(img), userId, start + i));
  return list.length;
}
function removeFile(p) { try { if (p && p.startsWith('/uploads/')) fs.unlinkSync(path.join(UPLOADS, path.basename(p))); } catch { /* already gone */ } }

const history = (type, id) => all('SELECT old_status, new_status, changed_at FROM Status_History WHERE entity_type = ? AND entity_id = ? ORDER BY history_id', type, id);
const images = (kind, id) => all(`SELECT image_id, file_path, uploaded_by FROM Item_Images WHERE ${kind}_id = ? ORDER BY sort_order, image_id`, id);
const comments = (kind, id) => all(`SELECT c.comment_id, c.body, c.is_sighting, c.created_at, c.user_id, u.full_name, u.role FROM Item_Comments c JOIN Users u ON u.user_id = c.user_id WHERE c.${kind}_id = ? ORDER BY c.comment_id`, id);
const settings = () => Object.fromEntries(all('SELECT setting_key, setting_value FROM App_Settings').map(r => [r.setting_key, r.setting_value]));

function listFilters(q, dateCol) {
  const where = [], params = [];
  // free-text search is not done with LIKE: rows are ranked by lib/search.js (typo-tolerant relevance)
  if (q.category) { where.push('category_id = ?'); params.push(Number(q.category)); }
  if (q.location) { where.push('location_id = ?'); params.push(Number(q.location)); }
  if (q.zone) { where.push('zone = ?'); params.push(q.zone); }
  if (q.status) { where.push('status = ?'); params.push(q.status); }
  else if (!q.mine && !q.all) { where.push(dateCol === 'lost_date' ? "status IN ('open','matched')" : "status IN ('available','claim_pending')"); }
  if (q.from) { where.push(`${dateCol} >= ?`); params.push(q.from); }
  if (q.to) { where.push(`${dateCol} <= ?`); params.push(q.to); }
  if (q.photos) where.push('image_count > 0');
  return { where, params };
}
const SORTS = { newest: d => `${d} DESC, created_at DESC`, oldest: d => `${d} ASC`, title: () => 'title COLLATE NOCASE', viewed: () => 'view_count DESC' };

// ---------- auth ----------
app.post('/api/auth/register', wrap((req, res) => {
  const b = req.body || {};
  required(b, ['full_name', 'email', 'roll_no', 'password']);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email)) fail(400, 'Enter a valid email address');
  if (String(b.password).length < 6) fail(400, 'Password must be at least 6 characters');
  const r = run('INSERT INTO Users (full_name, email, roll_no, phone, department, hostel, password_hash, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?, datetime(\'now\'))',
    str(b.full_name, 80), str(b.email, 120).toLowerCase(), str(b.roll_no, 20) || null, str(b.phone, 13) || null,
    str(b.department, 60) || null, str(b.hostel, 60) || null, auth.hashPassword(String(b.password)));
  const id = Number(r.lastInsertRowid);
  notify(id, 'system', 'Welcome to CampusTrace', 'Report a lost item, hand in something you found, or browse the campus map.', '#/home');
  auth.setSession(res, id);
  return { user: auth.publicUser(get('SELECT * FROM Users WHERE user_id = ?', id)) };
}));

app.post('/api/auth/login', wrap((req, res) => {
  const { email, password } = req.body || {};
  if (loginBlocked(req)) fail(429, 'Too many failed attempts. Try again in 15 minutes.');
  const u = get('SELECT * FROM Users WHERE email = ?', str(email).toLowerCase());
  if (!u || !auth.verifyPassword(String(password || ''), u.password_hash)) { noteFailedLogin(req); fail(401, 'Email or password is incorrect'); }
  failedLogins.delete(loginKey(req));
  run("UPDATE Users SET last_login_at = datetime('now') WHERE user_id = ?", u.user_id);
  auth.setSession(res, u.user_id);
  return { user: auth.publicUser(u) };
}));

app.post('/api/auth/logout', wrap((_req, res) => { auth.clearSession(res); return { ok: true }; }));
app.get('/api/auth/me', wrap(req => ({ user: req.user })));
app.get('/api/public/stats', wrap(() => ({
  ...get(`SELECT
    (SELECT COUNT(*) FROM Claims WHERE status = 'returned') AS returned,
    (SELECT COUNT(*) FROM Found_Items WHERE status IN ('available','claim_pending')) AS in_custody,
    (SELECT COUNT(*) FROM Match_Records) AS matches`),
  campus_name: settings().campus_name || '',
  campus_address: settings().campus_address || '',
})));

app.use('/api', (req, res, next) => (req.path.startsWith('/auth') || req.path.startsWith('/public') ? next() : auth.requireAuth(req, res, next)));

// ---------- meta ----------
app.get('/api/meta', wrap(() => ({
  categories: all('SELECT * FROM Categories ORDER BY name'),
  locations: all('SELECT * FROM Locations ORDER BY zone, building, name'),
  storagePoints: all('SELECT * FROM v_desk_load ORDER BY name'),
  zones: ['Academic', 'Residential', 'Recreation', 'Administrative', 'Medical', 'Transit'],
  settings: settings(),
})));

// ---------- smart search, autocomplete, nearest desk, duplicate check (lib/search.js) ----------
const SEARCH = require('./lib/search');
let searchVersion = 0;                       // bumped whenever reports change, so the trie is rebuilt
let trieCache = { version: -1, at: 0, trie: null };
const touchSearch = () => { searchVersion++; };
function vocabularyTrie() {
  if (trieCache.version !== searchVersion || Date.now() - trieCache.at > 60000) {
    const rows = [...all("SELECT title, description, brand, color, category, location FROM v_found_public WHERE status IN ('available','claim_pending')"),
      ...all("SELECT title, description, brand, color, category, location FROM v_lost_public WHERE status IN ('open','matched')")];
    trieCache = { version: searchVersion, at: Date.now(), trie: SEARCH.buildTrie(rows) };
  }
  return trieCache.trie;
}

// autocomplete for the last word typed + "did you mean" for the whole query
app.get('/api/search/suggest', wrap(req => {
  const q = str(req.query.q, 80).toLowerCase();
  const trie = vocabularyTrie();
  const parts = q.split(/\s+/);
  const last = parts.pop() || '';
  const head = parts.join(' ');
  const suggestions = last.length >= 2 ? trie.suggest(last, 6).filter(w => w !== last).map(w => (head ? `${head} ${w}` : w)) : [];
  return { suggestions, didYouMean: q.length >= 4 ? SEARCH.didYouMean(q, trie) : null };
}));

// the 3 nearest hand-in desks to a GPS point
app.get('/api/desks/nearest', wrap(req => {
  const lat = num(req.query.lat), lng = num(req.query.lng);
  if (lat == null || lng == null) fail(400, 'lat and lng are required');
  return SEARCH.nearest(lat, lng, all('SELECT point_id, name, open_hours, location, latitude, longitude FROM v_desk_load'), 3);
}));

// before saving a report: is it probably a duplicate?
//   lost  → compare with the same student's open lost reports
//   found → compare with open found items in the same category listed within ±3 days (anyone could have listed it)
app.post('/api/reports/similar', wrap(req => {
  const b = req.body || {};
  const draft = { title: str(b.title, 100), description: str(b.description), color: str(b.color, 40), brand: str(b.brand, 40) };
  if (!draft.title) return [];
  let pool;
  if (b.kind === 'lost') {
    pool = all("SELECT lost_id AS id, 'lost' AS kind, ref_code, title, description, color, brand, lost_date AS item_date, location FROM v_lost_public WHERE user_id = ? AND status IN ('open','matched')", req.user.user_id);
  } else {
    const d = str(b.date, 10) || new Date().toISOString().slice(0, 10);
    pool = all(`SELECT found_id AS id, 'found' AS kind, ref_code, title, description, color, brand, found_date AS item_date, location, latitude, longitude
                FROM v_found_public WHERE status IN ('available','claim_pending') AND category_id = ? AND ABS(julianday(found_date) - julianday(?)) <= 3`, num(b.category_id), d);
    if (num(b.latitude) != null) pool = SEARCH.sortByDistance(num(b.latitude), num(b.longitude), pool).filter(p => p.distance_m == null || p.distance_m <= 400);
  }
  return SEARCH.similarReports(draft, pool, 0.45, 3);
}));

// ---------- QR code (SVG) ----------
app.get('/api/qr', wrap(async (req, res) => {
  const svg = await QRCode.toString(str(req.query.text, 500) || 'CampusTrace', { type: 'svg', margin: 1, color: { dark: '#14241e', light: '#ffffff' } });
  res.type('image/svg+xml').send(svg);
}));

// ---------- home / dashboard ----------
app.get('/api/dashboard', wrap(req => {
  const uid = req.user.user_id;
  return {
    totals: get(`SELECT
        (SELECT COUNT(*) FROM Lost_Items WHERE status IN ('open','matched')) AS open_lost,
        (SELECT COUNT(*) FROM Found_Items WHERE status IN ('available','claim_pending')) AS in_custody,
        (SELECT COUNT(*) FROM Claims WHERE status = 'returned') AS returned,
        (SELECT COUNT(*) FROM Claims WHERE status = 'pending') AS pending_claims,
        (SELECT ROUND(100.0 * SUM(status = 'recovered') / MAX(COUNT(*), 1)) FROM Lost_Items) AS recovery_rate`),
    mine: get(`SELECT
        (SELECT COUNT(*) FROM Lost_Items WHERE user_id = ?1) AS lost,
        (SELECT COUNT(*) FROM Found_Items WHERE user_id = ?1) AS found,
        (SELECT COUNT(*) FROM Claims WHERE claimant_id = ?1 AND status = 'returned') AS recovered,
        (SELECT COUNT(*) FROM Found_Items WHERE user_id = ?1 AND custody_state = 'with_finder' AND status <> 'returned') AS holding`, uid),
    myLost: all("SELECT * FROM v_lost_public WHERE user_id = ? ORDER BY created_at DESC LIMIT 8", uid),
    myFound: all("SELECT * FROM v_found_public WHERE user_id = ? ORDER BY created_at DESC LIMIT 8", uid),
    matches: all("SELECT * FROM v_match_details WHERE owner_id = ? AND match_status = 'suggested' AND lost_status IN ('open','matched') ORDER BY score DESC LIMIT 5", uid),
    myClaims: all("SELECT * FROM v_claim_queue WHERE claimant_id = ? ORDER BY created_at DESC LIMIT 5", uid),
    recentFound: all("SELECT * FROM v_found_public WHERE status IN ('available','claim_pending') ORDER BY found_date DESC, found_id DESC LIMIT 8"),
    recentLost: all("SELECT * FROM v_lost_public WHERE status IN ('open','matched') ORDER BY lost_date DESC, lost_id DESC LIMIT 4"),
    pins: all('SELECT * FROM v_map_pins'),
  };
}));

// ---------- map ----------
app.get('/api/map', wrap(() => {
  const pins = all('SELECT * FROM v_map_pins');
  // hotspots use every report ever made (not only open ones) — where things get lost most often
  const history = all(`SELECT 'lost' AS kind, category, latitude, longitude FROM v_lost_public UNION ALL SELECT 'found', category, latitude, longitude FROM v_found_public`);
  return { pins, desks: all('SELECT * FROM v_desk_load WHERE latitude IS NOT NULL'), hotspots: SEARCH.hotspots(history, 120, 3), settings: settings() };
}));

// ---------- generic list / detail for both kinds ----------
for (const kind of ['lost', 'found']) {
  const view = kind === 'lost' ? 'v_lost_public' : 'v_found_public';
  const table = kind === 'lost' ? 'Lost_Items' : 'Found_Items';
  const idCol = `${kind}_id`;
  const dateCol = `${kind}_date`;

  app.get(`/api/${kind}`, wrap(req => {
    const q = req.query;
    const f = listFilters(q, dateCol);
    if (q.mine) { f.where.push('user_id = ?'); f.params.push(req.user.user_id); }
    const ranked = q.q || q.sort === 'near';
    const sql = `SELECT * FROM ${view} ${f.where.length ? 'WHERE ' + f.where.join(' AND ') : ''} ORDER BY ${(SORTS[q.sort] || SORTS.newest)(dateCol)} LIMIT ${ranked ? 2000 : 300}`;
    let rows = all(sql, ...f.params);
    if (q.q) rows = SEARCH.rankSearch(q.q, rows);                                     // typo-tolerant relevance order
    if (q.sort === 'near' && num(q.lat) != null) rows = SEARCH.sortByDistance(num(q.lat), num(q.lng), rows);   // nearest first
    return rows.slice(0, 300);
  }));

  app.delete(`/api/${kind}/:id`, wrap(req => {
    const it = get(`SELECT * FROM ${table} WHERE ${idCol} = ?`, req.params.id) || fail(404, 'Report not found');
    if (it.user_id !== req.user.user_id && req.user.role !== 'admin') fail(403, 'Only the person who listed it can delete it');
    if (kind === 'found' && get("SELECT COUNT(*) n FROM Claims WHERE found_id = ? AND status IN ('pending','approved','returned')", it.found_id).n) fail(400, 'This item has active claims and cannot be deleted');
    if (kind === 'lost' && get("SELECT COUNT(*) n FROM Claims WHERE lost_id = ? AND status IN ('pending','approved')", it.lost_id).n) fail(400, 'Withdraw your claim on this item first');
    const files = images(kind, it[idCol]).map(i => i.file_path);
    tx(() => {
      run(`DELETE FROM Status_History WHERE entity_type = ? AND entity_id = ?`, kind, it[idCol]);
      run(`DELETE FROM ${table} WHERE ${idCol} = ?`, it[idCol]);
    });
    files.forEach(removeFile);
    touchSearch();
    return { ok: true };
  }));

  app.post(`/api/${kind}/:id/images`, wrap(req => {
    const it = get(`SELECT user_id FROM ${table} WHERE ${idCol} = ?`, req.params.id) || fail(404, 'Report not found');
    if (it.user_id !== req.user.user_id && !isStaff(req.user)) fail(403, 'Not allowed');
    return { added: addImages(kind, Number(req.params.id), req.body.images, req.user.user_id) };
  }));

  app.post(`/api/${kind}/:id/comments`, wrap(req => {
    const it = get(`SELECT * FROM ${table} WHERE ${idCol} = ?`, req.params.id) || fail(404, 'Report not found');
    const body = str(req.body.body, 1000);
    if (body.length < 2) fail(400, 'Write a message first');
    run(`INSERT INTO Item_Comments (${idCol}, user_id, body, is_sighting) VALUES (?, ?, ?, ?)`, it[idCol], req.user.user_id, body, req.body.is_sighting ? 1 : 0);
    if (it.user_id !== req.user.user_id) {
      notify(it.user_id, 'comment', `${req.body.is_sighting ? 'New sighting' : 'New comment'} on ${it.ref_code}`, `${req.user.full_name}: ${body.slice(0, 120)}`, `#/${kind}/${it[idCol]}`);
    }
    return { ok: true };
  }));
}

app.delete('/api/images/:id', wrap(req => {
  const img = get('SELECT * FROM Item_Images WHERE image_id = ?', req.params.id) || fail(404, 'Photo not found');
  const owner = img.lost_id ? get('SELECT user_id FROM Lost_Items WHERE lost_id = ?', img.lost_id) : get('SELECT user_id FROM Found_Items WHERE found_id = ?', img.found_id);
  if (owner.user_id !== req.user.user_id && !isStaff(req.user)) fail(403, 'Not allowed');
  run('DELETE FROM Item_Images WHERE image_id = ?', img.image_id);
  removeFile(img.file_path);
  return { ok: true };
}));

app.delete('/api/comments/:id', wrap(req => {
  const c = get('SELECT * FROM Item_Comments WHERE comment_id = ?', req.params.id) || fail(404, 'Comment not found');
  if (c.user_id !== req.user.user_id && !isStaff(req.user)) fail(403, 'Not allowed');
  run('DELETE FROM Item_Comments WHERE comment_id = ?', c.comment_id);
  return { ok: true };
}));

// ---------- lost items ----------
function lostFields(b) {
  return [num(b.category_id), num(b.location_id), str(b.location_detail, 120) || null, num(b.latitude), num(b.longitude),
    str(b.title, 100), str(b.description), str(b.color, 40) || null, str(b.brand, 40) || null, str(b.identifying_marks) || null,
    Math.max(0, Math.round(num(b.reward_amount) || 0)), str(b.lost_date, 10), str(b.lost_time, 5) || null];
}
function validateItem(b, dateCol) {
  required(b, ['title', 'description', 'category_id', 'location_id', dateCol]);
  if (b[dateCol] > todayStr()) fail(400, 'Date cannot be in the future');
}

app.get('/api/lost/:id', wrap(req => {
  const item = get('SELECT * FROM v_lost_public WHERE lost_id = ?', req.params.id) || fail(404, 'Lost report not found');
  const owner = item.user_id === req.user.user_id;
  if (!owner) run('UPDATE Lost_Items SET view_count = view_count + 1 WHERE lost_id = ?', item.lost_id);
  const raw = get('SELECT identifying_marks, latitude AS pin_lat, longitude AS pin_lng FROM Lost_Items WHERE lost_id = ?', item.lost_id);
  if (owner || isStaff(req.user)) item.identifying_marks = raw.identifying_marks;
  item.exact_pin = raw.pin_lat != null;
  item.is_owner = owner;
  item.can_manage = owner || isStaff(req.user);
  item.owner_phone = get('SELECT CASE WHEN show_phone = 1 THEN phone END AS p FROM Users WHERE user_id = ?', item.user_id).p;
  item.images = images('lost', item.lost_id);
  item.comments = comments('lost', item.lost_id);
  item.matches = item.can_manage
    ? all("SELECT m.*, f.image_path, f.storage_point FROM v_match_details m JOIN v_found_public f ON f.found_id = m.found_id WHERE m.lost_id = ? AND m.match_status <> 'rejected' ORDER BY m.score DESC", item.lost_id)
    : [];
  item.history = history('lost', item.lost_id);
  return item;
}));

app.post('/api/lost', wrap(req => {
  const b = req.body || {};
  validateItem(b, 'lost_date');
  const id = tx(() => {
    const r = run(`INSERT INTO Lost_Items (user_id, category_id, location_id, location_detail, latitude, longitude, title, description, color, brand, identifying_marks, reward_amount, lost_date, lost_time)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, req.user.user_id, ...lostFields(b));
    const lid = Number(r.lastInsertRowid);
    addImages('lost', lid, b.images, req.user.user_id);
    return lid;
  });
  touchSearch();
  return { lost_id: id, matches: matchLost(id) };
}));

app.put('/api/lost/:id', wrap(req => {
  const it = get('SELECT * FROM Lost_Items WHERE lost_id = ?', req.params.id) || fail(404, 'Not found');
  if (it.user_id !== req.user.user_id && !isStaff(req.user)) fail(403, 'Only the owner can edit this report');
  const b = req.body || {};
  validateItem(b, 'lost_date');
  run(`UPDATE Lost_Items SET category_id = ?, location_id = ?, location_detail = ?, latitude = ?, longitude = ?, title = ?, description = ?, color = ?, brand = ?,
       identifying_marks = ?, reward_amount = ?, lost_date = ?, lost_time = ?, updated_at = datetime('now') WHERE lost_id = ?`, ...lostFields(b), it.lost_id);
  addImages('lost', it.lost_id, b.images, req.user.user_id);
  touchSearch();
  return { ok: true, matches: rematchLost(it.lost_id) };
}));

app.post('/api/lost/:id/status', wrap(req => {
  const item = get('SELECT * FROM Lost_Items WHERE lost_id = ?', req.params.id) || fail(404, 'Not found');
  if (item.user_id !== req.user.user_id && !isStaff(req.user)) fail(403, 'Not allowed');
  const status = req.body.status;
  if (!['open', 'closed', 'recovered'].includes(status)) fail(400, 'Invalid status');
  run('UPDATE Lost_Items SET status = ? WHERE lost_id = ?', status, item.lost_id);
  if (status === 'open') matchLost(item.lost_id);
  return { ok: true };
}));

app.post('/api/lost/:id/rematch', wrap(req => {
  const item = get('SELECT * FROM Lost_Items WHERE lost_id = ?', req.params.id) || fail(404, 'Not found');
  if (item.user_id !== req.user.user_id && !isStaff(req.user)) fail(403, 'Not allowed');
  return { matches: matchLost(item.lost_id) };
}));

// ---------- found items ----------
function foundFields(b) {
  return [num(b.category_id), num(b.location_id), str(b.location_detail, 120) || null, num(b.latitude), num(b.longitude),
    str(b.title, 100), str(b.description), str(b.color, 40) || null, str(b.brand, 40) || null, str(b.hidden_detail) || null,
    str(b.found_date, 10), str(b.found_time, 5) || null];
}

app.get('/api/found/:id', wrap(req => {
  const item = get('SELECT * FROM v_found_public WHERE found_id = ?', req.params.id) || fail(404, 'Found item not found');
  const finder = item.user_id === req.user.user_id;
  if (!finder) run('UPDATE Found_Items SET view_count = view_count + 1 WHERE found_id = ?', item.found_id);
  const raw = get('SELECT hidden_detail, latitude AS pin_lat FROM Found_Items WHERE found_id = ?', item.found_id);
  if (finder || isStaff(req.user)) item.hidden_detail = raw.hidden_detail;
  item.exact_pin = raw.pin_lat != null;
  item.is_finder = finder;
  item.is_staff = isStaff(req.user);
  item.finder_phone = item.custody_state === 'with_finder' ? get('SELECT CASE WHEN show_phone = 1 THEN phone END AS p FROM Users WHERE user_id = ?', item.user_id).p : null;
  item.images = images('found', item.found_id);
  item.comments = comments('found', item.found_id);
  item.custody = all('SELECT * FROM v_custody_chain WHERE found_id = ? ORDER BY created_at, log_id', item.found_id);
  item.claim_count = get("SELECT COUNT(*) AS n FROM Claims WHERE found_id = ? AND status = 'pending'", item.found_id).n;
  item.my_claim = get('SELECT claim_id, status FROM Claims WHERE found_id = ? AND claimant_id = ?', item.found_id, req.user.user_id) || null;
  item.my_lost = all("SELECT lost_id, ref_code, title, category_id FROM Lost_Items WHERE user_id = ? AND status IN ('open','matched') ORDER BY created_at DESC", req.user.user_id);
  item.suggested_lost = get('SELECT lost_id, match_id, score FROM v_match_details WHERE found_id = ? AND owner_id = ? ORDER BY score DESC LIMIT 1', item.found_id, req.user.user_id) || null;
  item.history = history('found', item.found_id);
  return item;
}));

app.post('/api/found', wrap(req => {
  const b = req.body || {};
  validateItem(b, 'found_date');
  const atDesk = b.custody === 'desk';
  if (atDesk && !num(b.storage_point_id)) fail(400, 'Choose the desk where you handed it in');
  const id = tx(() => {
    const r = run(`INSERT INTO Found_Items (user_id, category_id, location_id, location_detail, latitude, longitude, title, description, color, brand, hidden_detail, found_date, found_time, custody_state, storage_point_id)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, req.user.user_id, ...foundFields(b), atDesk ? 'submitted' : 'with_finder', atDesk ? num(b.storage_point_id) : null);
    const fid = Number(r.lastInsertRowid);
    addImages('found', fid, b.images, req.user.user_id);
    return fid;
  });
  if (atDesk) {
    const sp = get('SELECT name FROM Storage_Points WHERE point_id = ?', num(b.storage_point_id));
    notifyStaff('custody', `Item dropped at ${sp.name}`, `Confirm receipt of "${str(b.title, 100)}".`, `#/found/${id}`);
  }
  touchSearch();
  return { found_id: id, matches: matchFound(id) };
}));

app.put('/api/found/:id', wrap(req => {
  const it = get('SELECT * FROM Found_Items WHERE found_id = ?', req.params.id) || fail(404, 'Not found');
  if (it.user_id !== req.user.user_id && !isStaff(req.user)) fail(403, 'Only the finder can edit this report');
  const b = req.body || {};
  validateItem(b, 'found_date');
  run(`UPDATE Found_Items SET category_id = ?, location_id = ?, location_detail = ?, latitude = ?, longitude = ?, title = ?, description = ?, color = ?, brand = ?,
       hidden_detail = ?, found_date = ?, found_time = ?, updated_at = datetime('now') WHERE found_id = ?`, ...foundFields(b), it.found_id);
  addImages('found', it.found_id, b.images, req.user.user_id);
  touchSearch();
  return { ok: true, matches: rematchFound(it.found_id) };
}));

// finder hands the item in at a desk
app.post('/api/found/:id/submit', wrap(req => {
  const it = get('SELECT * FROM Found_Items WHERE found_id = ?', req.params.id) || fail(404, 'Not found');
  if (it.user_id !== req.user.user_id && !isStaff(req.user)) fail(403, 'Not allowed');
  if (!['with_finder', 'submitted'].includes(it.custody_state)) fail(400, 'This item is already at a desk');
  const sp = get('SELECT * FROM Storage_Points WHERE point_id = ? AND is_active = 1', num(req.body.storage_point_id)) || fail(400, 'Choose a desk');
  tx(() => {
    run("UPDATE Found_Items SET custody_state = 'submitted', storage_point_id = ? WHERE found_id = ?", sp.point_id, it.found_id);
    run("INSERT INTO Custody_Log (found_id, action, point_id, performed_by, note) VALUES (?, 'submitted', ?, ?, ?)", it.found_id, sp.point_id, req.user.user_id, str(req.body.note, 200) || 'Dropped at desk by finder');
  });
  notifyStaff('custody', `Item dropped at ${sp.name}`, `Confirm receipt of "${it.title}" (${it.ref_code}).`, `#/found/${it.found_id}`);
  return { ok: true };
}));

// staff confirms the desk physically has the item
app.post('/api/found/:id/receive', wrap(req => {
  if (!isStaff(req.user)) fail(403, 'Only desk staff can confirm receipt');
  const it = get('SELECT * FROM Found_Items WHERE found_id = ?', req.params.id) || fail(404, 'Not found');
  const pointId = num(req.body.storage_point_id) || it.storage_point_id;
  if (!pointId) fail(400, 'Choose the desk that received it');
  if (it.custody_state === 'at_desk') fail(400, 'Receipt already confirmed');
  run("UPDATE Found_Items SET storage_point_id = ?, received_by = ?, received_at = datetime('now'), custody_state = 'at_desk' WHERE found_id = ?", pointId, req.user.user_id, it.found_id);
  const sp = get('SELECT name FROM Storage_Points WHERE point_id = ?', pointId);
  notify(it.user_id, 'custody', `${it.ref_code} received at ${sp.name}`, `${req.user.full_name} confirmed the desk has "${it.title}". Thank you!`, `#/found/${it.found_id}`);
  return { ok: true };
}));

// staff moves an item between desks
app.post('/api/found/:id/transfer', wrap(req => {
  if (!isStaff(req.user)) fail(403, 'Only desk staff can transfer items');
  const it = get('SELECT * FROM Found_Items WHERE found_id = ?', req.params.id) || fail(404, 'Not found');
  const sp = get('SELECT * FROM Storage_Points WHERE point_id = ?', num(req.body.storage_point_id)) || fail(400, 'Choose a desk');
  if (sp.point_id === it.storage_point_id) fail(400, 'It is already at that desk');
  tx(() => {
    run('UPDATE Found_Items SET storage_point_id = ? WHERE found_id = ?', sp.point_id, it.found_id);
    run("INSERT INTO Custody_Log (found_id, action, point_id, holder_id, performed_by, note) VALUES (?, 'transferred', ?, ?, ?, ?)", it.found_id, sp.point_id, req.user.user_id, req.user.user_id, str(req.body.note, 200) || null);
  });
  return { ok: true };
}));

app.post('/api/found/:id/dispose', wrap(req => {
  if (!isStaff(req.user)) fail(403, 'Only staff can dispose items');
  const r = run("UPDATE Found_Items SET status = 'disposed' WHERE found_id = ? AND status = 'available'", req.params.id);
  if (!r.changes) fail(400, 'Only unclaimed, available items can be disposed');
  return { ok: true };
}));

// ---------- matches ----------
app.get('/api/matches', wrap(req => (isStaff(req.user) && req.query.all
  ? all("SELECT * FROM v_match_details WHERE match_status = 'suggested' ORDER BY score DESC LIMIT 150")
  : all("SELECT * FROM v_match_details WHERE owner_id = ? AND match_status <> 'rejected' ORDER BY score DESC", req.user.user_id))));

app.post('/api/matches/:id/dismiss', wrap(req => {
  const m = get('SELECT * FROM v_match_details WHERE match_id = ?', req.params.id) || fail(404, 'Match not found');
  if (m.owner_id !== req.user.user_id && !isStaff(req.user)) fail(403, 'Not allowed');
  run("UPDATE Match_Records SET status = 'rejected' WHERE match_id = ?", m.match_id);
  return { ok: true };
}));

// ---------- claims ----------
app.post('/api/claims', wrap(req => {
  const b = req.body || {};
  required(b, ['found_id', 'claim_description']);
  const found = get('SELECT * FROM Found_Items WHERE found_id = ?', b.found_id) || fail(404, 'Item not found');
  // anti-fraud: claimants must be identifiable and cannot spray claims
  if (req.user.role === 'student' && !req.user.roll_no) fail(400, 'Add your university roll number in Profile before claiming — it is checked at pickup');
  if (get("SELECT COUNT(*) n FROM Claims WHERE claimant_id = ? AND status = 'pending'", req.user.user_id).n >= 3) fail(400, 'You already have 3 pending claims. Wait for them to be reviewed first.');
  if (str(b.claim_description).split(/\s+/).filter(Boolean).length < 4) fail(400, 'Describe the item in a little more detail');
  const lostId = num(b.lost_id);
  if (lostId && !get('SELECT 1 FROM Lost_Items WHERE lost_id = ? AND user_id = ?', lostId, req.user.user_id)) fail(400, 'That lost report is not yours');
  const match = lostId ? get('SELECT match_id FROM Match_Records WHERE lost_id = ? AND found_id = ?', lostId, found.found_id) : null;
  const risk = assessClaim({ claimantId: req.user.user_id, foundId: found.found_id, lostId, description: b.claim_description, proof: b.proof_details });
  const proofImage = b.proof_image ? saveImage(b.proof_image, 'proof') : null;

  const claimId = tx(() => Number(run(`INSERT INTO Claims (found_id, claimant_id, lost_id, match_id, claim_description, proof_details, proof_image, risk_score, risk_flags)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, found.found_id, req.user.user_id, lostId, match ? match.match_id : null,
    str(b.claim_description), str(b.proof_details) || null, proofImage, risk.score, JSON.stringify(risk.flags)).lastInsertRowid));

  notify(req.user.user_id, 'claim', `Claim submitted for ${found.ref_code}`, 'The security desk will verify your claim. Carry your college ID when you are called.', '#/claims');
  notify(found.user_id, 'claim', `Someone claimed ${found.ref_code}`, `A claim was filed for "${found.title}" that you listed.`, `#/found/${found.found_id}`);
  notifyStaff('claim', `New ${risk.level}-risk claim #${claimId}`, `"${found.title}" (${found.ref_code}) — risk score ${risk.score}.`, `#/admin/claims/${claimId}`);
  return { claim_id: claimId, risk };
}));

app.get('/api/claims/mine', wrap(req => all(`
  SELECT q.*, cl.claim_description, cl.decided_at, cl.returned_at, CASE WHEN cl.status = 'approved' THEN cl.pickup_code END AS pickup_code, f.storage_point, f.custody_state, f.open_hours, v.result AS verification_result, v.remarks
  FROM v_claim_queue q JOIN Claims cl ON cl.claim_id = q.claim_id JOIN v_found_public f ON f.found_id = q.found_id
  LEFT JOIN Verification v ON v.claim_id = q.claim_id
  WHERE q.claimant_id = ? ORDER BY q.created_at DESC`, req.user.user_id)));

app.post('/api/claims/:id/withdraw', wrap(req => {
  const c = get('SELECT * FROM Claims WHERE claim_id = ? AND claimant_id = ?', req.params.id, req.user.user_id) || fail(404, 'Claim not found');
  if (c.status !== 'pending') fail(400, 'Only pending claims can be withdrawn');
  run("UPDATE Claims SET status = 'withdrawn', decided_at = datetime('now') WHERE claim_id = ?", c.claim_id);
  return { ok: true };
}));

app.get('/api/returns', wrap(req => (isStaff(req.user)
  ? all('SELECT * FROM v_return_history ORDER BY returned_at DESC')
  : all('SELECT * FROM v_return_history WHERE owner_id = ? OR finder_id = ? ORDER BY returned_at DESC', req.user.user_id, req.user.user_id))));

// ---------- profile ----------
app.get('/api/profile', wrap(req => ({
  user: req.user,
  stats: get('SELECT * FROM v_user_claim_profile WHERE user_id = ?', req.user.user_id),
  counts: get(`SELECT (SELECT COUNT(*) FROM Lost_Items WHERE user_id = ?1) AS lost, (SELECT COUNT(*) FROM Found_Items WHERE user_id = ?1) AS found,
               (SELECT COUNT(*) FROM v_return_history WHERE finder_id = ?1) AS helped, (SELECT COUNT(*) FROM Item_Comments WHERE user_id = ?1) AS comments`, req.user.user_id),
})));

app.put('/api/profile', wrap(req => {
  const b = req.body || {};
  required(b, ['full_name']);
  run('UPDATE Users SET full_name = ?, phone = ?, department = ?, hostel = ?, show_phone = ? WHERE user_id = ?',
    str(b.full_name, 80), str(b.phone, 13) || null, str(b.department, 60) || null, str(b.hostel, 60) || null, b.show_phone ? 1 : 0, req.user.user_id);
  return { user: auth.publicUser(get('SELECT * FROM Users WHERE user_id = ?', req.user.user_id)) };
}));

app.post('/api/profile/password', wrap(req => {
  const { current, next } = req.body || {};
  const u = get('SELECT password_hash FROM Users WHERE user_id = ?', req.user.user_id);
  if (!auth.verifyPassword(String(current || ''), u.password_hash)) fail(400, 'Current password is incorrect');
  if (String(next || '').length < 6) fail(400, 'New password must be at least 6 characters');
  run('UPDATE Users SET password_hash = ? WHERE user_id = ?', auth.hashPassword(String(next)), req.user.user_id);
  return { ok: true };
}));

// ---------- notifications ----------
app.get('/api/notifications', wrap(req => ({
  items: all('SELECT * FROM Notifications WHERE user_id = ? ORDER BY notification_id DESC LIMIT 50', req.user.user_id),
  unread: get('SELECT COUNT(*) AS n FROM Notifications WHERE user_id = ? AND is_read = 0', req.user.user_id).n,
})));
app.post('/api/notifications/read', wrap(req => {
  if (req.body.id) run('UPDATE Notifications SET is_read = 1 WHERE notification_id = ? AND user_id = ?', req.body.id, req.user.user_id);
  else run('UPDATE Notifications SET is_read = 1 WHERE user_id = ?', req.user.user_id);
  return { ok: true };
}));

// ---------- staff / admin ----------
const staffOnly = auth.requireRole('staff', 'admin');
const adminOnly = auth.requireRole('admin');

app.get('/api/admin/overview', staffOnly, wrap(() => ({
  totals: get(`SELECT
      (SELECT COUNT(*) FROM Users) AS users,
      (SELECT COUNT(*) FROM Lost_Items) AS lost,
      (SELECT COUNT(*) FROM Found_Items) AS found,
      (SELECT COUNT(*) FROM Match_Records) AS matches,
      (SELECT COUNT(*) FROM Claims WHERE status = 'pending') AS pending,
      (SELECT COUNT(*) FROM Claims WHERE status = 'approved') AS awaiting_handover,
      (SELECT COUNT(*) FROM Claims WHERE status = 'returned') AS returned,
      (SELECT COUNT(*) FROM Claims WHERE status = 'pending' AND risk_score >= 60) AS high_risk,
      (SELECT COUNT(*) FROM Found_Items WHERE custody_state = 'submitted') AS awaiting_receipt,
      (SELECT COUNT(*) FROM Found_Items WHERE custody_state = 'with_finder' AND status IN ('available','claim_pending')) AS with_finders,
      (SELECT COUNT(*) FROM Item_Images) AS photos,
      (SELECT ROUND(AVG(days_to_return), 1) FROM v_return_history) AS avg_days`),
  byCategory: all('SELECT * FROM v_category_stats ORDER BY lost_count + found_count DESC'),
  byZone: all(`SELECT l.zone, COUNT(*) AS n FROM (SELECT location_id FROM Lost_Items UNION ALL SELECT location_id FROM Found_Items) x
               JOIN Locations l ON l.location_id = x.location_id GROUP BY l.zone ORDER BY n DESC`),
  // GPS clusters (spatial grid hashing), each named after the nearest campus place
  hotspots: (() => {
    const places = all('SELECT name, building, latitude, longitude FROM Locations');
    const history = all(`SELECT 'lost' AS kind, category, latitude, longitude FROM v_lost_public UNION ALL SELECT 'found', category, latitude, longitude FROM v_found_public`);
    return SEARCH.hotspots(history, 120, 3).slice(0, 6).map(h => {
      const near = SEARCH.nearest(h.latitude, h.longitude, places, 1)[0] || {};
      return { name: near.name || 'Campus', building: `${h.top_category || 'mixed items'} · within ~120 m`, n: h.count };
    });
  })(),
  weekly: all(`SELECT strftime('%Y-%W', d) AS wk, MIN(d) AS start, SUM(t = 'L') AS lost, SUM(t = 'F') AS found FROM
               (SELECT lost_date AS d, 'L' AS t FROM Lost_Items UNION ALL SELECT found_date, 'F' FROM Found_Items)
               WHERE d >= date('now', '-56 days') GROUP BY wk ORDER BY wk`),
  desks: all('SELECT * FROM v_desk_load ORDER BY items_held DESC'),
})));

app.get('/api/admin/custody', staffOnly, wrap(() => ({
  submitted: all("SELECT * FROM v_found_public WHERE custody_state = 'submitted' ORDER BY created_at"),
  withFinder: all("SELECT * FROM v_found_public WHERE custody_state = 'with_finder' AND status IN ('available','claim_pending') ORDER BY created_at"),
  overdue: all(`SELECT * FROM v_found_public WHERE status = 'available' AND custody_state = 'at_desk'
                AND julianday('now') - julianday(found_date) > hold_days ORDER BY found_date`),
  desks: all('SELECT * FROM v_desk_load ORDER BY name'),
  recent: all('SELECT c.*, f.ref_code, f.title FROM v_custody_chain c JOIN Found_Items f ON f.found_id = c.found_id ORDER BY c.created_at DESC, c.log_id DESC LIMIT 15'),
})));

app.get('/api/admin/claims', staffOnly, wrap(req => {
  const st = req.query.status || 'pending';
  return all(`SELECT * FROM v_claim_queue ${st === 'all' ? '' : 'WHERE status = ?'} ORDER BY ${st === 'pending' ? 'risk_score DESC,' : ''} created_at DESC`, ...(st === 'all' ? [] : [st]));
}));

app.get('/api/admin/claims/:id', staffOnly, wrap(req => {
  const claim = get('SELECT * FROM v_claim_queue WHERE claim_id = ?', req.params.id) || fail(404, 'Claim not found');
  Object.assign(claim, get('SELECT claim_description, proof_details, proof_image, lost_id, match_id, decided_at, returned_at FROM Claims WHERE claim_id = ?', claim.claim_id));
  claim.flags = JSON.parse(claim.risk_flags || '[]');
  claim.found = get('SELECT v.*, f.hidden_detail FROM v_found_public v JOIN Found_Items f ON f.found_id = v.found_id WHERE v.found_id = ?', claim.found_id);
  claim.found_images = images('found', claim.found_id);
  claim.proof_match = SEARCH.proofMatch(`${claim.claim_description || ''} ${claim.proof_details || ''}`, claim.found.hidden_detail);
  claim.lost = claim.lost_id ? get('SELECT v.*, li.identifying_marks FROM v_lost_public v JOIN Lost_Items li ON li.lost_id = v.lost_id WHERE v.lost_id = ?', claim.lost_id) : null;
  claim.lost_images = claim.lost_id ? images('lost', claim.lost_id) : [];
  claim.match = claim.match_id ? get('SELECT * FROM Match_Records WHERE match_id = ?', claim.match_id) : null;
  claim.profile = get('SELECT v.*, u.email, u.phone, u.department, u.hostel, u.created_at FROM v_user_claim_profile v JOIN Users u ON u.user_id = v.user_id WHERE v.user_id = ?', claim.claimant_id);
  claim.verification = get('SELECT v.*, u.full_name AS verifier FROM Verification v JOIN Users u ON u.user_id = v.verified_by WHERE claim_id = ?', claim.claim_id) || null;
  claim.competing = all('SELECT claim_id, claimant, risk_score, status FROM v_claim_queue WHERE found_id = ? AND claim_id <> ?', claim.found_id, claim.claim_id);
  claim.history = history('claim', claim.claim_id);
  return claim;
}));

app.post('/api/admin/claims/:id/verify', staffOnly, wrap(req => {
  const b = req.body || {};
  const c = get('SELECT * FROM Claims WHERE claim_id = ?', req.params.id) || fail(404, 'Claim not found');
  if (c.status !== 'pending') fail(400, 'This claim has already been decided');
  if (!['verified', 'failed'].includes(b.result)) fail(400, 'Choose a verification result');
  if (b.result === 'verified' && c.risk_score >= 60 && !(b.id_card_checked && b.detail_matched)) fail(400, 'High-risk claim: tick both "ID checked" and "Hidden detail matched" before approving');
  const found = get('SELECT * FROM v_found_public WHERE found_id = ?', c.found_id);
  const code = String(crypto.randomInt(100000, 1000000));
  tx(() => {
    run('INSERT INTO Verification (claim_id, verified_by, method, id_card_checked, detail_matched, result, remarks) VALUES (?, ?, ?, ?, ?, ?, ?)',
      c.claim_id, req.user.user_id, b.method || 'hidden_detail', b.id_card_checked ? 1 : 0, b.detail_matched ? 1 : 0, b.result, str(b.remarks) || null);
    run("UPDATE Claims SET status = ?, decided_at = datetime('now'), pickup_code = ? WHERE claim_id = ?", b.result === 'verified' ? 'approved' : 'rejected', b.result === 'verified' ? code : null, c.claim_id);
  });
  const where = found.custody_state === 'with_finder' ? `the finder (${found.finder_name})` : found.storage_point;
  if (b.result === 'verified') notify(c.claimant_id, 'verification', `Claim approved — ${found.ref_code}`, `Collect "${found.title}" from ${where}. Show your pickup code (in My claims) and your university ID.`, '#/claims');
  else notify(c.claimant_id, 'verification', `Claim rejected — ${found.ref_code}`, str(b.remarks) || 'The details you provided did not match the item.', '#/claims');
  return { ok: true };
}));

app.post('/api/admin/claims/:id/handover', staffOnly, wrap(req => {
  const c = get('SELECT * FROM Claims WHERE claim_id = ?', req.params.id) || fail(404, 'Claim not found');
  if (c.status !== 'approved') fail(400, 'Only approved claims can be handed over');
  // the person at the desk must show the pickup code that only the approved claimant can see
  if (str(req.body.pickup_code) !== c.pickup_code) fail(400, 'Pickup code does not match — do not hand over the item');
  const claimant = get('SELECT roll_no, role FROM Users WHERE user_id = ?', c.claimant_id);
  if (claimant.roll_no && str(req.body.roll_no).toUpperCase() !== claimant.roll_no.toUpperCase()) fail(400, 'Roll number on the ID card does not match the claimant');
  const found = get('SELECT * FROM Found_Items WHERE found_id = ?', c.found_id);
  run("UPDATE Claims SET status = 'returned', returned_at = datetime('now'), collected_roll_no = ? WHERE claim_id = ?", str(req.body.roll_no, 20) || null, c.claim_id);
  notify(c.claimant_id, 'return', `Item returned — ${found.ref_code}`, `"${found.title}" was handed over to you. Case closed.`, '#/history');
  notify(found.user_id, 'return', 'Your found item reached its owner', `"${found.title}" (${found.ref_code}) was returned. Thank you for reporting it!`, `#/found/${found.found_id}`);
  return { ok: true };
}));

app.get('/api/admin/users', adminOnly, wrap(() => all(`SELECT u.user_id, u.full_name, u.email, u.roll_no, u.department, u.role, u.trust_score, u.is_blocked, u.created_at, u.last_login_at,
    p.total_claims, p.rejected_claims, p.successful_claims,
    (SELECT COUNT(*) FROM Lost_Items WHERE user_id = u.user_id) AS lost_reports,
    (SELECT COUNT(*) FROM Found_Items WHERE user_id = u.user_id) AS found_reports
  FROM Users u JOIN v_user_claim_profile p ON p.user_id = u.user_id ORDER BY u.role DESC, u.full_name`)));

app.post('/api/admin/users/:id', adminOnly, wrap(req => {
  const b = req.body || {};
  if (Number(req.params.id) === req.user.user_id) fail(400, 'You cannot change your own account here');
  if (b.is_blocked !== undefined) run('UPDATE Users SET is_blocked = ?, trust_score = CASE WHEN ? = 0 AND trust_score < 25 THEN 50 ELSE trust_score END WHERE user_id = ?', b.is_blocked ? 1 : 0, b.is_blocked ? 1 : 0, req.params.id);
  if (b.role) run('UPDATE Users SET role = ? WHERE user_id = ?', b.role, req.params.id);
  return { ok: true };
}));

app.post('/api/admin/categories', adminOnly, wrap(req => {
  required(req.body, ['name']);
  run('INSERT INTO Categories (name, icon, description, is_high_value, hold_days) VALUES (?, ?, ?, ?, ?)', str(req.body.name, 40), str(req.body.icon, 30) || 'package',
    str(req.body.description) || null, req.body.is_high_value ? 1 : 0, num(req.body.hold_days) || 30);
  return { ok: true };
}));
app.post('/api/admin/locations', adminOnly, wrap(req => {
  const b = req.body;
  required(b, ['name', 'building', 'zone', 'latitude', 'longitude']);
  if (b.location_id) run('UPDATE Locations SET name = ?, building = ?, zone = ?, floor = ?, latitude = ?, longitude = ? WHERE location_id = ?', str(b.name, 60), str(b.building, 60), b.zone, str(b.floor, 20) || null, num(b.latitude), num(b.longitude), num(b.location_id));
  else run('INSERT INTO Locations (name, building, zone, floor, latitude, longitude) VALUES (?, ?, ?, ?, ?, ?)', str(b.name, 60), str(b.building, 60), b.zone, str(b.floor, 20) || null, num(b.latitude), num(b.longitude));
  return { ok: true };
}));
app.post('/api/admin/storage-points', adminOnly, wrap(req => {
  const b = req.body;
  required(b, ['name', 'location_id']);
  if (b.point_id) run('UPDATE Storage_Points SET name = ?, location_id = ?, phone = ?, open_hours = ?, in_charge_id = ? WHERE point_id = ?', str(b.name, 60), num(b.location_id), str(b.phone, 13) || null, str(b.open_hours, 40) || '9:00 AM – 5:00 PM', num(b.in_charge_id), num(b.point_id));
  else run('INSERT INTO Storage_Points (name, location_id, phone, open_hours, in_charge_id) VALUES (?, ?, ?, ?, ?)', str(b.name, 60), num(b.location_id), str(b.phone, 13) || null, str(b.open_hours, 40) || '9:00 AM – 5:00 PM', num(b.in_charge_id));
  return { ok: true };
}));
app.post('/api/admin/settings', adminOnly, wrap(req => {
  for (const k of ['campus_name', 'campus_lat', 'campus_lng', 'campus_zoom']) {
    if (req.body[k] !== undefined) run("INSERT INTO App_Settings (setting_key, setting_value) VALUES (?, ?) ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = datetime('now')", k, str(req.body[k], 100));
  }
  return settings();
}));
app.delete('/api/admin/:kind/:id', adminOnly, wrap(req => {
  const map = { categories: ['Categories', 'category_id'], locations: ['Locations', 'location_id'], 'storage-points': ['Storage_Points', 'point_id'] };
  const t = map[req.params.kind] || fail(404, 'Unknown endpoint');
  const used = req.params.kind === 'storage-points'
    ? get('SELECT COUNT(*) AS n FROM Found_Items WHERE storage_point_id = ?', req.params.id).n
    : get(`SELECT (SELECT COUNT(*) FROM Lost_Items WHERE ${t[1]} = ?1) + (SELECT COUNT(*) FROM Found_Items WHERE ${t[1]} = ?1) AS n`, req.params.id).n;
  if (used) fail(400, `It is used by ${used} report(s) and cannot be deleted`);
  run(`DELETE FROM ${t[0]} WHERE ${t[1]} = ?`, req.params.id);
  return { ok: true };
}));

// CSV export of whitelisted views
const EXPORTS = { lost: 'v_lost_public', found: 'v_found_public', returns: 'v_return_history', claims: 'v_claim_queue', matches: 'v_match_details', custody: 'v_custody_chain', categories: 'v_category_stats' };
app.get('/api/admin/export/:name', staffOnly, wrap((req, res) => {
  const view = EXPORTS[req.params.name] || fail(404, 'Unknown export');
  const rows = all(`SELECT * FROM ${view}`);
  const cols = rows.length ? Object.keys(rows[0]) : [];
  const cell = v => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  res.setHeader('Content-Disposition', `attachment; filename="campustrace-${req.params.name}-${todayStr()}.csv"`);
  res.type('text/csv').send('﻿' + [cols.join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\r\n'));
}));

app.use('/api', (_req, res) => res.status(404).json({ error: 'Unknown endpoint' }));

app.listen(PORT, () => console.log(`CampusTrace running at http://localhost:${PORT}`));
