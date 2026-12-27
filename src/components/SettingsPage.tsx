import { useState } from 'react'
import {
  ArrowLeft,
  BarChart3,
  Cloud,
  HardDrive,
  Package,
  Plus,
  Settings2,
  Trash2,
  UserCog,
  UtensilsCrossed,
  Vault,
  Wallet,
} from 'lucide-react'
import { exportAllLocal, getStorageMode, importAllLocal } from '../lib/storage'
import type { AppSettings } from '../types'
import { AnalyticsReports } from './AnalyticsReports'
import { CustomersManager } from './CustomersManager'
import { EmployeesManager } from './EmployeesManager'
import { ExpenseManager } from './ExpenseManager'
import { FundSection } from './FundSection'
import { InventoryManager } from './InventoryManager'

type Section = 'reports' | 'fund' | 'expense' | 'inventory' | 'food' | 'staff' | 'setup'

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
  const [message, setMessage] = useState<string | null>(null)
  const mode = getStorageMode()

  async function save() {
    await onSave({
      ...draft,
      shopName: draft.shopName.trim() || 'Gaming Zone',
      consoles: draft.consoles.filter(Boolean),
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
            Reports · Fund · Expense · Inventory · Food · Staff · Setup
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
        <AnalyticsReports initialDate={date} />
      ) : section === 'fund' ? (
        <FundSection />
      ) : section === 'expense' ? (
        <ExpenseManager initialDate={date} />
      ) : section === 'inventory' ? (
        <InventoryManager category="drink" />
      ) : section === 'food' ? (
        <InventoryManager category="food" />
      ) : section === 'staff' ? (
        <EmployeesManager />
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
