import type { ReactNode } from 'react'
import { format, parseISO } from 'date-fns'
import { FileSpreadsheet } from 'lucide-react'
import { type Period, type PeriodPreset, presetPeriod } from '../../lib/reports'

export const rupee = (n: number | null | undefined) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`

export function dayLabel(date: string, withYear = false) {
  try {
    return format(parseISO(date), withYear ? 'd MMM yyyy' : 'd MMM')
  } catch {
    return date
  }
}

export function Metric({
  label,
  value,
  tone,
  hint,
}: {
  label: string
  value: ReactNode
  tone?: 'ok' | 'bad' | 'warn'
  hint?: string
}) {
  const color =
    tone === 'ok' ? 'text-emerald-700' : tone === 'bad' ? 'text-red-700' : tone === 'warn' ? 'text-amber-700' : 'text-[var(--ink)]'
  return (
    <div className="rounded-xl bg-[var(--bg)] px-3 py-2.5">
      <div className="text-xs text-[var(--muted)]">{label}</div>
      <div className={`money mt-0.5 truncate text-lg font-bold ${color}`}>{value}</div>
      {hint && <div className="truncate text-[11px] text-[var(--muted)]">{hint}</div>}
    </div>
  )
}

export function Metrics({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">{children}</div>
}

export function Card({
  title,
  icon,
  right,
  children,
}: {
  title: string
  icon?: ReactNode
  right?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="surface space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          {icon}
          {title}
        </h2>
        {right}
      </div>
      {children}
    </section>
  )
}

export function ExcelButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="btn btn-ghost px-3 py-1.5 text-sm" onClick={onClick}>
      <FileSpreadsheet size={14} /> Excel
    </button>
  )
}

const PRESETS: { id: PeriodPreset; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'month', label: 'This month' },
  { id: 'lastMonth', label: 'Last month' },
  { id: 'all', label: 'All time' },
]

export type PeriodState = { preset: PeriodPreset | 'custom'; from: string; to: string }

export function resolvePeriod(state: PeriodState, today: string): Period {
  if (state.preset === 'custom') {
    const from = state.from || today
    const to = state.to && state.to >= from ? state.to : from
    return { from, to, label: `${dayLabel(from)} – ${dayLabel(to)}` }
  }
  return presetPeriod(state.preset, today)
}

export function PeriodPicker({
  value,
  onChange,
  today,
}: {
  value: PeriodState
  onChange: (next: PeriodState) => void
  today: string
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        className="field w-auto py-1.5 text-sm"
        value={value.preset}
        aria-label="Period"
        onChange={(e) => {
          const preset = e.target.value as PeriodState['preset']
          if (preset === 'custom') {
            const p = resolvePeriod(value, today)
            onChange({ preset, from: p.from.startsWith('0000') ? today : p.from, to: p.to.startsWith('9999') ? today : p.to })
          } else {
            onChange({ ...value, preset })
          }
        }}
      >
        {PRESETS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
        <option value="custom">Custom dates…</option>
      </select>
      {value.preset === 'custom' && (
        <>
          <input
            type="date"
            className="field w-auto py-1.5 text-sm"
            value={value.from}
            max={today}
            aria-label="From"
            onChange={(e) => onChange({ ...value, from: e.target.value })}
          />
          <span className="text-sm text-[var(--muted)]">to</span>
          <input
            type="date"
            className="field w-auto py-1.5 text-sm"
            value={value.to}
            max={today}
            aria-label="To"
            onChange={(e) => onChange({ ...value, to: e.target.value })}
          />
        </>
      )}
    </div>
  )
}

/** Horizontal share bar used in tables. */
export function ShareBar({ share, tone = 'ok' }: { share: number; tone?: 'ok' | 'low' }) {
  const pct = Math.max(share > 0 ? 3 : 0, Math.min(100, Math.round(share * 100)))
  return (
    <div className="h-2 w-full rounded-full bg-[var(--bg-soft)]">
      <div
        className={`h-2 rounded-full ${tone === 'low' ? 'bg-orange-400' : 'bg-teal-500'}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-[var(--line)] px-3 py-6 text-center text-sm text-[var(--muted)]">
      {children}
    </p>
  )
}

/** Simple responsive table wrapper (scrolls sideways on small phones). */
export function Table({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[520px] border-collapse text-sm [&_td]:border-b [&_td]:border-[var(--line)] [&_td]:px-2 [&_td]:py-2 [&_th]:border-b [&_th]:border-[var(--line)] [&_th]:px-2 [&_th]:py-2 [&_th]:text-left [&_th]:text-xs [&_th]:font-semibold [&_th]:text-[var(--muted)]">
        {children}
      </table>
    </div>
  )
}
