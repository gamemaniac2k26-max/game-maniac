import type { GamePlay, PaymentMode, PaymentRecord, SaleLine, Session, SessionStatus } from '../types'
import { normalizeSessionType, saleLinesTotal } from '../types'

function toMillis(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (value && typeof value === 'object') {
    const v = value as { seconds?: number; nanoseconds?: number; toMillis?: () => number }
    if (typeof v.toMillis === 'function') return v.toMillis()
    if (typeof v.seconds === 'number') {
      return v.seconds * 1000 + Math.floor((v.nanoseconds || 0) / 1e6)
    }
  }
  return Date.now()
}

function padTime(value: string): string {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!match) return value.trim()
  return `${match[1].padStart(2, '0')}:${match[2]}`
}

function mapStatus(raw: string): SessionStatus {
  const key = raw.trim().toLowerCase()
  if (key === 'paid') return 'Paid'
  if (key === 'credit') return 'Credit'
  return 'Pending'
}

function mapPayment(raw: string): PaymentMode {
  const key = raw.trim().toLowerCase()
  if (key === 'upi' || key === 'online') return 'UPI'
  if (key === 'card') return 'Card'
  if (key === 'split') return 'Split'
  return 'Cash'
}

function normalizeGames(raw: unknown): GamePlay[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const list = raw
    .filter((g) => g && typeof g === 'object' && String((g as GamePlay).name || '').trim())
    .map((g) => {
      const v = g as GamePlay
      return {
        name: String(v.name).trim(),
        startedAt: v.startedAt != null ? Number(v.startedAt) || null : null,
        endedAt: v.endedAt != null ? Number(v.endedAt) || null : null,
      }
    })
  return list.length ? list : undefined
}

function normalizePayments(raw: unknown): PaymentRecord[] | undefined {
  if (!Array.isArray(raw)) return undefined
  return raw
    .filter((p) => p && typeof p === 'object' && Number((p as PaymentRecord).amount) > 0)
    .map((p, i) => {
      const v = p as PaymentRecord
      return {
        id: String(v.id || `p${i}`),
        date: String(v.date || ''),
        at: Number(v.at) || 0,
        amount: Math.round(Number(v.amount) * 100) / 100,
        mode: v.mode === 'UPI' ? 'UPI' : 'Cash',
        by: v.by ? String(v.by) : undefined,
        carried: v.carried ? true : undefined,
      }
    })
}

/** Map Game Maniac mobile docs + web docs into one Session shape. */
export function normalizeRemoteSession(id: string, raw: Record<string, unknown>): Session {
  const drinkLines = Array.isArray(raw.drinkLines) ? (raw.drinkLines as SaleLine[]) : []
  const foodLines = Array.isArray(raw.foodLines) ? (raw.foodLines as SaleLine[]) : []
  return {
    id,
    date: String(raw.date || raw.dateKey || ''),
    name: String(raw.name || ''),
    type: normalizeSessionType(String(raw.type || 'Solo')),
    console: String(raw.console || ''),
    startTime: padTime(String(raw.startTime || '')),
    endTime: padTime(String(raw.endTime || '')),
    price: Number(raw.price) || 0,
    drinkLines,
    foodLines,
    drinks: Boolean(raw.released)
      ? Number(raw.drinks) || 0
      : saleLinesTotal(drinkLines) || Number(raw.drinks) || 0,
    chips: Number(raw.chips) || 0,
    food: Boolean(raw.released)
      ? Number(raw.food) || 0
      : saleLinesTotal(foodLines) || Number(raw.food) || 0,
    paymentMode: mapPayment(String(raw.paymentMode || raw.modeOfPayment || 'Cash')),
    status: mapStatus(String(raw.status || 'Pending')),
    pending: Number(raw.pending) || 0,
    credit: Number(raw.credit) || 0,
    cashPaid: raw.cashPaid != null ? Number(raw.cashPaid) || 0 : undefined,
    upiPaid: raw.upiPaid != null ? Number(raw.upiPaid) || 0 : undefined,
    alreadyPaid: raw.alreadyPaid != null ? Number(raw.alreadyPaid) || 0 : undefined,
    game: String(raw.game || ''),
    phone: raw.phone ? String(raw.phone).trim() || undefined : undefined,
    games: normalizeGames(raw.games),
    payments: normalizePayments(raw.payments),
    friends: String(raw.friends || ''),
    groupId: raw.groupId ? String(raw.groupId) : null,
    released: Boolean(raw.released),
    pausedAt: raw.pausedAt != null ? Number(raw.pausedAt) || null : null,
    pausedMs: Number(raw.pausedMs) || 0,
    createdAt: toMillis(raw.createdAt),
    updatedAt: toMillis(raw.updatedAt),
  }
}

/** Fields written so mobile + web both understand the doc. */
export function sessionToFirestore(session: Session): Record<string, unknown> {
  const { id: _id, ...rest } = session
  return {
    ...rest,
    date: session.date,
    dateKey: session.date,
    paymentMode: session.paymentMode,
    modeOfPayment:
      session.paymentMode === 'UPI'
        ? 'Online'
        : session.paymentMode === 'Split'
          ? 'Split'
          : session.paymentMode,
    cashPaid: session.cashPaid ?? null,
    upiPaid: session.upiPaid ?? null,
    alreadyPaid: session.alreadyPaid ?? null,
    pausedAt: session.pausedAt ?? null,
    pausedMs: session.pausedMs || 0,
    drinkLines: session.drinkLines || [],
    foodLines: session.foodLines || [],
  }
}
