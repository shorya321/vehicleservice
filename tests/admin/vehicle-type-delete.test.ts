/**
 * Vehicle type delete (single and bulk). Reproduced in the admin UI on
 * 2026-12-03: single delete only checked vehicles, so a type with bookings hit
 * the raw Postgres foreign-key text; bulk delete checked nothing; errors were
 * thrown, which a production build replaces with a generic message; and the
 * type's image stayed in storage after a delete.
 *
 * The usage checks must read through the admin client: RLS hides business
 * quotation rows from a signed-in admin, so a user-client check counts 0.
 */
import { createFakeDb, fakeClient, RLS_HIDDEN_FROM_ADMIN_USER, type FakeDb } from './support/fake-supabase'

const db: FakeDb = createFakeDb()
const removedImages: string[] = []
const tagsUpdated: string[] = []

jest.mock('next/cache', () => ({
  revalidatePath: () => {},
  updateTag: (tag: string) => {
    tagsUpdated.push(tag)
  },
}))
jest.mock('@/lib/home/catalog', () => ({ HOME_CATALOG_TAG: 'home-catalog' }))
jest.mock('@/lib/auth/actions', () => ({ requireAdmin: async () => ({ id: 'admin-1' }) }))
jest.mock('@/app/admin/(shell)/vehicle-types/actions/upload', () => ({ uploadVehicleTypeImage: async () => ({}) }))
jest.mock('@/lib/storage/admin-image', () => ({
  deleteAdminImageByUrl: async (url: string) => {
    removedImages.push(url)
  },
}))
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => fakeClient(db, { hidden: RLS_HIDDEN_FROM_ADMIN_USER }),
}))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => fakeClient(db) }))

import { bulkDeleteVehicleTypes, deleteVehicleType } from '@/app/admin/(shell)/vehicle-types/actions'

const FREE = '11111111-1111-4111-8111-111111111111'
const FREE_2 = '22222222-2222-4222-8222-222222222222'
const WITH_VEHICLES = '33333333-3333-4333-8333-333333333333'
const WITH_BOOKING = '44444444-4444-4444-8444-444444444444'
const WITH_QUOTE = '55555555-5555-4555-8555-555555555555'
const WITH_BUSINESS = '66666666-6666-4666-8666-666666666666'
const SHARES_IMAGE = '77777777-7777-4777-8777-777777777777'

const img = (name: string) => `https://x.supabase.co/storage/v1/object/public/vehicles/vehicle-types/${name}.png`

beforeEach(() => {
  db.failTable = null
  db.deleteError = null
  db.deleted.length = 0
  removedImages.length = 0
  tagsUpdated.length = 0
  db.tables = {
    vehicle_types: [
      { id: FREE, name: 'Free', image_url: img('free') },
      { id: FREE_2, name: 'Free Two', image_url: null },
      { id: WITH_VEHICLES, name: 'Lexus ES', image_url: img('lexus') },
      { id: WITH_BOOKING, name: 'Toyota Camry', image_url: img('camry') },
      { id: WITH_QUOTE, name: 'Range Rover', image_url: img('rr') },
      { id: WITH_BUSINESS, name: 'Lexus LX 600', image_url: img('lx') },
      { id: SHARES_IMAGE, name: 'Copy', image_url: img('free') },
    ],
    vehicles: [
      { id: 'v1', vehicle_type_id: WITH_VEHICLES },
      { id: 'v2', vehicle_type_id: WITH_VEHICLES },
    ],
    bookings: [{ id: 'b1', vehicle_type_id: WITH_BOOKING }],
    booking_groups: [{ id: 'g1', vehicle_type_id: WITH_BOOKING }],
    business_bookings: [{ id: 'bb1', vehicle_type_id: WITH_BUSINESS }],
    business_booking_groups: [],
    // Only visible to the admin client, as in production.
    business_quotation_items: [{ id: 'q1', vehicle_type_id: WITH_QUOTE }],
    business_quotation_item_vehicle_options: [{ id: 'o1', vehicle_type_id: WITH_QUOTE }],
  }
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

const deletedTypes = () => db.deleted.filter((d) => d.table === 'vehicle_types').map((d) => d.ids)

describe('deleteVehicleType', () => {
  it('deletes an unused type, removes its image and refreshes the home fleet cache', async () => {
    db.tables.vehicle_types = db.tables.vehicle_types.filter((r) => r.id !== SHARES_IMAGE)
    expect(await deleteVehicleType(FREE)).toEqual({ success: true })
    expect(deletedTypes()).toEqual([[FREE]])
    expect(removedImages).toEqual([img('free')])
    expect(tagsUpdated).toContain('home-catalog')
  })

  it('keeps an image another type still uses', async () => {
    expect(await deleteVehicleType(FREE)).toEqual({ success: true })
    expect(removedImages).toEqual([])
  })

  it('keeps the existing message for a type vehicles use', async () => {
    expect(await deleteVehicleType(WITH_VEHICLES)).toEqual({
      error: 'Cannot delete vehicle type. 2 vehicles are using this type.',
    })
    expect(deletedTypes()).toEqual([])
  })

  it('refuses a type with bookings with a readable message instead of the raw FK text', async () => {
    const result = (await deleteVehicleType(WITH_BOOKING)) as { error: string }
    expect(result.error).toContain('1 booking')
    expect(result.error).toContain('Deactivate it instead')
    expect(deletedTypes()).toEqual([])
    expect(removedImages).toEqual([])
  })

  it('sees quotes that RLS hides from the signed-in admin', async () => {
    const result = (await deleteVehicleType(WITH_QUOTE)) as { error: string }
    expect(result.error).toContain('1 quote')
    expect(deletedTypes()).toEqual([])
  })

  it('refuses a type with business bookings', async () => {
    expect(await deleteVehicleType(WITH_BUSINESS)).toEqual({ error: expect.stringContaining('1 business booking') })
  })

  it('returns errors instead of throwing them', async () => {
    await expect(deleteVehicleType(WITH_BOOKING)).resolves.toHaveProperty('error')
  })

  it('refuses when a check cannot run, rather than deleting blind', async () => {
    db.failTable = 'business_quotation_items'
    expect(await deleteVehicleType(FREE)).toEqual({ error: expect.stringContaining('Could not check') })
    expect(deletedTypes()).toEqual([])
  })

  it('turns a foreign-key failure into a readable message and keeps the image', async () => {
    db.deleteError = { code: '23503', message: 'violates foreign key constraint' }
    const result = (await deleteVehicleType(FREE)) as { error: string }
    expect(result.error).not.toContain('foreign key')
    expect(result.error).toContain('still in use')
    expect(removedImages).toEqual([])
  })

  it('rejects a malformed id', async () => {
    expect(await deleteVehicleType('not-a-uuid')).toEqual({ error: 'Invalid vehicle type' })
  })
})

describe('bulkDeleteVehicleTypes', () => {
  it('deletes unused types and removes their images', async () => {
    db.tables.vehicle_types = db.tables.vehicle_types.filter((r) => r.id !== SHARES_IMAGE)
    expect(await bulkDeleteVehicleTypes([FREE, FREE_2])).toEqual({ success: true, count: 2 })
    expect(deletedTypes()).toEqual([[FREE, FREE_2]])
    expect(removedImages).toEqual([img('free')])
    expect(tagsUpdated).toContain('home-catalog')
  })

  it('is all or nothing and names each blocked type with its reasons', async () => {
    const result = (await bulkDeleteVehicleTypes([FREE, WITH_VEHICLES, WITH_BOOKING, WITH_QUOTE])) as { error: string }
    expect(result.error).toContain("Can't delete 3 vehicle types still in use")
    expect(result.error).toContain('Lexus ES (2 vehicles)')
    expect(result.error).toContain('Toyota Camry (1 booking)')
    expect(result.error).toContain('Range Rover (1 quote)')
    expect(result.error).toContain('Nothing was deleted')
    expect(result.error).toContain('Deactivate them instead')
    expect(deletedTypes()).toEqual([])
    expect(removedImages).toEqual([])
  })

  it('says "it" when a single type in the selection is blocked', async () => {
    const result = (await bulkDeleteVehicleTypes([FREE_2, WITH_BOOKING])) as { error: string }
    expect(result.error).toContain("Can't delete 1 vehicle type still in use: Toyota Camry (1 booking)")
    expect(result.error).toContain('Deactivate it instead')
  })

  it('refuses when a check cannot run', async () => {
    db.failTable = 'vehicles'
    expect(await bulkDeleteVehicleTypes([FREE])).toEqual({ error: expect.stringContaining('Could not check') })
    expect(deletedTypes()).toEqual([])
  })

  it('rejects an empty or malformed id list', async () => {
    expect(await bulkDeleteVehicleTypes([])).toEqual({ error: 'No vehicle types selected' })
    expect(await bulkDeleteVehicleTypes(['nope'])).toEqual({ error: 'Invalid vehicle type selection' })
  })

  it('turns a foreign-key failure into a readable message', async () => {
    db.deleteError = { code: '23503', message: 'violates foreign key constraint' }
    const result = (await bulkDeleteVehicleTypes([FREE_2])) as { error: string }
    expect(result.error).not.toContain('foreign key')
  })
})
