import { request } from './auth'

/* ---------- Types ---------- */

export type PunchAction = 'in' | 'lunchOut' | 'lunchIn' | 'out'
export type DayStatus = 'present' | 'half' | 'leave' | 'absent' | 'off'

export interface AttendanceDay {
  userId: string
  date: string
  punchIn?: number
  lunchOut?: number
  lunchIn?: number
  punchOut?: number
  status?: DayStatus
  note?: string
  edited?: boolean
  edits?: { at: number; by: string; changed: Record<string, { from: unknown; to: unknown }> }[]
}

export interface PaySettings {
  salary: number
  dailyHours: number
  weeklyOff: number | null
  leavesPerMonth: number
  /** Attendance and pay count from this date (joining / start of tracking) */
  startDate?: string | null
}

export interface PayAdjust {
  leaveAdjust: number
  items: { label: string; amount: number }[]
  note?: string
}

export interface MyAttendance {
  now: number
  today: string
  month: string
  current: AttendanceDay | null
  allowed: PunchAction[]
  days: AttendanceDay[]
  settings: Omit<PaySettings, 'salary'> | null
  leaveAdjust: number
}

export interface StaffMonthEmployee {
  id: string
  username: string
  displayName: string
  active: boolean
  pay: PaySettings | null
  adjust: PayAdjust | null
  days: AttendanceDay[]
}

export interface StaffMonth {
  now: number
  today: string
  month: string
  employees: StaffMonthEmployee[]
}

/* ---------- API ---------- */

export const fetchMyAttendance = (month?: string) =>
  request<MyAttendance>('GET', `/staff/me${month ? `?month=${month}` : ''}`)

export const punch = (action: PunchAction) =>
  request<{ ok: true; current: AttendanceDay; allowed: PunchAction[] }>('POST', '/staff/me/punch', { action })

export const fetchStaffMonth = (month: string) => request<StaffMonth>('GET', `/staff/month?month=${month}`)

export const savePaySettings = (userId: string, pay: PaySettings) =>
  request('PUT', `/staff/pay/${encodeURIComponent(userId)}`, pay)

export const savePayAdjust = (userId: string, month: string, adjust: PayAdjust) =>
  request('PUT', `/staff/adjust/${encodeURIComponent(userId)}/${month}`, adjust)

export const saveDay = (
  userId: string,
  date: string,
  patch: Partial<Record<'punchIn' | 'lunchOut' | 'lunchIn' | 'punchOut', number | null>> & {
    status?: DayStatus | null
    note?: string
  },
) => request('PUT', `/staff/day/${encodeURIComponent(userId)}/${date}`, patch)

/* ---------- Calculation ---------- */

export const DEFAULT_PAY: PaySettings = { salary: 0, dailyHours: 9, weeklyOff: null, leavesPerMonth: 2 }
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const ACTION_LABEL: Record<PunchAction, string> = {
  in: 'Punch in',
  lunchOut: 'Lunch out',
  lunchIn: 'Lunch in',
  out: 'Punch out',
}

export type DayKind =
  | 'full' // worked (≥ half the daily hours) or marked present
  | 'half' // worked less than half the daily hours, or marked half day
  | 'working' // punched in now
  | 'missingOut' // punched in on a past day but never punched out (counted as full; fix it)
  | 'leave' // paid leave (marked, or an absent weekday covered automatically)
  | 'unpaidLeave' // marked leave beyond the allowance
  | 'absent'
  | 'off' // weekly off or marked off
  | 'upcoming' // today without a punch yet, or a future day
  | 'notStarted' // before the start date: not counted, not paid

export interface DayRow {
  date: string
  weekday: number
  rec?: AttendanceDay
  kind: DayKind
  autoLeave: boolean
  workedMin: number | null
  lunchMin: number
}

export interface MonthTotals {
  daysInMonth: number
  full: number
  half: number
  leave: number
  unpaidLeave: number
  absent: number
  off: number
  upcoming: number
  notStarted: number
  /** Salary for the counted days (full salary unless the start date is in this month) */
  basePay: number
  missingOut: number
  working: number
  /** Days worked: present + working now + no punch-out + ½ per half day */
  daysWorked: number
  workedMin: number
  allowance: number
  leavesLeft: number
  perDay: number
  deductDays: number
  deduction: number
  adjustTotal: number
  payout: number
}

export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay()
}

export const isWeekend = (date: string) => {
  const d = weekdayOf(date)
  return d === 0 || d === 6
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/** Minutes worked (lunch taken out) and lunch minutes. Open shifts run to `now`. */
export function workedMinutes(rec: AttendanceDay, now: number, open: boolean): { worked: number | null; lunch: number } {
  if (!rec.punchIn) return { worked: null, lunch: 0 }
  const end = rec.punchOut ?? (open ? now : null)
  const lunchEnd = rec.lunchOut ? (rec.lunchIn ?? (open ? now : rec.lunchOut)) : 0
  const lunch = rec.lunchOut ? Math.max(0, lunchEnd - rec.lunchOut) : 0
  if (end == null) return { worked: null, lunch: Math.round(lunch / 60000) }
  return { worked: Math.max(0, Math.round((end - rec.punchIn - lunch) / 60000)), lunch: Math.round(lunch / 60000) }
}

const MAX_OPEN_MS = 20 * 3600000

export function computeMonth(
  month: string,
  days: AttendanceDay[],
  pay: PaySettings | null,
  adjust: PayAdjust | null,
  today: string,
  now: number,
): { rows: DayRow[]; totals: MonthTotals } {
  const p = pay ?? DEFAULT_PAY
  const total = daysInMonth(month)
  const byDate = new Map(days.map((d) => [d.date, d]))
  const halfThreshold = (p.dailyHours * 60) / 2
  const rows: DayRow[] = []

  for (let i = 1; i <= total; i++) {
    const date = `${month}-${String(i).padStart(2, '0')}`
    const wd = weekdayOf(date)
    const rec = byDate.get(date)
    const open = !!rec?.punchIn && !rec.punchOut && now - rec.punchIn < MAX_OPEN_MS
    const { worked, lunch } = rec ? workedMinutes(rec, now, open) : { worked: null, lunch: 0 }
    let kind: DayKind
    if (p.startDate && date < p.startDate) {
      kind = 'notStarted'
    } else if (rec?.status) {
      kind = rec.status === 'present' ? 'full' : rec.status
    } else if (rec?.punchIn) {
      if (!rec.punchOut) kind = open ? 'working' : 'missingOut'
      else kind = (worked ?? 0) >= halfThreshold ? 'full' : 'half'
    } else if (p.weeklyOff !== null && p.weeklyOff === wd) {
      kind = 'off'
    } else if (date >= today) {
      kind = 'upcoming'
    } else {
      kind = 'absent'
    }
    rows.push({ date, weekday: wd, rec, kind, autoLeave: false, workedMin: worked, lunchMin: lunch })
  }

  // Leaves: marked leaves first, then absent weekdays are covered automatically (weekends never)
  const allowance = Math.max(0, p.leavesPerMonth + (adjust?.leaveAdjust ?? 0))
  let left = allowance
  for (const r of rows) {
    if (r.kind !== 'leave') continue
    if (left > 0) left--
    else r.kind = 'unpaidLeave'
  }
  for (const r of rows) {
    if (left <= 0) break
    if (r.kind === 'absent' && r.weekday !== 0 && r.weekday !== 6) {
      r.kind = 'leave'
      r.autoLeave = true
      left--
    }
  }

  const count = (k: DayKind) => rows.filter((r) => r.kind === k).length
  const full = count('full')
  const half = count('half')
  const absent = count('absent')
  const unpaidLeave = count('unpaidLeave')
  const deductDays = absent + unpaidLeave + half * 0.5
  const perDay = p.salary / total
  const deduction = Math.round(perDay * deductDays)
  const adjustTotal = (adjust?.items ?? []).reduce((s, it) => s + (Number(it.amount) || 0), 0)
  const notStarted = count('notStarted')
  const basePay = notStarted ? perDay * (total - notStarted) : p.salary
  const workedMin = rows.reduce((s, r) => s + (r.workedMin ?? 0), 0)

  return {
    rows,
    totals: {
      daysInMonth: total,
      full,
      half,
      leave: count('leave'),
      unpaidLeave,
      absent,
      off: count('off'),
      upcoming: count('upcoming'),
      notStarted,
      basePay,
      missingOut: count('missingOut'),
      working: count('working'),
      daysWorked: full + count('working') + count('missingOut') + half * 0.5,
      workedMin,
      allowance,
      leavesLeft: left,
      perDay,
      deductDays,
      deduction,
      adjustTotal,
      payout: Math.round(basePay - deduction + adjustTotal),
    },
  }
}

export function formatHM(min: number | null | undefined): string {
  if (min == null) return '—'
  const h = Math.floor(min / 60)
  const m = min % 60
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`
}

export function formatClock(ms: number | undefined): string {
  if (!ms) return '—'
  return new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })
}

export const KIND_LABEL: Record<DayKind, string> = {
  full: 'Present',
  half: 'Half day',
  working: 'Working',
  missingOut: 'No punch out',
  leave: 'Paid leave',
  unpaidLeave: 'Unpaid leave',
  absent: 'Absent',
  off: 'Weekly off',
  upcoming: '—',
  notStarted: 'Not started',
}

/** HH:mm (IST) of a timestamp, for time inputs. */
export function toTimeInput(ms: number | undefined): string {
  if (!ms) return ''
  const d = new Date(ms + 330 * 60000)
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}

/**
 * Timestamp of an HH:mm (IST) on a café day. Times before 6 AM belong to the next calendar
 * day (the café day runs 6 AM → 6 AM).
 */
export function fromTimeInput(date: string, hm: string): number | null {
  if (!hm) return null
  const [h, m] = hm.split(':').map(Number)
  const [y, mo, d] = date.split('-').map(Number)
  const base = Date.UTC(y, mo - 1, d)
  const dayOffset = h < 6 ? 1 : 0
  return base + dayOffset * 86400000 + (h * 60 + m) * 60000 - 330 * 60000
}
