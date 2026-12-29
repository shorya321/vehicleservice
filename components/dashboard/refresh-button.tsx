'use client'

import { createContext, useContext, useTransition, type ReactNode } from 'react'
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

/** Shares the refresh state, because the revenue chart must not change the URL meanwhile. */
export function DashboardRefreshProvider({ children }: { children: ReactNode }) {
  const router = useRouter()
  const [isRefreshing, startTransition] = useTransition()
  const refresh = () => startTransition(() => router.refresh())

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
