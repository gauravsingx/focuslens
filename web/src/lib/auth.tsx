/** Auth state: the signed-in user, plus login/signup/logout actions. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { apiRequest, clearToken, getToken, setToken } from './api'
import type { User } from './types'

interface AuthState {
  user: User | null
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  signup: (email: string, password: string, name: string, timezone: string) => Promise<void>
  loginAsDemo: () => Promise<void>
  loginWithGoogle: (credential: string) => Promise<void>
  logout: () => void
  refresh: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

/** The browser's own timezone, used as the signup default. */
export function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const queryClient = useQueryClient()

  const loadUser = useCallback(async () => {
    if (!getToken()) {
      setUser(null)
      setLoading(false)
      return
    }
    try {
      setUser(await apiRequest<User>('/auth/me'))
    } catch {
      clearToken()
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadUser()
  }, [loadUser])

  const finishAuth = useCallback(
    async (token: string) => {
      setToken(token)
      queryClient.clear()
      setUser(await apiRequest<User>('/auth/me'))
    },
    [queryClient],
  )

  const value = useMemo<AuthState>(
    () => ({
      user,
      loading,
      login: async (email, password) => {
        const { access_token } = await apiRequest<{ access_token: string }>('/auth/login', {
          method: 'POST',
          body: { email, password },
        })
        await finishAuth(access_token)
      },
      signup: async (email, password, name, timezone) => {
        const { access_token } = await apiRequest<{ access_token: string }>('/auth/signup', {
          method: 'POST',
          body: { email, password, name, timezone },
        })
        await finishAuth(access_token)
      },
      loginWithGoogle: async (credential) => {
        // The server verifies the token with Google before trusting any of it.
        const { access_token } = await apiRequest<{ access_token: string }>('/auth/google', {
          method: 'POST',
          body: { credential, timezone: browserTimezone() },
        })
        await finishAuth(access_token)
      },
      loginAsDemo: async () => {
        const { access_token } = await apiRequest<{ access_token: string }>('/auth/demo', {
          method: 'POST',
        })
        await finishAuth(access_token)
      },
      logout: () => {
        clearToken()
        queryClient.clear()
        setUser(null)
      },
      refresh: loadUser,
    }),
    [user, loading, finishAuth, loadUser, queryClient],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>.')
  return context
}
