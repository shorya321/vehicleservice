/**
 * Admin audit #4: vehicle type refusals must reach the admin in production, where a
 * thrown message is replaced by a generic one. A duplicate slug used to show the raw
 * `duplicate key value violates unique constraint "vehicle_types_slug_key"` in dev, and a
 * refused save left the just-uploaded photo in storage with nothing pointing at it.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let writeError: { code?: string; message: string } | null
let upload: { imageUrl: string | null; error: string | null }
const deletedImages: string[] = []

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.op === 'select') return { data: { image_url: null }, error: null }
  if (writeError) return { data: null, error: writeError }
  return { data: null, error: null }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => makeFakeClient(respond, calls) }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => makeFakeClient(respond, calls) }))
jest.mock('@/lib/auth/actions', () => ({ requireAdmin: async () => ({ id: 'admin-1' }) }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), updateTag: jest.fn(), unstable_cache: (fn: unknown) => fn }))
jest.mock('@/lib/storage/admin-image', () => ({
  deleteAdminImageByUrl: async (url: string) => { deletedImages.push(url) },
}))
jest.mock('@/app/admin/(shell)/vehicle-types/actions/upload', () => ({ uploadVehicleTypeImage: async () => upload }))

import {
  bulkToggleVehicleTypeStatus,
  createVehicleType,
  toggleVehicleTypeStatus,
  updateVehicleType,
  type VehicleTypeFormData,
} from '@/app/admin/(shell)/vehicle-types/actions'

const form = (over: Partial<VehicleTypeFormData> = {}): VehicleTypeFormData => ({
  name: 'AUDIT Type',
  slug: 'audit-type',
  passenger_capacity: 4,
  luggage_capacity: 2,
  is_active: true,
  imageBase64: null,
  existingImage: null,
  ...over,
})

const slugClash = { code: '23505', message: 'duplicate key value violates unique constraint "vehicle_types_slug_key"' }
const NEW_PHOTO = 'https://x/vehicles/vehicle-types/new.webp'

beforeEach(() => {
  calls = []
  writeError = null
  upload = { imageUrl: NEW_PHOTO, error: null }
  deletedImages.length = 0
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('createVehicleType / updateVehicleType', () => {
  it('return success', async () => {
    await expect(createVehicleType(form())).resolves.toEqual({ success: true })
    await expect(updateVehicleType('vt-1', form())).resolves.toEqual({ success: true })
  })

  it('say the slug is taken instead of showing database text', async () => {
    writeError = slugClash
    const error = 'A vehicle type with this slug already exists. Use a different slug.'
    await expect(createVehicleType(form())).resolves.toEqual({ error })
    await expect(updateVehicleType('vt-1', form())).resolves.toEqual({ error })
  })

  it('never pass other database text through', async () => {
    writeError = { code: '23514', message: 'new row violates check constraint "vehicle_types_passenger_capacity_check"' }
    await expect(createVehicleType(form())).resolves.toEqual({ error: 'Could not create the vehicle type. Please try again.' })
    await expect(updateVehicleType('vt-1', form())).resolves.toEqual({ error: 'Could not update the vehicle type. Please try again.' })
  })

  it('return the upload refusal and write nothing', async () => {
    upload = { imageUrl: null, error: 'Invalid image format' }
    await expect(createVehicleType(form({ imageBase64: 'data:x' }))).resolves.toEqual({ error: 'Invalid image format' })
    expect(calls.filter((c) => c.op !== 'select')).toHaveLength(0)
  })

  it('remove the new photo when the save is refused, and keep the old one', async () => {
    writeError = slugClash
    await createVehicleType(form({ imageBase64: 'data:x' }))
    await updateVehicleType('vt-1', form({ imageBase64: 'data:x' }))
    expect(deletedImages).toEqual([NEW_PHOTO, NEW_PHOTO])
  })

  it('leave a kept photo alone when the save is refused', async () => {
    writeError = slugClash
    await updateVehicleType('vt-1', form({ existingImage: 'https://x/vehicles/old.webp' }))
    expect(deletedImages).toEqual([])
  })
})

describe('status toggles', () => {
  it('return success and the bulk count', async () => {
    await expect(toggleVehicleTypeStatus('vt-1', true)).resolves.toEqual({ success: true })
    await expect(bulkToggleVehicleTypeStatus(['a', 'b'], false)).resolves.toEqual({ count: 2 })
  })

  it('return a plain message instead of throwing database text', async () => {
    writeError = { message: 'permission denied for table vehicle_types' }
    await expect(toggleVehicleTypeStatus('vt-1', true)).resolves.toEqual({
      error: 'Could not change the vehicle type status. Please try again.',
    })
    await expect(bulkToggleVehicleTypeStatus(['a'], true)).resolves.toEqual({
      error: 'Could not change the status of these vehicle types. Please try again.',
    })
  })
})
