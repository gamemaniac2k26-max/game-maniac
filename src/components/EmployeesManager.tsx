import { useEffect, useState, type FormEvent } from 'react'
import { KeyRound, Pencil, Power, UserPlus, Users, X } from 'lucide-react'
import { createEmployee, listEmployees, updateEmployee, type Employee } from '../lib/auth'

/** Admin only: create, edit, reset password, deactivate / reactivate employee accounts. */
export function EmployeesManager() {
  const [employees, setEmployees] = useState<Employee[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [editing, setEditing] = useState<Employee | 'new' | null>(null)

  async function load() {
    try {
      setEmployees(await listEmployees())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load staff')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  function flash(text: string) {
    setMessage(text)
    window.setTimeout(() => setMessage(null), 2500)
  }

  async function toggleActive(emp: Employee) {
    const next = !emp.active
    if (!next && !confirm(`Deactivate ${emp.displayName}? They will be logged out and cannot log in.`)) return
    try {
      await updateEmployee(emp.id, { active: next })
      await load()
      flash(next ? `${emp.displayName} can log in again` : `${emp.displayName} deactivated`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed')
    }
  }

  const active = employees.filter((e) => e.active)
  const inactive = employees.filter((e) => !e.active)

  return (
    <div className="space-y-4">
      <section className="surface space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold">
            <Users size={16} /> Employee accounts
          </div>
          <button type="button" className="btn btn-primary px-3 py-2 text-sm" onClick={() => setEditing('new')}>
            <UserPlus size={15} /> Add employee
          </button>
        </div>
        <p className="text-sm text-[var(--muted)]">
          Employees log in on the <b>Employee</b> tab with their own username and password. They can add,
          end, pause and collect payment for entries, groups and bookings. They cannot see Settings, Fund,
          Expenses, Reports, P&amp;L, purchase costs, the Excel export or days older than yesterday. You keep
          logging in with the shop PIN.
        </p>
        {message && <p className="text-sm text-emerald-700">{message}</p>}
        {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
        {loading ? (
          <p className="text-sm text-[var(--muted)]">Loading…</p>
        ) : employees.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[var(--line)] px-3 py-4 text-center text-sm text-[var(--muted)]">
            No employees yet. Tap “Add employee”.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--line)]">
            {[...active, ...inactive].map((emp) => (
              <li key={emp.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className={`font-medium ${emp.active ? '' : 'text-[var(--muted)] line-through'}`}>
                    {emp.displayName}
                  </p>
                  <p className="text-xs text-[var(--muted)]">
                    @{emp.username}
                    {' · '}
                    {emp.active ? (
                      <span className="text-emerald-700">Active</span>
                    ) : (
                      <span className="text-[var(--danger)]">Deactivated</span>
                    )}
                    {emp.lastLoginAt ? ` · last login ${new Date(emp.lastLoginAt).toLocaleString()}` : ' · never logged in'}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className="btn btn-ghost p-2"
                    onClick={() => setEditing(emp)}
                    aria-label={`Edit ${emp.displayName}`}
                    title="Edit / reset password"
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    type="button"
                    className={`btn btn-ghost p-2 ${emp.active ? 'text-[var(--danger)]' : 'text-emerald-700'}`}
                    onClick={() => void toggleActive(emp)}
                    aria-label={emp.active ? `Deactivate ${emp.displayName}` : `Reactivate ${emp.displayName}`}
                    title={emp.active ? 'Deactivate' : 'Reactivate'}
                  >
                    <Power size={16} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {editing && (
        <EmployeeForm
          employee={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (text) => {
            setEditing(null)
            await load()
            flash(text)
          }}
        />
      )}
    </div>
  )
}

function EmployeeForm({
  employee,
  onClose,
  onSaved,
}: {
  employee: Employee | null
  onClose: () => void
  onSaved: (message: string) => Promise<void>
}) {
  const isNew = !employee
  const [displayName, setDisplayName] = useState(employee?.displayName || '')
  const [username, setUsername] = useState(employee?.username || '')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (isNew) {
        await createEmployee({ displayName: displayName.trim(), username: username.trim(), password })
        await onSaved(`Added ${displayName.trim() || username.trim()}`)
      } else {
        const patch: Parameters<typeof updateEmployee>[1] = {}
        if (displayName.trim() !== employee.displayName) patch.displayName = displayName.trim()
        if (username.trim().toLowerCase() !== employee.username) patch.username = username.trim()
        if (password) patch.password = password
        await updateEmployee(employee.id, patch)
        await onSaved(password ? 'Saved · password changed, they must log in again' : 'Saved')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/30 p-3 sm:items-center">
      <form onSubmit={submit} className="surface w-full max-w-md space-y-3 p-5 rise">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{isNew ? 'Add employee' : `Edit ${employee.displayName}`}</h2>
          <button type="button" className="btn btn-ghost p-2" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div>
          <label className="field-label" htmlFor="emp-name">
            Name
          </label>
          <input
            id="emp-name"
            className="field"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="e.g. Rahul"
            autoFocus
          />
        </div>
        <div>
          <label className="field-label" htmlFor="emp-username">
            Username (for login)
          </label>
          <input
            id="emp-username"
            className="field"
            value={username}
            onChange={(e) => setUsername(e.target.value.replace(/\s+/g, '').toLowerCase())}
            placeholder="e.g. rahul"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="off"
            required
            minLength={3}
            maxLength={32}
          />
          <p className="mt-1 text-xs text-[var(--muted)]">3–32 characters: letters, numbers, dot, dash, underscore.</p>
        </div>
        <div>
          <label className="field-label" htmlFor="emp-password">
            {isNew ? 'Password' : 'New password (leave empty to keep the current one)'}
          </label>
          <div className="flex gap-2">
            <input
              id="emp-password"
              type={showPassword ? 'text' : 'password'}
              className="field"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              required={isNew}
              minLength={6}
              placeholder={isNew ? 'At least 6 characters' : '••••••'}
            />
            <button
              type="button"
              className="btn btn-ghost shrink-0 px-3 text-sm"
              onClick={() => setShowPassword((v) => !v)}
            >
              <KeyRound size={14} /> {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>
        {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : isNew ? 'Create account' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  )
}
