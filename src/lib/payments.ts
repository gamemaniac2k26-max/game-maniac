/**
 * Payment history helpers.
 *
 * A "bill" is one solo entry, or one whole group (all its systems). Payments for a
 * group are stored on its primary (first-created) entry, as before. Entries saved
 * before payment history existed get their payments derived from status / cash / UPI.
 */
import type { PaymentMethod, PaymentMode, PaymentRecord, Session, SessionStatus } from '../types'
import { saleLinesTotal } from '../types'

const round = (n: number) => Math.round(n * 100) / 100

/** Bill amount of one entry (play + drinks + chips + food), like the entry card shows. */
export function entryAmount(s: Session): number {
  // After End, the dialog totals win; otherwise line items (same rule as the dashboard)
  const drinks = s.released ? s.drinks || 0 : saleLinesTotal(s.drinkLines) || s.drinks || 0
  const food = s.released ? s.food || 0 : saleLinesTotal(s.foodLines) || s.food || 0
  return round((s.price || 0) + drinks + (s.chips || 0) + food)
}

/** Amount already paid for a bill when the entry has no payment history yet. */
function legacyPaid(primary: Session, billTotal: number): number {
  if (primary.status === 'Paid') return billTotal
  const owed = primary.status === 'Credit' ? primary.credit || 0 : primary.pending || 0
  if (owed > 0) return Math.max(0, round(billTotal - owed))
  return Math.min(billTotal, Math.max(0, primary.alreadyPaid || 0))
}

function legacyMode(mode: PaymentMode): PaymentMethod {
  return mode === 'UPI' || mode === 'Card' ? 'UPI' : 'Cash'
}

/** Payment history for a bill — real records, or ones derived from older fields. */
export function paymentsFor(primary: Session, billTotal: number): PaymentRecord[] {
  if (primary.payments) return primary.payments
  const paid = legacyPaid(primary, billTotal)
  if (paid <= 0) return []
  const base = { date: primary.date, at: primary.updatedAt || primary.createdAt || 0, carried: true }
  const cash = primary.cashPaid || 0
  const upi = primary.upiPaid || 0
  const already = primary.alreadyPaid || 0
  if (primary.status === 'Paid' && (cash > 0 || upi > 0)) {
    const out: PaymentRecord[] = []
    if (already > 0) out.push({ ...base, id: 'carried-already', amount: round(already), mode: legacyMode(primary.paymentMode) })
    if (cash > 0) out.push({ ...base, id: 'carried-cash', amount: round(cash), mode: 'Cash' })
    if (upi > 0) out.push({ ...base, id: 'carried-upi', amount: round(upi), mode: 'UPI' })
    return out
  }
  return [{ ...base, id: 'carried', amount: paid, mode: legacyMode(primary.paymentMode) }]
}

export interface Bill {
  /** groupId for groups, entry id for solo */
  key: string
  kind: 'solo' | 'group'
  date: string
  name: string
  primary: Session
  sessions: Session[]
  total: number
  payments: PaymentRecord[]
  paid: number
  due: number
  status: SessionStatus
}

function makeBill(sessions: Session[]): Bill {
  const ordered = [...sessions].sort((a, b) => a.createdAt - b.createdAt)
  const primary = ordered[0]
  const total = round(ordered.reduce((sum, s) => sum + entryAmount(s), 0))
  const payments = paymentsFor(primary, total)
  const paid = round(payments.reduce((sum, p) => sum + p.amount, 0))
  const due = primary.status === 'Paid' ? 0 : Math.max(0, round(total - paid))
  return {
    key: primary.groupId || primary.id,
    kind: primary.groupId ? 'group' : 'solo',
    date: primary.date,
    name: primary.name,
    primary,
    sessions: ordered,
    total,
    payments,
    paid,
    due,
    status: primary.status,
  }
}

/** Group entries into bills (solo entry = 1 bill, group = 1 bill). */
export function buildBills(sessions: Session[]): Bill[] {
  const groups = new Map<string, Session[]>()
  const bills: Bill[] = []
  for (const s of sessions) {
    if (s.groupId) {
      const list = groups.get(s.groupId) || []
      list.push(s)
      groups.set(s.groupId, list)
    } else {
      bills.push(makeBill([s]))
    }
  }
  for (const list of groups.values()) bills.push(makeBill(list))
  return bills
}

export function billForSessions(sessions: Session[]): Bill {
  return makeBill(sessions)
}

let counter = 0
function paymentId(): string {
  counter += 1
  return `pay_${Date.now().toString(36)}_${counter}_${Math.random().toString(36).slice(2, 6)}`
}

/**
 * Record a payment on a bill. Returns the updated entries to save
 * (primary carries the history; other group members mirror the status).
 */
export function applyPayment(
  bill: Bill,
  input: { cash: number; upi: number; leaveAs: 'Pending' | 'Credit'; date: string; by: string },
): Session[] {
  const now = Date.now()
  const history = [...bill.payments]
  const cash = Math.max(0, round(input.cash || 0))
  const upi = Math.max(0, round(input.upi || 0))
  if (cash > 0) history.push({ id: paymentId(), date: input.date, at: now, amount: cash, mode: 'Cash', by: input.by })
  if (upi > 0) history.push({ id: paymentId(), date: input.date, at: now, amount: upi, mode: 'UPI', by: input.by })

  const paid = round(history.reduce((sum, p) => sum + p.amount, 0))
  const remaining = Math.max(0, round(bill.total - paid))
  const status: SessionStatus = remaining <= 0.009 ? 'Paid' : input.leaveAs
  const cashTotal = round(history.filter((p) => p.mode === 'Cash').reduce((sum, p) => sum + p.amount, 0))
  const upiTotal = round(history.filter((p) => p.mode === 'UPI').reduce((sum, p) => sum + p.amount, 0))
  const paymentMode: PaymentMode =
    cashTotal > 0 && upiTotal > 0 ? 'Split' : upiTotal > 0 ? 'UPI' : cashTotal > 0 ? 'Cash' : bill.primary.paymentMode || 'Cash'

  return bill.sessions.map((s, i) => {
    const isPrimary = i === 0
    return {
      ...s,
      status,
      paymentMode,
      payments: isPrimary ? history : undefined,
      // Older screens/reports read these totals
      alreadyPaid: 0,
      cashPaid: isPrimary ? cashTotal : 0,
      upiPaid: isPrimary ? upiTotal : 0,
      pending: isPrimary && status === 'Pending' ? remaining : 0,
      credit: isPrimary && status === 'Credit' ? remaining : 0,
      updatedAt: now,
    }
  })
}

/** Money received on a café day (by payment date), across all entries. */
export function receivedOn(bills: Bill[], from: string, to: string = from) {
  let cash = 0
  let upi = 0
  let forOlder = 0
  for (const bill of bills) {
    for (const p of bill.payments) {
      if (!p.date || p.date < from || p.date > to) continue
      if (p.mode === 'UPI') upi += p.amount
      else cash += p.amount
      if (bill.date < p.date) forOlder += p.amount
    }
  }
  return { cash: round(cash), upi: round(upi), total: round(cash + upi), forOlder: round(forOlder) }
}
