/**
 * Login state for the app. The admin logs in with the shop PIN (as before);
 * employees log in with their own username + password. The server decides
 * what each role may see — this file only keeps the login token.
 */

export type Role = 'admin' | 'employee'

export interface AuthUser {
  id: string
  username: string
  displayName: string
  role: Role
}

export interface Employee {
  id: string
  username: string
  displayName: string
  role: 'employee'
  active: boolean
  createdAt: number | null
  updatedAt: number | null
  lastLoginAt: number | null
}

const STORAGE_KEY = 'gz_auth'
export const AUTH_EXPIRED_EVENT = 'gz-auth-expired'

const API_BASE = ((import.meta.env.VITE_API_BASE as string | undefined) || '/api').replace(/\/$/, '')

interface Stored {
  token: string
  user: AuthUser
}

/** Kept per browser tab session, like the old PIN unlock. */
function read(): Stored | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Stored
    return parsed && parsed.token && parsed.user ? parsed : null
  } catch {
    return null
  }
}

function write(value: Stored | null) {
  try {
    if (value) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value))
    else sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    /* storage unavailable: login lasts until reload */
  }
}

let memory: Stored | null = read()

export function getAuthToken(): string | null {
  return memory?.token || null
}

export function getStoredUser(): AuthUser | null {
  return memory?.user || null
}

export function clearAuth() {
  memory = null
  write(null)
}

/** Called by the data layer when the server says the login is no longer valid. */
export function notifyAuthExpired() {
  if (!memory) return
  clearAuth()
  window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT))
}

export async function request<T>(method: string, path: string, body?: unknown, auth = true): Promise<T> {
  const token = getAuthToken()
  const res = await fetch(API_BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(auth && token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  })
  let json: unknown = null
  try {
    json = await res.json()
  } catch {
    /* empty body */
  }
  if (!res.ok) {
    if (res.status === 401 && auth && path !== '/auth/login') notifyAuthExpired()
    const message = (json as { error?: string } | null)?.error || `Request failed (${res.status})`
    throw new Error(message)
  }
  return json as T
}

export async function fetchShopName(): Promise<string> {
  try {
    const res = await request<{ shopName: string }>('GET', '/auth/info', undefined, false)
    return res.shopName || 'Gaming Zone'
  } catch {
    return 'Gaming Zone'
  }
}

export async function loginAdmin(pin: string): Promise<AuthUser> {
  const res = await request<Stored>('POST', '/auth/login', { mode: 'admin', pin }, false)
  memory = res
  write(res)
  return res.user
}

export async function loginEmployee(username: string, password: string): Promise<AuthUser> {
  const res = await request<Stored>('POST', '/auth/login', { mode: 'employee', username, password }, false)
  memory = res
  write(res)
  return res.user
}

/** Confirms the saved login is still valid (deactivated employees are signed out). */
export async function verifySession(): Promise<AuthUser | null> {
  if (!memory) return null
  try {
    const res = await request<{ user: AuthUser }>('GET', '/auth/me')
    return res.user
  } catch {
    return getAuthToken() ? memory.user : null
  }
}

export async function logout(): Promise<void> {
  try {
    if (memory) await request('POST', '/auth/logout')
  } catch {
    /* already signed out on the server */
  }
  clearAuth()
}

/* ---------- Admin: employee accounts ---------- */

export async function listEmployees(): Promise<Employee[]> {
  const res = await request<{ employees: Employee[] }>('GET', '/admin/employees')
  return res.employees
}

export async function createEmployee(input: {
  username: string
  displayName: string
  password: string
}): Promise<Employee> {
  const res = await request<{ employee: Employee }>('POST', '/admin/employees', input)
  return res.employee
}

export async function updateEmployee(
  id: string,
  patch: Partial<{ username: string; displayName: string; password: string; active: boolean }>,
): Promise<Employee> {
  const res = await request<{ employee: Employee }>('PATCH', `/admin/employees/${encodeURIComponent(id)}`, patch)
  return res.employee
}
