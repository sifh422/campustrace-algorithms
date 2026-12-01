// Password hashing (scrypt) and signed session cookies (HMAC) — built on node:crypto.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { get, DATA_DIR } = require('./db');

// The signing secret is generated once per installation and kept in data/ (never committed),
// so nobody who reads the source code can forge a login cookie.
function loadSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const file = path.join(DATA_DIR, 'session.secret');
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(48).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(file, 'utf8').trim();
}
const SECRET = loadSecret();
const COOKIE = 'ct_session';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, salt, 64);
  const known = Buffer.from(hash, 'hex');
  return known.length === test.length && crypto.timingSafeEqual(known, test);
}

function sign(value) {
  return crypto.createHmac('sha256', SECRET).update(value).digest('base64url');
}

function issueToken(userId) {
  const payload = `${userId}.${Date.now() + MAX_AGE_MS}`;
  return `${payload}.${sign(payload)}`;
}

function readToken(token) {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const payload = `${parts[0]}.${parts[1]}`;
  const expected = sign(payload);
  if (expected.length !== parts[2].length ||
      !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts[2]))) return null;
  if (Number(parts[1]) < Date.now()) return null;
  return Number(parts[0]);
}

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map(c => c.trim().split('=')).filter(p => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}

function setSession(res, userId) {
  res.setHeader('Set-Cookie', `${COOKIE}=${issueToken(userId)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${MAX_AGE_MS / 1000}`);
}

function clearSession(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
}

function publicUser(u) {
  if (!u) return null;
  const { password_hash, ...rest } = u;
  return rest;
}

// Express middleware: attaches req.user if the cookie is valid
function attachUser(req, _res, next) {
  const uid = readToken(parseCookies(req.headers.cookie)[COOKIE]);
  req.user = uid ? publicUser(get('SELECT * FROM Users WHERE user_id = ?', uid)) : null;
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in to continue' });
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Please sign in to continue' });
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'You do not have access to this section' });
    next();
  };
}

module.exports = { hashPassword, verifyPassword, setSession, clearSession, attachUser, requireAuth, requireRole, publicUser };
