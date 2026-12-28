import { useEffect, useMemo, useState } from 'react'
import { format, parseISO } from 'date-fns'
import {
  AlarmClock,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Cloud,
  FileSpreadsheet,
  HardDrive,
  List,
  LogOut,
  UtensilsCrossed,
  Menu,
  MonitorSmartphone,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Users,
  X,
} from 'lucide-react'
import { AlertToast } from './components/AlertToast'
import { BookingForm } from './components/BookingForm'
import { BookingsPanel } from './components/BookingsPanel'
import { EndingSoonPanel } from './components/EndingSoonPanel'
import { EndSessionDialog } from './components/EndSessionDialog'
import { GroupForm } from './components/GroupForm'
import { GroupsPanel } from './components/GroupsPanel'
import { MarkPaidDialog } from './components/MarkPaidDialog'
import { LoginGate } from './components/LoginGate'
import { DayItemsDialog } from './components/DayItemsDialog'
import { PunchCard } from './components/PunchCard'
import { SessionCard } from './components/SessionCard'
import { SessionForm } from './components/SessionForm'
import { SettingsGate } from './components/SettingsGate'
import { SettingsPage } from './components/SettingsPage'
import { StationSidebar } from './components/StationSidebar'
import { SystemsPanel } from './components/SystemsPanel'
import { useBookings } from './hooks/useBookings'
import { useNow } from './hooks/useNow'
import { useSessions } from './hooks/useSessions'
import { useSettings } from './hooks/useSettings'
import { useTimerAlerts } from './hooks/useTimerAlerts'
import {
  businessDayRangeLabel,
  isLiveBusinessDay,
  shiftBusinessDay,
  todayKey,
} from './lib/businessDay'
import { soloToGroupDraft } from './lib/defaults'
import { exportDayExcel } from './lib/exportDayExcel'
import { billForSessions } from './lib/payments'
import {
  AUTH_EXPIRED_EVENT,
  type AuthUser,
  fetchShopName,
  getStoredUser,
  logout as logoutRequest,
  verifySession,
} from './lib/auth'
import { AuthContext } from './lib/role'
import { getStorageMode, migrateLocalToCloudIfNeeded } from './lib/storage'
import {
  compareSortKeys,
  getStationStatuses,
  remainingMsForSession,
  sortKeyForSession,
} from './lib/time'
import type { Booking, GroupBundle, Session } from './types'

type Tab = 'entries' | 'groups' | 'systems' | 'ending' | 'bookings'
type CreateMode = 'solo' | 'group' | null

/** Employees can look back one café day (past-midnight entries) and ahead for bookings. */
const EMPLOYEE_DAYS_BACK = 1
const EMPLOYEE_DAYS_AHEAD = 90

function Dashboard({ user, onLogout }: { user: AuthUser; onLogout: () => void }) {
  const isAdmin = user.role === 'admin'
  const [date, setDate] = useState(() => todayKey())
  const [itemsOpen, setItemsOpen] = useState(false)
  /** When true, dashboard follows the live 6 AM→6 AM café day automatically. */
  const [pinToLiveDay, setPinToLiveDay] = useState(true)
  const [view, setView] = useState<'log' | 'settings'>('log')
  const [settingsUnlocked, setSettingsUnlocked] = useState(false)
  const [tab, setTab] = useState<Tab>('entries')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [createMode, setCreateMode] = useState<CreateMode>(null)
  const [editing, setEditing] = useState<Session | null>(null)
  const [editingGroup, setEditingGroup] = useState<GroupBundle | null>(null)
  const [convertingSolo, setConvertingSolo] = useState(false)
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null)
  const [showSoloForm, setShowSoloForm] = useState(false)
  const [showGroupForm, setShowGroupForm] = useState(false)
  const [showBookingForm, setShowBookingForm] = useState(false)
  const [endingSession, setEndingSession] = useState<Session | null>(null)
  const [collectTarget, setCollectTarget] = useState<
    | { kind: 'solo'; session: Session }
    | { kind: 'group'; group: GroupBundle }
    | null
  >(null)
  const [refreshToken, setRefreshToken] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const [entrySearch, setEntrySearch] = useState('')
  const { settings, update } = useSettings()
  const {
    sessions,
    groups,
    loading,
    error,
    upsert,
    saveGroup,
    remove,
    removeGroup,
    endSession,
    pauseSession,
    resumeSession,
    markPaid,
    markGroupPaid,
    switchGame,
  } = useSessions(date, refreshToken)
  const { bookings, loading: bookingsLoading, upsert: upsertBooking, remove: removeBooking } =
    useBookings(date, refreshToken)
  const mode = getStorageMode()
  const now = useNow(view === 'log')
  const liveDay = todayKey(now)
  const isToday = isLiveBusinessDay(date, now)
  const { toast, dismissToast } = useTimerAlerts(sessions, now, view === 'log' && isToday)

  // Stay on the live café day through midnight until 6 AM, then roll forward
  useEffect(() => {
    if (!pinToLiveDay) return
    if (date !== liveDay) setDate(liveDay)
  }, [liveDay, pinToLiveDay, date])

  useEffect(() => {
    if (mode !== 'cloud' || !isAdmin) return
    void migrateLocalToCloudIfNeeded().then((result) => {
      if (result.migrated) {
        // Force refresh of today's list after upload
        window.dispatchEvent(new Event('gz-sessions'))
      }
    })
  }, [mode, isAdmin])

  const titleDate = useMemo(() => {
    try {
      const label = format(parseISO(date), 'EEE, d MMM yyyy')
      return `${label} · ${businessDayRangeLabel(date)}`
    } catch {
      return date
    }
  }, [date])

  const minDate = isAdmin ? undefined : shiftBusinessDay(liveDay, -EMPLOYEE_DAYS_BACK)
  const maxDate = isAdmin ? undefined : shiftBusinessDay(liveDay, EMPLOYEE_DAYS_AHEAD)

  function goToDay(next: string, followLive: boolean) {
    if (!next) return
    let target = next
    if (minDate && target < minDate) target = minDate
    if (maxDate && target > maxDate) target = maxDate
    setPinToLiveDay(followLive)
    setDate(target)
  }

  const stations = useMemo(
    () => getStationStatuses(settings.consoles, sessions, now, date),
    [settings.consoles, sessions, now, date],
  )

  const endingSoonCount = useMemo(() => {
    if (!isToday) return 0
    return sessions.filter((session) => {
      const left = remainingMsForSession(session, now)
      return left != null && left > 0 && left <= 5 * 60 * 1000
    }).length
  }, [sessions, now, isToday])

  const soloEntries = useMemo(() => {
    const q = entrySearch.trim().toLowerCase()
    const solos = sessions.filter((session) => !session.groupId)
    if (!q) {
      return [...solos].sort((a, b) =>
        compareSortKeys(sortKeyForSession(a, now), sortKeyForSession(b, now)),
      )
    }
    const scored = solos.map((session) => {
      const name = (session.name || '').toLowerCase()
      const friends = (session.friends || '').toLowerCase()
      const consoleName = (session.console || '').toLowerCase()
      let score = 0
      if (name === q) score = 300
      else if (name.startsWith(q)) score = 200
      else if (name.includes(q)) score = 100
      else if (friends.includes(q)) score = 50
      else if (consoleName.includes(q)) score = 10
      return { session, score }
    })
    return scored
      .filter((row) => row.score > 0)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score
        return compareSortKeys(sortKeyForSession(a.session, now), sortKeyForSession(b.session, now))
      })
      .map((row) => row.session)
  }, [sessions, now, entrySearch])

  const freeCount = stations.filter((s) => s.state === 'free').length
  const busyCount = stations.length - freeCount

  function handleEndSession(session: Session) {
    setEndingSession(session)
  }

  if (view === 'settings' && isAdmin) {
    if (!settingsUnlocked) {
      return (
        <SettingsGate
          shopName={settings.shopName}
          onBack={() => {
            setSettingsUnlocked(false)
            setView('log')
          }}
          onUnlock={() => setSettingsUnlocked(true)}
        />
      )
    }
    return (
      <SettingsPage
        settings={settings}
        date={date}
        onBack={() => {
          setSettingsUnlocked(false)
          setView('log')
        }}
        onSave={async (next) => {
          await update(next)
        }}
      />
    )
  }

  return (
    <div className="app-layout">
      <StationSidebar
        stations={stations}
        now={now}
        isToday={isToday}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onEndSession={handleEndSession}
        onPauseSession={(session) => void pauseSession(session.id)}
        onResumeSession={(session) => void resumeSession(session.id)}
      />

      <div className="app-shell">
        <header className="sticky top-0 z-20 -mx-3 mb-3 border-b border-[var(--line)] bg-[color-mix(in_srgb,var(--bg)_92%,transparent)] px-3 py-3 backdrop-blur-md">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2">
              <button
                type="button"
                className="btn btn-ghost mt-0.5 shrink-0 p-2.5"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open systems sidebar"
              >
                <Menu size={20} />
              </button>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">
                  {settings.shopName}
                </p>
                <h1 className="mt-0.5 text-xl font-bold tracking-tight sm:text-2xl">Dashboard</h1>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--muted)]">
                  {!isAdmin && (
                    <span className="chip bg-sky-100 text-sky-900" title="Employee account">
                      {user.displayName}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1">
                    {mode === 'cloud' ? <Cloud size={12} /> : <HardDrive size={12} />}
                    {mode === 'cloud' ? 'Live sync on' : 'Local mode'}
                  </span>
                  {isToday && (
                    <span className="inline-flex items-center gap-1">
                      <span className="chip bg-emerald-100 text-emerald-800">{freeCount} free</span>
                      <span className="chip bg-amber-100 text-amber-900">{busyCount} busy</span>
                    </span>
                  )}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                className="btn btn-ghost p-2.5"
                onClick={() => {
                  setRefreshing(true)
                  setRefreshToken((n) => n + 1)
                  window.setTimeout(() => setRefreshing(false), 700)
                }}
                aria-label="Refresh data"
                title="Refresh latest data"
              >
                <RefreshCw size={20} className={refreshing || loading ? 'animate-spin' : ''} />
              </button>
              {isAdmin && (
                <button
                  type="button"
                  className="btn btn-ghost p-2.5"
                  onClick={() => {
                    setSettingsUnlocked(false)
                    setView('settings')
                  }}
                  aria-label="Settings"
                >
                  <Settings size={20} />
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost p-2.5"
                onClick={() => {
                  if (confirm(`Log out ${user.displayName}?`)) onLogout()
                }}
                aria-label="Log out"
                title={`Logged in as ${user.displayName} · Log out`}
              >
                <LogOut size={20} />
              </button>
            </div>
          </div>

          <div className="date-toolbar mt-3">
            <button
              type="button"
              className="btn btn-ghost shrink-0 p-2.5"
              onClick={() => goToDay(shiftBusinessDay(date, -1), false)}
              aria-label="Previous café day"
              disabled={!!minDate && date <= minDate}
            >
              <ChevronLeft size={18} />
            </button>
            <input
              type="date"
              className="field py-2 text-center font-medium"
              value={date}
              min={minDate}
              max={maxDate}
              onChange={(e) => goToDay(e.target.value, false)}
              title="Café day starts at 6 AM"
            />
            <button
              type="button"
              className="btn btn-ghost shrink-0 p-2.5"
              onClick={() => goToDay(shiftBusinessDay(date, 1), false)}
              aria-label="Next café day"
              disabled={!!maxDate && date >= maxDate}
            >
              <ChevronRight size={18} />
            </button>
            <button
              type="button"
              className="btn btn-ghost shrink-0 whitespace-nowrap px-3 py-2 text-sm"
              onClick={() => goToDay(todayKey(), true)}
              title="Current café day (6 AM → 6 AM)"
            >
              Today
            </button>
            {isAdmin && (
            <button
              type="button"
              className="btn btn-ghost shrink-0 whitespace-nowrap px-3 py-2 text-sm"
              onClick={() => setItemsOpen(true)}
              title="Food sold with customer names · copy to Excel"
            >
              <UtensilsCrossed size={15} />
              <span className="hidden xs:inline sm:inline">Food</span>
            </button>
            )}
            {isAdmin && (
            <button
              type="button"
              className="btn btn-ghost shrink-0 whitespace-nowrap px-3 py-2 text-sm"
              onClick={() => exportDayExcel(sessions, date)}
              disabled={sessions.length === 0}
              title={
                sessions.length === 0
                  ? 'No entries for this day'
                  : `Export ${date} to Excel`
              }
            >
              <FileSpreadsheet size={15} />
              <span className="hidden xs:inline sm:inline">Excel</span>
            </button>
            )}
          </div>

          {!isAdmin && <PunchCard />}

          <div className="tab-scroll mt-3">
            <button
              type="button"
              className={`btn ${
                tab === 'entries' ? 'bg-white shadow-sm' : 'border-0 bg-transparent'
              }`}
              onClick={() => setTab('entries')}
            >
              <List size={15} />
              Entries
            </button>
            <button
              type="button"
              className={`btn ${
                tab === 'groups' ? 'bg-white shadow-sm' : 'border-0 bg-transparent'
              }`}
              onClick={() => setTab('groups')}
            >
              <Users size={15} />
              Groups
            </button>
            <button
              type="button"
              className={`btn ${
                tab === 'systems' ? 'bg-white shadow-sm' : 'border-0 bg-transparent'
              }`}
              onClick={() => setTab('systems')}
            >
              <MonitorSmartphone size={15} />
              Systems
            </button>
            <button
              type="button"
              className={`btn ${
                tab === 'ending' ? 'bg-white shadow-sm' : 'border-0 bg-transparent'
              }`}
              onClick={() => setTab('ending')}
            >
              <AlarmClock size={15} />
              5 min
              {endingSoonCount > 0 && (
                <span className="chip bg-orange-200 text-orange-950">{endingSoonCount}</span>
              )}
            </button>
            <button
              type="button"
              className={`btn ${
                tab === 'bookings' ? 'bg-white shadow-sm' : 'border-0 bg-transparent'
              }`}
              onClick={() => setTab('bookings')}
            >
              <CalendarClock size={15} />
              Book
              {bookings.length > 0 && (
                <span className="chip bg-violet-100 text-violet-800">{bookings.length}</span>
              )}
            </button>
          </div>
        </header>

        {toast && <AlertToast toast={toast} onClose={dismissToast} />}

        <p className="mb-3 text-sm text-[var(--muted)]">
          {titleDate}
          {isToday ? ' · live timers (past midnight OK until 6 AM)' : ''}
          {isAdmin && ' · Open Settings → Fund for monthly P&L'}
        </p>

        {tab === 'ending' ? (
          <EndingSoonPanel sessions={sessions} now={now} isToday={isToday} />
        ) : tab === 'systems' ? (
          <SystemsPanel stations={stations} isToday={isToday} />
        ) : tab === 'bookings' ? (
          <BookingsPanel
            bookings={bookings}
            loading={bookingsLoading}
            onAdd={() => {
              setEditingBooking(null)
              setShowBookingForm(true)
            }}
            onEdit={(booking) => {
              setEditingBooking(booking)
              setShowBookingForm(true)
            }}
            onDelete={async (booking) => {
              const systems =
                (booking.consoles && booking.consoles.length
                  ? booking.consoles
                  : [booking.console]
                ).join(', ')
              if (confirm(`Delete booking for ${booking.name} (${systems})?`)) {
                await removeBooking(booking.id)
              }
            }}
          />
        ) : tab === 'groups' || tab === 'entries' ? (
          <div className="space-y-3">
            <div className="relative">
              <Search
                size={15}
                className="pointer-events-none absolute left-3.5 top-1/2 z-[1] -translate-y-1/2 text-[var(--muted)]"
              />
              <input
                className="field !pl-11"
                value={entrySearch}
                onChange={(e) => setEntrySearch(e.target.value)}
                placeholder={
                  tab === 'groups' ? 'Search group / player name…' : 'Search player name…'
                }
                autoComplete="off"
              />
            </div>

            {tab === 'groups' ? (
              <GroupsPanel
                groups={groups}
                search={entrySearch}
                now={isToday ? now : undefined}
                onEdit={(group) => {
                  setConvertingSolo(false)
                  setEditingGroup(group)
                  setShowGroupForm(true)
                }}
                onDelete={async (group) => {
                  if (
                    confirm(
                      `Delete whole group for ${group.name}? This removes all assigned systems.`,
                    )
                  ) {
                    await removeGroup(group.groupId)
                  }
                }}
                onEndSession={handleEndSession}
                onPauseSession={(session) => void pauseSession(session.id)}
                onResumeSession={(session) => void resumeSession(session.id)}
                onCollectPayment={(group) => setCollectTarget({ kind: 'group', group })}
              />
            ) : (
              <>
                {loading && <p className="text-sm text-[var(--muted)]">Loading…</p>}
                {error && (
                  <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-3 text-sm text-[var(--danger)]">
                    {error}
                  </p>
                )}
                {!loading && soloEntries.length === 0 && (
                  <div className="surface rise px-4 py-10 text-center">
                    <p className="text-lg font-semibold">
                      {entrySearch.trim() ? 'No matching players' : 'No solo entries yet'}
                    </p>
                    <p className="mt-1 text-sm text-[var(--muted)]">
                      {entrySearch.trim()
                        ? 'Try another name, or clear search'
                        : 'Tap + for Solo, or open Groups for multi-system bookings'}
                    </p>
                  </div>
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {soloEntries.map((session) => (
                    <SessionCard
                      key={session.id}
                      session={session}
                      now={isToday ? now : undefined}
                      onEdit={() => {
                        setEditing(session)
                        setShowSoloForm(true)
                      }}
                      onDelete={async () => {
                        if (confirm(`Delete entry for ${session.name}?`)) {
                          await remove(session.id)
                        }
                      }}
                      onEnd={() => handleEndSession(session)}
                      onPause={() => void pauseSession(session.id)}
                      onResume={() => void resumeSession(session.id)}
                      onCollectPayment={() => setCollectTarget({ kind: 'solo', session })}
                      gameOptions={settings.games}
                      onSwitchGame={(name) => void switchGame(session.id, name)}
                      onConvertToGroup={() => {
                        setConvertingSolo(true)
                        setEditingGroup(soloToGroupDraft(session))
                        setShowGroupForm(true)
                      }}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        ) : null}

        {createMode && (
          <div
            className="fixed z-30 w-[min(240px,calc(100vw-2.5rem))] overflow-hidden rounded-2xl border border-[var(--line)] bg-white shadow-xl"
            style={{
              bottom: 'calc(88px + env(safe-area-inset-bottom, 0px))',
              right: 'calc(20px + env(safe-area-inset-right, 0px))',
            }}
          >
            <div className="flex items-center justify-between border-b border-[var(--line)] px-3 py-2">
              <span className="text-sm font-semibold">Add</span>
              <button
                type="button"
                className="btn btn-ghost p-1.5"
                onClick={() => setCreateMode(null)}
                aria-label="Close"
              >
                <X size={14} />
              </button>
            </div>
            <button
              type="button"
              className="flex w-full items-center gap-2 px-3 py-3 text-left text-sm font-medium hover:bg-[var(--bg)]"
              onClick={() => {
                setCreateMode(null)
                setEditing(null)
                setShowSoloForm(true)
              }}
            >
              <List size={16} /> Solo customer
            </button>
            <button
              type="button"
              className="flex w-full items-center gap-2 border-t border-[var(--line)] px-3 py-3 text-left text-sm font-medium hover:bg-[var(--bg)]"
              onClick={() => {
                setCreateMode(null)
                setConvertingSolo(false)
                setEditingGroup(null)
                setShowGroupForm(true)
                setTab('groups')
              }}
            >
              <Users size={16} /> Group (multi system)
            </button>
            <button
              type="button"
              className="flex w-full items-center gap-2 border-t border-[var(--line)] px-3 py-3 text-left text-sm font-medium hover:bg-[var(--bg)]"
              onClick={() => {
                setCreateMode(null)
                setEditingBooking(null)
                setShowBookingForm(true)
                setTab('bookings')
              }}
            >
              <CalendarClock size={16} /> Booking
            </button>
          </div>
        )}

        <button
          type="button"
          className="btn btn-primary fab-add fixed z-30 h-14 w-14 rounded-full p-0 shadow-lg shadow-teal-900/25"
          onClick={() => setCreateMode((prev) => (prev ? null : 'solo'))}
          aria-label="Add entry"
        >
          {createMode ? <X size={24} /> : <Plus size={26} />}
        </button>

        {showSoloForm && (
          <SessionForm
            date={date}
            settings={settings}
            bookings={bookings}
            sessions={sessions}
            initial={editing}
            onClose={() => {
              setShowSoloForm(false)
              setEditing(null)
            }}
            onSave={async (input, id) => {
              await upsert(input, id)
            }}
            onRemoveBookings={async (ids) => {
              for (const id of ids) {
                await removeBooking(id)
              }
            }}
          />
        )}

        {showGroupForm && (
          <GroupForm
            date={date}
            settings={settings}
            bookings={bookings}
            sessions={sessions}
            initial={editingGroup}
            convertingSolo={convertingSolo}
            onClose={() => {
              setShowGroupForm(false)
              setEditingGroup(null)
              setConvertingSolo(false)
            }}
            onSave={async (payload) => {
              await saveGroup(payload)
              setConvertingSolo(false)
              setTab('groups')
            }}
            onRemoveBookings={async (ids) => {
              for (const id of ids) {
                await removeBooking(id)
              }
            }}
          />
        )}

        {showBookingForm && (
          <BookingForm
            date={date}
            settings={settings}
            bookings={bookings}
            sessions={sessions}
            initial={editingBooking}
            onClose={() => {
              setShowBookingForm(false)
              setEditingBooking(null)
            }}
            onSave={async (input, id) => {
              await upsertBooking(input, id)
            }}
            onRemoveBookings={async (ids) => {
              for (const id of ids) {
                await removeBooking(id)
              }
            }}
          />
        )}

        {endingSession && (
          <EndSessionDialog
            session={endingSession}
            now={now}
            onClose={() => setEndingSession(null)}
            onConfirm={async ({ endTime, price, drinks, food, chips }) => {
              await endSession(endingSession.id, { endTime, price, drinks, food, chips })
            }}
          />
        )}

        {itemsOpen && isAdmin && (
          <DayItemsDialog date={date} sessions={sessions} onClose={() => setItemsOpen(false)} />
        )}

        {collectTarget && (
          <MarkPaidDialog
            name={
              collectTarget.kind === 'solo'
                ? collectTarget.session.name
                : collectTarget.group.name
            }
            bill={billForSessions(
              collectTarget.kind === 'solo' ? [collectTarget.session] : collectTarget.group.sessions,
            )}
            onClose={() => setCollectTarget(null)}
            onConfirm={async (payload) => {
              if (collectTarget.kind === 'solo') {
                await markPaid(collectTarget.session.id, payload)
              } else {
                await markGroupPaid(collectTarget.group.groupId, payload)
              }
            }}
          />
        )}
      </div>
    </div>
  )
}

/**
 * Login shell: shows the login screen until the admin (shop PIN) or an employee
 * signs in, then the dashboard with that role. The server enforces every permission;
 * the UI just hides what a role cannot use.
 */
export default function App() {
  const [user, setUser] = useState<AuthUser | null>(() => getStoredUser())
  const [checking, setChecking] = useState(() => !!getStoredUser())
  const [shopName, setShopName] = useState('Gaming Zone')

  useEffect(() => {
    void fetchShopName().then(setShopName)
  }, [])

  // Re-check a saved login (e.g. employee deactivated or password reset since)
  useEffect(() => {
    if (!getStoredUser()) return
    let cancelled = false
    void verifySession().then((u) => {
      if (cancelled) return
      setUser(u)
      setChecking(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const onExpired = () => setUser(null)
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired)
  }, [])

  if (checking) {
    return (
      <div className="flex min-h-svh items-center justify-center text-sm text-[var(--muted)]">
        Loading…
      </div>
    )
  }

  if (!user) {
    return <LoginGate shopName={shopName} onLogin={setUser} />
  }

  return (
    <AuthContext.Provider value={user}>
      <Dashboard
        key={user.id}
        user={user}
        onLogout={() => {
          void logoutRequest().then(() => setUser(null))
        }}
      />
    </AuthContext.Provider>
  )
}
