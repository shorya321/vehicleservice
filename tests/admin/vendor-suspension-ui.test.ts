/**
 * Vendor suspension, admin + vendor UI and the admin server actions. The DB layer
 * (RPCs and guards) was verified in a rolled-back transaction on 2026-12-02; the
 * click flows are verified in the browser.
 */
import React, { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

Object.assign(globalThis, { React })

jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }))
jest.mock('next/cache', () => ({ revalidatePath: () => {} }))
jest.mock('sonner', () => ({ toast: { success: () => {}, error: () => {} } }))
jest.mock('@/components/ui/dialog', () => {
  const { jsx: j } = jest.requireActual('react/jsx-runtime')
  const pass = ({ children }: { children?: ReactNode }) => j('div', { children })
  return Object.fromEntries(
    ['Dialog', 'DialogContent', 'DialogDescription', 'DialogFooter', 'DialogHeader', 'DialogTitle'].map((n) => [n, pass]),
  )
})

// ---- server action dependencies ----
let isAdmin = true
let rpcResult: Record<string, unknown> = { success: true }
const rpcCalls: Array<[string, unknown]> = []
const sentSuspended: unknown[] = []
jest.mock('@/lib/auth/admin-action', () => ({
  requireAdminAction: async () => (isAdmin ? { user: { id: 'admin' } } : { error: 'Not authorized' }),
}))
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => {
      const b = {
        select: () => b,
        eq: () => b,
        single: async () => ({ data: { business_name: 'Falcon Rides', business_email: 'ops@falcon.test', user_id: 'u1' } }),
      }
      return b
    },
    rpc: async (name: string, args: unknown) => {
      rpcCalls.push([name, args])
      return { data: rpcResult, error: null }
    },
  }),
}))
jest.mock('@/lib/email/config', () => ({ getAppUrl: () => 'https://app.test' }))
jest.mock('@/lib/email/services/vendor-suspension-emails', () => ({
  sendVendorSuspendedEmail: async (d: unknown) => {
    sentSuspended.push(d)
    return { success: true }
  },
  sendVendorReinstatedEmail: async () => ({ success: true }),
}))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }))

let vendorContext: Record<string, unknown> = {}
jest.mock('@/lib/vendor/vendor-data-context', () => ({ useVendorData: () => vendorContext }))

import { suspendVendor, reinstateVendor } from '@/app/admin/(shell)/vendor-applications/[id]/suspension-actions'
import { SuspensionCard } from '@/app/admin/(shell)/vendor-applications/[id]/components/suspension-section'
import { VendorSuspensionBanner } from '@/components/vendor/suspension-banner'

const VENDOR = '00000000-0000-0000-0000-0000000000b1'

beforeEach(() => {
  isAdmin = true
  rpcResult = { success: true }
  rpcCalls.length = 0
  sentSuspended.length = 0
  vendorContext = {}
})

describe('suspendVendor action', () => {
  it('refuses non-admins without calling the RPC', async () => {
    isAdmin = false
    expect(await suspendVendor({ vendorId: VENDOR, reason: 'x' })).toEqual({ error: 'Not authorized' })
    expect(rpcCalls).toHaveLength(0)
  })

  it('requires a reason', async () => {
    expect(await suspendVendor({ vendorId: VENDOR, reason: '   ' })).toEqual({ error: 'A reason is required' })
    expect(rpcCalls).toHaveLength(0)
  })

  it('turns an open-work refusal into a readable toast and sends no email', async () => {
    rpcResult = { blocked: true, pending: 1, accepted: 0, refs: ['BK1'] }
    const result = await suspendVendor({ vendorId: VENDOR, reason: 'Insurance expired' })
    expect(result).toMatchObject({ blocked: true })
    expect((result as { error: string }).error).toContain("Can't suspend Falcon Rides: 1 trip is waiting")
    expect(sentSuspended).toHaveLength(0)
  })

  it('suspends and emails the vendor with the reason', async () => {
    const result = await suspendVendor({ vendorId: VENDOR, reason: 'Insurance expired' })
    expect(result).toEqual({ success: true, emailDelivered: true })
    expect(rpcCalls[0]).toEqual(['suspend_vendor', { p_vendor_id: VENDOR, p_reason: 'Insurance expired' }])
    expect(sentSuspended[0]).toMatchObject({ email: 'ops@falcon.test', reason: 'Insurance expired' })
  })

  it('passes RPC errors through', async () => {
    rpcResult = { error: 'This vendor is already suspended' }
    expect(await suspendVendor({ vendorId: VENDOR, reason: 'x' })).toEqual({ error: 'This vendor is already suspended' })
  })
})

describe('reinstateVendor action', () => {
  it('reinstates via the RPC', async () => {
    expect(await reinstateVendor({ vendorId: VENDOR, note: 'Docs renewed' })).toEqual({ success: true, emailDelivered: true })
    expect(rpcCalls[0]).toEqual(['reinstate_vendor', { p_vendor_id: VENDOR, p_note: 'Docs renewed' }])
  })
})

describe('SuspensionCard (admin)', () => {
  it('shows Active and a Suspend button for a vendor never suspended', () => {
    const html = renderToStaticMarkup(
      createElement(SuspensionCard, { vendorId: VENDOR, businessName: 'Falcon Rides', rows: [], names: {} }),
    )
    expect(html).toContain('Active')
    expect(html).toContain('Suspend Vendor')
    expect(html).not.toContain('Reinstate Vendor')
  })

  it('shows the active reason, Reinstate and the history', () => {
    const html = renderToStaticMarkup(
      createElement(SuspensionCard, {
        vendorId: VENDOR,
        businessName: 'Falcon Rides',
        names: { a1: 'Asha Admin' },
        rows: [
          { id: 's2', reason: 'Licence expired', suspended_at: '2026-12-02T08:00:00Z', suspended_by: 'a1', lifted_at: null, lifted_by: null, lift_note: null },
          { id: 's1', reason: 'Late twice', suspended_at: '2026-11-01T08:00:00Z', suspended_by: 'a1', lifted_at: '2026-11-03T08:00:00Z', lifted_by: 'a1', lift_note: 'Talked to owner' },
        ],
      }),
    )
    expect(html).toContain('Suspended')
    expect(html).toContain('Licence expired')
    expect(html).toContain('Reinstate Vendor')
    expect(html).toContain('Suspension history')
    expect(html).toContain('Talked to owner')
    expect(html).toContain('by Asha Admin')
  })
})

describe('VendorSuspensionBanner (vendor portal)', () => {
  it('renders nothing for an active vendor', () => {
    expect(renderToStaticMarkup(createElement(VendorSuspensionBanner))).toBe('')
  })

  it('shows reason and links to the business profile when suspended', () => {
    vendorContext = { suspension: { reason: 'Insurance expired', suspended_at: '2026-12-02T08:00:00Z' } }
    const html = renderToStaticMarkup(createElement(VendorSuspensionBanner))
    expect(html).toContain('Your vendor account is suspended')
    expect(html).toContain('Insurance expired')
    expect(html).toContain('href="/vendor/profile"')
  })
})
