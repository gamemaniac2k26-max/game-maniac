/**
 * Admin report calculations (pure functions over entries, expenses and inventory).
 * Revenue is counted on the visit day; money received is counted on the payment day.
 */
import { addDays, differenceInCalendarDays, endOfMonth, format, parseISO, startOfMonth, subMonths } from 'date-fns'
import type { Expense, InventoryCategory, InventoryItem, SaleLine, Session } from '../types'
import { dayProfitReport } from './analytics'
import { customerNameKey } from './customers'
import { gameKey, gameNames, minutesByGame, playMinutes } from './games'
import { type Bill, buildBills, receivedOn } from './payments'

const round = (n: number) => Math.round(n * 100) / 100
const LOW_STOCK = 5

export interface Period {
  from: string
  to: string
  label: string
}

export type PeriodPreset = 'today' | '7d' | '30d' | 'month' | 'lastMonth' | 'all'

export function presetPeriod(preset: PeriodPreset, today: string): Period {
  const t = parseISO(today)
  const key = (d: Date) => format(d, 'yyyy-MM-dd')
  switch (preset) {
    case 'today':
      return { from: today, to: today, label: 'Today' }
    case '7d':
      return { from: key(addDays(t, -6)), to: today, label: 'Last 7 days' }
    case '30d':
      return { from: key(addDays(t, -29)), to: today, label: 'Last 30 days' }
    case 'lastMonth': {
      const m = subMonths(t, 1)
      return { from: key(startOfMonth(m)), to: key(endOfMonth(m)), label: format(m, 'MMMM yyyy') }
    }
    case 'all':
      return { from: '0000-01-01', to: '9999-12-31', label: 'All time' }
    case 'month':
    default:
      return { from: key(startOfMonth(t)), to: today, label: format(t, 'MMMM yyyy') }
  }
}

export const inPeriod = (date: string, p: Pick<Period, 'from' | 'to'>) => date >= p.from && date <= p.to
export const sessionsIn = (sessions: Session[], p: Pick<Period, 'from' | 'to'>) => sessions.filter((s) => inPeriod(s.date, p))
const playerKey = (name: string) => customerNameKey(name || 'Unknown') || 'unknown'

/* ---------------- Month ---------------- */

export function monthReport(allSessions: Session[], expenses: Expense[], monthKey: string, today: string) {
  const monthStart = `${monthKey}-01`
  const monthEnd = format(endOfMonth(parseISO(monthStart)), 'yyyy-MM-dd')
  const period = { from: monthStart, to: monthEnd }
  const sessions = sessionsIn(allSessions, period)
  const monthExpenses = expenses.filter((e) => e.date.startsWith(monthKey))
  const income = dayProfitReport(sessions)
  const bills = buildBills(allSessions)
  const monthBills = bills.filter((b) => inPeriod(b.date, period))
  const received = receivedOn(bills, monthStart, monthEnd)

  const expenseTotal = round(monthExpenses.reduce((s, e) => s + (e.amount || 0), 0))
  const byCategory = new Map<string, number>()
  for (const e of monthExpenses) {
    const k = (e.category || '').trim() || 'Other'
    byCategory.set(k, (byCategory.get(k) || 0) + (e.amount || 0))
  }

  // Days elapsed this month (for the average), or the full month if it is in the past
  const lastDay = today < monthEnd ? today : monthEnd
  const daysCounted = today < monthStart ? 0 : differenceInCalendarDays(parseISO(lastDay), parseISO(monthStart)) + 1

  const prevKey = format(subMonths(parseISO(monthStart), 1), 'yyyy-MM')
  const prevSessions = allSessions.filter((s) => s.date.startsWith(prevKey))
  const prevRevenue = dayProfitReport(prevSessions).totalRevenue
  // Compare like for like: same number of days of last month
  const prevSameDays = dayProfitReport(
    prevSessions.filter((s) => Number(s.date.slice(8, 10)) <= Math.max(1, daysCounted)),
  ).totalRevenue

  const days: {
    date: string
    entries: number
    players: number
    revenue: number
    cash: number
    upi: number
    dueCreated: number
  }[] = []
  const dayCount = differenceInCalendarDays(parseISO(monthEnd), parseISO(monthStart)) + 1
  for (let i = 0; i < dayCount; i += 1) {
    const date = format(addDays(parseISO(monthStart), i), 'yyyy-MM-dd')
    if (date > today) break
    const daySessions = sessions.filter((s) => s.date === date)
    const r = receivedOn(bills, date)
    days.push({
      date,
      entries: daySessions.length,
      players: new Set(daySessions.map((s) => playerKey(s.name))).size,
      revenue: dayProfitReport(daySessions).totalRevenue,
      cash: r.cash,
      upi: r.upi,
      dueCreated: round(monthBills.filter((b) => b.date === date).reduce((s, b) => s + b.due, 0)),
    })
  }

  const withRevenue = days.filter((d) => d.revenue > 0)
  const best = withRevenue.reduce<(typeof days)[number] | null>((a, d) => (!a || d.revenue > a.revenue ? d : a), null)
  const slowest = withRevenue.reduce<(typeof days)[number] | null>((a, d) => (!a || d.revenue < a.revenue ? d : a), null)

  return {
    monthStart,
    monthEnd,
    revenue: income.totalRevenue,
    grossProfit: income.totalProfit,
    playRevenue: income.playRevenue,
    drinksRevenue: income.drinksRevenue,
    foodRevenue: income.foodRevenue,
    expenseTotal,
    netProfit: round(income.totalProfit - expenseTotal),
    avgPerDay: daysCounted ? round(income.totalRevenue / daysCounted) : 0,
    changeVsLastMonth: prevSameDays > 0 ? round(((income.totalRevenue - prevSameDays) / prevSameDays) * 100) : null,
    prevMonthRevenue: prevRevenue,
    received,
    stillDue: round(monthBills.reduce((s, b) => s + b.due, 0)),
    entries: sessions.length,
    players: new Set(sessions.map((s) => playerKey(s.name))).size,
    expenseByCategory: Array.from(byCategory.entries())
      .map(([name, amount]) => ({ name, amount: round(amount), share: expenseTotal ? Math.round((amount / expenseTotal) * 100) : 0 }))
      .sort((a, b) => b.amount - a.amount),
    days,
    best,
    slowest,
  }
}

/* ---------------- Players ---------------- */

export interface PlayerRow {
  key: string
  name: string
  visits: number
  minutes: number
  spent: number
  paid: number
  due: number
  firstVisit: string
  lastVisit: string
  isNew: boolean
}

export function playersReport(allSessions: Session[], period: Pick<Period, 'from' | 'to'>) {
  const bills = buildBills(allSessions)
  const firstEver = new Map<string, string>()
  const dueNow = new Map<string, number>()
  for (const b of bills) {
    const k = playerKey(b.name)
    const prev = firstEver.get(k)
    if (!prev || b.date < prev) firstEver.set(k, b.date)
    if (b.due > 0) dueNow.set(k, (dueNow.get(k) || 0) + b.due)
  }
  const rows = new Map<string, PlayerRow>()
  for (const b of bills) {
    if (!inPeriod(b.date, period)) continue
    const k = playerKey(b.name)
    const row = rows.get(k) || {
      key: k,
      name: b.name.trim() || 'Unknown',
      visits: 0,
      minutes: 0,
      spent: 0,
      paid: 0,
      due: round(dueNow.get(k) || 0),
      firstVisit: firstEver.get(k) || b.date,
      lastVisit: b.date,
      isNew: inPeriod(firstEver.get(k) || b.date, period),
    }
    row.visits += 1
    // Play time of a group visit = longest system time (same players, several systems)
    row.minutes += Math.max(0, ...b.sessions.map((s) => playMinutes(s)))
    row.spent = round(row.spent + b.total)
    row.paid = round(row.paid + b.paid)
    if (b.date > row.lastVisit) {
      row.lastVisit = b.date
      row.name = b.name.trim() || row.name
    }
    rows.set(k, row)
  }
  const list = Array.from(rows.values()).sort((a, b) => b.spent - a.spent)
  const visits = list.reduce((s, r) => s + r.visits, 0)
  const spent = list.reduce((s, r) => s + r.spent, 0)
  return {
    rows: list,
    unique: list.length,
    newPlayers: list.filter((r) => r.isNew).length,
    returning: list.filter((r) => !r.isNew).length,
    avgSpend: visits ? Math.round(spent / visits) : 0,
    visits,
  }
}

export interface HistoryVisit {
  bill: Bill
  date: string
  systems: string[]
  minutes: number
  games: string[]
  drinks: SaleLine[]
  food: SaleLine[]
  extrasText: string
}

export function playerHistory(allSessions: Session[], key: string) {
  const bills = buildBills(allSessions).filter((b) => playerKey(b.name) === key)
  const visits: HistoryVisit[] = bills
    .map((bill) => {
      const drinks = bill.sessions.flatMap((s) => s.drinkLines || [])
      const food = bill.sessions.flatMap((s) => s.foodLines || [])
      const lineText = [...food, ...drinks].map((l) => `${l.name} ×${l.qty}`)
      const loose: string[] = []
      for (const s of bill.sessions) {
        if (!(s.drinkLines || []).length && s.drinks) loose.push(`Drinks ₹${s.drinks}`)
        if (!(s.foodLines || []).length && s.food) loose.push(`Food ₹${s.food}`)
        if (s.chips) loose.push(`Chips ₹${s.chips}`)
      }
      return {
        bill,
        date: bill.date,
        systems: bill.sessions.map((s) => s.console).filter(Boolean),
        minutes: Math.max(0, ...bill.sessions.map((s) => playMinutes(s))),
        games: Array.from(new Set(bill.sessions.flatMap((s) => gameNames(s)))),
        drinks,
        food,
        extrasText: [...lineText, ...loose].join(', '),
      }
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.bill.primary.createdAt - a.bill.primary.createdAt)
  return {
    name: visits[0]?.bill.name || key,
    visits,
    totalVisits: visits.length,
    minutes: visits.reduce((s, v) => s + v.minutes, 0),
    spent: round(visits.reduce((s, v) => s + v.bill.total, 0)),
    paid: round(visits.reduce((s, v) => s + v.bill.paid, 0)),
    due: round(visits.reduce((s, v) => s + v.bill.due, 0)),
    firstVisit: visits[visits.length - 1]?.date || '',
    lastVisit: visits[0]?.date || '',
  }
}

/* ---------------- Drinks & food ---------------- */

export function itemsReport(
  allSessions: Session[],
  inventory: InventoryItem[],
  period: Pick<Period, 'from' | 'to'>,
  category: InventoryCategory,
) {
  const sessions = sessionsIn(allSessions, period)
  const rows = new Map<string, { id: string; name: string; sold: number; sales: number; profit: number }>()
  let unitemized = 0
  for (const s of sessions) {
    const lines = category === 'drink' ? s.drinkLines || [] : s.foodLines || []
    if (!lines.length) {
      unitemized += category === 'drink' ? s.drinks || 0 : s.food || 0
      continue
    }
    for (const l of lines) {
      const id = l.itemId || l.name
      const row = rows.get(id) || { id, name: l.name, sold: 0, sales: 0, profit: 0 }
      row.sold += l.qty || 0
      row.sales += (l.qty || 0) * (l.sellPrice || 0)
      row.profit += (l.qty || 0) * ((l.sellPrice || 0) - (l.buyPrice || 0))
      rows.set(id, row)
    }
  }
  const items = inventory.filter((i) => i.category === category)
  for (const item of items) {
    if (!rows.has(item.id)) rows.set(item.id, { id: item.id, name: item.name, sold: 0, sales: 0, profit: 0 })
  }
  const list = Array.from(rows.values())
    .map((r) => {
      const item = items.find((i) => i.id === r.id)
      const stock = item ? item.stock || 0 : null
      return {
        ...r,
        name: item?.name || r.name,
        sales: round(r.sales),
        profit: round(r.profit),
        margin: r.sales > 0 ? Math.round((r.profit / r.sales) * 100) : null,
        stock: category === 'drink' ? stock : null,
        low: category === 'drink' && stock != null && item?.active !== false && stock <= LOW_STOCK,
        active: item ? item.active !== false : true,
      }
    })
    .sort((a, b) => b.sold - a.sold || b.sales - a.sales || a.name.localeCompare(b.name))
  const sold = list.reduce((s, r) => s + r.sold, 0)
  const sales = round(list.reduce((s, r) => s + r.sales, 0) + unitemized)
  const profit = round(list.reduce((s, r) => s + r.profit, 0))
  const bestSeller = list.find((r) => r.sold > 0) || null
  const bestProfit = [...list].sort((a, b) => b.profit - a.profit).find((r) => r.profit > 0) || null
  return {
    rows: list,
    sold,
    sales,
    profit,
    unitemized: round(unitemized),
    lowCount: list.filter((r) => r.low).length,
    notSold: list.filter((r) => r.sold === 0 && r.active).length,
    bestSeller,
    bestProfit,
    lowStockLevel: LOW_STOCK,
  }
}

/* ---------------- Systems ---------------- */

export function systemsReport(allSessions: Session[], consoles: string[], period: Pick<Period, 'from' | 'to'>) {
  const sessions = sessionsIn(allSessions, period)
  const map = new Map<string, { console: string; minutes: number; revenue: number; sessions: number }>()
  for (const c of consoles) map.set(c, { console: c, minutes: 0, revenue: 0, sessions: 0 })
  for (const s of sessions) {
    const key = s.console || 'Unknown'
    const row = map.get(key) || { console: key, minutes: 0, revenue: 0, sessions: 0 }
    row.minutes += playMinutes(s)
    row.revenue += s.price || 0
    row.sessions += 1
    map.set(key, row)
  }
  const rows = Array.from(map.values()).sort((a, b) => b.minutes - a.minutes || b.revenue - a.revenue)
  const maxMinutes = Math.max(1, ...rows.map((r) => r.minutes))
  return {
    rows: rows.map((r) => ({ ...r, revenue: round(r.revenue), share: r.minutes / maxMinutes })),
    totalMinutes: rows.reduce((s, r) => s + r.minutes, 0),
    idle: rows.filter((r) => r.sessions === 0).map((r) => r.console),
  }
}

/* ---------------- Games ---------------- */

export function gamesReport(allSessions: Session[], gameList: string[], period: Pick<Period, 'from' | 'to'>) {
  const sessions = sessionsIn(allSessions, period)
  type Row = { name: string; minutes: number; revenue: number; players: Set<string>; sessions: number }
  const map = new Map<string, Row>()
  const keyOf = (n: string) => gameKey(n) || n.trim().toLowerCase()
  const ensure = (name: string) => {
    const k = keyOf(name)
    let row = map.get(k)
    if (!row) {
      row = { name: name.trim(), minutes: 0, revenue: 0, players: new Set(), sessions: 0 }
      map.set(k, row)
    }
    return row
  }
  for (const g of gameList) ensure(g)
  let untaggedMinutes = 0
  let untaggedSessions = 0
  let taggedSessions = 0
  let multiGameSessions = 0
  for (const s of sessions) {
    const mins = minutesByGame(s)
    const total = playMinutes(s)
    if (!mins.size) {
      untaggedMinutes += total
      untaggedSessions += 1
      continue
    }
    taggedSessions += 1
    if (mins.size > 1) multiGameSessions += 1
    const sum = Array.from(mins.values()).reduce((a, b) => a + b, 0) || 1
    for (const [name, m] of mins) {
      const row = ensure(name)
      row.minutes += m
      row.revenue += (s.price || 0) * (m / sum)
      row.players.add(playerKey(s.name))
      row.sessions += 1
    }
  }
  const rows = Array.from(map.values())
    .map((r) => ({
      name: r.name,
      minutes: Math.round(r.minutes),
      revenue: round(r.revenue),
      players: r.players.size,
      sessions: r.sessions,
      inList: gameList.some((g) => keyOf(g) === keyOf(r.name)),
    }))
    .sort((a, b) => b.minutes - a.minutes || b.revenue - a.revenue)
  const totalMinutes = rows.reduce((s, r) => s + r.minutes, 0)
  const played = rows.filter((r) => r.minutes > 0)
  return {
    rows: rows.map((r) => ({ ...r, share: totalMinutes ? r.minutes / totalMinutes : 0 })),
    totalMinutes,
    mostPlayed: played[0] || null,
    topRevenue: [...played].sort((a, b) => b.revenue - a.revenue)[0] || null,
    leastPlayed: played.length > 1 ? played[played.length - 1] : null,
    notPlayed: rows.filter((r) => r.minutes === 0).map((r) => r.name),
    untaggedMinutes,
    untaggedSessions,
    taggedSessions,
    multiGameSessions,
  }
}

/* ---------------- Dues ---------------- */

export function duesReport(allSessions: Session[], today: string) {
  const bills = buildBills(allSessions).filter((b) => b.due > 0.009)
  const rows = bills
    .map((b) => ({
      bill: b,
      key: playerKey(b.name),
      name: b.name.trim() || 'Unknown',
      type: b.status === 'Credit' ? ('Credit' as const) : ('Pending' as const),
      partly: b.paid > 0,
      age: Math.max(0, differenceInCalendarDays(parseISO(today), parseISO(b.date))),
    }))
    .sort((a, b) => b.age - a.age || b.bill.due - a.bill.due)
  const total = round(rows.reduce((s, r) => s + r.bill.due, 0))
  return {
    rows,
    total,
    pending: round(rows.filter((r) => r.type === 'Pending').reduce((s, r) => s + r.bill.due, 0)),
    credit: round(rows.filter((r) => r.type === 'Credit').reduce((s, r) => s + r.bill.due, 0)),
    players: new Set(rows.map((r) => r.key)).size,
    olderThan7: round(rows.filter((r) => r.age > 7).reduce((s, r) => s + r.bill.due, 0)),
  }
}

export function formatMinutes(min: number): string {
  const m = Math.round(min)
  const h = Math.floor(m / 60)
  const r = m % 60
  if (!h) return `${r}m`
  return r ? `${h}h ${r}m` : `${h}h`
}

/* ---------------- Customers (admin) ---------------- */

export interface CustomerRow {
  key: string
  name: string
  phone: string
  visits: number
  minutes: number
  games: { name: string; minutes: number }[]
  spent: number
  due: number
  firstVisit: string
  lastVisit: string
  isNew: boolean
}

/**
 * One row per customer (by name) for the period: phone, visits, total play time,
 * play time per game, spend. Phone comes from the customer record, else the latest entry.
 */
export function customersReport(
  allSessions: Session[],
  customers: { name: string; nameKey?: string; phone?: string }[],
  period: Pick<Period, 'from' | 'to'>,
) {
  const bills = buildBills(allSessions)
  const phoneByKey = new Map<string, string>()
  // Latest entry phone first, then the customer record overrides (edited by admin)
  for (const b of [...bills].sort((a, b2) => a.date.localeCompare(b2.date))) {
    const phone = b.sessions.find((s) => s.phone)?.phone
    if (phone) phoneByKey.set(playerKey(b.name), phone)
  }
  for (const c of customers) {
    if (c.phone) phoneByKey.set(playerKey(c.name), c.phone)
  }
  const firstEver = new Map<string, string>()
  const dueNow = new Map<string, number>()
  for (const b of bills) {
    const k = playerKey(b.name)
    const prev = firstEver.get(k)
    if (!prev || b.date < prev) firstEver.set(k, b.date)
    if (b.due > 0) dueNow.set(k, (dueNow.get(k) || 0) + b.due)
  }

  type Acc = Omit<CustomerRow, 'games'> & { gameMap: Map<string, { name: string; minutes: number }> }
  const rows = new Map<string, Acc>()
  for (const b of bills) {
    if (!inPeriod(b.date, period)) continue
    const k = playerKey(b.name)
    const row: Acc = rows.get(k) || {
      key: k,
      name: b.name.trim() || 'Unknown',
      phone: phoneByKey.get(k) || '',
      visits: 0,
      minutes: 0,
      gameMap: new Map(),
      spent: 0,
      due: round(dueNow.get(k) || 0),
      firstVisit: firstEver.get(k) || b.date,
      lastVisit: b.date,
      isNew: inPeriod(firstEver.get(k) || b.date, period),
    }
    // A group visit = the longest system time (same people on several systems)
    const billMinutes = Math.max(0, ...b.sessions.map((s) => playMinutes(s)))
    row.visits += 1
    row.minutes += billMinutes
    row.spent = round(row.spent + b.total)
    // Game minutes for this visit, scaled to the visit's play time
    const merged = new Map<string, { name: string; minutes: number }>()
    for (const s of b.sessions) {
      for (const [name, m] of minutesByGame(s)) {
        const gk = gameKey(name) || name.toLowerCase()
        const cur = merged.get(gk) || { name, minutes: 0 }
        cur.minutes += m
        merged.set(gk, cur)
      }
    }
    const sum = Array.from(merged.values()).reduce((a, g) => a + g.minutes, 0)
    const scale = sum > 0 && billMinutes > 0 ? billMinutes / sum : 1
    for (const [gk, g] of merged) {
      const cur = row.gameMap.get(gk) || { name: g.name, minutes: 0 }
      cur.minutes += g.minutes * scale
      row.gameMap.set(gk, cur)
    }
    if (b.date >= row.lastVisit) {
      row.lastVisit = b.date
      row.name = b.name.trim() || row.name
    }
    rows.set(k, row)
  }
  const list: CustomerRow[] = Array.from(rows.values())
    .map(({ gameMap, ...r }) => ({
      ...r,
      minutes: Math.round(r.minutes),
      games: Array.from(gameMap.values())
        .map((g) => ({ name: g.name, minutes: Math.round(g.minutes) }))
        .filter((g) => g.minutes > 0)
        .sort((a, b) => b.minutes - a.minutes),
    }))
    .sort((a, b) => b.minutes - a.minutes || b.visits - a.visits)
  return {
    rows: list,
    total: list.length,
    withPhone: list.filter((r) => r.phone).length,
    newCustomers: list.filter((r) => r.isNew).length,
    totalMinutes: list.reduce((s, r) => s + r.minutes, 0),
  }
}
