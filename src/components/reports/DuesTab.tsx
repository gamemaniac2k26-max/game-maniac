import { useMemo, useState } from 'react'
import { Receipt } from 'lucide-react'
import { downloadExcel } from '../../lib/exportTable'
import type { Bill } from '../../lib/payments'
import { duesReport } from '../../lib/reports'
import type { SharedProps } from './ReportsHub'
import { Card, Empty, ExcelButton, Metric, Metrics, Table, dayLabel, rupee } from './ui'

type Filter = 'all' | 'Pending' | 'Credit' | 'partly'

export function DuesTab({ sessions, today, onOpenPlayer, onCollect }: SharedProps & { onCollect: (bill: Bill) => void }) {
  const r = useMemo(() => duesReport(sessions, today), [sessions, today])
  const [filter, setFilter] = useState<Filter>('all')
  const rows = r.rows.filter((x) =>
    filter === 'all' ? true : filter === 'partly' ? x.partly : x.type === filter,
  )

  return (
    <div className="space-y-4">
      <Card
        title="Dues · money still owed"
        icon={<Receipt size={16} />}
        right={
          <ExcelButton
            onClick={() =>
              downloadExcel(`dues-${today}`, [
                {
                  name: 'Dues',
                  rows: r.rows.map((x) => ({
                    Player: x.name,
                    Type: x.type,
                    'Visit date': x.bill.date,
                    Bill: x.bill.total,
                    Paid: x.bill.paid,
                    Due: x.bill.due,
                    'Days old': x.age,
                    Systems: x.bill.sessions.map((s) => s.console).join(', '),
                  })),
                },
              ])
            }
          />
        }
      >
        <Metrics>
          <Metric label="Total owed" value={rupee(r.total)} tone={r.total > 0 ? 'warn' : 'ok'} />
          <Metric label="Pending" value={rupee(r.pending)} hint="pay later" />
          <Metric label="Credit" value={rupee(r.credit)} />
          <Metric label="Players owing" value={r.players} />
          <Metric label="Older than 7 days" value={rupee(r.olderThan7)} tone={r.olderThan7 > 0 ? 'bad' : undefined} />
        </Metrics>
      </Card>

      <Card title="Unpaid bills">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', `All (${r.rows.length})`],
              ['Pending', 'Pending'],
              ['Credit', 'Credit'],
              ['partly', 'Partly paid'],
            ] as [Filter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              className={`chip cursor-pointer border px-3 py-1 text-sm ${
                filter === id ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]' : 'border-[var(--line)] bg-white'
              }`}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
        {rows.length === 0 ? (
          <Empty>{r.rows.length === 0 ? 'Nobody owes money.' : 'Nothing in this filter.'}</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Player</th>
                <th>Type</th>
                <th className="!text-right">Bill</th>
                <th className="!text-right">Paid</th>
                <th className="!text-right">Due</th>
                <th className="!text-right">Since</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.bill.key}>
                  <td>
                    <button
                      type="button"
                      className="text-left font-medium text-[var(--accent-strong)] hover:underline"
                      onClick={() => onOpenPlayer(x.key)}
                    >
                      {x.name}
                    </button>
                    {x.bill.kind === 'group' && <span className="chip ml-1.5 bg-sky-100 text-sky-800">group</span>}
                  </td>
                  <td>
                    <span className={`chip ${x.type === 'Credit' ? 'bg-violet-100 text-violet-800' : 'bg-amber-100 text-amber-800'}`}>{x.type}</span>
                  </td>
                  <td className="money text-right">{rupee(x.bill.total)}</td>
                  <td className="money text-right">{x.bill.paid > 0 ? rupee(x.bill.paid) : '—'}</td>
                  <td className="money text-right font-semibold text-amber-700">{rupee(x.bill.due)}</td>
                  <td className={`text-right ${x.age > 7 ? 'font-semibold text-red-700' : ''}`}>
                    {dayLabel(x.bill.date)}
                    <span className="block text-[11px] text-[var(--muted)]">{x.age === 0 ? 'today' : `${x.age} day${x.age === 1 ? '' : 's'}`}</span>
                  </td>
                  <td className="text-right">
                    <button
                      type="button"
                      className="btn border border-emerald-500 bg-emerald-600 px-2.5 py-1 text-xs text-white hover:bg-emerald-700"
                      onClick={() => onCollect(x.bill)}
                    >
                      Collect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <p className="text-xs text-[var(--muted)]">
          Collected money counts as cash / UPI on today's date. Part payments keep the rest as due.
        </p>
      </Card>
    </div>
  )
}
