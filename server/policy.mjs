// Data access rules per role. Admin: unrestricted (unchanged behaviour).
// Employee: operational data only. Financial collections (expenses, fundEntries, …),
// admin settings (PIN), purchase costs (buyPrice) and past-days history are blocked here,
// on the server, so they cannot be reached by calling the API directly.

import { ROLE_ADMIN } from './auth.mjs';

/** India Standard Time (no DST). The café day starts at 6 AM, like the app. */
const TZ_OFFSET_MIN = Number(process.env.BUSINESS_TZ_OFFSET_MIN ?? 330);
const DAY_START_HOUR = 6;

/** How far employees can see / change, in café days relative to today. */
const SESSION_WINDOW = { before: 1, after: 1 }; // yesterday (past-midnight carry-over) → tomorrow
const BOOKING_WINDOW = { before: 1, after: 90 }; // bookings can be made ahead

function cafeDayKey(offsetDays = 0, now = Date.now()) {
  const local = new Date(now + TZ_OFFSET_MIN * 60000 - DAY_START_HOUR * 3600000);
  local.setUTCDate(local.getUTCDate() + offsetDays);
  return local.toISOString().slice(0, 10);
}

function inWindow(date, win) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  return date >= cafeDayKey(-win.before) && date <= cafeDayKey(win.after);
}

const docDate = (data) => (data && (data.date || data.dateKey)) || '';

const withoutPhone = (data) => {
  if (!data || typeof data !== 'object' || !('phone' in data)) return data;
  const { phone: _phone, ...rest } = data;
  return rest;
};

function stripLineCosts(lines) {
  return Array.isArray(lines) ? lines.map((l) => (l && typeof l === 'object' ? { ...l, buyPrice: 0 } : l)) : lines;
}

/**
 * Employee rules. Any collection not listed here is completely blocked for employees
 * (expenses, fundEntries, consoles, and anything added later).
 */
const EMPLOYEE = {
  sessions: {
    read: (doc) => inWindow(docDate(doc.data), SESSION_WINDOW),
    view: (data) => withoutPhone({ ...data, drinkLines: stripLineCosts(data.drinkLines), foodLines: stripLineCosts(data.foodLines) }),
    write: true,
    canWrite: (next, prev) => inWindow(docDate(next), SESSION_WINDOW) && (!prev || inWindow(docDate(prev), SESSION_WINDOW)),
    del: (prev) => inWindow(docDate(prev), SESSION_WINDOW),
  },
  bookings: {
    read: (doc) => inWindow(docDate(doc.data), BOOKING_WINDOW),
    write: true,
    canWrite: (next, prev) => inWindow(docDate(next), BOOKING_WINDOW) && (!prev || inWindow(docDate(prev), BOOKING_WINDOW)),
    del: (prev) => inWindow(docDate(prev), BOOKING_WINDOW),
  },
  customers: {
    read: () => true,
    // Customer phone numbers are admin-only
    view: (data) => withoutPhone(data),
    write: true,
    canWrite: () => true,
    del: () => false,
  },
  inventory: {
    read: () => true,
    view: (data) => ({ ...data, buyPrice: 0 }),
    // Selling a drink lowers stock; nothing else about an item may change.
    write: 'stock-only',
    del: () => false,
  },
  meta: {
    read: (doc) => doc.id === 'settings',
    view: (data) => {
      const { pin: _pin, ...rest } = data || {};
      return rest;
    },
    write: false,
    del: () => false,
  },
};

const isAdmin = (auth) => auth?.role === ROLE_ADMIN;

export function canReadCollection(auth, col) {
  return isAdmin(auth) || !!EMPLOYEE[col];
}

/** Filter + redact a list of {id, data} for this user. */
export function filterDocs(auth, col, docs) {
  if (isAdmin(auth)) return docs;
  const rule = EMPLOYEE[col];
  if (!rule) return [];
  return docs.filter((d) => rule.read(d)).map((d) => (rule.view ? { id: d.id, data: rule.view(d.data) } : d));
}

/** Returns the redacted doc, or null if this user may not see it. */
export function viewDoc(auth, col, doc) {
  const out = filterDocs(auth, col, [doc]);
  return out[0] || null;
}

/**
 * Decide what an employee write becomes. Returns { ok: true, data } with the document
 * to store, or { ok: false, status, error }.
 * `prev` is the stored document (or null), `next` is what the request wants to store.
 */
export async function prepareWrite(auth, col, id, next, prev, helpers) {
  if (isAdmin(auth)) return { ok: true, data: next };
  const rule = EMPLOYEE[col];
  if (!rule || !rule.write) return { ok: false, status: 403, error: 'not allowed' };

  if (rule.write === 'stock-only') {
    if (!prev) return { ok: false, status: 403, error: 'not allowed' };
    const stock = Number(next.stock);
    if (!Number.isFinite(stock) || stock < 0) return { ok: false, status: 400, error: 'invalid stock' };
    return { ok: true, data: { ...prev, stock: Math.floor(stock), updatedAt: Date.now() } };
  }

  if (!rule.canWrite(next, prev)) return { ok: false, status: 403, error: 'outside the allowed dates' };

  // Employees never see phone numbers; a blank phone on save keeps the stored one
  if ((col === 'sessions' || col === 'customers') && prev?.phone && !String(next.phone || '').trim()) {
    next = { ...next, phone: prev.phone };
  }

  if (col === 'sessions') {
    // Employees never see purchase costs (buyPrice is sent as 0). Put the real cost back
    // so the admin's profit reports stay correct.
    const data = { ...next };
    for (const key of ['drinkLines', 'foodLines']) {
      if (!Array.isArray(data[key])) continue;
      const prevLines = Array.isArray(prev?.[key]) ? prev[key] : [];
      data[key] = await Promise.all(data[key].map(async (line) => {
        if (!line || typeof line !== 'object') return line;
        const old = prevLines.find((p) => p && p.itemId && p.itemId === line.itemId && Number(p.buyPrice) > 0);
        if (old) return { ...line, buyPrice: Number(old.buyPrice) };
        const item = line.itemId ? await helpers.getDoc('inventory', line.itemId) : null;
        if (item && Number(item.buyPrice) > 0) return { ...line, buyPrice: Number(item.buyPrice) };
        return { ...line, buyPrice: Number(line.buyPrice) || 0 };
      }));
    }
    return { ok: true, data };
  }
  return { ok: true, data: next };
}

export function canDelete(auth, col, prev) {
  if (isAdmin(auth)) return true;
  const rule = EMPLOYEE[col];
  if (!rule) return false;
  if (!prev) return true; // deleting something that does not exist is harmless
  return !!rule.del(prev);
}

export const _test = { cafeDayKey, inWindow };
