/**
 * How the admin revenue chart's choices map to the URL and back.
 *
 * The URL is the only record of what is selected, so a reload, a shared link, the
 * Refresh button and the browser Back button all agree with the highlighted tab.
 *
 * Pure module: no Supabase, no React.
 */

import {
  DEFAULT_REVENUE_SOURCE,
  resolveRevenueRange,
  resolveRevenueSource,
  type RevenueRangeInput,
  type RevenueSource,
  type RevenueTrendResult,
} from '@/lib/dashboard/revenue-range'

export const REVENUE_TABS = [
  { preset: 'last7d', label: 'Daily' },
  { preset: 'last8w', label: 'Weekly' },
  { preset: 'last12m', label: 'Monthly' },
] as const

export type RevenueViewParams = RevenueRangeInput & { source?: string }

export type RevenueChoice =
  | { preset: string }
  | { from: string; to: string }
  | { source: RevenueSource }

/** Everything the chart needs for one source: every tab, plus what the URL asks for. */
export interface RevenueView {
  presets: RevenueTrendResult[]
  /** One of `presets`, unless the URL holds a custom range or an older preset. */
  current: RevenueTrendResult
}

export function parseRevenueParams(search: string): RevenueViewParams {
  const params = new URLSearchParams(search)
  return {
    preset: params.get('preset') ?? undefined,
    from: params.get('from') ?? undefined,
    to: params.get('to') ?? undefined,
    bucket: params.get('bucket') ?? undefined,
    source: params.get('source') ?? undefined,
  }
}

/** The query string after a choice, without a leading `?`. */
export function applyRevenueChoice(search: string, choice: RevenueChoice): string {
  const params = new URLSearchParams(search)

  if ('source' in choice) {
    // The default carries no param, so an untouched dashboard keeps a clean URL.
    if (choice.source === DEFAULT_REVENUE_SOURCE) params.delete('source')
    else params.set('source', choice.source)
  } else if ('preset' in choice) {
    params.set('preset', choice.preset)
    // A preset defines its own window; stale from/to would override it.
    params.delete('from')
    params.delete('to')
  } else {
    params.set('from', choice.from)
    params.set('to', choice.to)
    params.delete('preset')
  }

  return params.toString()
}

/** The query string that selects a result already on screen. */
export function searchForResult(search: string, { meta }: RevenueTrendResult): string {
  const { preset, from, to } = meta.range
  const ranged = applyRevenueChoice(search, preset === 'custom' ? { from, to } : { preset })
  return applyRevenueChoice(ranged, { source: meta.source })
}

/** The already loaded result a URL asks for, or undefined when it has to be fetched. */
export function findRevenueResult(
  results: RevenueTrendResult[],
  search: string,
  today: string
): RevenueTrendResult | undefined {
  const params = parseRevenueParams(search)
  const wanted = resolveRevenueRange(params, today)
  const source = resolveRevenueSource(params.source)

  return results.find(({ meta }) => {
    if (meta.source !== source || meta.range.preset !== wanted.preset) return false
    if (wanted.preset !== 'custom') return true
    return meta.range.from === wanted.from && meta.range.to === wanted.to
  })
}
