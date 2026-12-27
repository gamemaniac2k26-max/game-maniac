import { useCallback, useEffect, useRef, useState } from 'react'
import {
  CalendarDays,
  CalendarRange,
  Gamepad2,
  MonitorSmartphone,
  Receipt,
  RefreshCw,
  CupSoda,
  Users,
} from 'lucide-react'
import { useExpenses } from '../../hooks/useExpenses'
import { useInventory } from '../../hooks/useInventory'
import { todayKey } from '../../lib/businessDay'
import { type Bill, applyPayment } from '../../lib/payments'
import { useAuthUser } from '../../lib/role'
import { loadAllSessions, saveSession } from '../../lib/storage'
import type { AppSettings, Session } from '../../types'
import { MarkPaidDialog } from '../MarkPaidDialog'
import { DayTab } from './DayTab'
import { DrinksTab } from './DrinksTab'
import { DuesTab } from './DuesTab'
import { GamesTab } from './GamesTab'
import { MonthTab } from './MonthTab'
import { PlayerHistoryDialog } from './PlayerHistoryDialog'
import { PlayersTab } from './PlayersTab'
import { SystemsTab } from './SystemsTab'

type Tab = 'day' | 'month' | 'players' | 'drinks' | 'systems' | 'games' | 'dues'

const TABS: { id: Tab; label: string; hint: string; icon: typeof CalendarDays }[] = [
  { id: 'day', label: 'Day', hint: 'Today’s money & sales', icon: CalendarDays },
  { id: 'month', label: 'Month', hint: 'Revenue, expenses, P&L', icon: CalendarRange },
  { id: 'players', label: 'Players', hint: 'Visits & history', icon: Users },
  { id: 'drinks', label: 'Drinks & stock', hint: 'Sold, profit, low stock', icon: CupSoda },
  { id: 'systems', label: 'Systems', hint: 'Console usage', icon: MonitorSmartphone },
  { id: 'games', label: 'Games', hint: 'Most & least played', icon: Gamepad2 },
  { id: 'dues', label: 'Dues', hint: 'Pending & credit', icon: Receipt },
]

/** Admin reports (Settings → Reports). All data is loaded once and refreshed on demand. */
export function ReportsHub({ initialDate, settings }: { initialDate: string; settings: AppSettings }) {
  const [tab, setTab] = useState<Tab>(() => {
    try {
      const saved = localStorage.getItem('gz_report_tab') as Tab | null
      return saved && TABS.some((t) => t.id === saved) ? saved : 'day'
    } catch {
      return 'day'
    }
  })
  const [sessions, setSessions] = useState<Session[]>([])
  const [loading, setLoading] = useState(true)
  const [loadedAt, setLoadedAt] = useState<Date | null>(null)
  const mobileNav = useRef<HTMLElement | null>(null)

  // Keep the chosen report visible in the phone tab row (scrolls the row only, never the page)
  useEffect(() => {
    const nav = mobileNav.current
    const btn = nav?.querySelector<HTMLElement>(`[data-report-tab="${tab}"]`)
    if (!nav || !btn) return
    nav.scrollTo({ left: btn.offsetLeft - (nav.clientWidth - btn.offsetWidth) / 2, behavior: 'smooth' })
  }, [tab])
  const [error, setError] = useState<string | null>(null)
  const [historyKey, setHistoryKey] = useState<string | null>(null)
  const [collect, setCollect] = useState<Bill | null>(null)
  const { expenses } = useExpenses()
  const { items } = useInventory()
  const user = useAuthUser()
  const today = todayKey()

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setSessions(await loadAllSessions())
      setLoadedAt(new Date())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load entries')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  function chooseTab(next: Tab) {
    setTab(next)
    try {
      localStorage.setItem('gz_report_tab', next)
    } catch {
      /* ignore */
    }
  }

  const shared = { sessions, today, onOpenPlayer: setHistoryKey }

  const updated = loadedAt
    ? loadedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : null

  return (
    <div className="lg:grid lg:grid-cols-[230px_minmax(0,1fr)] lg:items-start lg:gap-5">
      {/* Wide screens: report menu on the side */}
      <nav aria-label="Reports" className="hidden lg:sticky lg:top-4 lg:block">
        <div className="rounded-2xl border border-[var(--line)] bg-white p-2">
          <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            Reports
          </p>
          <ul className="space-y-0.5">
            {TABS.map(({ id, label, hint, icon: Icon }) => {
              const active = tab === id
              return (
                <li key={id}>
                  <button
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => chooseTab(id)}
                    className={`group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      active ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]' : 'text-[var(--ink)] hover:bg-[var(--bg)]'
                    }`}
                  >
                    {active && <span className="absolute inset-y-2 left-0 w-1 rounded-full bg-[var(--accent)]" aria-hidden="true" />}
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                        active ? 'bg-white text-[var(--accent-strong)]' : 'bg-[var(--bg-soft)] text-[var(--muted)] group-hover:text-[var(--ink)]'
                      }`}
                    >
                      <Icon size={16} />
                    </span>
                    <span className="min-w-0">
                      <span className={`block text-sm ${active ? 'font-semibold' : 'font-medium'}`}>{label}</span>
                      <span className="block truncate text-[11px] text-[var(--muted)]">{hint}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--line)] px-2 pt-2">
            <p className="text-[11px] leading-tight text-[var(--muted)]">
              {updated ? (
                <>
                  Updated
                  <br />
                  {updated}
                </>
              ) : (
                'Loading…'
              )}
            </p>
            <button
              type="button"
              className="btn btn-ghost shrink-0 px-2.5 py-1.5 text-xs"
              onClick={() => void reload()}
              aria-label="Refresh reports"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
        </div>
      </nav>

      {/* Phones / tablets: one scrolling row of report names */}
      <div className="mb-4 flex items-center gap-2 lg:hidden">
        <nav ref={mobileNav} aria-label="Reports" className="-mb-px flex flex-1 gap-1 overflow-x-auto border-b border-[var(--line)] [scrollbar-width:none]">
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = tab === id
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                data-report-tab={id}
                onClick={() => chooseTab(id)}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors ${
                  active
                    ? 'border-[var(--accent)] font-semibold text-[var(--accent-strong)]'
                    : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon size={15} />
                {label}
              </button>
            )
          })}
        </nav>
        <button
          type="button"
          className="btn btn-ghost shrink-0 p-2.5"
          onClick={() => void reload()}
          aria-label="Refresh reports"
          title={updated ? `Updated ${updated}` : 'Refresh reports'}
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="min-w-0 space-y-4">
      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-3 text-sm text-[var(--danger)]">{error}</p>
      )}
      {loading && sessions.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">Loading reports…</p>
      ) : tab === 'day' ? (
        <DayTab {...shared} initialDate={initialDate} />
      ) : tab === 'month' ? (
        <MonthTab {...shared} expenses={expenses} />
      ) : tab === 'players' ? (
        <PlayersTab {...shared} />
      ) : tab === 'drinks' ? (
        <DrinksTab {...shared} inventory={items} />
      ) : tab === 'systems' ? (
        <SystemsTab {...shared} consoles={settings.consoles} />
      ) : tab === 'games' ? (
        <GamesTab {...shared} gameList={settings.games || []} />
      ) : (
        <DuesTab {...shared} onCollect={setCollect} />
      )}

      </div>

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
            const updated = applyPayment(collect, {
              ...payload,
              date: todayKey(),
              by: user?.displayName || 'Admin',
            })
            for (const s of updated) await saveSession(s)
            await reload()
          }}
        />
      )}
    </div>
  )
}

export type SharedProps = {
  sessions: Session[]
  today: string
  onOpenPlayer: (key: string) => void
}
