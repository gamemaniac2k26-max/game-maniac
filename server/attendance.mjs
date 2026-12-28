// Staff attendance (punch in / lunch out / lunch in / punch out) and pay settings.
// Employees: punch for themselves (server clock only) and see their own times, hours and leave count.
// Admin: sees everyone, sets salary / hours / weekly off / leaves, edits punches, marks leave,
// adjusts leaves and pay per month. Salary data is never sent to employees.
//
// Stored in the documents table:
//   attendance/<userId>_<YYYY-MM-DD>  { userId, date, punchIn, lunchOut, lunchIn, punchOut, status, note, edits[] }
//   staffPay/<userId>                 { salary, dailyHours, weeklyOff, leavesPerMonth }
//   payAdjust/<userId>_<YYYY-MM>      { leaveAdjust, items: [{ label, amount }], note }

import { ROLE_ADMIN, ROLE_EMPLOYEE, requireAdmin } from './auth.mjs';

const TZ_OFFSET_MIN = Number(process.env.BUSINESS_TZ_OFFSET_MIN ?? 330);
const DAY_START_HOUR = 6;
const MAX_SHIFT_MS = 20 * 3600000; // an open shift older than this is not continued

const COL_ATT = 'attendance';
const COL_PAY = 'staffPay';
const COL_ADJ = 'payAdjust';

const STEPS = ['punchIn', 'lunchOut', 'lunchIn', 'punchOut'];
const ACTION_FIELD = { in: 'punchIn', lunchOut: 'lunchOut', lunchIn: 'lunchIn', out: 'punchOut' };
const STATUSES = new Set(['present', 'half', 'leave', 'absent', 'off']);

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;

export const ATTENDANCE_COLLECTIONS = [COL_ATT, COL_PAY, COL_ADJ];

export function cafeDate(now = Date.now()) {
  return new Date(now + TZ_OFFSET_MIN * 60000 - DAY_START_HOUR * 3600000).toISOString().slice(0, 10);
}

/** Day of week (0 = Sunday) of a YYYY-MM-DD date. */
export function weekday(date) {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

const isWeekend = (date) => {
  const d = weekday(date);
  return d === 0 || d === 6;
};

async function getDoc(pool, col, id) {
  const [rows] = await pool.query('SELECT data FROM documents WHERE collection = ? AND id = ?', [col, id]);
  return rows.length ? JSON.parse(rows[0].data) : null;
}

async function putDoc(pool, col, id, data) {
  const now = Date.now();
  await pool.query(
    'INSERT INTO documents (collection, id, data, updated_at) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = VALUES(updated_at)',
    [col, id, JSON.stringify(data), now],
  );
  await pool.query(
    'INSERT INTO collection_versions (collection, version) VALUES (?, ?) ON DUPLICATE KEY UPDATE version = GREATEST(version + 1, VALUES(version))',
    [col, now],
  );
}

async function delDoc(pool, col, id) {
  await pool.query('DELETE FROM documents WHERE collection = ? AND id = ?', [col, id]);
}

async function listMonth(pool, col, prefix) {
  const [rows] = await pool.query('SELECT id, data FROM documents WHERE collection = ? AND id LIKE ?', [col, `${prefix}%`]);
  return rows.map((r) => JSON.parse(r.data));
}

function publicDay(rec) {
  if (!rec) return null;
  const { edits: _edits, ...rest } = rec;
  return { ...rest, edited: Array.isArray(rec.edits) && rec.edits.length > 0 };
}

/** Which punches are possible now. Lunch can be skipped (punch in → punch out). */
export function allowedActions(rec) {
  if (!rec || !rec.punchIn) return ['in'];
  if (rec.punchOut) return [];
  if (rec.lunchOut && !rec.lunchIn) return ['lunchIn'];
  if (rec.lunchIn) return ['out'];
  return ['lunchOut', 'out'];
}

/** The record an employee is currently on: an open shift (not punched out) from the last 20 h, else today's. */
async function currentRecord(pool, userId, now) {
  const today = cafeDate(now);
  const yesterday = cafeDate(now - 24 * 3600000);
  const todayRec = await getDoc(pool, COL_ATT, `${userId}_${today}`);
  if (todayRec && todayRec.punchIn) return todayRec;
  const prev = await getDoc(pool, COL_ATT, `${userId}_${yesterday}`);
  if (prev && prev.punchIn && !prev.punchOut && now - prev.punchIn < MAX_SHIFT_MS) return prev;
  return todayRec || { userId, date: today };
}

const num = (v, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

function cleanPay(body) {
  const salary = num(body.salary, 0, 10_000_000);
  const dailyHours = num(body.dailyHours, 1, 24);
  const leavesPerMonth = num(body.leavesPerMonth, 0, 31);
  const weeklyOff = body.weeklyOff === null || body.weeklyOff === '' || body.weeklyOff === undefined ? null : num(body.weeklyOff, 0, 6);
  if (salary === null || dailyHours === null || leavesPerMonth === null) return null;
  if (body.weeklyOff !== null && body.weeklyOff !== '' && body.weeklyOff !== undefined && weeklyOff === null) return null;
  const startDate = body.startDate ? String(body.startDate) : null;
  if (startDate !== null && !DATE.test(startDate)) return null;
  return { salary, dailyHours, leavesPerMonth, weeklyOff, startDate };
}

function cleanAdjust(body) {
  const leaveAdjust = num(body.leaveAdjust ?? 0, -31, 31);
  if (leaveAdjust === null) return null;
  const items = Array.isArray(body.items) ? body.items : [];
  const clean = [];
  for (const it of items.slice(0, 50)) {
    const amount = num(it && it.amount, -10_000_000, 10_000_000);
    const label = String((it && it.label) || '').trim().slice(0, 80);
    if (amount === null || !label) return null;
    clean.push({ label, amount });
  }
  return { leaveAdjust, items: clean, note: String(body.note || '').slice(0, 300) };
}

const timeOrNull = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 1e12 ? Math.round(n) : undefined; // undefined = invalid
};

async function employeeExists(pool, id) {
  const [rows] = await pool.query('SELECT id FROM app_users WHERE id = ? AND role = ?', [id, ROLE_EMPLOYEE]);
  return rows.length > 0;
}

export function registerAttendanceRoutes(app, pool) {
  const employeeOnly = (req, res, next) => {
    if (!req.auth || req.auth.role !== ROLE_EMPLOYEE) return res.status(403).json({ error: 'staff accounts only' });
    next();
  };

  // ---- Employee: own status and month (no pay figures) ----
  app.get('/api/staff/me', employeeOnly, async (req, res, next) => {
    try {
      const now = Date.now();
      const month = MONTH.test(String(req.query.month || '')) ? String(req.query.month) : cafeDate(now).slice(0, 7);
      const userId = req.auth.userId;
      const current = await currentRecord(pool, userId, now);
      const days = (await listMonth(pool, COL_ATT, `${userId}_${month}`)).map(publicDay).sort((a, b) => a.date.localeCompare(b.date));
      const pay = await getDoc(pool, COL_PAY, userId);
      const adj = await getDoc(pool, COL_ADJ, `${userId}_${month}`);
      res.json({
        now,
        today: cafeDate(now),
        month,
        current: publicDay(current),
        allowed: allowedActions(current),
        days,
        // Only the leave allowance and hours, never salary
        settings: pay ? { dailyHours: pay.dailyHours, weeklyOff: pay.weeklyOff, leavesPerMonth: pay.leavesPerMonth, startDate: pay.startDate ?? null } : null,
        leaveAdjust: adj ? adj.leaveAdjust || 0 : 0,
      });
    } catch (e) { next(e); }
  });

  app.post('/api/staff/me/punch', employeeOnly, async (req, res, next) => {
    try {
      const action = req.body && req.body.action;
      const field = ACTION_FIELD[action];
      if (!field) return res.status(400).json({ error: 'unknown action' });
      const now = Date.now();
      const userId = req.auth.userId;
      const rec = await currentRecord(pool, userId, now);
      const allowed = allowedActions(rec);
      if (!allowed.includes(action)) {
        const msg = !allowed.length ? 'You have already punched out today.' : rec.lunchOut && !rec.lunchIn ? 'End lunch first (Lunch in).' : 'That punch is not possible now.';
        return res.status(409).json({ error: msg, allowed });
      }
      const updated = { ...rec, userId, date: rec.date || cafeDate(now), [field]: now };
      if (updated.status === 'absent' || updated.status === 'leave') delete updated.status;
      await putDoc(pool, COL_ATT, `${userId}_${updated.date}`, updated);
      res.json({ ok: true, current: publicDay(updated), allowed: allowedActions(updated) });
    } catch (e) { next(e); }
  });

  // ---- Admin ----
  app.get('/api/staff/month', requireAdmin, async (req, res, next) => {
    try {
      const month = String(req.query.month || '');
      if (!MONTH.test(month)) return res.status(400).json({ error: 'month YYYY-MM required' });
      const [users] = await pool.query(
        'SELECT id, username, display_name, active FROM app_users WHERE role = ? ORDER BY display_name',
        [ROLE_EMPLOYEE],
      );
      const [attRows] = await pool.query(
        'SELECT data FROM documents WHERE collection = ? AND JSON_UNQUOTE(JSON_EXTRACT(data, "$.date")) LIKE ?',
        [COL_ATT, `${month}%`],
      );
      const att = attRows.map((r) => JSON.parse(r.data));
      const employees = [];
      for (const u of users) {
        employees.push({
          id: u.id,
          username: u.username,
          displayName: u.display_name,
          active: !!u.active,
          pay: await getDoc(pool, COL_PAY, u.id),
          adjust: await getDoc(pool, COL_ADJ, `${u.id}_${month}`),
          days: att.filter((a) => a.userId === u.id).sort((a, b) => a.date.localeCompare(b.date)),
        });
      }
      const now = Date.now();
      res.json({ now, today: cafeDate(now), month, employees });
    } catch (e) { next(e); }
  });

  app.put('/api/staff/pay/:userId', requireAdmin, async (req, res, next) => {
    try {
      if (!(await employeeExists(pool, req.params.userId))) return res.status(404).json({ error: 'no such employee' });
      const pay = cleanPay(req.body || {});
      if (!pay) return res.status(400).json({ error: 'check salary, hours, weekly off and leaves' });
      await putDoc(pool, COL_PAY, req.params.userId, { ...pay, updatedAt: Date.now() });
      res.json({ ok: true, pay });
    } catch (e) { next(e); }
  });

  app.put('/api/staff/adjust/:userId/:month', requireAdmin, async (req, res, next) => {
    try {
      const { userId, month } = req.params;
      if (!MONTH.test(month)) return res.status(400).json({ error: 'bad month' });
      if (!(await employeeExists(pool, userId))) return res.status(404).json({ error: 'no such employee' });
      const adj = cleanAdjust(req.body || {});
      if (!adj) return res.status(400).json({ error: 'check the leave and pay adjustments' });
      await putDoc(pool, COL_ADJ, `${userId}_${month}`, { ...adj, updatedAt: Date.now() });
      res.json({ ok: true, adjust: adj });
    } catch (e) { next(e); }
  });

  // Edit or clear one day (times, status override, note). Every change is kept in edits[].
  app.put('/api/staff/day/:userId/:date', requireAdmin, async (req, res, next) => {
    try {
      const { userId, date } = req.params;
      if (!DATE.test(date)) return res.status(400).json({ error: 'bad date' });
      if (!(await employeeExists(pool, userId))) return res.status(404).json({ error: 'no such employee' });
      const body = req.body || {};
      const id = `${userId}_${date}`;
      const prev = (await getDoc(pool, COL_ATT, id)) || { userId, date };
      const next = { ...prev, userId, date };
      for (const f of STEPS) {
        if (!(f in body)) continue;
        const t = timeOrNull(body[f]);
        if (t === undefined) return res.status(400).json({ error: `bad time for ${f}` });
        if (t === null) delete next[f]; else next[f] = t;
      }
      const times = STEPS.map((f) => next[f]).filter(Boolean);
      for (let i = 1; i < times.length; i++) if (times[i] < times[i - 1]) return res.status(400).json({ error: 'times must be in order: in, lunch out, lunch in, out' });
      if (next.lunchIn && !next.lunchOut) return res.status(400).json({ error: 'lunch in needs a lunch out' });
      if ((next.lunchOut || next.punchOut) && !next.punchIn) return res.status(400).json({ error: 'punch in time needed' });
      if ('status' in body) {
        const s = body.status === '' || body.status === null ? null : String(body.status);
        if (s !== null && !STATUSES.has(s)) return res.status(400).json({ error: 'bad status' });
        if (s === 'leave' && isWeekend(date)) return res.status(400).json({ error: 'Leave cannot be on Saturday or Sunday.' });
        if (s === null) delete next.status; else next.status = s;
      }
      if ('note' in body) {
        const n = String(body.note || '').trim().slice(0, 200);
        if (n) next.note = n; else delete next.note;
      }
      const changed = {};
      for (const f of [...STEPS, 'status', 'note']) if ((prev[f] ?? null) !== (next[f] ?? null)) changed[f] = { from: prev[f] ?? null, to: next[f] ?? null };
      if (!Object.keys(changed).length) return res.json({ ok: true, day: next });
      const empty = !STEPS.some((f) => next[f]) && !next.status && !next.note;
      if (empty && !(prev.edits || []).length && !STEPS.some((f) => prev[f])) {
        await delDoc(pool, COL_ATT, id);
        return res.json({ ok: true, day: null });
      }
      next.edits = [...(prev.edits || []), { at: Date.now(), by: req.auth.role === ROLE_ADMIN ? 'admin' : req.auth.username, changed }].slice(-50);
      await putDoc(pool, COL_ATT, id, next);
      res.json({ ok: true, day: next });
    } catch (e) { next(e); }
  });
}
