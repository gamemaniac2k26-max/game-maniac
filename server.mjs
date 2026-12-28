// Game Maniac API + static site server (replaces Firebase Hosting + Firestore)
// Env: DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, PORT, APP_TOKEN (optional),
//      ADMIN_PASSWORD (admin login when no shop PIN is set; default is the old Settings password)
// Every /api data call needs a login: admin (shop PIN) or an employee account.
import express from 'express';
import mysql from 'mysql2/promise';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { authenticate, registerAuthRoutes, requireAuth } from './server/auth.mjs';
import { registerAttendanceRoutes } from './server/attendance.mjs';
import { canDelete, canReadCollection, filterDocs, prepareWrite, viewDoc } from './server/policy.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.set('trust proxy', 1); // Hostinger proxy: use the visitor IP for login rate limiting
app.use(express.json({ limit: '2mb' }));

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  connectionLimit: 5,
  charset: 'utf8mb4',
});

// Create tables on first start. If the database is not reachable yet (e.g. env vars
// not set), keep serving the site and retry, instead of crashing.
const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8')
  .replace(/--.*$/gm, '') // strip comments first (they may contain ';')
  .split(';').map((s) => s.trim()).filter(Boolean);
let dbReady = false;
async function initDb() {
  try {
    if (!process.env.DB_USER || !process.env.DB_NAME) throw new Error('DB_USER / DB_NAME not set');
    for (const stmt of schema) await pool.query(stmt);
    dbReady = true;
    console.log('Database ready');
  } catch (err) {
    console.error(`Database not ready: ${err.message}. Retrying in 30 s.`);
    setTimeout(initDb, 30_000);
  }
}
void initDb();

app.get('/api/_health', (req, res) => res.json({ ok: true, db: dbReady }));
app.use('/api', (req, res, next) => {
  if (!dbReady) return res.status(503).json({ error: 'database not ready' });
  next();
});

const NAME = /^[A-Za-z0-9_-]{1,64}$/;
const RESERVED = new Set(['auth', 'admin', 'staff', '_health']);
const ID = /^[^/]{1,191}$/;

// Optional shared token. Note: anything in the browser bundle is visible to users,
// so this only stops casual scraping, the same as the old Firestore setup.
app.use('/api', (req, res, next) => {
  const token = process.env.APP_TOKEN;
  if (token && req.get('x-app-token') !== token) return res.status(401).json({ error: 'unauthorized' });
  next();
});

// Logins, then every data route requires one
app.use('/api', authenticate(pool));
registerAuthRoutes(app, pool);
app.use('/api', requireAuth);
registerAttendanceRoutes(app, pool);

function checkNames(req, res) {
  const { col, id } = req.params;
  if (!NAME.test(col) || RESERVED.has(col) || (id !== undefined && !ID.test(id))) {
    res.status(400).json({ error: 'bad collection or id' });
    return false;
  }
  return true;
}

async function bump(conn, col, now) {
  await conn.query(
    'INSERT INTO collection_versions (collection, version) VALUES (?, ?) ON DUPLICATE KEY UPDATE version = GREATEST(version + 1, VALUES(version))',
    [col, now],
  );
}

function getPath(obj, field) {
  return field.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function matches(data, [field, op, value]) {
  const v = getPath(data, field);
  switch (op) {
    case '==': return v === value;
    case '!=': return v !== value && v !== undefined;
    case '<': return v < value;
    case '<=': return v <= value;
    case '>': return v > value;
    case '>=': return v >= value;
    case 'in': return Array.isArray(value) && value.includes(v);
    case 'not-in': return Array.isArray(value) && v !== undefined && !value.includes(v);
    case 'array-contains': return Array.isArray(v) && v.includes(value);
    case 'array-contains-any': return Array.isArray(v) && Array.isArray(value) && value.some((x) => v.includes(x));
    default: throw new Error(`unsupported operator ${op}`);
  }
}

// Collection version (cheap; polled by the app to replace onSnapshot)
app.get('/api/:col/_version', async (req, res, next) => {
  try {
    if (!checkNames(req, res)) return;
    if (!canReadCollection(req.auth, req.params.col)) return res.status(403).json({ error: 'not allowed' });
    const [rows] = await pool.query('SELECT version FROM collection_versions WHERE collection = ?', [req.params.col]);
    res.json({ version: rows[0]?.version ?? 0 });
  } catch (e) { next(e); }
});

// List documents, optional filters: ?where=[["dateKey","==","2026-12-06"]]
app.get('/api/:col', async (req, res, next) => {
  try {
    if (!checkNames(req, res)) return;
    if (!canReadCollection(req.auth, req.params.col)) return res.status(403).json({ error: 'not allowed' });
    let filters;
    try { filters = req.query.where ? JSON.parse(req.query.where) : []; } catch { return res.status(400).json({ error: 'bad where' }); }
    if (!Array.isArray(filters)) return res.status(400).json({ error: 'bad where' });
    const [rows] = await pool.query('SELECT id, data FROM documents WHERE collection = ?', [req.params.col]);
    const [ver] = await pool.query('SELECT version FROM collection_versions WHERE collection = ?', [req.params.col]);
    const docs = filterDocs(req.auth, req.params.col, rows
      .map((r) => ({ id: r.id, data: JSON.parse(r.data) }))
      .filter((d) => filters.every((f) => matches(d.data, f))));
    res.json({ version: ver[0]?.version ?? 0, docs });
  } catch (e) { next(e); }
});

// Read one document
app.get('/api/:col/:id', async (req, res, next) => {
  try {
    if (!checkNames(req, res)) return;
    const [rows] = await pool.query('SELECT data FROM documents WHERE collection = ? AND id = ?', [req.params.col, req.params.id]);
    if (!canReadCollection(req.auth, req.params.col)) return res.status(403).json({ error: 'not allowed' });
    if (!rows.length) return res.status(404).json({ exists: false });
    const visible = viewDoc(req.auth, req.params.col, { id: req.params.id, data: JSON.parse(rows[0].data) });
    if (!visible) return res.status(404).json({ exists: false });
    res.json({ exists: true, id: req.params.id, data: visible.data });
  } catch (e) { next(e); }
});

// Create / replace / merge one document. Body: { data: {...}, merge: true|false }
app.put('/api/:col/:id', async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    if (!checkNames(req, res)) return;
    const { col, id } = req.params;
    const { data, merge } = req.body || {};
    if (!data || typeof data !== 'object') return res.status(400).json({ error: 'data object required' });
    const now = Date.now();
    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT data FROM documents WHERE collection = ? AND id = ? FOR UPDATE', [col, id]);
    const prev = rows.length ? JSON.parse(rows[0].data) : null;
    const candidate = merge && prev ? deepMerge(prev, data) : data;
    const decision = await prepareWrite(req.auth, col, id, candidate, prev, {
      getDoc: async (c, i) => {
        const [r] = await conn.query('SELECT data FROM documents WHERE collection = ? AND id = ?', [c, i]);
        return r.length ? JSON.parse(r[0].data) : null;
      },
    });
    if (!decision.ok) {
      await conn.rollback();
      return res.status(decision.status).json({ error: decision.error });
    }
    const next = decision.data;
    await conn.query(
      'INSERT INTO documents (collection, id, data, updated_at) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = VALUES(updated_at)',
      [col, id, JSON.stringify(next), now],
    );
    await bump(conn, col, now);
    await conn.commit();
    res.json({ ok: true });
  } catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); }
});

// Delete one document
app.delete('/api/:col/:id', async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    if (!checkNames(req, res)) return;
    const now = Date.now();
    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT data FROM documents WHERE collection = ? AND id = ? FOR UPDATE', [req.params.col, req.params.id]);
    const prev = rows.length ? JSON.parse(rows[0].data) : null;
    if (!canDelete(req.auth, req.params.col, prev)) {
      await conn.rollback();
      return res.status(403).json({ error: 'not allowed' });
    }
    await conn.query('DELETE FROM documents WHERE collection = ? AND id = ?', [req.params.col, req.params.id]);
    await bump(conn, req.params.col, now);
    await conn.commit();
    res.json({ ok: true });
  } catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); }
});

function deepMerge(target, src) {
  const out = { ...target };
  for (const [k, v] of Object.entries(src)) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])
      ? deepMerge(out[k], v)
      : v;
  }
  return out;
}

// Serve the built React app (dist/) with SPA fallback
const dist = path.join(__dirname, 'dist');
app.use(express.static(dist, {
  setHeaders(res, filePath) {
    if (filePath.includes(`${path.sep}assets${path.sep}`)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else {
      // index.html, sw.js, manifest: always revalidate so updates reach every device
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
}));
app.get(/^(?!\/api\/).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));

app.use((err, req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'server error' });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Game Maniac server on port ${port}`));
