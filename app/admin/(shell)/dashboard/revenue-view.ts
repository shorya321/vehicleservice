import 'server-only'

import { REVENUE_TABS, type RevenueView, type RevenueViewParams } from '@/lib/dashboard/revenue-params'
import { resolveRevenueRange } from '@/lib/dashboard/revenue-range'
import { bookingToday } from '@/lib/utils/timezone'
import { getRevenueTrendWithMeta } from './actions'

/**
 * Every tab of the revenue chart for one source, loaded in parallel, so switching tabs
 * needs no request. No admin check here: callers must have done it.
 */
export async function getRevenueView(params: RevenueViewParams): Promise<RevenueView> {
  const { bucket, source } = params
  const wanted = resolveRevenueRange(params, bookingToday()).preset
  const tabIndex = REVENUE_TABS.findIndex(({ preset }) => preset === wanted)

  const [presets, other] = await Promise.all([
    Promise.all(REVENUE_TABS.map(({ preset }) => getRevenueTrendWithMeta({ preset, bucket, source }))),
    tabIndex === -1 ? getRevenueTrendWithMeta(params) : null,
  ])

  return { presets, current: other ?? presets[tabIndex] }
}
