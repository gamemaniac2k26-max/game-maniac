import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Contact, Pencil, Phone, RefreshCw, Search, X } from 'lucide-react'
import { useCustomers } from '../../hooks/useCustomers'
import { todayKey } from '../../lib/businessDay'
import { customerIdFromName, customerNameKey } from '../../lib/customers'
import { downloadExcel } from '../../lib/exportTable'
import { type Bill, applyPayment } from '../../lib/payments'
import { cleanPhone, formatPhone, isValidPhone } from '../../lib/phone'
import { type CustomerRow, customersReport, formatMinutes } from '../../lib/reports'
import { useAuthUser } from '../../lib/role'
import { loadAllSessions, saveCustomer, saveSession } from '../../lib/storage'
import type { Session } from '../../types'
import { MarkPaidDialog } from '../MarkPaidDialog'
import { PlayerHistoryDialog } from './PlayerHistoryDialog'
import {
  Card,
  Empty,
  ExcelButton,
  Metric,
  Metrics,
  type PeriodState,
  PeriodPicker,
  Table,
  dayLabel,
  resolvePeriod,
} from './ui'

type PhoneFilter = 'all' | 'with' | 'without'
type SortKey = 'minutes' | 'visits' | 'lastVisit' | 'name' | 'spent'

/** Admin only: customer list with phone, games played and total hours, with Excel export. */
export function CustomersDashboard() {
  const today = todayKey()
  const { customers } = useCustomers()
  const user = useAuthUser()
  const [sessions, setSessions] = useState<Session[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [period, setPeriod] = useState<PeriodState>({ preset: 'all', from: today, to: today })
  const [q, setQ] = useState('')
  const [phoneFilter, setPhoneFilter] = useState<PhoneFilter>('all')
  const [sort, setSort] = useState<SortKey>('minutes')
  const [editing, setEditing] = useState<string | null>(null)
  const [phoneDraft, setPhoneDraft] = useState('')
  const [phoneError, setPhoneError] = useState<string | null>(null)
  const [historyKey, setHistoryKey] = useState<string | null>(null)
  const [collect, setCollect] = useState<Bill | null>(null)

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setSessions(await loadAllSessions())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load customers')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const p = resolvePeriod(period, today)
  const allTime = p.from.startsWith('0000')
  const r = useMemo(() => customersReport(sessions, customers, p), [sessions, customers, p.from, p.to]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const digits = needle.replace(/\D/g, '')
    let list = r.rows.filter((x) => {
      if (phoneFilter === 'with' && !x.phone) return false
      if (phoneFilter === 'without' && x.phone) return false
      if (!needle) return true
      return x.name.toLowerCase().includes(needle) || (digits.length >= 3 && x.phone.replace(/\D/g, '').includes(digits))
    })
    const by: Record<SortKey, (a: CustomerRow, b: CustomerRow) => number> = {
      minutes: (a, b) => b.minutes - a.minutes,
      visits: (a, b) => b.visits - a.visits || b.minutes - a.minutes,
      lastVisit: (a, b) => b.lastVisit.localeCompare(a.lastVisit),
      name: (a, b) => a.name.localeCompare(b.name),
      spent: (a, b) => b.spent - a.spent,
    }
    list = [...list].sort(by[sort])
    return list
  }, [r.rows, q, phoneFilter, sort])

  async function savePhone(row: CustomerRow) {
    if (!isValidPhone(phoneDraft)) {
      setPhoneError('Use 7 to 15 digits, or leave empty')
      return
    }
    const phone = cleanPhone(phoneDraft)
    const key = customerNameKey(row.name)
    const existing = customers.find((c) => c.nameKey === key || c.id === customerIdFromName(row.name))
    const now = Date.now()
    await saveCustomer({
      id: existing?.id || customerIdFromName(row.name),
      name: existing?.name || row.name,
      nameKey: key,
      lastVisitAt: existing?.lastVisitAt || now,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      phone,
    })
    setEditing(null)
    setPhoneError(null)
  }

  function exportExcel() {
    downloadExcel(`customers-${p.from.startsWith('0000') ? 'all' : `${p.from}-${p.to}`}`, [
      {
        name: 'Customers',
        rows: rows.map((x) => ({
          'Full name': x.name,
          Phone: formatPhone(x.phone),
          Visits: x.visits,
          'Total hours': Math.round((x.minutes / 60) * 10) / 10,
          'Games played': x.games.map((g) => `${g.name} (${formatMinutes(g.minutes)})`).join(', '),
          'Most played game': x.games[0]?.name || '',
          Spent: x.spent,
          'Due now': x.due,
          'First visit': x.firstVisit,
          'Last visit': x.lastVisit,
        })),
      },
      {
        name: 'Hours per game',
        rows: rows.flatMap((x) =>
          x.games.map((g) => ({
            'Full name': x.name,
            Phone: formatPhone(x.phone),
            Game: g.name,
            Hours: Math.round((g.minutes / 60) * 10) / 10,
          })),
        ),
      },
    ])
  }

  const th = (key: SortKey, label: string, right = true) => (
    <th className={right ? '!text-right' : ''}>
      <button
        type="button"
        className={`font-semibold ${sort === key ? 'text-[var(--accent-strong)] underline' : ''}`}
        onClick={() => setSort(key)}
      >
        {label}
      </button>
    </th>
  )

  return (
    <div className="space-y-4">
      <Card
        title={`Customers · ${p.label}`}
        icon={<Contact size={16} />}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <PeriodPicker value={period} onChange={setPeriod} today={today} />
            <ExcelButton onClick={exportExcel} />
            <button
              type="button"
              className="btn btn-ghost p-2"
              onClick={() => void reload()}
              aria-label="Refresh customers"
              title="Refresh"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        }
      >
        <Metrics>
          <Metric label="Customers" value={r.total} />
          <Metric
            label="With phone"
            value={r.withPhone}
            hint={r.total ? `${Math.round((r.withPhone / r.total) * 100)}% of customers` : undefined}
          />
          {!allTime && <Metric label="New" value={r.newCustomers} tone="ok" hint="first visit in this period" />}
          <Metric label="Total play time" value={formatMinutes(r.totalMinutes)} />
        </Metrics>
        {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
      </Card>

      <Card title="Customer list">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 z-[1] -translate-y-1/2 text-[var(--muted)]" />
            <input
              className="field !pl-11"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name or phone…"
              aria-label="Search customers"
            />
          </div>
          <div className="flex gap-1.5">
            {(
              [
                ['all', 'All'],
                ['with', 'With phone'],
                ['without', 'No phone'],
              ] as [PhoneFilter, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={phoneFilter === id}
                className={`chip cursor-pointer border px-3 py-1.5 text-sm ${
                  phoneFilter === id
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                    : 'border-[var(--line)] bg-white'
                }`}
                onClick={() => setPhoneFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {loading && sessions.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">Loading customers…</p>
        ) : rows.length === 0 ? (
          <Empty>No customers match.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                {th('name', 'Full name', false)}
                <th>Phone</th>
                <th>Games played</th>
                {th('minutes', 'Total hours')}
                {th('visits', 'Visits')}
                {th('lastVisit', 'Last visit')}
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.key} className="align-top">
                  <td>
                    <button
                      type="button"
                      className="text-left font-medium text-[var(--accent-strong)] hover:underline"
                      onClick={() => setHistoryKey(x.key)}
                    >
                      {x.name}
                    </button>
                    {x.isNew && !allTime && <span className="chip ml-1.5 bg-emerald-100 text-emerald-800">new</span>}
                  </td>
                  <td className="whitespace-nowrap">
                    {editing === x.key ? (
                      <div className="flex items-center gap-1">
                        <input
                          className="field w-36 py-1 text-sm"
                          type="tel"
                          inputMode="tel"
                          value={phoneDraft}
                          autoFocus
                          aria-label={`Phone for ${x.name}`}
                          onChange={(e) => {
                            setPhoneDraft(e.target.value)
                            setPhoneError(null)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void savePhone(x)
                            if (e.key === 'Escape') setEditing(null)
                          }}
                        />
                        <button type="button" className="btn btn-ghost p-1.5" onClick={() => void savePhone(x)} aria-label="Save phone">
                          <Check size={14} />
                        </button>
                        <button type="button" className="btn btn-ghost p-1.5" onClick={() => setEditing(null)} aria-label="Cancel">
                          <X size={14} />
                        </button>
                        {phoneError && <span className="text-xs text-[var(--danger)]">{phoneError}</span>}
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1.5">
                        {x.phone ? (
                          <a className="inline-flex items-center gap-1 hover:underline" href={`tel:${cleanPhone(x.phone)}`}>
                            <Phone size={12} className="text-[var(--muted)]" />
                            {formatPhone(x.phone)}
                          </a>
                        ) : (
                          <span className="text-[var(--muted)]">—</span>
                        )}
                        <button
                          type="button"
                          className="rounded p-1 text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--ink)]"
                          onClick={() => {
                            setEditing(x.key)
                            setPhoneDraft(x.phone ? formatPhone(x.phone) : '')
                            setPhoneError(null)
                          }}
                          aria-label={`Edit phone for ${x.name}`}
                          title="Edit phone"
                        >
                          <Pencil size={12} />
                        </button>
                      </span>
                    )}
                  </td>
                  <td>
                    {x.games.length ? (
                      <div className="flex max-w-[22rem] flex-wrap gap-1">
                        {x.games.slice(0, 3).map((g) => (
                          <span key={g.name} className="chip bg-[var(--bg-soft)] text-[var(--ink)]">
                            {g.name} · {formatMinutes(g.minutes)}
                          </span>
                        ))}
                        {x.games.length > 3 && (
                          <span className="chip bg-white text-[var(--muted)]" title={x.games.slice(3).map((g) => g.name).join(', ')}>
                            +{x.games.length - 3} more
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-[var(--muted)]">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap text-right font-semibold">{formatMinutes(x.minutes)}</td>
                  <td className="text-right">{x.visits}</td>
                  <td className="whitespace-nowrap text-right">{x.lastVisit === today ? 'today' : dayLabel(x.lastVisit)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <p className="text-xs text-[var(--muted)]">
          Tap a name for every visit, games, food &amp; drinks and payments. Tap ✎ to add or fix a phone number. Phone
          numbers are only visible to the admin.
        </p>
      </Card>

      {historyKey && (
        <PlayerHistoryDialog
          sessions={sessions}
          playerKey={historyKey}
          onClose={() => setHistoryKey(null)}
          onCollect={setCollect}
        />
      )}
      {collect && (
        <MarkPaidDialog
          name={collect.name}
          bill={collect}
          onClose={() => setCollect(null)}
          onConfirm={async (payload) => {
            const updated = applyPayment(collect, { ...payload, date: todayKey(), by: user?.displayName || 'Admin' })
            for (const s of updated) await saveSession(s)
            await reload()
          }}
        />
      )}
    </div>
  )
}
