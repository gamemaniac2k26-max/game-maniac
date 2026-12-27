import { useMemo, useState } from 'react'
import { Gamepad2 } from 'lucide-react'
import { downloadExcel } from '../../lib/exportTable'
import { formatMinutes, gamesReport } from '../../lib/reports'
import type { SharedProps } from './ReportsHub'
import { Card, Empty, ExcelButton, Metric, Metrics, type PeriodState, PeriodPicker, ShareBar, Table, resolvePeriod, rupee } from './ui'

export function GamesTab({ sessions, today, gameList }: SharedProps & { gameList: string[] }) {
  const [period, setPeriod] = useState<PeriodState>({ preset: 'month', from: today, to: today })
  const p = resolvePeriod(period, today)
  const r = useMemo(() => gamesReport(sessions, gameList, p), [sessions, gameList, p.from, p.to]) // eslint-disable-line react-hooks/exhaustive-deps
  const maxShare = Math.max(0.0001, ...r.rows.map((x) => x.share))
  const tagged = r.taggedSessions + r.untaggedSessions
  const coverage = tagged ? Math.round((r.taggedSessions / tagged) * 100) : 0

  return (
    <div className="space-y-4">
      <Card
        title={`Games · ${p.label}`}
        icon={<Gamepad2 size={16} />}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <PeriodPicker value={period} onChange={setPeriod} today={today} />
            <ExcelButton
              onClick={() =>
                downloadExcel(`games-${p.from}-${p.to}`, [
                  {
                    name: 'Games',
                    rows: r.rows.map((x) => ({
                      Game: x.name,
                      Hours: Math.round((x.minutes / 60) * 10) / 10,
                      'Share %': Math.round(x.share * 100),
                      'Play revenue': x.revenue,
                      Players: x.players,
                      Entries: x.sessions,
                    })),
                  },
                ])
              }
            />
          </div>
        }
      >
        <Metrics>
          <Metric label="Most played" value={r.mostPlayed?.name || '—'} hint={r.mostPlayed ? formatMinutes(r.mostPlayed.minutes) : undefined} tone="ok" />
          <Metric label="Top revenue" value={r.topRevenue?.name || '—'} hint={r.topRevenue ? rupee(r.topRevenue.revenue) : undefined} />
          <Metric label="Least played" value={r.leastPlayed?.name || '—'} hint={r.leastPlayed ? formatMinutes(r.leastPlayed.minutes) : undefined} tone="bad" />
          <Metric label="Not played" value={r.notPlayed.length} tone={r.notPlayed.length ? 'warn' : undefined} hint="from your games list" />
          <Metric label="Entries with games" value={`${coverage}%`} hint={`${r.taggedSessions} of ${tagged}`} />
          <Metric label="Switched games" value={r.multiGameSessions} hint="entries with 2+ games" />
        </Metrics>
      </Card>

      <Card title="Per game">
        {r.rows.length === 0 ? (
          <Empty>No games yet. Add your games in Settings → Setup → Games, then pick them on entries.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Game</th>
                <th className="w-[32%]">Share of play time</th>
                <th className="!text-right">Play time</th>
                <th className="!text-right">Revenue</th>
                <th className="!text-right">Players</th>
              </tr>
            </thead>
            <tbody>
              {r.rows.map((x) => (
                <tr key={x.name} className={x.minutes === 0 ? 'text-[var(--muted)]' : ''}>
                  <td className="font-medium">
                    {x.name}
                    {x.minutes === 0 && <span className="chip ml-1.5 bg-orange-100 text-orange-800">not played</span>}
                    {!x.inList && x.minutes > 0 && <span className="chip ml-1.5 bg-[var(--bg-soft)]">not in list</span>}
                  </td>
                  <td>
                    <ShareBar share={x.share / maxShare} tone={x.share / maxShare < 0.2 ? 'low' : 'ok'} />
                  </td>
                  <td className="text-right">
                    {formatMinutes(x.minutes)} <span className="text-[var(--muted)]">· {Math.round(x.share * 100)}%</span>
                  </td>
                  <td className="money text-right">{rupee(x.revenue)}</td>
                  <td className="text-right">{x.players}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        {r.untaggedSessions > 0 && (
          <p className="text-xs text-[var(--muted)]">
            {r.untaggedSessions} entries ({formatMinutes(r.untaggedMinutes)}) had no game picked and are not counted above.
          </p>
        )}
        <p className="text-xs text-[var(--muted)]">
          Play time per game comes from “Switch game” times; games picked without times share the entry's time equally.
          Revenue is the play price split the same way.
        </p>
      </Card>
    </div>
  )
}
