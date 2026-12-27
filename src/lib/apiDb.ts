/**
 * Small stand-in for the parts of 'firebase/firestore' this app uses.
 * Data lives in MySQL behind our own /api (see server.mjs).
 * Live listeners are replaced by polling a cheap per-collection version number,
 * so screens refresh within a few seconds when another device saves something.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
import { getAuthToken, notifyAuthExpired } from './auth'
export type DocumentData = { [field: string]: any }
export type Unsubscribe = () => void

export interface Db {
  readonly kind: 'api-db'
}

type Filter = [field: string, op: string, value: unknown]

export interface CollectionReference {
  readonly type: 'collection'
  readonly name: string
}

export interface DocumentReference {
  readonly type: 'doc'
  readonly col: string
  readonly id: string
}

export interface Query {
  readonly type: 'query'
  readonly name: string
  readonly filters: Filter[]
}

export interface QueryConstraint {
  readonly filter: Filter
}

export interface DocumentSnapshot {
  readonly id: string
  readonly ref: DocumentReference
  exists(): boolean
  data(): DocumentData | undefined
}

export interface QueryDocumentSnapshot {
  readonly id: string
  readonly ref: DocumentReference
  exists(): boolean
  data(): DocumentData
}

export interface QuerySnapshot {
  readonly docs: QueryDocumentSnapshot[]
  readonly size: number
  readonly empty: boolean
}

const API_BASE = ((import.meta.env.VITE_API_BASE as string | undefined) || '/api').replace(/\/$/, '')
const APP_TOKEN = (import.meta.env.VITE_APP_TOKEN as string | undefined) || ''
const POLL_MS = Number(import.meta.env.VITE_POLL_MS) || 4000

const db: Db = { kind: 'api-db' }
export function getApiDb(): Db {
  return db
}

const enc = encodeURIComponent

async function call<T>(method: string, url: string, body?: unknown): Promise<T | null> {
  const res = await fetch(API_BASE + url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(APP_TOKEN ? { 'x-app-token': APP_TOKEN } : {}),
      ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  })
  if (res.status === 404 && method === 'GET') return null
  if (res.status === 401) {
    notifyAuthExpired()
    throw new Error('Please log in again')
  }
  if (res.status === 403) {
    throw new Error('Not allowed for this account')
  }
  if (!res.ok) {
    throw new Error(`Server error (${res.status}) on ${method} ${url}`)
  }
  return (await res.json()) as T
}

export function collection(_db: Db, name: string): CollectionReference {
  return { type: 'collection', name }
}

export function doc(_db: Db, col: string, id: string): DocumentReference {
  return { type: 'doc', col, id }
}

export function where(field: string, op: string, value: unknown): QueryConstraint {
  return { filter: [field, op, value] }
}

export function query(col: CollectionReference, ...constraints: QueryConstraint[]): Query {
  return { type: 'query', name: col.name, filters: constraints.map((c) => c.filter) }
}

function docSnapshot(ref: DocumentReference, data: DocumentData | null): DocumentSnapshot {
  return {
    id: ref.id,
    ref,
    exists: () => data != null,
    data: () => (data == null ? undefined : data),
  }
}

function querySnapshot(name: string, rows: { id: string; data: DocumentData }[]): QuerySnapshot {
  const docs: QueryDocumentSnapshot[] = rows.map((r) => ({
    id: r.id,
    ref: { type: 'doc', col: name, id: r.id },
    exists: () => true,
    data: () => r.data,
  }))
  return { docs, size: docs.length, empty: docs.length === 0 }
}

async function fetchRows(target: CollectionReference | Query) {
  const filters = target.type === 'query' ? target.filters : []
  const qs = filters.length ? `?where=${enc(JSON.stringify(filters))}` : ''
  const res = await call<{ docs: { id: string; data: DocumentData }[] }>('GET', `/${enc(target.name)}${qs}`)
  return res?.docs || []
}

async function fetchDoc(ref: DocumentReference): Promise<DocumentData | null> {
  const res = await call<{ data: DocumentData }>('GET', `/${enc(ref.col)}/${enc(ref.id)}`)
  return res ? res.data : null
}

export async function getDoc(ref: DocumentReference): Promise<DocumentSnapshot> {
  return docSnapshot(ref, await fetchDoc(ref))
}

export async function getDocs(target: CollectionReference | Query): Promise<QuerySnapshot> {
  return querySnapshot(target.name, await fetchRows(target))
}

export async function setDoc(
  ref: DocumentReference,
  data: DocumentData,
  options?: { merge?: boolean },
): Promise<void> {
  // JSON round-trip drops undefined fields, like Firestore's ignoreUndefinedProperties
  const clean = JSON.parse(JSON.stringify(data)) as DocumentData
  await call('PUT', `/${enc(ref.col)}/${enc(ref.id)}`, { data: clean, merge: !!options?.merge })
  pollNow(ref.col)
}

export async function deleteDoc(ref: DocumentReference): Promise<void> {
  await call('DELETE', `/${enc(ref.col)}/${enc(ref.id)}`)
  pollNow(ref.col)
}

/* ---------- Polling-based listeners (one poller per collection) ---------- */

interface Watcher {
  refresh: () => Promise<void>
  onError?: (err: Error) => void
}

interface Poller {
  version: number | null
  watchers: Set<Watcher>
  timer: ReturnType<typeof setTimeout> | null
  running: boolean
  again: boolean
}

const pollers = new Map<string, Poller>()

function schedule(col: string, p: Poller) {
  if (p.timer) clearTimeout(p.timer)
  if (!p.watchers.size) return
  const delay = typeof document !== 'undefined' && document.hidden ? POLL_MS * 4 : POLL_MS
  p.timer = setTimeout(() => void tick(col), delay)
}

async function tick(col: string, force = false) {
  const p = pollers.get(col)
  if (!p || !p.watchers.size) return
  if (p.running) {
    p.again = true
    return
  }
  p.running = true
  try {
    const res = await call<{ version: number }>('GET', `/${enc(col)}/_version`)
    const version = res?.version ?? 0
    if (force || version !== p.version) {
      p.version = version
      await Promise.all(
        Array.from(p.watchers).map((w) =>
          w.refresh().catch((err) => w.onError?.(err instanceof Error ? err : new Error(String(err)))),
        ),
      )
    }
  } catch (err) {
    const e = err instanceof Error ? err : new Error(String(err))
    for (const w of p.watchers) w.onError?.(e)
  } finally {
    p.running = false
    if (p.again) {
      p.again = false
      void tick(col, true)
    } else {
      schedule(col, p)
    }
  }
}

function pollNow(col: string) {
  if (pollers.has(col)) void tick(col, true)
}

function watch(col: string, watcher: Watcher): Unsubscribe {
  let p = pollers.get(col)
  if (!p) {
    p = { version: null, watchers: new Set(), timer: null, running: false, again: false }
    pollers.set(col, p)
  }
  p.watchers.add(watcher)
  // First load for this listener right away
  void watcher.refresh().catch((err) => watcher.onError?.(err instanceof Error ? err : new Error(String(err))))
  if (!p.timer && !p.running) schedule(col, p)
  return () => {
    const cur = pollers.get(col)
    if (!cur) return
    cur.watchers.delete(watcher)
    if (!cur.watchers.size && cur.timer) {
      clearTimeout(cur.timer)
      cur.timer = null
    }
  }
}

if (typeof document !== 'undefined') {
  // Refresh immediately when the tab comes back into view
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) for (const col of pollers.keys()) void tick(col, true)
  })
}

export function onSnapshot(
  target: CollectionReference | Query,
  onNext: (snap: QuerySnapshot) => void,
  onError?: (err: Error) => void,
): Unsubscribe
export function onSnapshot(
  target: DocumentReference,
  onNext: (snap: DocumentSnapshot) => void,
  onError?: (err: Error) => void,
): Unsubscribe
export function onSnapshot(
  target: CollectionReference | Query | DocumentReference,
  onNext: ((snap: QuerySnapshot) => void) | ((snap: DocumentSnapshot) => void),
  onError?: (err: Error) => void,
): Unsubscribe {
  let active = true
  if (target.type === 'doc') {
    const next = onNext as (snap: DocumentSnapshot) => void
    const unsub = watch(target.col, {
      onError,
      refresh: async () => {
        const data = await fetchDoc(target)
        if (active) next(docSnapshot(target, data))
      },
    })
    return () => {
      active = false
      unsub()
    }
  }
  const next = onNext as (snap: QuerySnapshot) => void
  const unsub = watch(target.name, {
    onError,
    refresh: async () => {
      const rows = await fetchRows(target)
      if (active) next(querySnapshot(target.name, rows))
    },
  })
  return () => {
    active = false
    unsub()
  }
}
