import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  BarChart3,
  Cloud,
  HardDrive,
  Package,
  Plus,
  Settings2,
  Trash2,
  Contact,
  UserCog,
  UtensilsCrossed,
  Vault,
  Wallet,
} from 'lucide-react'
import { dedupeGames, gameKey, gameNames } from '../lib/games'
import { exportAllLocal, getStorageMode, importAllLocal, loadSessionsInRange } from '../lib/storage'
import { shiftBusinessDay, todayKey } from '../lib/businessDay'
import type { AppSettings } from '../types'
import { ReportsHub } from './reports/ReportsHub'
import { CustomersManager } from './CustomersManager'
import { StaffAttendance } from './StaffAttendance'
import { EmployeesManager } from './EmployeesManager'
import { CustomersDashboard } from './reports/CustomersDashboard'
import { ExpenseManager } from './ExpenseManager'
import { FundSection } from './FundSection'
import { InventoryManager } from './InventoryManager'

type Section = 'reports' | 'customers' | 'fund' | 'expense' | 'inventory' | 'food' | 'staff' | 'setup'

export function SettingsPage({
  settings,
  date,
  onBack,
  onSave,
}: {
  settings: AppSettings
  date: string
  onBack: () => void
  onSave: (next: AppSettings) => Promise<void>
}) {
  const [section, setSection] = useState<Section>('reports')
  const [draft, setDraft] = useState(settings)
  const [consoleInput, setConsoleInput] = useState('')
  const [gameInput, setGameInput] = useState('')
  const [pastGames, setPastGames] = useState<string[]>([])

  // Suggest games already typed on past entries (last 90 days)
  useEffect(() => {
    if (section !== 'setup') return
    let cancelled = false
    void loadSessionsInRange(shiftBusinessDay(todayKey(), -90), todayKey())
      .then((list) => {
        if (cancelled) return
        const counts = new Map<string, { name: string; n: number }>()
        for (const s of list) {
          for (const name of gameNames(s)) {
            const key = name.toLowerCase()
            const row = counts.get(key) || { name, n: 0 }
            row.n += 1
            counts.set(key, row)
          }
        }
        setPastGames(Array.from(counts.values()).sort((a, b) => b.n - a.n).map((r) => r.name))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [section])

  const games = draft.games || []
  const [gameNote, setGameNote] = useState<string | null>(null)
  /** Add one game, or many at once (one per line or comma-separated). Duplicates are skipped. */
  function addGame(raw: string) {
    const typed = raw.split(/[\n,]+/).map((g) => g.trim()).filter(Boolean)
    if (!typed.length) return
    const before = draft.games || []
    const next = dedupeGames([...before, ...typed])
    const added = next.length - before.length
    const skipped = typed.length - added
    setDraft((prev) => ({ ...prev, games: next }))
    setGameInput('')
    setGameNote(
      added > 0
        ? `Added ${added} game${added === 1 ? '' : 's'}${skipped > 0 ? ` · ${skipped} duplicate${skipped === 1 ? '' : 's'} skipped` : ''} · tap “Save settings”`
        : 'Already in the list',
    )
  }
  function removeGame(name: string) {
    setDraft((prev) => ({ ...prev, games: (prev.games || []).filter((g) => g !== name) }))
  }
  const [message, setMessage] = useState<string | null>(null)
  const mode = getStorageMode()

  async function save() {
    await onSave({
      ...draft,
      shopName: draft.shopName.trim() || 'Gaming Zone',
      consoles: draft.consoles.filter(Boolean),
      games: dedupeGames(draft.games || []),
    })
    setMessage('Saved')
    setTimeout(() => setMessage(null), 1500)
  }

  function addConsole() {
    const value = consoleInput.trim()
    if (!value) return
    if (draft.consoles.includes(value)) {
      setConsoleInput('')
      return
    }
    setDraft((prev) => ({ ...prev, consoles: [...prev.consoles, value] }))
    setConsoleInput('')
  }

  function removeConsole(name: string) {
    setDraft((prev) => ({ ...prev, consoles: prev.consoles.filter((c) => c !== name) }))
  }

  function downloadBackup() {
    const blob = new Blob([exportAllLocal()], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `gaming-zone-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  function restoreBackup(file: File) {
    const reader = new FileReader()
    reader.onload = () => {
      void (async () => {
        try {
          await importAllLocal(String(reader.result))
          setMessage(
            mode === 'cloud'
              ? 'Backup uploaded to cloud — refresh if needed'
              : 'Backup restored on this device',
          )
        } catch {
          setMessage('Invalid backup file')
        }
      })()
    }
    reader.readAsText(file)
  }

  return (
    <div className="app-shell rise pb-8">
      <header className="flex items-center gap-3 py-4">
        <button type="button" className="btn btn-ghost p-2" onClick={onBack} aria-label="Back">
          <ArrowLeft size={18} />
        </button>
        <div>
          <h1 className="text-xl font-semibold">Settings</h1>
          <p className="text-sm text-[var(--muted)]">
            Reports · Customers · Fund · Expense · Inventory · Food · Staff · Setup
          </p>
        </div>
      </header>

      <div className="tab-scroll mb-4 rounded-xl bg-[var(--bg-soft)] p-1">
        <button
          type="button"
          className={`btn flex items-center justify-center gap-1 px-2 py-2 text-sm ${
            section === 'reports' ? 'bg-white shadow-sm' : 'border-0 bg-transparent'
          }`}
          onClick={() => setSection('reports')}
        >
          <BarChart3 size={15} />
          Reports
        </button>
        <button
          type="button"
          className={`btn flex items-center justify-center gap-1 px-2 py-2 text-sm ${
            section === 'customers' ? 'bg-white shadow-sm' : 'border-0 bg-transparent'
          }`}
          onClick={() => setSection('customers')}
        >
          <Contact size={15} />
          Customers
        </button>
        <button
          type="button"
          className={`btn flex items-center justify-center gap-1 px-2 py-2 text-sm ${
            section === 'fund' ? 'bg-white shadow-sm' : 'border-0 bg-transparent'
          }`}
          onClick={() => setSection('fund')}
        >
          <Vault size={15} />
          Fund
        </button>
        <button
          type="button"
          className={`btn flex items-center justify-center gap-1 px-2 py-2 text-sm ${
            section === 'expense' ? 'bg-white shadow-sm' : 'border-0 bg-transparent'
          }`}
          onClick={() => setSection('expense')}
        >
          <Wallet size={15} />
          Expense
        </button>
        <button
          type="button"
          className={`btn flex items-center justify-center gap-1 px-2 py-2 text-sm ${
            section === 'inventory' ? 'bg-white shadow-sm' : 'border-0 bg-transparent'
          }`}
          onClick={() => setSection('inventory')}
        >
          <Package size={15} />
          Inventory
        </button>
        <button
          type="button"
          className={`btn flex items-center justify-center gap-1 px-2 py-2 text-sm ${
            section === 'food' ? 'bg-white shadow-sm' : 'border-0 bg-transparent'
          }`}
          onClick={() => setSection('food')}
        >
          <UtensilsCrossed size={15} />
          Food
        </button>
        <button
          type="button"
          className={`btn flex items-center justify-center gap-1 px-2 py-2 text-sm ${
            section === 'staff' ? 'bg-white shadow-sm' : 'border-0 bg-transparent'
          }`}
          onClick={() => setSection('staff')}
        >
          <UserCog size={15} />
          Staff
        </button>
        <button
          type="button"
          className={`btn flex items-center justify-center gap-1 px-2 py-2 text-sm ${
            section === 'setup' ? 'bg-white shadow-sm' : 'border-0 bg-transparent'
          }`}
          onClick={() => setSection('setup')}
        >
          <Settings2 size={15} />
          Setup
        </button>
      </div>

      {section === 'reports' ? (
        <ReportsHub initialDate={date} settings={settings} />
      ) : section === 'fund' ? (
        <FundSection />
      ) : section === 'expense' ? (
        <ExpenseManager initialDate={date} />
      ) : section === 'inventory' ? (
        <InventoryManager category="drink" />
      ) : section === 'food' ? (
        <InventoryManager category="food" />
      ) : section === 'staff' ? (
        <div className="space-y-4">
          <EmployeesManager />
          <StaffAttendance />
        </div>
      ) : section === 'customers' ? (
        <CustomersDashboard />
      ) : (
        <div className="space-y-4">
          <section className="surface p-4">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
              {mode === 'cloud' ? <Cloud size={16} /> : <HardDrive size={16} />}
              Storage: {mode === 'cloud' ? 'Cloud (Hostinger server) · Live' : 'This device only'}
            </div>
            <p className="text-sm text-[var(--muted)]">
              {mode === 'cloud'
                ? 'Data syncs live to every phone and PC that opens your site.'
                : 'Right now data stays in this browser only. To use the same dashboard on other systems, connect Firebase and deploy (see steps below).'}
            </p>
            {mode === 'local' && (
              <ol className="mt-3 list-decimal space-y-1.5 pl-4 text-sm text-[var(--ink)]">
                <li>
                  Sign in at{' '}
                  <a
                    className="text-[var(--accent-strong)] underline"
                    href="https://console.firebase.google.com/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Firebase Console
                  </a>
                </li>
                <li>Create a project → enable Firestore Database</li>
                <li>Project settings → Web app → copy firebaseConfig</li>
                <li>
                  In this project folder run:{' '}
                  <code className="rounded bg-[var(--bg)] px-1.5 py-0.5 text-xs">
                    firebase login
                  </code>{' '}
                  then{' '}
                  <code className="rounded bg-[var(--bg)] px-1.5 py-0.5 text-xs">
                    node scripts/setup-live.mjs
                  </code>
                </li>
                <li>Open the Hosting URL on every system — header shows Live sync</li>
              </ol>
            )}
          </section>

          <section className="surface space-y-3 p-4">
            <div>
              <label className="field-label" htmlFor="shop">
                Shop name
              </label>
              <input
                id="shop"
                className="field"
                value={draft.shopName}
                onChange={(e) => setDraft((p) => ({ ...p, shopName: e.target.value }))}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="pin">
                Admin PIN (admin login)
              </label>
              <input
                id="pin"
                className="field"
                value={draft.pin}
                onChange={(e) => setDraft((p) => ({ ...p, pin: e.target.value }))}
                placeholder="Empty = admin logs in with the Settings password"
                inputMode="numeric"
              />
            </div>
          </section>

          <CustomersManager />

          <section className="surface space-y-3 p-4">
            <h2 className="font-semibold">Consoles</h2>
            <div className="flex flex-wrap gap-2">
              {draft.consoles.map((c) => (
                <button
                  key={c}
                  type="button"
                  className="chip bg-[var(--bg-soft)] text-[var(--ink)]"
                  onClick={() => removeConsole(c)}
                  title="Remove"
                >
                  {c} <Trash2 size={12} />
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                className="field"
                value={consoleInput}
                onChange={(e) => setConsoleInput(e.target.value)}
                placeholder="Add console e.g. PS-5"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addConsole()
                  }
                }}
              />
              <button type="button" className="btn btn-ghost" onClick={addConsole}>
                <Plus size={16} />
              </button>
            </div>
          </section>

          <section className="surface space-y-3 p-4">
            <div>
              <h2 className="font-semibold">Games{games.length ? ` (${games.length})` : ''}</h2>
              <p className="text-sm text-[var(--muted)]">
                Shown on every entry so staff can tap the games played. Used for the Games report. Tap a game to remove it.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {games.length === 0 && <span className="text-sm text-[var(--muted)]">No games yet.</span>}
              {games.map((g) => (
                <button
                  key={g}
                  type="button"
                  className="chip bg-[var(--bg-soft)] text-[var(--ink)]"
                  onClick={() => removeGame(g)}
                  title="Remove"
                >
                  {g} <Trash2 size={12} />
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <textarea
                className="field min-h-[44px] resize-y py-2"
                rows={1}
                value={gameInput}
                onChange={(e) => {
                  setGameInput(e.target.value)
                  setGameNote(null)
                }}
                placeholder="Add a game, or paste many (one per line)"
                aria-label="Add game"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !gameInput.includes('\n')) {
                    e.preventDefault()
                    addGame(gameInput)
                  }
                }}
              />
              <button type="button" className="btn btn-ghost self-start" onClick={() => addGame(gameInput)} aria-label="Add game to list">
                <Plus size={16} /> Add
              </button>
            </div>
            {gameNote && <p className="text-sm text-emerald-700">{gameNote}</p>}
            {pastGames.filter((g) => !games.some((x) => gameKey(x) === gameKey(g))).length > 0 && (
              <div>
                <p className="mb-1.5 text-xs text-[var(--muted)]">Used on past entries · tap to add</p>
                <div className="flex flex-wrap gap-1.5">
                  {pastGames
                    .filter((g) => !games.some((x) => gameKey(x) === gameKey(g)))
                    .slice(0, 30)
                    .map((g) => (
                      <button
                        key={g}
                        type="button"
                        className="chip border border-dashed border-[var(--line)] bg-white text-[var(--ink)]"
                        onClick={() => addGame(g)}
                      >
                        <Plus size={11} /> {g}
                      </button>
                    ))}
                </div>
              </div>
            )}
            <p className="text-xs text-[var(--muted)]">Remember to tap “Save settings” below.</p>
          </section>

          <section className="surface space-y-3 p-4">
            <h2 className="font-semibold">Install on phone</h2>
            <p className="text-sm text-[var(--muted)]">
              Open this site in Safari (iPhone) or Chrome (Android), then use{' '}
              <strong>Add to Home Screen</strong> / <strong>Install app</strong>. It opens like an
              app and keeps the same live cloud data.
            </p>
          </section>

          <section className="surface space-y-3 p-4">
            <h2 className="font-semibold">Backup</h2>
            <p className="text-sm text-[var(--muted)]">
              {mode === 'cloud'
                ? 'Download a JSON backup, or restore one into the live cloud database.'
                : 'Export/import JSON so you don’t lose local data before enabling cloud.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-ghost" onClick={downloadBackup}>
                Download backup
              </button>
              <label className="btn btn-ghost cursor-pointer">
                Restore backup
                <input
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) restoreBackup(file)
                  }}
                />
              </label>
            </div>
          </section>

          <button type="button" className="btn btn-primary w-full" onClick={save}>
            Save settings
          </button>
          {message && <p className="text-center text-sm text-[var(--ok)]">{message}</p>}
        </div>
      )}
    </div>
  )
}
