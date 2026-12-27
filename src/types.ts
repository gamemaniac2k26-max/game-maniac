export type SessionType = 'Solo' | '2 Player' | '3 Player' | '4 Player'

/** Labels / legacy Duo·Squad·Party → current type values */
export function normalizeSessionType(raw: string): SessionType {
  const key = raw.trim()
  if (key === '2 Player' || key === 'Duo') return '2 Player'
  if (key === '3 Player' || key === 'Squad') return '3 Player'
  if (key === '4 Player' || key === 'Party') return '4 Player'
  return 'Solo'
}

export function sessionTypeLabel(type: string): string {
  return normalizeSessionType(type)
}
export type PaymentMode = 'Cash' | 'UPI' | 'Card' | 'Split'
export type SessionStatus = 'Paid' | 'Pending' | 'Credit'

export type InventoryCategory = 'drink' | 'food'

export interface InventoryItem {
  id: string
  name: string
  category: InventoryCategory
  /** Food menu section e.g. Pizza, Burgers, Maggie */
  menuGroup?: string
  buyPrice: number
  sellPrice: number
  stock: number
  active: boolean
  createdAt: number
  updatedAt: number
}

export type InventoryItemInput = Omit<InventoryItem, 'id' | 'createdAt' | 'updatedAt'>

/** Snapshot of an item sold on a session (frozen prices). */
export interface SaleLine {
  itemId: string
  name: string
  category: InventoryCategory
  qty: number
  sellPrice: number
  buyPrice: number
}

/** One payment received for an entry (part or full). Kept as a history. */
export type PaymentMethod = 'Cash' | 'UPI'
export interface PaymentRecord {
  id: string
  /** Café day the money was received (yyyy-MM-dd) — may be later than the visit. */
  date: string
  /** Epoch ms when it was recorded. */
  at: number
  amount: number
  mode: PaymentMethod
  /** Who took the payment (Admin or employee name). */
  by?: string
  /** True for amounts carried over from before payment history existed. */
  carried?: boolean
}

/** A game played during an entry. startedAt/endedAt are set when switching games live. */
export interface GamePlay {
  name: string
  startedAt?: number | null
  endedAt?: number | null
}

export interface Session {
  id: string
  date: string // yyyy-MM-dd
  name: string
  /** Optional customer phone (admin-only; hidden from employee accounts by the server). */
  phone?: string
  type: SessionType
  console: string
  startTime: string
  endTime: string
  price: number
  drinks: number
  chips: number
  food: number
  drinkLines: SaleLine[]
  foodLines: SaleLine[]
  paymentMode: PaymentMode
  status: SessionStatus
  pending: number
  credit: number
  /** Split collect: cash portion when Paid (optional). */
  cashPaid?: number
  /** Split collect: UPI portion when Paid (optional). */
  upiPaid?: number
  /** Amount already received before final Cash/UPI collect (optional). */
  alreadyPaid?: number
  game: string
  /** Games played (one or more). `game` keeps the names joined for older screens/exports. */
  games?: GamePlay[]
  /** Payment history. When absent, payments are derived from status/cash/UPI fields. */
  payments?: PaymentRecord[]
  friends: string
  groupId: string | null
  /** Set when staff taps End — frees the system even if clock already hit endTime. */
  released?: boolean
  /** Epoch ms when pause started; null/undefined = not paused. */
  pausedAt?: number | null
  /** Accumulated completed pause duration in ms. */
  pausedMs?: number
  createdAt: number
  updatedAt: number
}

export interface AppSettings {
  shopName: string
  pin: string
  consoles: string[]
  types: SessionType[]
  paymentModes: PaymentMode[]
  /** Games available to pick on entries (managed in Settings → Setup). */
  games?: string[]
}

export type SessionInput = Omit<Session, 'id' | 'createdAt' | 'updatedAt'>

export type BookingKind = 'solo' | 'group'

/** One reserved system slot — own start/end (like group entry stations). */
export interface BookingStation {
  id: string
  console: string
  startTime: string
  endTime: string
}

export interface Booking {
  id: string
  date: string
  name: string
  phone: string
  /** Primary system (always set; first of stations/consoles). */
  console: string
  /** All reserved systems. Solo = [console]. Group = 2+ systems. */
  consoles: string[]
  /** Per-system time windows. Preferred over shared start/end. */
  stations: BookingStation[]
  kind: BookingKind
  /** Optional friends list for group bookings. */
  friends: string
  /** Legacy / summary: first station start (kept for older clients). */
  startTime: string
  /** Legacy / summary: first station end. */
  endTime: string
  note: string
  createdAt: number
  updatedAt: number
}

export type BookingInput = Omit<Booking, 'id' | 'createdAt' | 'updatedAt'>

export function bookingStations(
  booking: Pick<Booking, 'stations' | 'console' | 'consoles' | 'startTime' | 'endTime'>,
): BookingStation[] {
  const raw = booking.stations || []
  if (raw.length) {
    return raw.map((s, i) => ({
      id: s.id || `station-${i}`,
      console: (s.console || '').trim(),
      startTime: s.startTime || booking.startTime || '',
      endTime: s.endTime || booking.endTime || '',
    })).filter((s) => s.console)
  }
  const list = bookingConsoles(booking)
  return list.map((consoleName, i) => ({
    id: `legacy-${i}-${consoleName}`,
    console: consoleName,
    startTime: booking.startTime || '',
    endTime: booking.endTime || '',
  }))
}

export function bookingConsoles(
  booking: Pick<Booking, 'console' | 'consoles' | 'stations'>,
): string[] {
  if (booking.stations?.length) {
    const fromStations = booking.stations.map((s) => (s.console || '').trim()).filter(Boolean)
    if (fromStations.length) return fromStations
  }
  const list = (booking.consoles || []).map((c) => c.trim()).filter(Boolean)
  if (list.length) return list
  return booking.console ? [booking.console] : []
}

/** Shop operating expense (rent, stock, utilities, etc.). */
export type ExpensePaymentMode = 'Cash' | 'UPI'

export interface Expense {
  id: string
  date: string // yyyy-MM-dd
  title: string
  /** Optional group e.g. Rent, Stock, Salary, Utilities */
  category: string
  amount: number
  paymentMode: ExpensePaymentMode
  /** Bank / account used for the payment (esp. UPI). */
  bank: string
  note: string
  createdAt: number
  updatedAt: number
}

export type ExpenseInput = Omit<Expense, 'id' | 'createdAt' | 'updatedAt'>

/** Manual fund top-up or withdrawal (locked Fund screen). */
export type FundEntryKind = 'add' | 'remove'

export interface FundEntry {
  id: string
  date: string // yyyy-MM-dd
  title: string
  amount: number
  kind: FundEntryKind
  note: string
  createdAt: number
  updatedAt: number
}

export type FundEntryInput = Omit<FundEntry, 'id' | 'createdAt' | 'updatedAt'>

/** Saved customer for name autocomplete + loyalty reports. */
export interface Customer {
  id: string
  name: string
  nameKey: string
  /** Optional phone (admin-only). */
  phone?: string
  lastVisitAt: number
  createdAt: number
  updatedAt: number
}

export interface StationLine {
  id: string
  console: string
  startTime: string
  endTime: string
  price: number
  game: string
}

export interface GroupBundle {
  groupId: string
  name: string
  friends: string
  type: SessionType
  paymentMode: PaymentMode
  status: SessionStatus
  pending: number
  credit: number
  drinks: number
  chips: number
  food: number
  drinkLines: SaleLine[]
  foodLines: SaleLine[]
  sessions: Session[]
  total: number
  playTotal: number
}

export const FOOD_MARGIN = 0.2 // 20% profit on food selling price

export function sessionTotal(s: Pick<Session, 'price' | 'drinks' | 'chips' | 'food'>): number {
  return (s.price || 0) + (s.drinks || 0) + (s.chips || 0) + (s.food || 0)
}

export function saleLinesTotal(lines: SaleLine[] | undefined): number {
  return (lines || []).reduce((sum, line) => sum + line.qty * line.sellPrice, 0)
}

export function saleLinesProfit(lines: SaleLine[] | undefined): number {
  return (lines || []).reduce(
    (sum, line) => sum + line.qty * (line.sellPrice - line.buyPrice),
    0,
  )
}

export function drinkProfitPercent(buyPrice: number, sellPrice: number): number {
  if (!buyPrice) return 0
  return ((sellPrice - buyPrice) / buyPrice) * 100
}

export function foodBuyFromSell(sellPrice: number): number {
  return Math.round(sellPrice * (1 - FOOD_MARGIN) * 100) / 100
}

export function buildGroups(sessions: Session[]): GroupBundle[] {
  const map = new Map<string, Session[]>()
  for (const session of sessions) {
    if (!session.groupId) continue
    const list = map.get(session.groupId) || []
    list.push(session)
    map.set(session.groupId, list)
  }

  return Array.from(map.entries())
    .map(([groupId, members]) => {
      const sorted = [...members].sort((a, b) => a.createdAt - b.createdAt)
      const primary = sorted[0]
      const playTotal = sorted.reduce((sum, s) => sum + (s.price || 0), 0)
      const drinkLines = sorted.flatMap((s) => s.drinkLines || [])
      const foodLines = sorted.flatMap((s) => s.foodLines || [])
      // Prefer line totals so Drinks/Food never fall through as a vague “extras” sum
      const drinksFromLines = saleLinesTotal(drinkLines)
      const foodFromLines = saleLinesTotal(foodLines)
      const drinks =
        drinksFromLines > 0
          ? drinksFromLines
          : sorted.reduce((sum, s) => sum + (s.drinks || 0), 0)
      const food =
        foodFromLines > 0 ? foodFromLines : sorted.reduce((sum, s) => sum + (s.food || 0), 0)
      const chips = sorted.reduce((sum, s) => sum + (s.chips || 0), 0)
      const total = playTotal + drinks + chips + food
      return {
        groupId,
        name: primary.name,
        friends: primary.friends || '',
        type: normalizeSessionType(primary.type),
        paymentMode: primary.paymentMode,
        status: primary.status,
        pending: sorted.reduce((sum, s) => sum + (s.pending || 0), 0),
        credit: sorted.reduce((sum, s) => sum + (s.credit || 0), 0),
        drinks,
        chips,
        food,
        drinkLines,
        foodLines,
        sessions: sorted,
        total,
        playTotal,
      }
    })
    .sort((a, b) => (a.sessions[0]?.createdAt || 0) - (b.sessions[0]?.createdAt || 0))
}
