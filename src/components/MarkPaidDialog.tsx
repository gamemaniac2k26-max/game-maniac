import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { format, parseISO } from 'date-fns'
import { IndianRupee, X } from 'lucide-react'
import type { Bill } from '../lib/payments'

function num(value: string) {
  const n = Number(value)
  return Number.isFinite(n) ? Math.max(0, n) : 0
}

function dayLabel(date: string) {
  try {
    return format(parseISO(date), 'd MMM')
  } catch {
    return date
  }
}

/**
 * Collect money for a bill. Supports part payments: whatever is not paid now
 * stays as Pending (pay later) or Credit, and every payment is kept with its date.
 */
export function MarkPaidDialog({
  name,
  bill,
  onClose,
  onConfirm,
}: {
  name: string
  bill: Bill
  onClose: () => void
  onConfirm: (payload: { cash: number; upi: number; leaveAs: 'Pending' | 'Credit' }) => Promise<void>
}) {
  const due = bill.status === 'Paid' ? 0 : Math.max(0, Math.round((bill.total - bill.paid) * 100) / 100)
  const [cash, setCash] = useState(due)
  const [upi, setUpi] = useState(0)
  const [leaveAs, setLeaveAs] = useState<'Pending' | 'Credit'>(bill.status === 'Credit' ? 'Credit' : 'Pending')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const payingNow = Math.round((cash + upi) * 100) / 100
  const leftAfter = useMemo(() => Math.max(0, Math.round((due - payingNow) * 100) / 100), [due, payingNow])

  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (payingNow > due + 0.01) {
      setError(`Cash + UPI is more than the ₹${due} due`)
      return
    }
    setSaving(true)
    setError(null)
    try {
      await onConfirm({ cash, upi, leaveAs })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save payment')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4">
      <form
        onSubmit={submit}
        className="max-h-[92svh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white pb-[env(safe-area-inset-bottom)] sm:rounded-2xl sm:pb-0"
      >
        <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
          <div>
            <h2 className="text-lg font-semibold">Collect payment</h2>
            <p className="text-sm text-[var(--muted)]">
              {name} · bill of {dayLabel(bill.date)}
            </p>
          </div>
          <button type="button" className="btn btn-ghost p-2" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-3 px-4 py-4">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 py-2">
              <div className="text-xs text-[var(--muted)]">Bill</div>
              <div className="money text-xl font-bold">₹{bill.total}</div>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2">
              <div className="text-xs text-emerald-800/80">Paid</div>
              <div className="money text-xl font-bold text-emerald-900">₹{bill.paid}</div>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
              <div className="text-xs text-amber-800/80">Due</div>
              <div className="money text-xl font-bold text-amber-900">₹{due}</div>
            </div>
          </div>

          {bill.payments.length > 0 && (
            <div className="rounded-xl border border-[var(--line)] px-3 py-2">
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                Payments so far
              </div>
              <ul className="space-y-1 text-sm">
                {bill.payments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2">
                    <span>
                      {dayLabel(p.date)} · {p.mode}
                      {p.by ? <span className="text-[var(--muted)]"> · {p.by}</span> : null}
                    </span>
                    <span className="money font-semibold">₹{p.amount}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {due > 0 ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="field-label" htmlFor="cash-paid">
                    Cash now (₹)
                  </label>
                  <input
                    id="cash-paid"
                    type="number"
                    min={0}
                    className="field text-lg font-semibold"
                    value={cash || ''}
                    onChange={(e) => {
                      setCash(num(e.target.value))
                      setError(null)
                    }}
                    placeholder="0"
                    autoFocus
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="upi-paid">
                    UPI now (₹)
                  </label>
                  <input
                    id="upi-paid"
                    type="number"
                    min={0}
                    className="field text-lg font-semibold"
                    value={upi || ''}
                    onChange={(e) => {
                      setUpi(num(e.target.value))
                      setError(null)
                    }}
                    placeholder="0"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-ghost px-3 py-1.5 text-sm" onClick={() => { setCash(due); setUpi(0) }}>
                  All cash
                </button>
                <button type="button" className="btn btn-ghost px-3 py-1.5 text-sm" onClick={() => { setCash(0); setUpi(due) }}>
                  All UPI
                </button>
                <button type="button" className="btn btn-ghost px-3 py-1.5 text-sm" onClick={() => { setCash(0); setUpi(0) }}>
                  Pay later
                </button>
              </div>

              {leftAfter > 0 && (
                <div className="rounded-xl bg-[var(--bg)] px-3 py-2 text-sm">
                  <div className="mb-2">
                    <b className="money">₹{leftAfter}</b> stays unpaid as:
                  </div>
                  <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--bg-soft)] p-1">
                    {(['Pending', 'Credit'] as const).map((option) => (
                      <button
                        key={option}
                        type="button"
                        className={`rounded-lg px-2 py-2 text-sm font-semibold ${
                          leaveAs === option ? 'bg-white shadow-sm' : 'text-[var(--muted)]'
                        }`}
                        onClick={() => setLeaveAs(option)}
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900">Fully paid. Nothing is due.</p>
          )}

          {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
        </div>

        <div className="flex gap-2 border-t border-[var(--line)] p-4">
          <button type="button" className="btn btn-ghost flex-1" onClick={onClose}>
            {due > 0 ? 'Cancel' : 'Close'}
          </button>
          {due > 0 && (
            <button
              type="submit"
              className="btn flex-1 border border-emerald-500 bg-emerald-600 text-white hover:bg-emerald-700"
              disabled={saving}
            >
              <IndianRupee size={14} />
              {saving
                ? 'Saving…'
                : leftAfter <= 0
                  ? 'Mark paid'
                  : payingNow > 0
                    ? `Save · ₹${leftAfter} ${leaveAs.toLowerCase()}`
                    : `Save as ${leaveAs.toLowerCase()}`}
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
