/**
 * Admin vehicle actions: a new image must sit in the selected vendor's folder (the admin
 * form uploads there), and deletions name the vehicle row's own business as owner, so a
 * URL a vendor planted can never make an admin action delete someone else's file.
 */

import { makeFakeClient, VALID_VEHICLE, type FakeQuery } from './support/fake-vehicle-client'

const removeVehicleImage = jest.fn()
const removeVehicleImages = jest.fn()
let respond: (q: FakeQuery) => { data: unknown; error: unknown }
let calls: FakeQuery[]

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => makeFakeClient(respond, calls) }))
// Deletes and vendor moves check the vehicle's trips with the service role first
// (vendor audit #9); none here, see admin-vehicle-removal.test.ts for those rules.
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => makeFakeClient(respond, calls) }))
jest.mock('@/lib/vehicles/server-storage', () => ({
  removeVehicleImage: (...a: unknown[]) => removeVehicleImage(...a),
  removeVehicleImages: (...a: unknown[]) => removeVehicleImages(...a),
}))
jest.mock('@/lib/vehicles/type-validation', () => ({
  loadValidatedVehicleType: async () => ({ type: { id: 'vt-1' } }),
}))
jest.mock('@/lib/vehicles/capacity', () => ({ resolveLuggageCapacity: () => 2 }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

import {
  bulkDeleteAdminVehicles,
  createAdminVehicle,
  deleteAdminVehicle,
  updateAdminVehicle,
} from '@/app/admin/(shell)/vehicles/actions'

const PREFIX = 'http://127.0.0.1:9/storage/v1/object/public/vehicles/'
const ANSHUL = '5b4d5b6f-c17e-493c-9bc6-f9d5470ccd39'
const AKSHAY = '7a541163-e237-4b21-99dc-23f98920f668'
const ANSHUL_OLD = `${PREFIX}${ANSHUL}/old.jpg`
const AKSHAY_NEW = `${PREFIX}${AKSHAY}/new.jpg`
const ANSHUL_NEW = `${PREFIX}${ANSHUL}/new.jpg`
const CMS = `${PREFIX}cms/hero.webp`
const VEH = '11111111-1111-4111-8111-111111111111'

/** Admin caller; the stored vehicle belongs to Anshul with `url`; writes succeed. */
function stored(url: string | null) {
  respond = (q) => {
    if (q.table === 'profiles') return { data: { role: 'admin' }, error: null }
    // No trips, direct bookings or calendar blocks.
    if (q.table !== 'vehicles') return { data: [], error: null }
    const row = { id: VEH, make: 'M', model: 'V', registration_number: 'R1', primary_image_url: url, business_id: ANSHUL }
    if (q.op === 'select') return { data: q.filters.some(([op]) => op === 'in') ? [row] : row, error: null }
    if (q.op === 'delete') return { data: [row], error: null }
    return { data: row, error: null }
  }
}

const vehicleWrites = () => calls.filter((c) => c.table === 'vehicles' && c.op !== 'select')

beforeEach(() => {
  calls = []
  removeVehicleImage.mockReset()
  removeVehicleImages.mockReset()
  stored(ANSHUL_OLD)
})

describe('updateAdminVehicle', () => {
  it.each([
    ['a cms image', CMS, ANSHUL],
    ['a photo outside the selected vendor', AKSHAY_NEW, ANSHUL],
  ])('refuses %s and changes nothing', async (_label, url, businessId) => {
    const result = await updateAdminVehicle(VEH, {
      ...VALID_VEHICLE, business_id: businessId, primaryImageUrl: url,
    })

    expect(result.error).toMatch(/upload the image again/i)
    expect(vehicleWrites()).toEqual([])
    expect(removeVehicleImage).not.toHaveBeenCalled()
  })

  it('replaces an image and deletes the old one as its previous owner', async () => {
    await updateAdminVehicle(VEH, { ...VALID_VEHICLE, business_id: ANSHUL, primaryImageUrl: ANSHUL_NEW })
    expect(removeVehicleImage).toHaveBeenCalledWith(ANSHUL_OLD, ANSHUL)
  })

  it('moving a vehicle to another vendor with a new photo deletes the old one as the old owner', async () => {
    const result = await updateAdminVehicle(VEH, {
      ...VALID_VEHICLE, business_id: AKSHAY, primaryImageUrl: AKSHAY_NEW,
    })

    expect(result.error).toBeUndefined()
    expect(removeVehicleImage).toHaveBeenCalledWith(ANSHUL_OLD, ANSHUL)
  })

  it('moving a vehicle while keeping its photo is allowed and deletes nothing', async () => {
    const result = await updateAdminVehicle(VEH, {
      ...VALID_VEHICLE, business_id: AKSHAY, primaryImageUrl: ANSHUL_OLD,
    })

    expect(result.error).toBeUndefined()
    expect(removeVehicleImage).not.toHaveBeenCalled()
  })
})

describe('createAdminVehicle', () => {
  it('refuses a photo outside the selected vendor', async () => {
    const result = await createAdminVehicle({ ...VALID_VEHICLE, business_id: ANSHUL, primaryImageUrl: AKSHAY_NEW })

    expect(result.error).toMatch(/upload the image again/i)
    expect(vehicleWrites()).toEqual([])
  })

  it('accepts a photo in the selected vendor folder', async () => {
    const result = await createAdminVehicle({ ...VALID_VEHICLE, business_id: AKSHAY, primaryImageUrl: AKSHAY_NEW })

    expect(result.error).toBeUndefined()
    expect(vehicleWrites().map((w) => w.op)).toEqual(['insert'])
  })
})

describe('admin deletes', () => {
  it('deleteAdminVehicle deletes the image as the vehicle\'s owner', async () => {
    await deleteAdminVehicle(VEH)
    expect(removeVehicleImage).toHaveBeenCalledWith(ANSHUL_OLD, ANSHUL)
  })

  it('bulkDeleteAdminVehicles deletes each image as its vehicle\'s owner', async () => {
    await bulkDeleteAdminVehicles([VEH])
    expect(removeVehicleImages).toHaveBeenCalledWith([{ url: ANSHUL_OLD, businessId: ANSHUL }])
  })
})
