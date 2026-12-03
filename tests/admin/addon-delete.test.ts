/**
 * Addon delete (single and bulk). Reproduced in the admin UI on 2026-12-03:
 * the single-delete "customer bookings" check read booking_amenities through
 * the signed-in client, which RLS hides from admins, so it always counted 0 and
 * the raw Postgres foreign-key text reached the toast. Quotes were never
 * checked, bulk delete checked nothing, and errors were thrown (a production
 * build replaces thrown messages with a generic one).
 */
import { createFakeDb, fakeClient, RLS_HIDDEN_FROM_ADMIN_USER, type FakeDb } from './support/fake-supabase'

const db: FakeDb = createFakeDb()

jest.mock('next/cache', () => ({ revalidatePath: () => {} }))
jest.mock('@/lib/auth/actions', () => ({ requireAdmin: async () => ({ id: 'admin-1' }) }))
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => fakeClient(db, { hidden: RLS_HIDDEN_FROM_ADMIN_USER }),
}))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => fakeClient(db) }))

import { bulkDeleteAddons, deleteAddon } from '@/app/admin/(shell)/addons/actions'

const FREE = '11111111-1111-4111-8111-111111111111'
const FREE_2 = '22222222-2222-4222-8222-222222222222'
const CUSTOMER = '33333333-3333-4333-8333-333333333333'
const BUSINESS = '44444444-4444-4444-8444-444444444444'
const QUOTE_ONLY = '55555555-5555-4555-8555-555555555555'

beforeEach(() => {
  db.failTable = null
  db.deleteError = null
  db.deleted.length = 0
  db.tables = {
    addons: [
      { id: FREE, name: 'Phone Chargers' },
      { id: FREE_2, name: 'Newspapers' },
      { id: CUSTOMER, name: 'Infant Car Seat' },
      { id: BUSINESS, name: 'Booster Seat' },
      { id: QUOTE_ONLY, name: 'Golf Clubs' },
    ],
    // Hidden from the signed-in admin by RLS, visible to the admin client.
    booking_amenities: [
      { id: 'a1', addon_id: CUSTOMER },
      { id: 'a2', addon_id: CUSTOMER },
    ],
    business_booking_addons: [{ id: 'ba1', addon_id: BUSINESS }],
    business_quotation_item_addons: [{ id: 'qa1', addon_id: QUOTE_ONLY }],
  }
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

const deletedAddons = () => db.deleted.filter((d) => d.table === 'addons').map((d) => d.ids)

describe('deleteAddon', () => {
  it('deletes an unused addon', async () => {
    expect(await deleteAddon(FREE)).toEqual({ success: true })
    expect(deletedAddons()).toEqual([[FREE]])
  })

  it('sees customer bookings that RLS hides from the signed-in admin, keeping the existing message', async () => {
    expect(await deleteAddon(CUSTOMER)).toEqual({
      error: 'Cannot delete addon. 2 customer bookings are using this addon.',
    })
    expect(deletedAddons()).toEqual([])
  })

  it('keeps the existing message for business bookings', async () => {
    expect(await deleteAddon(BUSINESS)).toEqual({
      error: 'Cannot delete addon. 1 business bookings are using this addon.',
    })
  })

  it('refuses an addon used only in a quote', async () => {
    expect(await deleteAddon(QUOTE_ONLY)).toEqual({
      error: 'Cannot delete addon. 1 business quotes are using this addon.',
    })
    expect(deletedAddons()).toEqual([])
  })

  it('returns errors instead of throwing them', async () => {
    await expect(deleteAddon(CUSTOMER)).resolves.toHaveProperty('error')
  })

  it('refuses when a check cannot run, rather than deleting blind', async () => {
    db.failTable = 'booking_amenities'
    expect(await deleteAddon(FREE)).toEqual({ error: expect.stringContaining('Could not check') })
    expect(deletedAddons()).toEqual([])
  })

  it('turns a foreign-key failure into a readable message', async () => {
    db.deleteError = { code: '23503', message: 'violates foreign key constraint' }
    const result = (await deleteAddon(FREE)) as { error: string }
    expect(result.error).not.toContain('foreign key')
    expect(result.error).toContain('still in use')
  })

  it('rejects a malformed id', async () => {
    expect(await deleteAddon('nope')).toEqual({ error: 'Invalid addon' })
  })
})

describe('bulkDeleteAddons', () => {
  it('deletes unused addons', async () => {
    expect(await bulkDeleteAddons([FREE, FREE_2])).toEqual({ success: true, count: 2 })
    expect(deletedAddons()).toEqual([[FREE, FREE_2]])
  })

  it('is all or nothing and names each blocked addon with its reasons', async () => {
    const result = (await bulkDeleteAddons([FREE, CUSTOMER, BUSINESS, QUOTE_ONLY])) as { error: string }
    expect(result.error).toContain("Can't delete 3 addons still in use")
    expect(result.error).toContain('Infant Car Seat (2 bookings)')
    expect(result.error).toContain('Booster Seat (1 business booking)')
    expect(result.error).toContain('Golf Clubs (1 quote)')
    expect(result.error).toContain('Nothing was deleted')
    expect(deletedAddons()).toEqual([])
  })

  it('refuses when a check cannot run', async () => {
    db.failTable = 'business_quotation_item_addons'
    expect(await bulkDeleteAddons([FREE])).toEqual({ error: expect.stringContaining('Could not check') })
    expect(deletedAddons()).toEqual([])
  })

  it('rejects an empty or malformed id list', async () => {
    expect(await bulkDeleteAddons([])).toEqual({ error: 'No addons selected' })
    expect(await bulkDeleteAddons(['nope'])).toEqual({ error: 'Invalid addon selection' })
  })
})
