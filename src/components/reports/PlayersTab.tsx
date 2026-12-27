import { useMemo, useState } from 'react'
import { Search, Users } from 'lucide-react'
import { downloadExcel } from '../../lib/exportTable'
import { type PlayerRow, formatMinutes, playersReport } from '../../lib/reports'
import type { SharedProps } from './ReportsHub'
import { Card, Empty, ExcelButton, Metric, Metrics, type PeriodState, PeriodPicker, Table, dayLabel, resolvePeriod, rupee } from './ui'

type SortKey = 'spent' | 'visits' | 'minutes' | 'lastVisit' | 'due'

export function PlayersTab({ sessions, today, onOpenPlayer }: SharedProps) {
  const [period, setPeriod] = useState<PeriodState>({ preset: 'month', from: today, to: today })
  const [sort, setSort] = useState<SortKey>('spent')
  const [q, setQ] = useState('')
  const p = resolvePeriod(period, today)
  const r = useMemo(() => playersReport(sessions, p), [sessions, p.from, p.to]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const list = needle ? r.rows.filter((x) => x.name.toLowerCase().includes(needle)) : r.rows
    const by: Record<SortKey, (a: PlayerRow, b: PlayerRow) => number> = {
      spent: (a, b) => b.spent - a.spent,
      visits: (a, b) => b.visits - a.visits || b.spent - a.spent,
      minutes: (a, b) => b.minutes - a.minutes,
      lastVisit: (a, b) => b.lastVisit.localeCompare(a.lastVisit),
      due: (a, b) => b.due - a.due,
    }
    return [...list].sort(by[sort])
  }, [r.rows, q, sort])

  const th = (key: SortKey, label: string) => (
    <th className="!text-right">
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
        title={`Players · ${p.label}`}
        icon={<Users size={16} />}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <PeriodPicker value={period} onChange={setPeriod} today={today} />
            <ExcelButton
              onClick={() =>
                downloadExcel(`players-${p.from}-${p.to}`, [
                  {
                    name: 'Players',
                    rows: rows.map((x) => ({
                      Player: x.name,
                      Visits: x.visits,
                      Hours: Math.round((x.minutes / 60) * 10) / 10,
                      Spent: x.spent,
                      Paid: x.paid,
                      'Due now': x.due,
                      'First visit': x.firstVisit,
                      'Last visit': x.lastVisit,
                      New: x.isNew ? 'Yes' : 'No',
                    })),
                  },
                ])
              }
            />
          </div>
        }
      >
        <Metrics>
          <Metric label="Unique players" value={r.unique} />
          <Metric label="New" value={r.newPlayers} tone="ok" hint="first visit in this period" />
          <Metric label="Returning" value={r.returning} />
          <Metric label="Visits" value={r.visits} />
          <Metric label="Avg spend / visit" value={rupee(r.avgSpend)} />
        </Metrics>
      </Card>

      <Card title="All players">
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 z-[1] -translate-y-1/2 text-[var(--muted)]" />
          <input className="field !pl-11" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search player…" />
        </div>
        {rows.length === 0 ? (
          <Empty>No players in this period.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Player</th>
                {th('visits', 'Visits')}
                {th('minutes', 'Play time')}
                {th('spent', 'Spent')}
                {th('due', 'Due')}
                {th('lastVisit', 'Last visit')}
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.key}>
                  <td>
                    <button
                      type="button"
                      className="text-left font-medium text-[var(--accent-strong)] hover:underline"
                      onClick={() => onOpenPlayer(x.key)}
                    >
                      {x.name}
                    </button>
                    {x.isNew && <span className="chip ml-1.5 bg-emerald-100 text-emerald-800">new</span>}
                  </td>
                  <td className="text-right">{x.visits}</td>
                  <td className="text-right">{formatMinutes(x.minutes)}</td>
                  <td className="money text-right">{rupee(x.spent)}</td>
                  <td className={`money text-right ${x.due > 0 ? 'font-semibold text-amber-700' : 'text-[var(--muted)]'}`}>
                    {x.due > 0 ? rupee(x.due) : '—'}
                  </td>
                  <td className="text-right">{x.lastVisit === today ? 'today' : dayLabel(x.lastVisit)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <p className="text-xs text-[var(--muted)]">Tap a name for every visit, games, food & drinks and payments. Tap a column to sort.</p>
      </Card>
    </div>
  )
}
