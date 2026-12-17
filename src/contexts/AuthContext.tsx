import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'

type AuthContextValue = {
  session: Session | null
  user: User | null
  loading: boolean
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const queryClient = useQueryClient()

  useEffect(() => {
    let active = true
    let settled = false
    // Auth init can stall on flaky networks or a stuck token refresh. Never leave
    // visitors on the loading screen: fall back to signed-out after a few seconds.
    const settle = () => {
      if (!active || settled) return
      settled = true
      window.clearTimeout(timeout)
      setLoading(false)
    }
    const timeout = window.setTimeout(settle, 8000)

    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return
        if (data.session) setSession(data.session)
        settle()
      })
      .catch(() => settle())

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return
      if (!nextSession) queryClient.clear()
      setSession(nextSession)
      settled = true
      window.clearTimeout(timeout)
      setLoading(false)
    })

    return () => {
      active = false
      window.clearTimeout(timeout)
      subscription.subscription.unsubscribe()
    }
  }, [queryClient])

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      loading,
      signOut: async () => {
        const { error } = await supabase.auth.signOut()
        if (error) throw error
        queryClient.clear()
      },
    }),
    [session, loading, queryClient],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}
