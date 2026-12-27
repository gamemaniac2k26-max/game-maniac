import { useMemo } from 'react'
import { Wallet } from 'lucide-react'
import { buildBills, receivedOn } from '../../lib/payments'
import { AnalyticsReports } from '../AnalyticsReports'
import type { SharedProps } from './ReportsHub'
import { Card, Metric, Metrics, rupee } from './ui'

/** Day tab: money actually received today (incl. old dues) + the existing day report. */
export function DayTab({ sessions, today, initialDate }: SharedProps & { initialDate: string }) {
  const bills = useMemo(() => buildBills(sessions), [sessions])
  const received = useMemo(() => receivedOn(bills, today), [bills, today])
  const dueToday = useMemo(
    () => Math.round(bills.filter((b) => b.date === today).reduce((s, b) => s + b.due, 0)),
    [bills, today],
  )

  return (
    <div className="space-y-4">
      <Card title="Money received today" icon={<Wallet size={16} />}>
        <Metrics>
          <Metric label="Cash" value={rupee(received.cash)} />
          <Metric label="UPI" value={rupee(received.upi)} />
          <Metric label="Total received" value={rupee(received.total)} tone="ok" />
          <Metric label="From older dues" value={rupee(received.forOlder)} hint="paid today for past visits" />
          <Metric label="Left unpaid today" value={rupee(dueToday)} tone={dueToday > 0 ? 'warn' : undefined} />
        </Metrics>
        <p className="text-xs text-[var(--muted)]">
          Counted by the day the money came in, so it matches the cash drawer. The day report below counts each
          bill on the day of the visit.
        </p>
      </Card>
      <AnalyticsReports initialDate={initialDate} />
    </div>
  )
}
