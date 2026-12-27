import { useMemo, useState } from 'react'
import { addMonths, format, parseISO } from 'date-fns'
import { CalendarRange, ChevronLeft, ChevronRight } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { downloadExcel } from '../../lib/exportTable'
import { monthReport } from '../../lib/reports'
import type { Expense } from '../../types'
import type { SharedProps } from './ReportsHub'
import { Card, ExcelButton, Metric, Metrics, Table, dayLabel, rupee } from './ui'

export function MonthTab({ sessions, today, expenses }: SharedProps & { expenses: Expense[] }) {
  const [month, setMonth] = useState(today.slice(0, 7))
  const r = useMemo(() => monthReport(sessions, expenses, month, today), [sessions, expenses, month, today])
  const label = format(parseISO(`${month}-01`), 'MMMM yyyy')
  const shift = (n: number) => setMonth(format(addMonths(parseISO(`${month}-01`), n), 'yyyy-MM'))
  const chart = r.days.map((d) => ({ day: d.date.slice(8), Cash: d.cash, UPI: d.upi, Revenue: d.revenue }))

  function exportMonth() {
    downloadExcel(`month-${month}`, [
      {
        name: 'Summary',
        rows: [
          { Item: 'Revenue', Amount: r.revenue },
          { Item: 'Gross profit', Amount: r.grossProfit },
          { Item: 'Expenses', Amount: r.expenseTotal },
          { Item: 'Net P&L', Amount: r.netProfit },
          { Item: 'Cash received', Amount: r.received.cash },
          { Item: 'UPI received', Amount: r.received.upi },
          { Item: 'Still due (this month)', Amount: r.stillDue },
          { Item: 'Entries', Amount: r.entries },
          { Item: 'Players', Amount: r.players },
        ],
      },
      {
        name: 'Days',
        rows: r.days.map((d) => ({
          Date: d.date,
          Entries: d.entries,
          Players: d.players,
          Revenue: d.revenue,
          'Cash received': d.cash,
          'UPI received': d.upi,
          'Left unpaid': d.dueCreated,
        })),
      },
      { name: 'Expenses', rows: r.expenseByCategory.map((e) => ({ Category: e.name, Amount: e.amount, Share: `${e.share}%` })) },
    ])
  }

  return (
    <div className="space-y-4">
      <Card
        title={label}
        icon={<CalendarRange size={16} />}
        right={
          <div className="flex items-center gap-1">
            <button type="button" className="btn btn-ghost p-2" onClick={() => shift(-1)} aria-label="Previous month">
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              className="btn btn-ghost p-2"
              onClick={() => shift(1)}
              disabled={month >= today.slice(0, 7)}
              aria-label="Next month"
            >
              <ChevronRight size={16} />
            </button>
            <ExcelButton onClick={exportMonth} />
          </div>
        }
      >
        <Metrics>
          <Metric label="Revenue" value={rupee(r.revenue)} hint={`${r.entries} entries · ${r.players} players`} />
          <Metric label="Gross profit" value={rupee(r.grossProfit)} tone="ok" />
          <Metric label="Expenses" value={rupee(r.expenseTotal)} tone="bad" />
          <Metric label="Net P&L" value={rupee(r.netProfit)} tone={r.netProfit >= 0 ? 'ok' : 'bad'} />
          <Metric label="Avg per day" value={rupee(r.avgPerDay)} />
          <Metric
            label="vs last month"
            value={r.changeVsLastMonth == null ? '—' : `${r.changeVsLastMonth > 0 ? '+' : ''}${Math.round(r.changeVsLastMonth)}%`}
            tone={r.changeVsLastMonth == null ? undefined : r.changeVsLastMonth >= 0 ? 'ok' : 'bad'}
            hint="same days compared"
          />
        </Metrics>
        <Metrics>
          <Metric label="Cash received" value={rupee(r.received.cash)} />
          <Metric label="UPI received" value={rupee(r.received.upi)} />
          <Metric label="Still due" value={rupee(r.stillDue)} tone={r.stillDue > 0 ? 'warn' : undefined} hint="from this month's bills" />
          <Metric label="Play" value={rupee(r.playRevenue)} />
          <Metric label="Drinks" value={rupee(r.drinksRevenue)} />
          <Metric label="Food" value={rupee(r.foodRevenue)} />
        </Metrics>
      </Card>

      <Card title="Money received per day">
        {chart.length ? (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8e4" />
                <XAxis dataKey="day" tick={{ fontSize: 11 }} interval={0} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v) => rupee(Number(v))} labelFormatter={(d) => `${d} ${label}`} />
                <Bar dataKey="Cash" stackId="m" fill="#0f766e" radius={[0, 0, 0, 0]} />
                <Bar dataKey="UPI" stackId="m" fill="#1d4ed8" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="text-sm text-[var(--muted)]">No days yet.</p>
        )}
        <p className="text-xs text-[var(--muted)]">
          Best day: {r.best ? `${dayLabel(r.best.date)} · ${rupee(r.best.revenue)}` : '—'} · Slowest:{' '}
          {r.slowest ? `${dayLabel(r.slowest.date)} · ${rupee(r.slowest.revenue)}` : '—'}
        </p>
      </Card>

      <Card title="Expenses by category">
        {r.expenseByCategory.length ? (
          <Table>
            <thead>
              <tr>
                <th>Category</th>
                <th className="!text-right">Amount</th>
                <th className="!text-right">Share</th>
              </tr>
            </thead>
            <tbody>
              {r.expenseByCategory.map((e) => (
                <tr key={e.name}>
                  <td>{e.name}</td>
                  <td className="money text-right">{rupee(e.amount)}</td>
                  <td className="text-right">{e.share}%</td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <p className="text-sm text-[var(--muted)]">No expenses this month.</p>
        )}
      </Card>

      <Card title="Every day">
        <Table>
          <thead>
            <tr>
              <th>Date</th>
              <th className="!text-right">Entries</th>
              <th className="!text-right">Revenue</th>
              <th className="!text-right">Cash in</th>
              <th className="!text-right">UPI in</th>
              <th className="!text-right">Left unpaid</th>
            </tr>
          </thead>
          <tbody>
            {[...r.days].reverse().map((d) => (
              <tr key={d.date}>
                <td>{dayLabel(d.date)}</td>
                <td className="text-right">{d.entries}</td>
                <td className="money text-right">{rupee(d.revenue)}</td>
                <td className="money text-right">{rupee(d.cash)}</td>
                <td className="money text-right">{rupee(d.upi)}</td>
                <td className={`money text-right ${d.dueCreated > 0 ? 'text-amber-700' : ''}`}>{rupee(d.dueCreated)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  )
}
