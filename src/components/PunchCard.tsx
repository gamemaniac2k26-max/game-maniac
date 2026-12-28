import { useCallback, useEffect, useState } from 'react'
import { CalendarDays, Clock, Coffee, LogIn, LogOut, X } from 'lucide-react'
import {
  ACTION_LABEL,
  KIND_LABEL,
  WEEKDAYS,
  computeMonth,
  fetchMyAttendance,
  formatClock,
  formatHM,
  punch,
  workedMinutes,
  type MyAttendance,
  type PunchAction,
} from '../lib/attendance'

const ICON: Record<PunchAction, typeof LogIn> = { in: LogIn, lunchOut: Coffee, lunchIn: Coffee, out: LogOut }

/** Staff only: punch in / lunch out / lunch in / punch out, with today's times and this month's days. */
export function PunchCard() {
  const [data, setData] = useState<MyAttendance | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<PunchAction | null>(null)
  const [monthOpen, setMonthOpen] = useState(false)
  const [now, setNow] = useState(Date.now())

  const load = useCallback(async () => {
    try {
      setData(await fetchMyAttendance())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load attendance')
    }
  }, [])

  useEffect(() => {
    void load()
    const poll = window.setInterval(() => void load(), 60_000)
    const tick = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => {
      window.clearInterval(poll)
      window.clearInterval(tick)
    }
  }, [load])

  async function doPunch(action: PunchAction) {
    if (action === 'out' && !confirm('Punch out for today?')) return
    setBusy(action)
    try {
      await punch(action)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Punch failed')
      await load()
    } finally {
      setBusy(null)
    }
  }

  if (!data) {
    return error ? <p className="mt-3 text-sm text-[var(--danger)]">{error}</p> : null
  }

  const cur = data.current
  const open = !!cur?.punchIn && !cur.punchOut
  const onLunch = open && !!cur?.lunchOut && !cur.lunchIn
  const { worked } = cur ? workedMinutes(cur, now, open) : { worked: null }
  const status = !cur?.punchIn
    ? 'Not punched in yet'
    : cur.punchOut
      ? `Done for today · ${formatHM(worked)} worked`
      : onLunch
        ? `On lunch since ${formatClock(cur.lunchOut)}`
        : `Working since ${formatClock(cur.punchIn)} · ${formatHM(worked)}`

  return (
    <section className="surface mt-3 p-3" aria-label="Attendance">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            <Clock size={15} /> Attendance
          </p>
          <p className={`text-sm ${open && !onLunch ? 'text-emerald-700' : 'text-[var(--muted)]'}`}>{status}</p>
          {cur?.punchIn && (
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              In {formatClock(cur.punchIn)}
              {cur.lunchOut && ` · Lunch ${formatClock(cur.lunchOut)}–${cur.lunchIn ? formatClock(cur.lunchIn) : '…'}`}
              {cur.punchOut && ` · Out ${formatClock(cur.punchOut)}`}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.allowed.map((a) => {
            const Icon = ICON[a]
            return (
              <button
                key={a}
                type="button"
                className={`btn ${a === 'in' || a === 'lunchIn' ? 'btn-primary' : ''} px-3 py-2 text-sm`}
                onClick={() => void doPunch(a)}
                disabled={busy !== null}
              >
                <Icon size={15} /> {busy === a ? 'Saving…' : ACTION_LABEL[a]}
              </button>
            )
          })}
          <button type="button" className="btn btn-ghost px-3 py-2 text-sm" onClick={() => setMonthOpen(true)}>
            <CalendarDays size={15} /> My month
          </button>
        </div>
      </div>
      {error && <p className="mt-2 text-sm text-[var(--danger)]">{error}</p>}
      {monthOpen && <MyMonthDialog data={data} now={now} onClose={() => setMonthOpen(false)} />}
    </section>
  )
}

function MyMonthDialog({ data, now, onClose }: { data: MyAttendance; now: number; onClose: () => void }) {
  const settings = data.settings ? { ...data.settings, salary: 0 } : null
  const { rows, totals } = computeMonth(
    data.month,
    data.days,
    settings,
    { leaveAdjust: data.leaveAdjust, items: [] },
    data.today,
    now,
  )
  const shown = rows.filter((r) => r.date <= data.today).reverse()
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/30 p-3 sm:items-center" onClick={onClose}>
      <div className="surface rise max-h-[85vh] w-full max-w-lg overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">My attendance · {data.month}</h2>
          <button type="button" className="btn btn-ghost p-2" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="mb-3 grid grid-cols-3 gap-2 text-center text-sm">
          <div className="rounded-xl bg-[var(--bg-soft)] p-2">
            <p className="text-xs text-[var(--muted)]">Days worked</p>
            <p className="text-lg font-semibold">{totals.daysWorked}</p>
          </div>
          <div className="rounded-xl bg-[var(--bg-soft)] p-2">
            <p className="text-xs text-[var(--muted)]">Leaves left</p>
            <p className="text-lg font-semibold">
              {totals.leavesLeft}/{totals.allowance}
            </p>
          </div>
          <div className="rounded-xl bg-[var(--bg-soft)] p-2">
            <p className="text-xs text-[var(--muted)]">Hours</p>
            <p className="text-lg font-semibold">{formatHM(totals.workedMin)}</p>
          </div>
        </div>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-[var(--muted)]">
            <tr>
              <th className="py-1">Date</th>
              <th>In</th>
              <th>Out</th>
              <th className="text-right">Hours</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            {shown.map((r) => (
              <tr key={r.date}>
                <td className="py-1.5">
                  {Number(r.date.slice(8))} {WEEKDAYS[r.weekday].slice(0, 3)}
                </td>
                {r.rec?.punchIn ? (
                  <>
                    <td>{formatClock(r.rec.punchIn)}</td>
                    <td>{formatClock(r.rec.punchOut)}</td>
                    <td className="text-right">{formatHM(r.workedMin)}</td>
                  </>
                ) : (
                  <td colSpan={3} className="text-[var(--muted)]">
                    {KIND_LABEL[r.kind]}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-xs text-[var(--muted)]">
          Leaves are only for Monday–Friday and do not carry forward. Ask the admin to fix a wrong punch.
        </p>
      </div>
    </div>
  )
}
