/**
 * Vendor suspension (2026-12-02). An approved vendor keeps login, role and data,
 * but is not offered new work, cannot accept work, and cannot create new direct
 * bookings. The database (suspend_vendor / reinstate_vendor RPCs and the
 * booking_assignments + vendor_direct_bookings guards) was verified separately in
 * a rolled-back transaction; these tests pin the app layer around it.
 */
const activeSuspensions: Array<{ vendor_id: string }> = []
function adminFrom(table: string) {
  if (table !== 'vendor_suspensions') throw new Error(`unexpected table ${table}`)
  const builder = {
    select: () => builder,
    is: () => builder,
    in: (_col: string, ids: string[]) =>
      Promise.resolve({ data: activeSuspensions.filter((s) => ids.includes(s.vendor_id)), error: null }),
    eq: (_col: string, id: string) => ({
      is: () => ({
        order: () => ({
          limit: () => ({
            maybeSingle: () =>
              Promise.resolve({
                data: activeSuspensions.find((s) => s.vendor_id === id)
                  ? { id: 's1', reason: 'Insurance expired', suspended_at: '2026-12-02T08:00:00Z' }
                  : null,
                error: null,
              }),
          }),
        }),
      }),
    }),
    then: (resolve: (v: unknown) => void) => resolve({ data: activeSuspensions, error: null }),
  }
  return builder
}
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: adminFrom }) }))

import {
  suspendBlockedMessage,
  withoutSuspendedVendors,
  getActiveSuspension,
  isVendorSuspended,
  SUSPENDED_VENDOR_MESSAGE,
} from '@/lib/vendor/suspension'

beforeEach(() => {
  activeSuspensions.length = 0
})

describe('suspendBlockedMessage', () => {
  it('names pending trips and asks to reassign', () => {
    expect(suspendBlockedMessage('Falcon Rides', { pending: 2, accepted: 0, refs: ['BK1', 'BK2'] })).toBe(
      "Can't suspend Falcon Rides: 2 trips are waiting for them to accept (BK1, BK2). Reassign them first.",
    )
  })

  it('names upcoming accepted trips', () => {
    expect(suspendBlockedMessage('Falcon Rides', { pending: 0, accepted: 1, refs: ['BK9'] })).toBe(
      "Can't suspend Falcon Rides: 1 accepted trip is still upcoming (BK9). Reassign it or let them complete it first.",
    )
  })

  it('combines both counts in one message', () => {
    const msg = suspendBlockedMessage('Falcon Rides', { pending: 1, accepted: 2, refs: [] })
    expect(msg).toContain('1 trip is waiting for them to accept')
    expect(msg).toContain('2 accepted trips are still upcoming')
  })
})

describe('withoutSuspendedVendors', () => {
  it('drops rows whose business_id belongs to a suspended vendor', async () => {
    activeSuspensions.push({ vendor_id: 'v-bad' })
    const rows = [
      { id: 'a', business_id: 'v-ok' },
      { id: 'b', business_id: 'v-bad' },
    ]
    expect(await withoutSuspendedVendors(rows)).toEqual([{ id: 'a', business_id: 'v-ok' }])
  })

  it('returns the same rows when nobody is suspended', async () => {
    const rows = [{ id: 'a', business_id: 'v-ok' }]
    expect(await withoutSuspendedVendors(rows)).toEqual(rows)
  })

  it('handles null input', async () => {
    expect(await withoutSuspendedVendors(null)).toEqual([])
  })
})

describe('getActiveSuspension / isVendorSuspended', () => {
  it('returns the active suspension for a suspended vendor', async () => {
    activeSuspensions.push({ vendor_id: 'v-bad' })
    expect(await getActiveSuspension('v-bad')).toMatchObject({ reason: 'Insurance expired' })
    expect(await isVendorSuspended('v-bad')).toBe(true)
  })

  it('returns null / false otherwise', async () => {
    expect(await getActiveSuspension('v-ok')).toBeNull()
    expect(await isVendorSuspended('v-ok')).toBe(false)
  })

  it('has a user-facing message', () => {
    expect(SUSPENDED_VENDOR_MESSAGE).toMatch(/suspended/i)
  })
})
