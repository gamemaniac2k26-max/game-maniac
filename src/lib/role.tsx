import { createContext, useContext } from 'react'
import type { AuthUser } from './auth'

/** Current logged-in user, available to any component. */
export const AuthContext = createContext<AuthUser | null>(null)

export function useAuthUser(): AuthUser | null {
  return useContext(AuthContext)
}

/** True only for the admin. Employees get operational screens only. */
export function useIsAdmin(): boolean {
  return useContext(AuthContext)?.role === 'admin'
}
