'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { useDashboardRefresh } from '@/components/dashboard/refresh-button'
import {
  applyRevenueChoice,
  findRevenueResult,
  searchForResult,
  type RevenueChoice,
  type RevenueView,
} from '@/lib/dashboard/revenue-params'
import type { RevenueTrendResult } from '@/lib/dashboard/revenue-range'
import { bookingToday } from '@/lib/utils/timezone'

interface FetchedView {
  search: string
  view: RevenueView
}

/** A choice made during a refresh, waiting to be written to the URL. */
interface QueuedSearch {
  from: string
  to: string
}

interface RevenueViewState {
  shown: RevenueTrendResult
  isPending: boolean
  choose: (choice: RevenueChoice) => void
}

async function fetchRevenueView(search: string, signal: AbortSignal): Promise<RevenueView> {
  const response = await fetch(`/api/admin/dashboard/revenue?${search}`, { signal })
  if (response.status === 401 || response.status === 403) {
    // Session ended: reloading lets the proxy send the admin to the login page.
    window.location.reload()
  }
  if (!response.ok) throw new Error(`Revenue request failed with ${response.status}`)
  const { data }: { data: RevenueView } = await response.json()
  return data
}

/**
 * Shows the loaded result the URL asks for, and fetches it when it is not loaded yet.
 *
 * Tabs come with the page, so they switch without a request; a new source or custom range
 * fetches only the chart's data. The old router.replace re-rendered the whole dashboard,
 * every card included, on each click.
 *
 * The URL changes at the click and never when data arrives: replaceState cancels whatever
 * navigation is under way, so doing it late could undo a sidebar click made meanwhile.
 */
export function useRevenueView(view: RevenueView): RevenueViewState {
  const pathname = usePathname()
  const urlSearch = useSearchParams().toString()
  const { isRefreshing } = useDashboardRefresh()
  const [queued, setQueued] = useState<QueuedSearch | null>(null)
  // Once the URL moves on, by the queued write or by a link, the queued choice is spent.
  if (queued && queued.from !== urlSearch) setQueued(null)
  const search = queued?.from === urlSearch ? queued.to : urlSearch

  const [fetched, setFetched] = useState<FetchedView[]>([])

  // Refresh sends a new view from the server, which makes earlier fetches stale.
  const [lastView, setLastView] = useState(view)
  if (lastView !== view) {
    setLastView(view)
    setFetched([])
  }

  const loaded = [view, ...fetched.map((entry) => entry.view)].flatMap(({ current, presets }) => [
    current,
    ...presets,
  ])
  const match =
    fetched.find((entry) => entry.search === search)?.view.current ??
    findRevenueResult(loaded, search, bookingToday())

  // What stays on screen while the next result loads.
  const [lastShown, setLastShown] = useState(match ?? view.current)
  if (match && match !== lastShown) setLastShown(match)

  const isPending = match === undefined

  const writeUrl = (nextSearch: string) => {
    // Next keeps useSearchParams in step with replaceState without asking the server for
    // the page. Replace, not push: switching shouldn't fill the back button.
    window.history.replaceState(null, '', nextSearch ? `${pathname}?${nextSearch}` : pathname)
  }

  const showUrl = (nextSearch: string) => {
    // Next answers a URL change under an unfinished refresh with a full page reload, so
    // the chart switches now and the URL follows when the refresh lands.
    if (isRefreshing) setQueued({ from: urlSearch, to: nextSearch })
    else writeUrl(nextSearch)
  }

  const writeQueued = useEffectEvent(() => writeUrl(search))
  const hasQueued = search !== urlSearch
  useEffect(() => {
    if (hasQueued && !isRefreshing) writeQueued()
  }, [hasQueued, isRefreshing])

  const handleFailure = useEffectEvent((error: unknown) => {
    console.error('[Revenue Trend] load failed:', error)
    toast.error('Could not load revenue data. Please try again.')
    // A refresh may have dropped the result on screen; going back to it would only fail again.
    showUrl(searchForResult(search, loaded.includes(lastShown) ? lastShown : view.current))
  })

  // Runs after a choice that is not loaded, and when Back restores a URL whose source or
  // custom range was picked after the page first loaded.
  useEffect(() => {
    if (!isPending) return
    const controller = new AbortController()

    fetchRevenueView(search, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setFetched((previous) => [{ search, view: next }, ...previous])
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) handleFailure(error)
      })

    return () => controller.abort()
  }, [isPending, search])

  return {
    shown: match ?? lastShown,
    isPending,
    choose: (choice) => showUrl(applyRevenueChoice(search, choice)),
  }
}
