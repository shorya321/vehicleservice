/**
 * Vendor vehicle actions: an image URL is only accepted inside the vendor's own folder,
 * and every deletion names the vehicle row's own business as the owner, so the storage
 * chokepoint can refuse anything else. See tests/vehicles/image-ownership.test.ts.
 */

import { makeFakeClient, VALID_VEHICLE, type FakeQuery } from './support/fake-vehicle-client'

const removeVehicleImage = jest.fn()
const removeVehicleImages = jest.fn()
let respond: (q: FakeQuery) => { data: unknown; error: unknown }
let calls: FakeQuery[]

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => makeFakeClient(respond, calls) }))
// Deletes check the vehicle's trips with the service role first (vendor audit #9); none here.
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
  bulkDeleteVehicles,
  createVehicle,
  deleteVehicle,
  updateVehicle,
} from '@/app/vendor/vehicles/actions'

const PREFIX = 'http://127.0.0.1:9/storage/v1/object/public/vehicles/'
const ANSHUL = '5b4d5b6f-c17e-493c-9bc6-f9d5470ccd39'
const AKSHAY = '7a541163-e237-4b21-99dc-23f98920f668'
const OWN_OLD = `${PREFIX}${ANSHUL}/old.jpg`
const OWN_NEW = `${PREFIX}${ANSHUL}/new.jpg`
const VICTIM = `${PREFIX}${AKSHAY}/victim.jpg`
const BLOG = `https://attacker.example/vehicles/blog/featured.jpeg`

/** The stored row answers reads; writes succeed. */
function storedImage(url: string | null) {
  respond = (q) => {
    if (q.op !== 'select') return { data: null, error: null }
    // The signed-in vendor, and no trips for the delete check (vendor audit #9).
    if (q.table === 'vendor_applications') return { data: { id: ANSHUL }, error: null }
    if (q.table !== 'vehicles') return { data: [], error: null }
    const row = { id: 'veh-1', make: 'M', model: 'V', registration_number: 'R1', primary_image_url: url, business_id: ANSHUL }
    return { data: q.filters.some(([op]) => op === 'in') ? [row] : row, error: null }
  }
}

const writes = () => calls.filter((c) => c.op !== 'select')

beforeEach(() => {
  calls = []
  removeVehicleImage.mockReset()
  removeVehicleImages.mockReset()
  storedImage(OWN_OLD)
})

describe('updateVehicle', () => {
  it.each([
    ['another vendor\'s photo', VICTIM],
    ['a crafted link into the blog folder', BLOG],
  ])('refuses %s and changes nothing', async (_label, url) => {
    const result = await updateVehicle('veh-1', ANSHUL, { ...VALID_VEHICLE, primaryImageUrl: url })

    expect(result.error).toMatch(/upload the image again/i)
    expect(writes()).toEqual([])
    expect(removeVehicleImage).not.toHaveBeenCalled()
  })

  it('replaces an own image and deletes the old one as the vehicle\'s owner', async () => {
    const result = await updateVehicle('veh-1', ANSHUL, { ...VALID_VEHICLE, primaryImageUrl: OWN_NEW })

    expect(result).toEqual({ success: true })
    expect(writes()).toHaveLength(1)
    expect(removeVehicleImage).toHaveBeenCalledWith(OWN_OLD, ANSHUL)
  })

  it('removes the image when cleared', async () => {
    await updateVehicle('veh-1', ANSHUL, { ...VALID_VEHICLE, primaryImageUrl: null })
    expect(removeVehicleImage).toHaveBeenCalledWith(OWN_OLD, ANSHUL)
  })

  it('keeps an unchanged image without deleting anything', async () => {
    const result = await updateVehicle('veh-1', ANSHUL, { ...VALID_VEHICLE, primaryImageUrl: OWN_OLD })

    expect(result).toEqual({ success: true })
    expect(removeVehicleImage).not.toHaveBeenCalled()
  })

  it('hands a previously stored foreign image to the chokepoint with the real owner', async () => {
    // A row poisoned before this fix (or straight through REST). The action must not
    // vouch for it: the owner passed is the row's business, which the chokepoint checks.
    storedImage(VICTIM)

    await updateVehicle('veh-1', ANSHUL, { ...VALID_VEHICLE, primaryImageUrl: OWN_NEW })

    expect(removeVehicleImage).toHaveBeenCalledWith(VICTIM, ANSHUL)
  })
})

describe('createVehicle', () => {
  it('refuses another vendor\'s photo and inserts nothing', async () => {
    const result = await createVehicle(ANSHUL, { ...VALID_VEHICLE, primaryImageUrl: VICTIM })

    expect(result.error).toMatch(/upload the image again/i)
    expect(writes()).toEqual([])
  })

  it.each([['an own upload', OWN_NEW], ['no image', null]])('accepts %s', async (_label, url) => {
    const result = await createVehicle(ANSHUL, { ...VALID_VEHICLE, primaryImageUrl: url })

    expect(result).toEqual({ success: true })
    expect(writes().map((w) => w.op)).toEqual(['insert'])
  })
})

describe('deleteVehicle', () => {
  it('deletes the image as the vehicle\'s owner', async () => {
    await deleteVehicle('veh-1', ANSHUL)
    expect(removeVehicleImage).toHaveBeenCalledWith(OWN_OLD, ANSHUL)
  })
})

describe('bulkDeleteVehicles', () => {
  it('deletes each image as its vehicle\'s owner', async () => {
    await bulkDeleteVehicles(['veh-1'], ANSHUL)
    expect(removeVehicleImages).toHaveBeenCalledWith([{ url: OWN_OLD, businessId: ANSHUL }])
  })
})
