import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { downloadExcel } from '../../lib/exportTable'
import type { Bill } from '../../lib/payments'
import { formatMinutes, playerHistory } from '../../lib/reports'
import { formatTime12 } from '../../lib/time'
import { formatPhone } from '../../lib/phone'
import type { Session } from '../../types'
import { ExcelButton, Metric, dayLabel, rupee } from './ui'

/** Every visit of one player: systems, play time, games, food & drinks, bill and each payment. */
export function PlayerHistoryDialog({
  sessions,
  playerKey,
  onClose,
  onCollect,
}: {
  sessions: Session[]
  playerKey: string
  onClose: () => void
  onCollect: (bill: Bill) => void
}) {
  const h = useMemo(() => playerHistory(sessions, playerKey), [sessions, playerKey])
  const phone = useMemo(() => {
    for (const v of h.visits) {
      const found = v.bill.sessions.find((s) => s.phone)?.phone
      if (found) return found
    }
    return ''
  }, [h])
  const [open, setOpen] = useState<string | null>(() => h.visits.find((v) => v.bill.due > 0)?.bill.key || null)

  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [])

  function exportHistory() {
    downloadExcel(`player-${h.name}`, [
      {
        name: 'Visits',
        rows: h.visits.map((v) => ({
          Date: v.date,
          Systems: v.systems.join(', '),
          'Play time (min)': Math.round(v.minutes),
          Games: v.games.join(', '),
          'Food & drinks': v.extrasText,
          Bill: v.bill.total,
          Paid: v.bill.paid,
          Due: v.bill.due,
          Status: v.bill.status,
        })),
      },
      {
        name: 'Payments',
        rows: h.visits.flatMap((v) =>
          v.bill.payments.map((p) => ({ 'Visit date': v.date, 'Paid on': p.date, Mode: p.mode, Amount: p.amount, By: p.by || '' })),
        ),
      },
    ])
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={`History of ${h.name}`}>
      <div className="flex max-h-[94svh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl bg-white sm:rounded-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold">{h.name}</h2>
            {phone && <p className="text-sm font-medium">{formatPhone(phone)}</p>}
            <p className="text-sm text-[var(--muted)]">
              {h.firstVisit ? `First visit ${dayLabel(h.firstVisit, true)} · last ${dayLabel(h.lastVisit, true)}` : 'No visits'}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <ExcelButton onClick={exportHistory} />
            <button type="button" className="btn btn-ghost p-2" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="space-y-3 overflow-y-auto px-4 py-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Metric label="Visits" value={h.totalVisits} />
            <Metric label="Play time" value={formatMinutes(h.minutes)} />
            <Metric label="Total spent" value={rupee(h.spent)} />
            <Metric label="Due now" value={rupee(h.due)} tone={h.due > 0 ? 'warn' : 'ok'} />
          </div>

          <ul className="space-y-2">
            {h.visits.map((v) => {
              const isOpen = open === v.bill.key
              return (
                <li key={v.bill.key} className={`rounded-xl border ${v.bill.due > 0 ? 'border-amber-300 bg-amber-50/40' : 'border-[var(--line)]'}`}>
                  <button
                    type="button"
                    className="flex w-full items-start justify-between gap-3 px-3 py-2.5 text-left"
                    onClick={() => setOpen(isOpen ? null : v.bill.key)}
                    aria-expanded={isOpen}
                  >
                    <div className="min-w-0 text-sm">
                      <div className="font-semibold">
                        {dayLabel(v.date, true)} · {v.systems.join(', ') || '—'}
                        {v.bill.kind === 'group' && <span className="chip ml-1.5 bg-sky-100 text-sky-800">group</span>}
                      </div>
                      <div className="text-[var(--muted)]">
                        {formatTime12(v.bill.primary.startTime)}
                        {v.bill.primary.endTime ? ` – ${formatTime12(v.bill.primary.endTime)}` : ''} · {formatMinutes(v.minutes)}
                        {v.games.length ? ` · ${v.games.join(', ')}` : ''}
                      </div>
                      {v.extrasText && <div className="text-[var(--muted)]">{v.extrasText}</div>}
                    </div>
                    <div className="shrink-0 text-right text-sm">
                      <div className="money font-bold">{rupee(v.bill.total)}</div>
                      {v.bill.due > 0 ? (
                        <div className="font-semibold text-amber-700">due {rupee(v.bill.due)}</div>
                      ) : (
                        <div className="text-emerald-700">paid</div>
                      )}
                      {isOpen ? <ChevronUp size={14} className="ml-auto" /> : <ChevronDown size={14} className="ml-auto" />}
                    </div>
                  </button>
                  {isOpen && (
                    <div className="border-t border-[var(--line)] px-3 py-2.5 text-sm">
                      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Payments</div>
                      {v.bill.payments.length === 0 ? (
                        <p className="text-[var(--muted)]">Nothing paid yet.</p>
                      ) : (
                        <ul className="space-y-1">
                          {v.bill.payments.map((p) => (
                            <li key={p.id} className="flex justify-between gap-2">
                              <span>
                                {dayLabel(p.date)} · {p.mode}
                                {p.by ? <span className="text-[var(--muted)]"> · {p.by}</span> : null}
                                {p.carried ? <span className="text-[var(--muted)]"> · earlier record</span> : null}
                              </span>
                              <span className="money font-semibold">{rupee(p.amount)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {v.bill.due > 0 && (
                        <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-amber-50 px-2.5 py-2">
                          <span className="font-semibold text-amber-800">
                            Remaining {rupee(v.bill.due)} · {v.bill.status}
                          </span>
                          <button
                            type="button"
                            className="btn border border-emerald-500 bg-emerald-600 px-3 py-1.5 text-sm text-white hover:bg-emerald-700"
                            onClick={() => onCollect(v.bill)}
                          >
                            Collect
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </div>
  )
}
