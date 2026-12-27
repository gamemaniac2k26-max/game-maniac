import { useCallback, useEffect, useState } from 'react'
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

const TABS: { id: Tab; label: string; icon: typeof CalendarDays }[] = [
  { id: 'day', label: 'Day', icon: CalendarDays },
  { id: 'month', label: 'Month', icon: CalendarRange },
  { id: 'players', label: 'Players', icon: Users },
  { id: 'drinks', label: 'Drinks & stock', icon: CupSoda },
  { id: 'systems', label: 'Systems', icon: MonitorSmartphone },
  { id: 'games', label: 'Games', icon: Gamepad2 },
  { id: 'dues', label: 'Dues', icon: Receipt },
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

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <div className="tab-scroll flex-1 rounded-xl bg-[var(--bg-soft)] p-1">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`btn flex items-center justify-center gap-1 whitespace-nowrap px-2.5 py-2 text-sm ${
                tab === id ? 'bg-white shadow-sm' : 'border-0 bg-transparent'
              }`}
              onClick={() => chooseTab(id)}
            >
              <Icon size={15} />
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn btn-ghost shrink-0 p-2.5"
          onClick={() => void reload()}
          aria-label="Refresh reports"
          title="Refresh reports"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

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
