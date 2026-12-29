'use client'

import { createContext, useContext, useEffect, useReducer, useTransition, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface DashboardRefresh {
  isRefreshing: boolean
  refresh: () => void
}

const DashboardRefreshContext = createContext<DashboardRefresh>({
  isRefreshing: false,
  refresh: () => undefined,
})

export function useDashboardRefresh(): DashboardRefresh {
  return useContext(DashboardRefreshContext)
}

const NUDGE_INTERVAL_MS = 250

/** Shares the refresh state, because the revenue chart must not change the URL meanwhile. */
export function DashboardRefreshProvider({ children }: { children: ReactNode }) {
  const router = useRouter()
  const [isRefreshing, startTransition] = useTransition()
  const refresh = () => startTransition(() => router.refresh())

  // In production builds React can miss that the refreshed page has arrived, and then draws
  // it only when something else on the page updates: the button kept spinning over old
  // numbers. A small update while waiting makes it look again.
  const [, nudge] = useReducer((count: number) => count + 1, 0)
  useEffect(() => {
    if (!isRefreshing) return
    const timer = setInterval(nudge, NUDGE_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [isRefreshing])

  return (
    <DashboardRefreshContext.Provider value={{ isRefreshing, refresh }}>
      {children}
    </DashboardRefreshContext.Provider>
  )
}

/** Re-runs the dashboard's server queries without a full page reload. */
export function RefreshButton() {
  const { isRefreshing, refresh } = useDashboardRefresh()

  return (
    <Button variant="outline" size="sm" disabled={isRefreshing} onClick={refresh}>
      <RefreshCw className={cn('mr-2 h-4 w-4', isRefreshing && 'animate-spin')} />
      {isRefreshing ? 'Refreshing' : 'Refresh'}
    </Button>
  )
}
