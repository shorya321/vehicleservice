/**
 * The admin revenue chart switches tabs in the browser instead of re-rendering the whole
 * dashboard on the server. The URL still holds the choice, so these pin the exact query
 * strings the old router.replace produced, and how a URL picks an already loaded result.
 */

import { applyRevenueChoice, findRevenueResult, searchForResult } from '@/lib/dashboard/revenue-params'
import {
  resolveRevenueRange,
  resolveRevenueSource,
  type RevenueRangeInput,
  type RevenueTrendResult,
} from '@/lib/dashboard/revenue-range'

const TODAY = '2026-12-29'

function result(input: RevenueRangeInput & { source?: string }): RevenueTrendResult {
  return {
    points: [],
    meta: {
      range: resolveRevenueRange(input, TODAY),
      source: resolveRevenueSource(input.source),
      totalRows: 0,
      truncated: false,
      hasAnyHistory: true,
      includedPaymentStatuses: ['completed'],
      error: null,
    },
  }
}

describe('applyRevenueChoice', () => {
  it('sets a preset and drops a custom range that would override it', () => {
    expect(applyRevenueChoice('from=2026-11-01&to=2026-12-20&source=business', { preset: 'last8w' })).toBe(
      'source=business&preset=last8w'
    )
  })

  it('sets a custom range and drops the preset', () => {
    expect(
      applyRevenueChoice('preset=last8w&source=customer', { from: '2026-11-01', to: '2026-12-20' })
    ).toBe('source=customer&from=2026-11-01&to=2026-12-20')
  })

  it('changes the source without touching the range', () => {
    expect(applyRevenueChoice('preset=last12m', { source: 'business' })).toBe('preset=last12m&source=business')
  })

  it('leaves no source in the URL for all bookings', () => {
    expect(applyRevenueChoice('preset=last12m&source=business', { source: 'all' })).toBe('preset=last12m')
    expect(applyRevenueChoice('source=business', { source: 'all' })).toBe('')
  })
})

describe('findRevenueResult', () => {
  const daily = result({ preset: 'last7d' })
  const monthly = result({ preset: 'last12m' })
  const monthlyBusiness = result({ preset: 'last12m', source: 'business' })
  const custom = result({ from: '2026-11-01', to: '2026-12-20' })
  const all = [daily, monthly, monthlyBusiness, custom]

  it('uses the daily view when the URL says nothing or something unknown', () => {
    expect(findRevenueResult(all, '', TODAY)).toBe(daily)
    expect(findRevenueResult(all, 'preset=nonsense', TODAY)).toBe(daily)
  })

  it('matches preset and source together', () => {
    expect(findRevenueResult(all, 'preset=last12m', TODAY)).toBe(monthly)
    expect(findRevenueResult(all, 'preset=last12m&source=business', TODAY)).toBe(monthlyBusiness)
  })

  it('matches a custom range by its dates', () => {
    expect(findRevenueResult(all, 'from=2026-11-01&to=2026-12-20', TODAY)).toBe(custom)
    expect(findRevenueResult(all, 'from=2026-11-02&to=2026-12-20', TODAY)).toBeUndefined()
  })

  it('never answers with another source', () => {
    expect(findRevenueResult(all, 'preset=last7d&source=business', TODAY)).toBeUndefined()
  })
})

describe('searchForResult', () => {
  it.each([
    { preset: 'last12m', source: 'business' },
    { preset: 'last7d' },
    { from: '2026-11-01', to: '2026-12-20', source: 'customer' },
  ])('leads back to the same result: %j', (input) => {
    const shown = result(input)
    const search = searchForResult('from=2026-01-01&to=2026-01-02&source=business', shown)
    expect(findRevenueResult([shown], search, TODAY)).toBe(shown)
  })
})
