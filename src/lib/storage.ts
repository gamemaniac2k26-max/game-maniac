import type { Unsubscribe } from './apiDb'
import type {
  AppSettings,
  Booking,
  Customer,
  Expense,
  FundEntry,
  InventoryItem,
  SaleLine,
  Session,
} from '../types'
import {
  customerIdFromName,
  customerNameKey,
  isValidCustomerName,
  touchCustomerFromSession,
} from './customers'
import { DEFAULT_SETTINGS } from './defaults'
import { getDb, isFirebaseConfigured } from './firebase'
import { normalizeRemoteSession, sessionToFirestore } from './sessionNormalize'

const SESSIONS_KEY = 'gz_sessions'
const BOOKINGS_KEY = 'gz_bookings'
const INVENTORY_KEY = 'gz_inventory'
const EXPENSES_KEY = 'gz_expenses'
const FUND_ENTRIES_KEY = 'gz_fund_entries'
const SETTINGS_KEY = 'gz_settings'
const CUSTOMERS_KEY = 'gz_customers'

function readLocalSessions(): Session[] {
  try {
    return JSON.parse(localStorage.getItem(SESSIONS_KEY) || '[]') as Session[]
  } catch {
    return []
  }
}

function writeLocalSessions(sessions: Session[]) {
  localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions))
}

function migrateTypes(types: string[] | undefined): AppSettings['types'] {
  const mapped = (types || DEFAULT_SETTINGS.types).map((t) => {
    if (t === 'Duo') return '2 Player'
    if (t === 'Squad') return '3 Player'
    if (t === 'Party') return '4 Player'
    return t
  })
  const allowed = new Set(DEFAULT_SETTINGS.types)
  const next = mapped.filter((t): t is AppSettings['types'][number] => allowed.has(t as AppSettings['types'][number]))
  return next.length ? (next as AppSettings['types']) : DEFAULT_SETTINGS.types
}

function mergeSettings(partial: Partial<AppSettings> | null | undefined): AppSettings {
  const merged = { ...DEFAULT_SETTINGS, ...(partial || {}) }
  return { ...merged, types: migrateTypes(merged.types) }
}

function readLocalSettings(): AppSettings {
  try {
    return mergeSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') as Partial<AppSettings>)
  } catch {
    return DEFAULT_SETTINGS
  }
}

function writeLocalSettings(settings: AppSettings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
}

function readLocalBookings(): Booking[] {
  try {
    return JSON.parse(localStorage.getItem(BOOKINGS_KEY) || '[]') as Booking[]
  } catch {
    return []
  }
}

function writeLocalBookings(bookings: Booking[]) {
  localStorage.setItem(BOOKINGS_KEY, JSON.stringify(bookings))
}

function readLocalInventory(): InventoryItem[] {
  try {
    return JSON.parse(localStorage.getItem(INVENTORY_KEY) || '[]') as InventoryItem[]
  } catch {
    return []
  }
}

function writeLocalInventory(items: InventoryItem[]) {
  localStorage.setItem(INVENTORY_KEY, JSON.stringify(items))
}

function readLocalExpenses(): Expense[] {
  try {
    return JSON.parse(localStorage.getItem(EXPENSES_KEY) || '[]') as Expense[]
  } catch {
    return []
  }
}

function writeLocalExpenses(expenses: Expense[]) {
  localStorage.setItem(EXPENSES_KEY, JSON.stringify(expenses))
}

function readLocalFundEntries(): FundEntry[] {
  try {
    return JSON.parse(localStorage.getItem(FUND_ENTRIES_KEY) || '[]') as FundEntry[]
  } catch {
    return []
  }
}

function writeLocalFundEntries(entries: FundEntry[]) {
  localStorage.setItem(FUND_ENTRIES_KEY, JSON.stringify(entries))
}

function normalizeFundEntry(raw: FundEntry): FundEntry {
  return {
    ...raw,
    title: String(raw.title || '').trim(),
    note: String(raw.note || '').trim(),
    amount: Math.max(0, Number(raw.amount) || 0),
    kind: raw.kind === 'remove' ? 'remove' : 'add',
    date: String(raw.date || ''),
    createdAt: Number(raw.createdAt) || Date.now(),
    updatedAt: Number(raw.updatedAt) || Date.now(),
  }
}

function sortFundEntries(rows: FundEntry[]): FundEntry[] {
  return [...rows].sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date)
    return b.createdAt - a.createdAt
  })
}

function normalizeExpense(raw: Expense): Expense {
  return {
    ...raw,
    title: String(raw.title || '').trim(),
    category: String(raw.category || '').trim(),
    amount: Number(raw.amount) || 0,
    paymentMode: raw.paymentMode === 'UPI' ? 'UPI' : 'Cash',
    bank: String(raw.bank || '').trim(),
    note: String(raw.note || '').trim(),
    date: String(raw.date || ''),
    createdAt: Number(raw.createdAt) || Date.now(),
    updatedAt: Number(raw.updatedAt) || Date.now(),
  }
}

function sortExpenses(rows: Expense[]): Expense[] {
  return [...rows].sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date)
    return b.createdAt - a.createdAt
  })
}

function readLocalCustomers(): Customer[] {
  try {
    return JSON.parse(localStorage.getItem(CUSTOMERS_KEY) || '[]') as Customer[]
  } catch {
    return []
  }
}

function writeLocalCustomers(customers: Customer[]) {
  localStorage.setItem(CUSTOMERS_KEY, JSON.stringify(customers))
}

async function upsertCustomerRecord(sessionLike: {
  name: string
  phone?: string
  createdAt?: number
  updatedAt?: number
}): Promise<void> {
  const name = sessionLike.name?.trim()
  if (!isValidCustomerName(name || '')) return
  const id = customerIdFromName(name)
  if (!id) return
  const fake = {
    name,
    createdAt: sessionLike.createdAt || Date.now(),
    updatedAt: sessionLike.updatedAt || Date.now(),
  } as Session

  if (!isFirebaseConfigured) {
    const all = readLocalCustomers()
    const key = customerNameKey(name)
    const existing = all.find((c) => c.nameKey === key || c.id === id)
    const touched = touchCustomerFromSession(existing, fake)
    if (!touched) return
    const next = sessionLike.phone ? { ...touched, phone: sessionLike.phone } : touched
    const idx = all.findIndex((c) => c.id === next.id)
    if (idx >= 0) all[idx] = next
    else all.push(next)
    writeLocalCustomers(all)
    window.dispatchEvent(new Event('gz-customers'))
    return
  }

  const db = await getDb()
  if (!db) return
  // One merge write — no extra read.
  const { doc, setDoc } = await import('./apiDb')
  const now = Date.now()
  await setDoc(
    doc(db, 'customers', id),
    {
      id,
      name,
      nameKey: customerNameKey(name),
      lastVisitAt: sessionLike.updatedAt || now,
      updatedAt: now,
      // Only set when given, so a blank never wipes a saved number
      ...(sessionLike.phone ? { phone: sessionLike.phone } : {}),
    },
    { merge: true },
  )
}

async function upsertCustomerFromSession(session: Session): Promise<void> {
  await upsertCustomerRecord(session)
}

function sortValidCustomers(list: Customer[]): Customer[] {
  return list
    .filter((c) => isValidCustomerName(c.name || ''))
    .sort((a, b) => (b.lastVisitAt || 0) - (a.lastVisitAt || 0))
}

/** Delete junk customers like "-" that were created from blank/invalid names. */
export async function purgeInvalidCustomers(): Promise<number> {
  if (!isFirebaseConfigured) {
    const all = readLocalCustomers()
    const valid = all.filter((c) => isValidCustomerName(c.name || ''))
    const removed = all.length - valid.length
    if (removed > 0) {
      writeLocalCustomers(valid)
      window.dispatchEvent(new Event('gz-customers'))
    }
    return removed
  }

  const db = await getDb()
  if (!db) return 0
  const { collection, deleteDoc, getDocs } = await import('./apiDb')
  const snap = await getDocs(collection(db, 'customers'))
  let removed = 0
  await Promise.all(
    snap.docs.map(async (d) => {
      const data = d.data() as Omit<Customer, 'id'>
      const name = data.name || d.id
      if (isValidCustomerName(name)) return
      await deleteDoc(d.ref)
      removed += 1
    }),
  )
  return removed
}

export function subscribeCustomers(
  onData: (customers: Customer[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) {
    const emit = () => onData(sortValidCustomers(readLocalCustomers()))
    // Drop "-" / junk once, then seed only if empty
    void purgeInvalidCustomers().then(() => {
      emit()
      if (readLocalCustomers().filter((c) => isValidCustomerName(c.name || '')).length === 0) {
        const seeded = new Map<string, Customer>()
        for (const s of readLocalSessions()) {
          const id = customerIdFromName(s.name)
          if (!id) continue
          const next = touchCustomerFromSession(seeded.get(id), s)
          if (next) seeded.set(next.id, next)
        }
        if (seeded.size) {
          writeLocalCustomers(Array.from(seeded.values()))
          emit()
        }
      }
    })
    const handler = () => emit()
    window.addEventListener('gz-customers', handler)
    window.addEventListener('storage', handler)
    return () => {
      window.removeEventListener('gz-customers', handler)
      window.removeEventListener('storage', handler)
    }
  }

  let unsub: Unsubscribe = () => {}
  let cancelled = false
  let purged = false
  void (async () => {
    try {
      const db = await getDb()
      if (!db || cancelled) return
      if (!purged) {
        purged = true
        // Cleanup is admin-only on the server; never block loading customers on it
        await purgeInvalidCustomers().catch(() => 0)
      }
      const { collection, onSnapshot } = await import('./apiDb')
      unsub = onSnapshot(
        collection(db, 'customers'),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Customer, 'id'>) }))
          onData(sortValidCustomers(list))
        },
        (err) => onError?.(err),
      )
    } catch (err) {
      onError?.(err instanceof Error ? err : new Error('Failed to load customers'))
    }
  })()
  return () => {
    cancelled = true
    unsub()
  }
}

/** Load sessions for a date range (inclusive yyyy-MM-dd). */
export async function loadSessionsInRange(startDate: string, endDate: string): Promise<Session[]> {
  if (!isFirebaseConfigured) {
    return readLocalSessions()
      .filter((s) => s.date >= startDate && s.date <= endDate)
      .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
  }
  const db = await getDb()
  if (!db) return []
  const { collection, getDocs, query, where } = await import('./apiDb')
  const byDate = query(
    collection(db, 'sessions'),
    where('date', '>=', startDate),
    where('date', '<=', endDate),
  )
  const snap = await getDocs(byDate)
  const map = new Map<string, Session>()
  for (const d of snap.docs) {
    map.set(d.id, normalizeRemoteSession(d.id, d.data() as Record<string, unknown>))
  }
  // Also merge dateKey-only docs if any fall in range
  try {
    const byKey = query(
      collection(db, 'sessions'),
      where('dateKey', '>=', startDate),
      where('dateKey', '<=', endDate),
    )
    const keySnap = await getDocs(byKey)
    for (const d of keySnap.docs) {
      map.set(d.id, normalizeRemoteSession(d.id, d.data() as Record<string, unknown>))
    }
  } catch {
    // Index may be missing; date query is enough for web-created docs
  }
  return Array.from(map.values()).sort(
    (a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt,
  )
}

/** Load every entry (admin reports). */
export async function loadAllSessions(): Promise<Session[]> {
  if (!isFirebaseConfigured) {
    return readLocalSessions().sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
  }
  const db = await getDb()
  if (!db) return []
  const { collection, getDocs } = await import('./apiDb')
  const snap = await getDocs(collection(db, 'sessions'))
  return snap.docs
    .map((d) => normalizeRemoteSession(d.id, d.data() as Record<string, unknown>))
    .filter((s) => s.date)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
}

/** One-shot: seed customers collection from known session names. */
export async function seedCustomersFromSessions(sessions: Session[]): Promise<number> {
  let count = 0
  const seen = new Set<string>()
  for (const session of sessions) {
    if (!isValidCustomerName(session.name || '')) continue
    const key = customerNameKey(session.name || '')
    if (!key || seen.has(key)) continue
    seen.add(key)
    await upsertCustomerFromSession(session)
    count += 1
  }
  return count
}

export async function saveCustomer(customer: Customer): Promise<void> {
  const name = customer.name.trim()
  if (!isValidCustomerName(name)) return
  const row: Customer = {
    ...customer,
    name,
    nameKey: customerNameKey(name),
    updatedAt: Date.now(),
  }
  if (!isFirebaseConfigured) {
    const all = readLocalCustomers()
    const idx = all.findIndex((c) => c.id === row.id)
    if (idx >= 0) all[idx] = row
    else all.push(row)
    writeLocalCustomers(all)
    window.dispatchEvent(new Event('gz-customers'))
    return
  }
  const db = await getDb()
  if (!db) return
  const { doc, setDoc } = await import('./apiDb')
  await setDoc(doc(db, 'customers', row.id), row, { merge: true })
}

export async function removeCustomer(id: string): Promise<void> {
  if (!isFirebaseConfigured) {
    writeLocalCustomers(readLocalCustomers().filter((c) => c.id !== id))
    window.dispatchEvent(new Event('gz-customers'))
    return
  }
  const db = await getDb()
  if (!db) return
  const { deleteDoc, doc } = await import('./apiDb')
  await deleteDoc(doc(db, 'customers', id))
}

/** Rename a saved customer. Keeps the same id so history links stay stable. */
export async function renameCustomer(id: string, nextName: string): Promise<Customer | null> {
  const name = nextName.trim()
  if (!isValidCustomerName(name)) return null

  if (!isFirebaseConfigured) {
    const all = readLocalCustomers()
    const idx = all.findIndex((c) => c.id === id)
    if (idx < 0) return null
    const updated: Customer = {
      ...all[idx],
      name,
      nameKey: customerNameKey(name),
      updatedAt: Date.now(),
    }
    all[idx] = updated
    writeLocalCustomers(all)
    window.dispatchEvent(new Event('gz-customers'))
    return updated
  }

  const db = await getDb()
  if (!db) return null
  const { doc, getDoc, setDoc } = await import('./apiDb')
  const ref = doc(db, 'customers', id)
  const snap = await getDoc(ref)
  if (!snap.exists()) return null
  const existing = snap.data() as Omit<Customer, 'id'>
  const updated: Customer = {
    ...existing,
    id,
    name,
    nameKey: customerNameKey(name),
    updatedAt: Date.now(),
  }
  await setDoc(ref, updated, { merge: true })
  return updated
}

export function getStorageMode(): 'cloud' | 'local' {
  return isFirebaseConfigured ? 'cloud' : 'local'
}

export function subscribeSessions(
  date: string,
  onData: (sessions: Session[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) {
    const emit = () =>
      onData(readLocalSessions().filter((s) => s.date === date).sort((a, b) => a.createdAt - b.createdAt))
    emit()
    const handler = () => emit()
    window.addEventListener('gz-sessions', handler)
    window.addEventListener('storage', handler)
    return () => {
      window.removeEventListener('gz-sessions', handler)
      window.removeEventListener('storage', handler)
    }
  }

  let unsubs: Unsubscribe[] = []
  let cancelled = false

  void (async () => {
    try {
      const db = await getDb()
      if (!db || cancelled) return
      const { collection, onSnapshot, query, where } = await import('./apiDb')
      // Mobile app stores dateKey; web stores date. Listen to both.
      const byDate = query(collection(db, 'sessions'), where('date', '==', date))
      const byDateKey = query(collection(db, 'sessions'), where('dateKey', '==', date))
      const mapDate = new Map<string, Session>()
      const mapKey = new Map<string, Session>()
      const publish = () => {
        const merged = new Map<string, Session>()
        for (const [id, s] of mapDate) merged.set(id, s)
        for (const [id, s] of mapKey) merged.set(id, s)
        onData(
          Array.from(merged.values()).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)),
        )
      }

      unsubs = [
        onSnapshot(
          byDate,
          (snap) => {
            mapDate.clear()
            for (const d of snap.docs) {
              mapDate.set(d.id, normalizeRemoteSession(d.id, d.data() as Record<string, unknown>))
            }
            publish()
          },
          (err) => onError?.(err),
        ),
        onSnapshot(
          byDateKey,
          (snap) => {
            mapKey.clear()
            for (const d of snap.docs) {
              mapKey.set(d.id, normalizeRemoteSession(d.id, d.data() as Record<string, unknown>))
            }
            publish()
          },
          (err) => onError?.(err),
        ),
      ]
    } catch (err) {
      onError?.(err instanceof Error ? err : new Error('Failed to connect'))
    }
  })()

  return () => {
    cancelled = true
    for (const u of unsubs) u()
  }
}

/** Friendly message for save/load errors. */
export function formatFirebaseError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: string }).code || '')
      : ''
  const message = err instanceof Error ? err.message : String(err || 'Unknown error')
  if (
    code.includes('resource-exhausted') ||
    /resource.?exhausted|quota|exceeded their daily quota/i.test(message)
  ) {
    return 'Server is busy. Please try again in a moment.'
  }
  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    return 'Cannot reach the server. Check the internet connection and try again.'
  }
  return message
}

export async function saveSession(session: Session): Promise<void> {
  if (!isFirebaseConfigured) {
    const all = readLocalSessions()
    const idx = all.findIndex((s) => s.id === session.id)
    if (idx >= 0) all[idx] = session
    else all.push(session)
    writeLocalSessions(all)
    window.dispatchEvent(new Event('gz-sessions'))
    void upsertCustomerFromSession(session).catch(() => {})
    return
  }
  const db = await getDb()
  if (!db) return
  const { doc, setDoc } = await import('./apiDb')
  try {
    await setDoc(doc(db, 'sessions', session.id), sessionToFirestore(session))
  } catch (err) {
    throw new Error(formatFirebaseError(err))
  }
  // Never block end/save on customer autocomplete bookkeeping
  void upsertCustomerFromSession(session).catch(() => {})
}

export async function removeSession(id: string): Promise<void> {
  if (!isFirebaseConfigured) {
    writeLocalSessions(readLocalSessions().filter((s) => s.id !== id))
    window.dispatchEvent(new Event('gz-sessions'))
    return
  }
  const db = await getDb()
  if (!db) return
  const { deleteDoc, doc } = await import('./apiDb')
  await deleteDoc(doc(db, 'sessions', id))
}

export function subscribeSettings(
  onData: (settings: AppSettings) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) {
    const emit = () => onData(readLocalSettings())
    emit()
    const handler = () => emit()
    window.addEventListener('gz-settings', handler)
    return () => window.removeEventListener('gz-settings', handler)
  }

  let unsub: Unsubscribe = () => {}
  let cancelled = false

  void (async () => {
    try {
      const db = await getDb()
      if (!db || cancelled) return
      const { doc, onSnapshot } = await import('./apiDb')
      unsub = onSnapshot(
        doc(db, 'meta', 'settings'),
        (snap) => {
          if (!snap.exists()) {
            onData(DEFAULT_SETTINGS)
            return
          }
          onData(mergeSettings(snap.data() as Partial<AppSettings>))
        },
        (err) => onError?.(err),
      )
    } catch (err) {
      onError?.(err instanceof Error ? err : new Error('Failed to connect'))
    }
  })()

  return () => {
    cancelled = true
    unsub()
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  if (!isFirebaseConfigured) {
    writeLocalSettings(settings)
    window.dispatchEvent(new Event('gz-settings'))
    return
  }
  const db = await getDb()
  if (!db) return
  const { doc, setDoc } = await import('./apiDb')
  await setDoc(doc(db, 'meta', 'settings'), settings)
}

export function subscribeBookings(
  date: string,
  onData: (bookings: Booking[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) {
    const emit = () =>
      onData(readLocalBookings().filter((b) => b.date === date).sort((a, b) => a.createdAt - b.createdAt))
    emit()
    const handler = () => emit()
    window.addEventListener('gz-bookings', handler)
    window.addEventListener('storage', handler)
    return () => {
      window.removeEventListener('gz-bookings', handler)
      window.removeEventListener('storage', handler)
    }
  }

  let unsub: Unsubscribe = () => {}
  let cancelled = false

  void (async () => {
    try {
      const db = await getDb()
      if (!db || cancelled) return
      const { collection, onSnapshot, query, where } = await import('./apiDb')
      const q = query(collection(db, 'bookings'), where('date', '==', date))
      unsub = onSnapshot(
        q,
        (snap) => {
          const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Booking, 'id'>) }))
          rows.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
          onData(rows)
        },
        (err) => onError?.(err),
      )
    } catch (err) {
      onError?.(err instanceof Error ? err : new Error('Failed to connect'))
    }
  })()

  return () => {
    cancelled = true
    unsub()
  }
}

export async function saveBooking(booking: Booking): Promise<void> {
  if (!isFirebaseConfigured) {
    const all = readLocalBookings()
    const idx = all.findIndex((b) => b.id === booking.id)
    if (idx >= 0) all[idx] = booking
    else all.push(booking)
    writeLocalBookings(all)
    window.dispatchEvent(new Event('gz-bookings'))
    void upsertCustomerRecord(booking).catch(() => {})
    return
  }
  const db = await getDb()
  if (!db) return
  const { doc, setDoc } = await import('./apiDb')
  const { id, ...data } = booking
  try {
    await setDoc(doc(db, 'bookings', id), data)
  } catch (err) {
    throw new Error(formatFirebaseError(err))
  }
  void upsertCustomerRecord(booking).catch(() => {})
}

export async function removeBooking(id: string): Promise<void> {
  if (!isFirebaseConfigured) {
    writeLocalBookings(readLocalBookings().filter((b) => b.id !== id))
    window.dispatchEvent(new Event('gz-bookings'))
    return
  }
  const db = await getDb()
  if (!db) return
  const { deleteDoc, doc } = await import('./apiDb')
  await deleteDoc(doc(db, 'bookings', id))
}

export function subscribeInventory(
  onData: (items: InventoryItem[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) {
    const emit = () =>
      onData(readLocalInventory().sort((a, b) => a.name.localeCompare(b.name)))
    emit()
    const handler = () => emit()
    window.addEventListener('gz-inventory', handler)
    window.addEventListener('storage', handler)
    return () => {
      window.removeEventListener('gz-inventory', handler)
      window.removeEventListener('storage', handler)
    }
  }

  let unsub: Unsubscribe = () => {}
  let cancelled = false

  void (async () => {
    try {
      const db = await getDb()
      if (!db || cancelled) return
      const { collection, onSnapshot } = await import('./apiDb')
      unsub = onSnapshot(
        collection(db, 'inventory'),
        (snap) => {
          const rows = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<InventoryItem, 'id'>),
          }))
          rows.sort((a, b) => a.name.localeCompare(b.name))
          onData(rows)
        },
        (err) => onError?.(err),
      )
    } catch (err) {
      onError?.(err instanceof Error ? err : new Error('Failed to connect'))
    }
  })()

  return () => {
    cancelled = true
    unsub()
  }
}

export async function saveInventoryItem(item: InventoryItem): Promise<void> {
  if (!isFirebaseConfigured) {
    const all = readLocalInventory()
    const idx = all.findIndex((i) => i.id === item.id)
    if (idx >= 0) all[idx] = item
    else all.push(item)
    writeLocalInventory(all)
    window.dispatchEvent(new Event('gz-inventory'))
    return
  }
  const db = await getDb()
  if (!db) return
  const { doc, setDoc } = await import('./apiDb')
  const { id, ...data } = item
  await setDoc(doc(db, 'inventory', id), data)
}

export async function removeInventoryItem(id: string): Promise<void> {
  if (!isFirebaseConfigured) {
    writeLocalInventory(readLocalInventory().filter((i) => i.id !== id))
    window.dispatchEvent(new Event('gz-inventory'))
    return
  }
  const db = await getDb()
  if (!db) return
  const { deleteDoc, doc } = await import('./apiDb')
  await deleteDoc(doc(db, 'inventory', id))
}

/** Replace all food items with the seeded café menu. Keeps drinks. */
export async function replaceFoodMenu(items: InventoryItem[]): Promise<void> {
  if (!isFirebaseConfigured) {
    const drinks = readLocalInventory().filter((i) => i.category !== 'food')
    writeLocalInventory([...drinks, ...items])
    window.dispatchEvent(new Event('gz-inventory'))
    return
  }
  const db = await getDb()
  if (!db) return
  const { collection, deleteDoc, doc, getDocs, query, setDoc, where } = await import('./apiDb')
  const snap = await getDocs(query(collection(db, 'inventory'), where('category', '==', 'food')))
  await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)))
  await Promise.all(
    items.map(async (item) => {
      const { id, ...data } = item
      await setDoc(doc(db, 'inventory', id), data)
    }),
  )
}

/** Adjust drink stock by delta (negative = sold). */
export async function adjustInventoryStock(id: string, delta: number): Promise<void> {
  if (!isFirebaseConfigured) {
    const all = readLocalInventory()
    const idx = all.findIndex((i) => i.id === id)
    if (idx < 0) return
    all[idx] = {
      ...all[idx],
      stock: Math.max(0, (all[idx].stock || 0) + delta),
      updatedAt: Date.now(),
    }
    writeLocalInventory(all)
    window.dispatchEvent(new Event('gz-inventory'))
    return
  }
  const db = await getDb()
  if (!db) return
  const { doc, getDoc, setDoc } = await import('./apiDb')
  const ref = doc(db, 'inventory', id)
  const snap = await getDoc(ref)
  if (!snap.exists()) return
  const data = snap.data() as Omit<InventoryItem, 'id'>
  await setDoc(ref, {
    ...data,
    stock: Math.max(0, (data.stock || 0) + delta),
    updatedAt: Date.now(),
  })
}

/**
 * Apply drink stock changes when sale lines change.
 * deltaQty = newQty - oldQty; stock changes by -deltaQty.
 */
export async function applyDrinkStockChanges(
  previous: SaleLine[] | undefined,
  next: SaleLine[] | undefined,
): Promise<void> {
  const qty = (lines: SaleLine[] | undefined) => {
    const map = new Map<string, number>()
    for (const line of lines || []) {
      if (line.category !== 'drink' || !line.itemId) continue
      map.set(line.itemId, (map.get(line.itemId) || 0) + (line.qty || 0))
    }
    return map
  }
  const before = qty(previous)
  const after = qty(next)
  const ids = new Set([...before.keys(), ...after.keys()])
  for (const id of ids) {
    const deltaSold = (after.get(id) || 0) - (before.get(id) || 0)
    if (deltaSold === 0) continue
    await adjustInventoryStock(id, -deltaSold)
  }
}

export function subscribeExpenses(
  onData: (expenses: Expense[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) {
    const emit = () => onData(sortExpenses(readLocalExpenses().map(normalizeExpense)))
    emit()
    const handler = () => emit()
    window.addEventListener('gz-expenses', handler)
    window.addEventListener('storage', handler)
    return () => {
      window.removeEventListener('gz-expenses', handler)
      window.removeEventListener('storage', handler)
    }
  }

  let unsub: Unsubscribe = () => {}
  let cancelled = false

  void (async () => {
    try {
      const db = await getDb()
      if (!db || cancelled) return
      const { collection, onSnapshot } = await import('./apiDb')
      unsub = onSnapshot(
        collection(db, 'expenses'),
        (snap) => {
          const rows = snap.docs.map((d) =>
            normalizeExpense({ id: d.id, ...(d.data() as Omit<Expense, 'id'>) }),
          )
          onData(sortExpenses(rows))
        },
        (err) => onError?.(err),
      )
    } catch (err) {
      onError?.(err instanceof Error ? err : new Error('Failed to connect'))
    }
  })()

  return () => {
    cancelled = true
    unsub()
  }
}

export async function saveExpense(expense: Expense): Promise<void> {
  const row = normalizeExpense(expense)
  if (!isFirebaseConfigured) {
    const all = readLocalExpenses()
    const idx = all.findIndex((e) => e.id === row.id)
    if (idx >= 0) all[idx] = row
    else all.push(row)
    writeLocalExpenses(all)
    window.dispatchEvent(new Event('gz-expenses'))
    return
  }
  const db = await getDb()
  if (!db) return
  const { doc, setDoc } = await import('./apiDb')
  const { id, ...data } = row
  await setDoc(doc(db, 'expenses', id), data)
}

export async function removeExpense(id: string): Promise<void> {
  if (!isFirebaseConfigured) {
    writeLocalExpenses(readLocalExpenses().filter((e) => e.id !== id))
    window.dispatchEvent(new Event('gz-expenses'))
    return
  }
  const db = await getDb()
  if (!db) return
  const { deleteDoc, doc } = await import('./apiDb')
  await deleteDoc(doc(db, 'expenses', id))
}

export async function loadExpensesInRange(
  startDate: string,
  endDate: string,
): Promise<Expense[]> {
  if (!isFirebaseConfigured) {
    return sortExpenses(
      readLocalExpenses()
        .map(normalizeExpense)
        .filter((e) => e.date >= startDate && e.date <= endDate),
    )
  }
  const db = await getDb()
  if (!db) return []
  const { collection, getDocs, query, where } = await import('./apiDb')
  const q = query(
    collection(db, 'expenses'),
    where('date', '>=', startDate),
    where('date', '<=', endDate),
  )
  const snap = await getDocs(q)
  return sortExpenses(
    snap.docs.map((d) => normalizeExpense({ id: d.id, ...(d.data() as Omit<Expense, 'id'>) })),
  )
}

export function subscribeFundEntries(
  onData: (entries: FundEntry[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) {
    const emit = () => onData(sortFundEntries(readLocalFundEntries().map(normalizeFundEntry)))
    emit()
    const handler = () => emit()
    window.addEventListener('gz-fund-entries', handler)
    window.addEventListener('storage', handler)
    return () => {
      window.removeEventListener('gz-fund-entries', handler)
      window.removeEventListener('storage', handler)
    }
  }

  let unsub: Unsubscribe = () => {}
  let cancelled = false

  void (async () => {
    try {
      const db = await getDb()
      if (!db || cancelled) return
      const { collection, onSnapshot } = await import('./apiDb')
      unsub = onSnapshot(
        collection(db, 'fundEntries'),
        (snap) => {
          const rows = snap.docs.map((d) =>
            normalizeFundEntry({ id: d.id, ...(d.data() as Omit<FundEntry, 'id'>) }),
          )
          onData(sortFundEntries(rows))
        },
        (err) => onError?.(err),
      )
    } catch (err) {
      onError?.(err instanceof Error ? err : new Error('Failed to connect'))
    }
  })()

  return () => {
    cancelled = true
    unsub()
  }
}

export async function saveFundEntry(entry: FundEntry): Promise<void> {
  const row = normalizeFundEntry(entry)
  if (!isFirebaseConfigured) {
    const all = readLocalFundEntries()
    const idx = all.findIndex((e) => e.id === row.id)
    if (idx >= 0) all[idx] = row
    else all.push(row)
    writeLocalFundEntries(all)
    window.dispatchEvent(new Event('gz-fund-entries'))
    return
  }
  const db = await getDb()
  if (!db) return
  const { doc, setDoc } = await import('./apiDb')
  const { id, ...data } = row
  await setDoc(doc(db, 'fundEntries', id), data)
}

export async function removeFundEntry(id: string): Promise<void> {
  if (!isFirebaseConfigured) {
    writeLocalFundEntries(readLocalFundEntries().filter((e) => e.id !== id))
    window.dispatchEvent(new Event('gz-fund-entries'))
    return
  }
  const db = await getDb()
  if (!db) return
  const { deleteDoc, doc } = await import('./apiDb')
  await deleteDoc(doc(db, 'fundEntries', id))
}

export function exportAllLocal(): string {
  return JSON.stringify(
    {
      settings: readLocalSettings(),
      sessions: readLocalSessions(),
      bookings: readLocalBookings(),
      inventory: readLocalInventory(),
      expenses: readLocalExpenses(),
      fundEntries: readLocalFundEntries(),
    },
    null,
    2,
  )
}

async function pushBundleToCloud(data: {
  settings?: AppSettings
  sessions?: Session[]
  bookings?: Booking[]
  inventory?: InventoryItem[]
  expenses?: Expense[]
  fundEntries?: FundEntry[]
}): Promise<void> {
  const db = await getDb()
  if (!db) return
  const { doc, setDoc } = await import('./apiDb')
  if (data.settings) {
    await setDoc(doc(db, 'meta', 'settings'), data.settings)
  }
  for (const session of data.sessions || []) {
    await setDoc(doc(db, 'sessions', session.id), sessionToFirestore(session))
  }
  for (const booking of data.bookings || []) {
    const { id, ...rest } = booking
    await setDoc(doc(db, 'bookings', id), rest)
  }
  for (const item of data.inventory || []) {
    const { id, ...rest } = item
    await setDoc(doc(db, 'inventory', id), rest)
  }
  for (const expense of data.expenses || []) {
    const row = normalizeExpense(expense)
    const { id, ...rest } = row
    await setDoc(doc(db, 'expenses', id), rest)
  }
  for (const entry of data.fundEntries || []) {
    const row = normalizeFundEntry(entry)
    const { id, ...rest } = row
    await setDoc(doc(db, 'fundEntries', id), rest)
  }
}

export async function importAllLocal(raw: string): Promise<void> {
  const data = JSON.parse(raw) as {
    settings?: AppSettings
    sessions?: Session[]
    bookings?: Booking[]
    inventory?: InventoryItem[]
    expenses?: Expense[]
    fundEntries?: FundEntry[]
  }
  if (data.settings) writeLocalSettings(data.settings)
  if (data.sessions) writeLocalSessions(data.sessions)
  if (data.bookings) writeLocalBookings(data.bookings)
  if (data.inventory) writeLocalInventory(data.inventory)
  if (data.expenses) writeLocalExpenses(data.expenses.map(normalizeExpense))
  if (data.fundEntries) writeLocalFundEntries(data.fundEntries.map(normalizeFundEntry))
  if (isFirebaseConfigured) {
    await pushBundleToCloud(data)
  }
  window.dispatchEvent(new Event('gz-sessions'))
  window.dispatchEvent(new Event('gz-settings'))
  window.dispatchEvent(new Event('gz-bookings'))
  window.dispatchEvent(new Event('gz-inventory'))
  window.dispatchEvent(new Event('gz-expenses'))
  window.dispatchEvent(new Event('gz-fund-entries'))
}

const MIGRATE_FLAG = 'gz_local_merged_to_cloud_v2'

/** Upload this browser's localStorage entries to the server (merge by id). */
export async function migrateLocalToCloudIfNeeded(): Promise<{
  migrated: boolean
  sessions: number
  bookings: number
  inventory: number
  expenses: number
  fundEntries: number
}> {
  const empty = {
    migrated: false,
    sessions: 0,
    bookings: 0,
    inventory: 0,
    expenses: 0,
    fundEntries: 0,
  }
  if (!isFirebaseConfigured) return empty
  if (localStorage.getItem(MIGRATE_FLAG) === '1') return empty

  const sessions = readLocalSessions()
  const bookings = readLocalBookings()
  const inventory = readLocalInventory()
  const expenses = readLocalExpenses()
  const fundEntries = readLocalFundEntries()
  const settings = readLocalSettings()
  if (
    !sessions.length &&
    !bookings.length &&
    !inventory.length &&
    !expenses.length &&
    !fundEntries.length
  ) {
    localStorage.setItem(MIGRATE_FLAG, '1')
    return empty
  }

  await pushBundleToCloud({ settings, sessions, bookings, inventory, expenses, fundEntries })
  localStorage.setItem(MIGRATE_FLAG, '1')
  return {
    migrated: true,
    sessions: sessions.length,
    bookings: bookings.length,
    inventory: inventory.length,
    expenses: expenses.length,
    fundEntries: fundEntries.length,
  }
}
