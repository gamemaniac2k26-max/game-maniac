import { useMemo, useState } from 'react'
import { MonitorSmartphone } from 'lucide-react'
import { downloadExcel } from '../../lib/exportTable'
import { formatMinutes, systemsReport } from '../../lib/reports'
import type { SharedProps } from './ReportsHub'
import { Card, ExcelButton, Metric, Metrics, type PeriodState, PeriodPicker, ShareBar, Table, resolvePeriod, rupee } from './ui'

export function SystemsTab({ sessions, today, consoles }: SharedProps & { consoles: string[] }) {
  const [period, setPeriod] = useState<PeriodState>({ preset: 'month', from: today, to: today })
  const p = resolvePeriod(period, today)
  const r = useMemo(() => systemsReport(sessions, consoles, p), [sessions, consoles, p.from, p.to]) // eslint-disable-line react-hooks/exhaustive-deps
  const top = r.rows[0]
  const byRevenue = [...r.rows].sort((a, b) => b.revenue - a.revenue)[0]

  return (
    <div className="space-y-4">
      <Card
        title={`Systems · ${p.label}`}
        icon={<MonitorSmartphone size={16} />}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <PeriodPicker value={period} onChange={setPeriod} today={today} />
            <ExcelButton
              onClick={() =>
                downloadExcel(`systems-${p.from}-${p.to}`, [
                  {
                    name: 'Systems',
                    rows: r.rows.map((x) => ({
                      System: x.console,
                      Hours: Math.round((x.minutes / 60) * 10) / 10,
                      'Play revenue': x.revenue,
                      Sessions: x.sessions,
                    })),
                  },
                ])
              }
            />
          </div>
        }
      >
        <Metrics>
          <Metric label="Total play time" value={formatMinutes(r.totalMinutes)} />
          <Metric label="Used most" value={top && top.minutes > 0 ? top.console : '—'} />
          <Metric label="Earns most" value={byRevenue && byRevenue.revenue > 0 ? byRevenue.console : '—'} />
          <Metric label="Not used" value={r.idle.length} tone={r.idle.length ? 'warn' : 'ok'} hint={r.idle.slice(0, 3).join(', ')} />
        </Metrics>
      </Card>
      <Card title="Per system">
        <Table>
          <thead>
            <tr>
              <th>System</th>
              <th className="w-[35%]">Usage</th>
              <th className="!text-right">Play time</th>
              <th className="!text-right">Play revenue</th>
              <th className="!text-right">Sessions</th>
            </tr>
          </thead>
          <tbody>
            {r.rows.map((x) => (
              <tr key={x.console} className={x.sessions === 0 ? 'text-[var(--muted)]' : ''}>
                <td className="font-medium">{x.console}</td>
                <td>
                  <ShareBar share={x.share} tone={x.share < 0.25 ? 'low' : 'ok'} />
                </td>
                <td className="text-right">{formatMinutes(x.minutes)}</td>
                <td className="money text-right">{rupee(x.revenue)}</td>
                <td className="text-right">{x.sessions}</td>
              </tr>
            ))}
          </tbody>
        </Table>
        <p className="text-xs text-[var(--muted)]">Play revenue only (food and drinks are in their own tab).</p>
      </Card>
    </div>
  )
}
