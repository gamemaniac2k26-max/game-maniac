import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarClock, Download, Pencil, Plus, RefreshCw, Trash2, Wallet, X } from 'lucide-react'
import {
  DEFAULT_PAY,
  KIND_LABEL,
  WEEKDAYS,
  computeMonth,
  fetchStaffMonth,
  formatClock,
  formatHM,
  fromTimeInput,
  isWeekend,
  saveDay,
  savePayAdjust,
  savePaySettings,
  toTimeInput,
  type DayKind,
  type DayRow,
  type DayStatus,
  type PayAdjust,
  type PaySettings,
  type StaffMonth,
  type StaffMonthEmployee,
} from '../lib/attendance'
import { downloadExcel } from '../lib/exportTable'

const rupee = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`

const KIND_STYLE: Record<DayKind, string> = {
  full: 'bg-emerald-100 text-emerald-800',
  half: 'bg-amber-100 text-amber-900',
  working: 'bg-sky-100 text-sky-900',
  missingOut: 'bg-orange-100 text-orange-900',
  leave: 'bg-indigo-100 text-indigo-900',
  unpaidLeave: 'bg-rose-100 text-rose-800',
  absent: 'bg-rose-100 text-rose-800',
  off: 'bg-slate-100 text-slate-700',
  upcoming: 'text-[var(--muted)]',
  notStarted: 'text-[var(--muted)]',
}

function currentMonth(): string {
  const d = new Date(Date.now() + 330 * 60000 - 6 * 3600000)
  return d.toISOString().slice(0, 7)
}

/** Admin only: staff attendance, pay settings, leave and pay adjustments, monthly payout. */
export function StaffAttendance() {
  const [month, setMonth] = useState(currentMonth())
  const [data, setData] = useState<StaffMonth | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [editDay, setEditDay] = useState<DayRow | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchStaffMonth(month)
      setData(res)
      setError(null)
      setSelected((cur) => (cur && res.employees.some((e) => e.id === cur) ? cur : (res.employees.find((e) => e.active) ?? res.employees[0])?.id ?? null))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load attendance')
    } finally {
      setLoading(false)
    }
  }, [month])

  useEffect(() => {
    void load()
  }, [load])

  const emp = data?.employees.find((e) => e.id === selected) ?? null
  const calc = useMemo(
    () => (emp && data ? computeMonth(month, emp.days, emp.pay, emp.adjust, data.today, data.now) : null),
    [emp, data, month],
  )

  function exportMonth() {
    if (!data) return
    const summary = data.employees.map((e) => {
      const { totals: t } = computeMonth(month, e.days, e.pay, e.adjust, data.today, data.now)
      return {
        Employee: e.displayName,
        Salary: e.pay?.salary ?? 0,
        'Days worked': t.daysWorked,
        'Half days': t.half,
        'Paid leaves': t.leave,
        'Unpaid leaves': t.unpaidLeave,
        Absent: t.absent,
        'Weekly off': t.off,
        Hours: Math.round((t.workedMin / 60) * 10) / 10,
        Deduction: t.deduction,
        Adjustments: t.adjustTotal,
        Payout: t.payout,
      }
    })
    const days = data.employees.flatMap((e) =>
      computeMonth(month, e.days, e.pay, e.adjust, data.today, data.now).rows.map((r) => ({
        Employee: e.displayName,
        Date: r.date,
        Day: WEEKDAYS[r.weekday].slice(0, 3),
        Status: r.kind === 'upcoming' ? '' : KIND_LABEL[r.kind] + (r.autoLeave ? ' (auto)' : ''),
        'Punch in': r.rec?.punchIn ? formatClock(r.rec.punchIn) : '',
        'Lunch out': r.rec?.lunchOut ? formatClock(r.rec.lunchOut) : '',
        'Lunch in': r.rec?.lunchIn ? formatClock(r.rec.lunchIn) : '',
        'Punch out': r.rec?.punchOut ? formatClock(r.rec.punchOut) : '',
        Hours: r.workedMin != null ? Math.round((r.workedMin / 60) * 100) / 100 : '',
        Note: r.rec?.note ?? '',
      })),
    )
    downloadExcel(`Staff attendance ${month}`, [
      { name: 'Payout', rows: summary },
      { name: 'Days', rows: days },
    ])
  }

  return (
    <section className="surface space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold">
          <CalendarClock size={16} /> Attendance &amp; pay
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            className="field py-1.5"
            style={{ width: '11rem' }}
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
            aria-label="Month"
          />
          <button type="button" className="btn btn-ghost p-2" onClick={() => void load()} aria-label="Refresh">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
          <button type="button" className="btn px-3 py-2 text-sm" onClick={exportMonth} disabled={!data}>
            <Download size={15} /> Excel
          </button>
        </div>
      </div>

      {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
      {data && data.employees.length === 0 && (
        <p className="text-sm text-[var(--muted)]">Add an employee above to start tracking attendance.</p>
      )}

      {data && data.employees.length > 0 && (
        <div className="tab-scroll rounded-xl bg-[var(--bg-soft)] p-1">
          {data.employees.map((e) => {
            const today = e.days.find((d) => d.date === data.today)
            const live = today?.punchIn && !today.punchOut
            return (
              <button
                key={e.id}
                type="button"
                className={`btn px-3 py-1.5 text-sm ${selected === e.id ? 'bg-white shadow-sm' : 'border-0 bg-transparent'} ${e.active ? '' : 'text-[var(--muted)]'}`}
                onClick={() => setSelected(e.id)}
              >
                {live && <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" aria-label="working now" />}
                {e.displayName}
              </button>
            )
          })}
        </div>
      )}

      {emp && calc && data && (
        <>
          <PaySettingsForm key={`pay-${emp.id}`} emp={emp} onSaved={load} />
          <Summary emp={emp} month={month} calc={calc} onSaved={load} />
          <DayTable rows={calc.rows} today={data.today} onEdit={setEditDay} />
        </>
      )}

      {editDay && emp && (
        <DayEditor
          emp={emp}
          row={editDay}
          onClose={() => setEditDay(null)}
          onSaved={async () => {
            setEditDay(null)
            await load()
          }}
        />
      )}
    </section>
  )
}

function PaySettingsForm({ emp, onSaved }: { emp: StaffMonthEmployee; onSaved: () => Promise<void> }) {
  const initial = emp.pay ?? DEFAULT_PAY
  const [salary, setSalary] = useState(emp.pay ? String(initial.salary) : '')
  const [hours, setHours] = useState(String(initial.dailyHours))
  const [off, setOff] = useState(initial.weeklyOff === null ? '' : String(initial.weeklyOff))
  const [leaves, setLeaves] = useState(String(initial.leavesPerMonth))
  const [start, setStart] = useState(emp.pay ? (initial.startDate ?? '') : new Date(Date.now() + 330 * 60000 - 6 * 3600000).toISOString().slice(0, 10))
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  async function save() {
    const pay: PaySettings = {
      salary: Number(salary),
      dailyHours: Number(hours),
      weeklyOff: off === '' ? null : Number(off),
      leavesPerMonth: Number(leaves),
      startDate: start || null,
    }
    if (!salary || !Number.isFinite(pay.salary) || pay.salary < 0) return setMsg('Enter the monthly salary')
    if (!(pay.dailyHours >= 1 && pay.dailyHours <= 24)) return setMsg('Daily hours must be 1–24')
    setBusy(true)
    try {
      await savePaySettings(emp.id, pay)
      setMsg('Saved')
      await onSaved()
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-xl border border-[var(--line)] p-3">
      <p className="mb-2 text-sm font-semibold">Pay settings · {emp.displayName}</p>
      {!emp.pay && <p className="mb-2 text-sm text-amber-800">No salary set yet. Fill these in and save.</p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <div>
          <label className="field-label" htmlFor="pay-salary">Monthly salary (₹)</label>
          <input id="pay-salary" className="field" inputMode="numeric" value={salary} onChange={(e) => setSalary(e.target.value.replace(/[^\d.]/g, ''))} placeholder="e.g. 12000" />
        </div>
        <div>
          <label className="field-label" htmlFor="pay-hours">Hours per day</label>
          <input id="pay-hours" className="field" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value.replace(/[^\d.]/g, ''))} />
        </div>
        <div>
          <label className="field-label" htmlFor="pay-off">Weekly off</label>
          <select id="pay-off" className="field" value={off} onChange={(e) => setOff(e.target.value)}>
            <option value="">None</option>
            {WEEKDAYS.map((d, i) => (
              <option key={d} value={i}>{d}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="pay-leaves">Paid leaves / month</label>
          <input id="pay-leaves" className="field" inputMode="numeric" value={leaves} onChange={(e) => setLeaves(e.target.value.replace(/\D/g, ''))} />
        </div>
        <div>
          <label className="field-label" htmlFor="pay-start">Counting from</label>
          <input id="pay-start" type="date" className="field" value={start} onChange={(e) => setStart(e.target.value)} />
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[var(--muted)]">
          Leaves are Mon–Fri only and don’t carry forward. Less than half the daily hours counts as a half day.
          Per-day pay = salary ÷ days in the month. Days before “Counting from” are not counted or paid.
        </p>
        <div className="flex items-center gap-2">
          {msg && <span className="text-sm text-[var(--muted)]">{msg}</span>}
          <button type="button" className="btn btn-primary px-3 py-2 text-sm" onClick={() => void save()} disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

function Summary({
  emp,
  month,
  calc,
  onSaved,
}: {
  emp: StaffMonthEmployee
  month: string
  calc: ReturnType<typeof computeMonth>
  onSaved: () => Promise<void>
}) {
  const t = calc.totals
  const [adjOpen, setAdjOpen] = useState(false)
  const stat = (label: string, value: string | number, tone = '') => (
    <div className="rounded-xl bg-[var(--bg-soft)] p-2">
      <p className="text-xs text-[var(--muted)]">{label}</p>
      <p className={`text-lg font-semibold ${tone}`}>{value}</p>
    </div>
  )
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {stat('Days worked', t.daysWorked)}
        {stat('Paid leave', `${t.leave}/${t.allowance}`)}
        {stat('Half days', t.half)}
        {stat('Absent', t.absent + t.unpaidLeave, t.absent + t.unpaidLeave ? 'text-[var(--danger)]' : '')}
        {stat('Weekly off', t.off)}
        {stat('Hours', formatHM(t.workedMin))}
      </div>
      {t.missingOut > 0 && (
        <p className="rounded-xl bg-orange-50 px-3 py-2 text-sm text-orange-900">
          {t.missingOut} day{t.missingOut > 1 ? 's have' : ' has'} no punch out. They count as full days; tap the day to fix the time.
        </p>
      )}
      <div className="rounded-xl border border-[var(--line)] p-3 text-sm">
        <div className="mb-2 flex items-center justify-between">
          <p className="flex items-center gap-1.5 font-semibold">
            <Wallet size={15} /> Pay for {month}
          </p>
          <button type="button" className="btn btn-ghost px-2 py-1 text-sm" onClick={() => setAdjOpen(true)}>
            <Pencil size={14} /> Adjust leave &amp; pay
          </button>
        </div>
        {!emp.pay ? (
          <p className="text-[var(--muted)]">Set the salary above to see the payout.</p>
        ) : (
          <div className="space-y-1">
            <Line label="Monthly salary" value={rupee(emp.pay.salary)} />
            <Line label={`Per day (÷ ${t.daysInMonth})`} value={rupee(t.perDay)} muted />
            {t.notStarted > 0 && (
              <Line label={`Before start date × ${t.notStarted} (not paid)`} value={`− ${rupee(emp.pay.salary - t.basePay)}`} danger />
            )}
            {t.absent > 0 && <Line label={`Absent × ${t.absent}`} value={`− ${rupee(t.perDay * t.absent)}`} danger />}
            {t.unpaidLeave > 0 && <Line label={`Leave beyond allowance × ${t.unpaidLeave}`} value={`− ${rupee(t.perDay * t.unpaidLeave)}`} danger />}
            {t.half > 0 && <Line label={`Half day × ${t.half} (½ day each)`} value={`− ${rupee(t.perDay * t.half * 0.5)}`} danger />}
            {(emp.adjust?.items ?? []).map((it, i) => (
              <Line key={i} label={it.label} value={`${it.amount < 0 ? '− ' : '+ '}${rupee(Math.abs(it.amount))}`} danger={it.amount < 0} />
            ))}
            {(emp.adjust?.leaveAdjust ?? 0) !== 0 && (
              <Line label="Leave allowance adjusted" value={`${emp.adjust!.leaveAdjust > 0 ? '+' : ''}${emp.adjust!.leaveAdjust} day(s)`} muted />
            )}
            <div className="flex justify-between border-t border-[var(--line)] pt-2 text-base font-semibold">
              <span>Payout</span>
              <span>{rupee(t.payout)}</span>
            </div>
            {t.upcoming > 0 && (
              <p className="text-xs text-[var(--muted)]">
                {t.upcoming} day{t.upcoming > 1 ? 's' : ''} still to come are counted as worked. The payout drops if they are missed.
              </p>
            )}
            {emp.adjust?.note && <p className="text-xs text-[var(--muted)]">Note: {emp.adjust.note}</p>}
          </div>
        )}
      </div>
      {adjOpen && (
        <AdjustDialog
          emp={emp}
          month={month}
          onClose={() => setAdjOpen(false)}
          onSaved={async () => {
            setAdjOpen(false)
            await onSaved()
          }}
        />
      )}
    </div>
  )
}

function Line({ label, value, muted, danger }: { label: string; value: string; muted?: boolean; danger?: boolean }) {
  return (
    <div className={`flex justify-between ${muted ? 'text-[var(--muted)]' : ''}`}>
      <span>{label}</span>
      <span className={danger ? 'text-[var(--danger)]' : ''}>{value}</span>
    </div>
  )
}

function DayTable({ rows, today, onEdit }: { rows: DayRow[]; today: string; onEdit: (r: DayRow) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <thead className="text-left text-xs text-[var(--muted)]">
          <tr>
            <th className="py-1">Date</th>
            <th>Status</th>
            <th>In</th>
            <th>Lunch</th>
            <th>Out</th>
            <th className="text-right">Hours</th>
            <th />
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--line)]">
          {rows.map((r) => (
            <tr key={r.date} className={r.date === today ? 'bg-[var(--bg-soft)]' : ''}>
              <td className="whitespace-nowrap py-1.5">
                {Number(r.date.slice(8))} {WEEKDAYS[r.weekday].slice(0, 3)}
              </td>
              <td>
                {r.kind !== 'upcoming' && (
                  <span className={`chip ${KIND_STYLE[r.kind]}`}>
                    {KIND_LABEL[r.kind]}
                    {r.autoLeave ? ' (auto)' : ''}
                  </span>
                )}
                {r.rec?.edited && <span className="ml-1 text-xs text-[var(--muted)]" title="Changed by admin">edited</span>}
                {r.rec?.note && <span className="ml-1 text-xs text-[var(--muted)]" title={r.rec.note}>· {r.rec.note}</span>}
              </td>
              <td>{formatClock(r.rec?.punchIn)}</td>
              <td className="whitespace-nowrap">
                {r.rec?.lunchOut ? `${formatClock(r.rec.lunchOut)}–${r.rec.lunchIn ? formatClock(r.rec.lunchIn) : '…'}` : '—'}
              </td>
              <td>{formatClock(r.rec?.punchOut)}</td>
              <td className="text-right">{formatHM(r.workedMin)}</td>
              <td className="text-right">
                <button type="button" className="btn btn-ghost p-1.5" onClick={() => onEdit(r)} aria-label={`Edit ${r.date}`}>
                  <Pencil size={14} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-[var(--muted)]">
        “(auto)” = an absent weekday covered by a paid leave automatically. Tap ✎ to fix times or mark leave, absent,
        half day or off.
      </p>
    </div>
  )
}

function DayEditor({
  emp,
  row,
  onClose,
  onSaved,
}: {
  emp: StaffMonthEmployee
  row: DayRow
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const rec = row.rec
  const [times, setTimes] = useState({
    punchIn: toTimeInput(rec?.punchIn),
    lunchOut: toTimeInput(rec?.lunchOut),
    lunchIn: toTimeInput(rec?.lunchIn),
    punchOut: toTimeInput(rec?.punchOut),
  })
  const [status, setStatus] = useState<DayStatus | ''>(rec?.status ?? '')
  const [note, setNote] = useState(rec?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const weekend = isWeekend(row.date)
  const initialTimes = {
    punchIn: toTimeInput(rec?.punchIn),
    lunchOut: toTimeInput(rec?.lunchOut),
    lunchIn: toTimeInput(rec?.lunchIn),
    punchOut: toTimeInput(rec?.punchOut),
  }

  /** Only send times the admin changed, so untouched punches keep their exact seconds. */
  function changedTimes() {
    const out: Partial<Record<keyof typeof times, number | null>> = {}
    for (const k of Object.keys(times) as (keyof typeof times)[]) {
      if (times[k] !== initialTimes[k]) out[k] = fromTimeInput(row.date, times[k])
    }
    return out
  }

  async function save(clear = false) {
    if (!clear && status === 'leave' && weekend) return setError('Leave cannot be on Saturday or Sunday.')
    setBusy(true)
    try {
      await saveDay(
        emp.id,
        row.date,
        clear
          ? { punchIn: null, lunchOut: null, lunchIn: null, punchOut: null, status: null, note: '' }
          : {
              ...changedTimes(),
              status: status || null,
              note,
            },
      )
      await onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
      setBusy(false)
    }
  }

  const field = (key: keyof typeof times, label: string) => (
    <div>
      <label className="field-label" htmlFor={`day-${key}`}>{label}</label>
      <input id={`day-${key}`} type="time" className="field" value={times[key]} onChange={(e) => setTimes((t) => ({ ...t, [key]: e.target.value }))} />
    </div>
  )

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/30 p-3 sm:items-center">
      <div className="surface rise w-full max-w-md space-y-3 p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">
            {emp.displayName} · {Number(row.date.slice(8))} {WEEKDAYS[row.weekday]}
          </h2>
          <button type="button" className="btn btn-ghost p-2" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {field('punchIn', 'Punch in')}
          {field('punchOut', 'Punch out')}
          {field('lunchOut', 'Lunch out')}
          {field('lunchIn', 'Lunch in')}
        </div>
        <p className="text-xs text-[var(--muted)]">Times before 6 AM count as after midnight (same café day).</p>
        <div>
          <label className="field-label" htmlFor="day-status">Mark day as</label>
          <select id="day-status" className="field" value={status} onChange={(e) => setStatus(e.target.value as DayStatus | '')}>
            <option value="">Automatic (from punches)</option>
            <option value="present">Present (full day)</option>
            <option value="half">Half day</option>
            <option value="leave" disabled={weekend}>Paid leave{weekend ? ' (not on weekends)' : ''}</option>
            <option value="absent">Absent (unpaid)</option>
            <option value="off">Off (paid, like weekly off)</option>
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="day-note">Note (optional)</label>
          <input id="day-note" className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. forgot to punch out" maxLength={200} />
        </div>
        {rec?.edits && rec.edits.length > 0 && (
          <p className="text-xs text-[var(--muted)]">
            Last changed {new Date(rec.edits[rec.edits.length - 1].at).toLocaleString('en-IN')} by {rec.edits[rec.edits.length - 1].by}
            {' · '}
            {rec.edits.length} change{rec.edits.length > 1 ? 's' : ''} kept
          </p>
        )}
        {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
        <div className="flex items-center justify-between gap-2 pt-1">
          <button type="button" className="btn btn-ghost text-[var(--danger)]" onClick={() => confirm('Clear all times and marks for this day?') && void save(true)} disabled={busy}>
            <Trash2 size={14} /> Clear day
          </button>
          <div className="flex gap-2">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function AdjustDialog({
  emp,
  month,
  onClose,
  onSaved,
}: {
  emp: StaffMonthEmployee
  month: string
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [leaveAdjust, setLeaveAdjust] = useState(String(emp.adjust?.leaveAdjust ?? 0))
  const [items, setItems] = useState<{ label: string; amount: string }[]>(
    (emp.adjust?.items ?? []).map((i) => ({ label: i.label, amount: String(i.amount) })),
  )
  const [note, setNote] = useState(emp.adjust?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    const la = Number(leaveAdjust || 0)
    if (!Number.isInteger(la) || la < -31 || la > 31) return setError('Extra leaves must be a whole number')
    const clean: PayAdjust['items'] = []
    for (const it of items) {
      if (!it.label.trim() && !it.amount) continue
      const amount = Number(it.amount)
      if (!it.label.trim() || !Number.isFinite(amount) || amount === 0) return setError('Each adjustment needs a reason and an amount')
      clean.push({ label: it.label.trim(), amount })
    }
    setBusy(true)
    try {
      await savePayAdjust(emp.id, month, { leaveAdjust: la, items: clean, note: note.trim() })
      await onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/30 p-3 sm:items-center">
      <div className="surface rise max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Adjust {emp.displayName} · {month}</h2>
          <button type="button" className="btn btn-ghost p-2" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div>
          <label className="field-label" htmlFor="adj-leaves">Extra paid leaves this month (use − to reduce)</label>
          <input id="adj-leaves" className="field" inputMode="numeric" value={leaveAdjust} onChange={(e) => setLeaveAdjust(e.target.value.replace(/[^\d-]/g, ''))} />
        </div>
        <div className="space-y-2">
          <p className="field-label">Pay adjustments (bonus +, advance or fine −)</p>
          {items.map((it, i) => (
            <div key={i} className="flex gap-2">
              <input className="field" placeholder="Reason, e.g. Advance" value={it.label} onChange={(e) => setItems((arr) => arr.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <input className="field w-28" inputMode="numeric" placeholder="−2000" value={it.amount} onChange={(e) => setItems((arr) => arr.map((x, j) => (j === i ? { ...x, amount: e.target.value.replace(/[^\d.-]/g, '') } : x)))} />
              <button type="button" className="btn btn-ghost p-2" onClick={() => setItems((arr) => arr.filter((_, j) => j !== i))} aria-label="Remove">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <button type="button" className="btn btn-ghost px-2 py-1 text-sm" onClick={() => setItems((arr) => [...arr, { label: '', amount: '' }])}>
            <Plus size={14} /> Add adjustment
          </button>
        </div>
        <div>
          <label className="field-label" htmlFor="adj-note">Note (optional)</label>
          <input id="adj-note" className="field" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </div>
        {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}
