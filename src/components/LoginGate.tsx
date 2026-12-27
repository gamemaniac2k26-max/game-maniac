import { useState, type FormEvent } from 'react'
import { Lock, UserRound } from 'lucide-react'
import { loginAdmin, loginEmployee, type AuthUser } from '../lib/auth'

type Mode = 'admin' | 'employee'

/**
 * Login screen. "Admin" is the same shop PIN as before; "Employee" uses the
 * username + password the admin created in Settings → Staff.
 */
export function LoginGate({
  shopName,
  onLogin,
}: {
  shopName: string
  onLogin: (user: AuthUser) => void
}) {
  const [mode, setMode] = useState<Mode>(() =>
    localStorage.getItem('gz_login_mode') === 'employee' ? 'employee' : 'admin',
  )
  const [pin, setPin] = useState('')
  const [username, setUsername] = useState(() => localStorage.getItem('gz_last_username') || '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function switchMode(next: Mode) {
    setMode(next)
    setError(null)
    try {
      localStorage.setItem('gz_login_mode', next)
    } catch {
      /* ignore */
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      if (mode === 'admin') {
        const user = await loginAdmin(pin)
        onLogin(user)
      } else {
        const user = await loginEmployee(username.trim(), password)
        try {
          localStorage.setItem('gz_last_username', username.trim())
        } catch {
          /* ignore */
        }
        onLogin(user)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed')
      if (mode === 'admin') setPin('')
      else setPassword('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-svh items-center justify-center px-4">
      <form onSubmit={submit} className="surface w-full max-w-sm space-y-4 p-6 rise">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-[var(--accent-soft)] p-3 text-[var(--accent)]">
            {mode === 'admin' ? <Lock size={20} /> : <UserRound size={20} />}
          </div>
          <div>
            <h1 className="text-xl font-semibold">{shopName}</h1>
            <p className="text-sm text-[var(--muted)]">
              {mode === 'admin' ? 'Enter PIN to continue' : 'Employee login'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--bg-soft)] p-1" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'admin'}
            className={`btn justify-center py-2 text-sm ${
              mode === 'admin' ? 'bg-white shadow-sm' : 'border-0 bg-transparent'
            }`}
            onClick={() => switchMode('admin')}
          >
            Admin
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'employee'}
            className={`btn justify-center py-2 text-sm ${
              mode === 'employee' ? 'bg-white shadow-sm' : 'border-0 bg-transparent'
            }`}
            onClick={() => switchMode('employee')}
          >
            Employee
          </button>
        </div>

        {mode === 'admin' ? (
          <input
            key="pin"
            className="field text-center text-2xl tracking-[0.35em]"
            value={pin}
            onChange={(e) => {
              setPin(e.target.value)
              setError(null)
            }}
            type="password"
            inputMode="numeric"
            autoComplete="current-password"
            autoFocus
            placeholder="••••"
            aria-label="PIN"
          />
        ) : (
          <div className="space-y-3">
            <div>
              <label className="field-label" htmlFor="login-username">
                Username
              </label>
              <input
                id="login-username"
                key="username"
                className="field"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value)
                  setError(null)
                }}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="username"
                autoFocus={!username}
                required
              />
            </div>
            <div>
              <label className="field-label" htmlFor="login-password">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                className="field"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value)
                  setError(null)
                }}
                autoComplete="current-password"
                autoFocus={!!username}
                required
              />
            </div>
          </div>
        )}

        {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
        <button type="submit" className="btn btn-primary w-full" disabled={busy}>
          {busy ? 'Checking…' : mode === 'admin' ? 'Unlock' : 'Log in'}
        </button>
      </form>
    </div>
  )
}
