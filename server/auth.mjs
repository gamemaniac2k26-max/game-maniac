// Authentication: admin (existing PIN) + employee accounts (username/password).
// Passwords are hashed with scrypt; login tokens are random and stored only as SHA-256 hashes.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);

export const ROLE_ADMIN = 'admin';
export const ROLE_EMPLOYEE = 'employee';
const ADMIN_USER_ID = 'admin';

/** Idle timeout: a login expires after this long without use. */
const SESSION_IDLE_MS = 24 * 60 * 60 * 1000;
/** Absolute cap on any single login. */
const SESSION_MAX_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_TOUCH_MS = 10 * 60 * 1000;

const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
const MIN_PASSWORD = 6;

/* ---------------- password hashing ---------------- */

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$16384$8$1$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  try {
    const [algo, n, r, p, saltB64, keyB64] = String(stored).split('$');
    if (algo !== 'scrypt') return false;
    const expected = Buffer.from(keyB64, 'base64');
    const key = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, {
      N: Number(n), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024,
    });
    return crypto.timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/* ---------------- login rate limiting (in memory) ---------------- */

const attempts = new Map(); // key -> { count, first, lockedUntil }
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 8; // per account (admin PIN, or one employee username) per IP
const MAX_FAILS_IP = 30; // all logins from one IP

function limiterKey(req, extra = '') {
  return `${req.ip}|${extra}`;
}
function isLocked(key) {
  const a = attempts.get(key);
  return a && a.lockedUntil && a.lockedUntil > Date.now() ? a.lockedUntil : 0;
}
function recordFail(key, max = MAX_FAILS) {
  const now = Date.now();
  let a = attempts.get(key);
  if (!a || now - a.first > WINDOW_MS) a = { count: 0, first: now, lockedUntil: 0 };
  a.count += 1;
  if (a.count >= max) a.lockedUntil = now + WINDOW_MS;
  attempts.set(key, a);
}
function clearFails(key) {
  attempts.delete(key);
}
setInterval(() => {
  const now = Date.now();
  for (const [k, a] of attempts) if (now - a.first > WINDOW_MS && (!a.lockedUntil || a.lockedUntil < now)) attempts.delete(k);
}, 5 * 60 * 1000).unref();

/* ---------------- helpers ---------------- */

function publicUser(row) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name || row.username,
    role: row.role,
    active: !!row.active,
    createdAt: Number(row.created_at) || null,
    updatedAt: Number(row.updated_at) || null,
    lastLoginAt: row.last_login_at ? Number(row.last_login_at) : null,
  };
}

async function readSettings(pool) {
  const [rows] = await pool.query("SELECT data FROM documents WHERE collection = 'meta' AND id = 'settings'");
  if (!rows.length) return {};
  try { return JSON.parse(rows[0].data) || {}; } catch { return {}; }
}

async function createSession(pool, userId, role) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  await pool.query(
    'INSERT INTO auth_sessions (token_hash, user_id, role, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    [sha256(token), userId, role, now, now, now + SESSION_IDLE_MS],
  );
  return token;
}

function validateUsername(raw) {
  const username = String(raw || '').trim().toLowerCase();
  if (!USERNAME_RE.test(username)) {
    throw httpError(400, 'Username must be 3–32 characters: letters, numbers, dot, dash or underscore.');
  }
  return username;
}
function validatePassword(raw) {
  const password = String(raw || '');
  if (password.length < MIN_PASSWORD) throw httpError(400, `Password must be at least ${MIN_PASSWORD} characters.`);
  if (password.length > 200) throw httpError(400, 'Password is too long.');
  return password;
}
function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/* ---------------- middleware ---------------- */

/** Resolves the bearer token into req.auth = { userId, role, username, displayName } (or null). */
export function authenticate(pool) {
  return async (req, res, next) => {
    try {
      req.auth = null;
      const header = req.get('authorization') || '';
      const m = header.match(/^Bearer\s+(.+)$/i);
      if (!m) return next();
      const tokenHash = sha256(m[1].trim());
      const [rows] = await pool.query(
        `SELECT s.token_hash, s.user_id, s.role, s.created_at, s.last_seen_at, s.expires_at,
                u.username, u.display_name, u.active, u.role AS user_role
           FROM auth_sessions s LEFT JOIN app_users u ON u.id = s.user_id
          WHERE s.token_hash = ?`,
        [tokenHash],
      );
      const s = rows[0];
      const now = Date.now();
      if (!s) return next();
      const expired = Number(s.expires_at) < now || now - Number(s.created_at) > SESSION_MAX_MS;
      const employeeGone = s.role === ROLE_EMPLOYEE && (!s.username || !s.active || s.user_role !== ROLE_EMPLOYEE);
      if (expired || employeeGone) {
        await pool.query('DELETE FROM auth_sessions WHERE token_hash = ?', [tokenHash]);
        return next();
      }
      if (now - Number(s.last_seen_at) > SESSION_TOUCH_MS) {
        await pool.query('UPDATE auth_sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?', [now, now + SESSION_IDLE_MS, tokenHash]);
      }
      req.auth = s.role === ROLE_ADMIN
        ? { userId: ADMIN_USER_ID, role: ROLE_ADMIN, username: 'admin', displayName: 'Admin', tokenHash }
        : { userId: s.user_id, role: ROLE_EMPLOYEE, username: s.username, displayName: s.display_name || s.username, tokenHash };
      next();
    } catch (e) { next(e); }
  };
}

export function requireAuth(req, res, next) {
  if (!req.auth) return res.status(401).json({ error: 'login required' });
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.auth) return res.status(401).json({ error: 'login required' });
  if (req.auth.role !== ROLE_ADMIN) return res.status(403).json({ error: 'admin only' });
  next();
}

/* ---------------- routes ---------------- */

export function registerAuthRoutes(app, pool) {
  const wrap = (fn) => async (req, res, next) => {
    try { await fn(req, res); } catch (e) {
      if (e.status) return res.status(e.status).json({ error: e.message });
      next(e);
    }
  };

  // Public: just enough for the login screen (no PIN, no prices).
  app.get('/api/auth/info', wrap(async (req, res) => {
    const settings = await readSettings(pool);
    res.json({ shopName: settings.shopName || 'Gaming Zone' });
  }));

  // Body: { mode: 'admin', pin } or { mode: 'employee', username, password }
  app.post('/api/auth/login', wrap(async (req, res) => {
    const body = req.body || {};
    const mode = body.mode === 'employee' ? 'employee' : 'admin';
    const key = limiterKey(req, mode === 'employee' ? `emp:${String(body.username || '').toLowerCase()}` : 'admin');
    const ipKey = limiterKey(req, 'all');
    const lockedUntil = Math.max(isLocked(key), isLocked(ipKey));
    if (lockedUntil) {
      const mins = Math.ceil((lockedUntil - Date.now()) / 60000);
      return res.status(429).json({ error: `Too many wrong attempts. Try again in ${mins} min.` });
    }

    if (mode === 'admin') {
      const pin = String(body.pin ?? '');
      const settings = await readSettings(pool);
      const expected = String(settings.pin || '').trim() || process.env.ADMIN_PASSWORD || 'Game@2k26';
      if (!pin || !safeEqual(pin, expected)) {
        recordFail(key); recordFail(ipKey, MAX_FAILS_IP);
        return res.status(401).json({ error: 'Wrong PIN' });
      }
      clearFails(key);
      const token = await createSession(pool, ADMIN_USER_ID, ROLE_ADMIN);
      return res.json({ token, user: { id: ADMIN_USER_ID, username: 'admin', displayName: 'Admin', role: ROLE_ADMIN } });
    }

    const username = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    const [rows] = await pool.query('SELECT * FROM app_users WHERE username = ?', [username]);
    const user = rows[0];
    // Always run a hash check so timing does not reveal whether the username exists.
    const ok = await verifyPassword(password, user?.password_hash || 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA');
    if (!user || !ok || user.role !== ROLE_EMPLOYEE) {
      recordFail(key); recordFail(ipKey, MAX_FAILS_IP);
      return res.status(401).json({ error: 'Wrong username or password' });
    }
    if (!user.active) {
      return res.status(403).json({ error: 'This account is deactivated. Ask the admin.' });
    }
    clearFails(key);
    await pool.query('UPDATE app_users SET last_login_at = ? WHERE id = ?', [Date.now(), user.id]);
    const token = await createSession(pool, user.id, ROLE_EMPLOYEE);
    const pub = publicUser(user);
    res.json({ token, user: { id: pub.id, username: pub.username, displayName: pub.displayName, role: ROLE_EMPLOYEE } });
  }));

  app.get('/api/auth/me', requireAuth, (req, res) => {
    const { userId, role, username, displayName } = req.auth;
    res.json({ user: { id: userId, role, username, displayName } });
  });

  app.post('/api/auth/logout', wrap(async (req, res) => {
    if (req.auth?.tokenHash) await pool.query('DELETE FROM auth_sessions WHERE token_hash = ?', [req.auth.tokenHash]);
    res.json({ ok: true });
  }));

  /* ----- Admin: employee management ----- */

  app.get('/api/admin/employees', requireAdmin, wrap(async (req, res) => {
    const [rows] = await pool.query("SELECT * FROM app_users WHERE role = 'employee' ORDER BY active DESC, display_name, username");
    res.json({ employees: rows.map(publicUser) });
  }));

  app.post('/api/admin/employees', requireAdmin, wrap(async (req, res) => {
    const body = req.body || {};
    const username = validateUsername(body.username);
    const password = validatePassword(body.password);
    const displayName = String(body.displayName || '').trim().slice(0, 100) || username;
    const [dupe] = await pool.query('SELECT id FROM app_users WHERE username = ?', [username]);
    if (dupe.length) throw httpError(409, 'That username is already taken.');
    const now = Date.now();
    const id = crypto.randomUUID();
    await pool.query(
      'INSERT INTO app_users (id, username, display_name, password_hash, role, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
      [id, username, displayName, await hashPassword(password), ROLE_EMPLOYEE, now, now],
    );
    const [rows] = await pool.query('SELECT * FROM app_users WHERE id = ?', [id]);
    res.status(201).json({ employee: publicUser(rows[0]) });
  }));

  // Body: any of { displayName, username, password, active }
  app.patch('/api/admin/employees/:id', requireAdmin, wrap(async (req, res) => {
    const id = String(req.params.id);
    const [found] = await pool.query("SELECT * FROM app_users WHERE id = ? AND role = 'employee'", [id]);
    if (!found.length) throw httpError(404, 'Employee not found.');
    const body = req.body || {};
    const sets = [];
    const vals = [];
    let revokeSessions = false;
    if (body.displayName !== undefined) {
      sets.push('display_name = ?');
      vals.push(String(body.displayName).trim().slice(0, 100) || found[0].username);
    }
    if (body.username !== undefined) {
      const username = validateUsername(body.username);
      if (username !== found[0].username) {
        const [dupe] = await pool.query('SELECT id FROM app_users WHERE username = ? AND id <> ?', [username, id]);
        if (dupe.length) throw httpError(409, 'That username is already taken.');
        sets.push('username = ?'); vals.push(username);
      }
    }
    if (body.password !== undefined && body.password !== '') {
      sets.push('password_hash = ?'); vals.push(await hashPassword(validatePassword(body.password)));
      revokeSessions = true; // force re-login with the new password
    }
    if (body.active !== undefined) {
      const active = body.active ? 1 : 0;
      sets.push('active = ?'); vals.push(active);
      if (!active) revokeSessions = true;
    }
    if (sets.length) {
      sets.push('updated_at = ?'); vals.push(Date.now());
      await pool.query(`UPDATE app_users SET ${sets.join(', ')} WHERE id = ?`, [...vals, id]);
    }
    if (revokeSessions) await pool.query('DELETE FROM auth_sessions WHERE user_id = ?', [id]);
    const [rows] = await pool.query('SELECT * FROM app_users WHERE id = ?', [id]);
    res.json({ employee: publicUser(rows[0]) });
  }));

  // Housekeeping: drop expired logins hourly
  setInterval(() => {
    pool.query('DELETE FROM auth_sessions WHERE expires_at < ?', [Date.now()]).catch(() => {});
  }, 60 * 60 * 1000).unref();
}
