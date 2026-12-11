/**
 * /business/quotations/[id]/edit for a quotation that can no longer be edited.
 *
 * It used to redirect to the read-only view. Inside the business portal that streamed
 * redirect makes the Next.js router throw React error #310 in production (the user lands on
 * the right page, the console logs the crash). The page now shows a notice with a link
 * instead, so there is no redirect to trip over. Editable quotations are unchanged.
 */
import { jsx } from 'react/jsx-runtime'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as React from 'react'

// Jest compiles JSX in classic mode (React.createElement); the page itself relies on the
// automatic runtime and has no React import, so provide it the way the runtime would.
;(globalThis as unknown as { React: typeof React }).React = React

jest.mock('server-only', () => ({}), { virtual: true })

const redirectCalls: string[] = []
jest.mock('next/navigation', () => ({
  redirect: (url: string) => {
    redirectCalls.push(url)
    throw new Error(`NEXT_REDIRECT:${url}`)
  },
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))

jest.mock('next/link', () => {
  const { jsx: j } = jest.requireActual('react/jsx-runtime')
  return {
    __esModule: true,
    default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => j('a', { href, ...rest, children }),
  }
})

const tablesRead: string[] = []
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    from(table: string) {
      tablesRead.push(table)
      const builder = {
        select: () => builder,
        in: () => Promise.resolve({ data: [], error: null }),
      }
      return builder
    },
  }),
}))

jest.mock('@/lib/business/member-scope', () => ({
  getBusinessMember: async () => ({ businessAccountId: 'biz-1', role: 'owner' }),
}))

let quotation: Record<string, unknown> | null = null
let addonReads = 0
jest.mock('@/app/business/(portal)/quotations/actions', () => ({
  getQuotation: async () => quotation,
  getQuotationAddonOptions: async () => {
    addonReads++
    return { addons: [] }
  },
}))

let settingsReads = 0
jest.mock('@/lib/business/trips/settings-server', () => ({
  getBusinessTripSettings: async () => {
    settingsReads++
    return {}
  },
}))

jest.mock('@/app/business/(portal)/quotations/[id]/edit/components/quotation-builder', () => {
  const { jsx: j } = jest.requireActual('react/jsx-runtime')
  return { QuotationBuilder: () => j('div', { 'data-testid': 'quotation-builder', children: 'BUILDER' }) }
})

import EditQuotationPage from '@/app/business/(portal)/quotations/[id]/edit/page'

const ID = '797959d6-c35d-4782-bd4c-c9e9728e7655'

function makeQuotation(status: string) {
  return {
    id: ID,
    quotation_number: 'VRM10260003',
    status,
    customer_name: 'Audit Customer',
    customer_company: null,
    customer_email: null,
    customer_phone: null,
    title: null,
    notes: null,
    terms: null,
    valid_until: null,
    currency: 'AED',
    exchange_rate: 1,
    default_markup_pct: 0,
    discount_aed: 0,
    items: [],
  }
}

async function render(status: string): Promise<string> {
  quotation = makeQuotation(status)
  const element = await EditQuotationPage({ params: Promise.resolve({ id: ID }) })
  return renderToStaticMarkup(jsx('div', { children: element }))
}

beforeEach(() => {
  redirectCalls.length = 0
  tablesRead.length = 0
  addonReads = 0
  settingsReads = 0
})

describe('a quotation that can no longer be edited', () => {
  it.each(['converted', 'converting'])('%s: shows a notice instead of redirecting', async (status) => {
    const html = await render(status)

    expect(redirectCalls).toEqual([])
    expect(html).toContain('data-testid="edit-locked-notice"')
    expect(html).not.toContain('BUILDER')
  })

  it.each(['converted', 'converting'])('%s: links to the read-only quotation and back', async (status) => {
    const html = await render(status)

    expect(html.match(new RegExp(`href="/business/quotations/${ID}"`, 'g'))?.length).toBeGreaterThanOrEqual(2)
    expect(html).toContain('View quotation')
    expect(html).toContain('VRM10260003')
  })

  it('converted: says every trip is already booked', async () => {
    const html = await render('converted')

    expect(html).toContain('already been turned into bookings')
  })

  it('converting: says the bookings are being created right now', async () => {
    const html = await render('converting')

    expect(html).toContain('being turned into bookings right now')
  })

  it.each(['converted', 'converting'])('%s: does not load the builder data it will not show', async (status) => {
    await render(status)

    expect(tablesRead).toEqual([])
    expect(addonReads).toBe(0)
    expect(settingsReads).toBe(0)
  })

  it.each(['converted', 'converting'])('%s: notice copy has no dashes, ellipses or curly quotes', async (status) => {
    const html = await render(status)
    const notice = html.slice(html.indexOf('data-testid="edit-locked-notice"'))

    expect(notice).not.toMatch(/[–—…‘’“”]/)
  })
})

describe('a quotation that can still be edited', () => {
  it.each(['draft', 'sent', 'accepted', 'rejected', 'partially_converted', 'something-unknown'])(
    '%s: opens the builder, no notice, no redirect',
    async (status) => {
      const html = await render(status)

      expect(redirectCalls).toEqual([])
      expect(html).toContain('BUILDER')
      expect(html).not.toContain('edit-locked-notice')
      expect(addonReads).toBe(1)
      expect(settingsReads).toBe(1)
    }
  )
})

describe('a quotation that does not exist or is not visible', () => {
  it('still gives the not-found page', async () => {
    quotation = null

    await expect(EditQuotationPage({ params: Promise.resolve({ id: ID }) })).rejects.toThrow('NEXT_NOT_FOUND')
    expect(redirectCalls).toEqual([])
  })
})
