/**
 * Admin audit #4 batch 2: admin vehicle refusals reach the admin as sentences. A taken
 * registration number already had its own message; every other database refusal on
 * create, edit, load and availability passed Postgres text straight to the toast.
 */

import { makeFakeClient, VALID_VEHICLE, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let errors: Partial<Record<string, { code?: string; message: string }>>

const ANSHUL = '5b4d5b6f-c17e-493c-9bc6-f9d5470ccd39'
const VEH = '11111111-1111-4111-8111-111111111111'
const IMAGE = `http://127.0.0.1:9/storage/v1/object/public/vehicles/${ANSHUL}/a.jpg`

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'profiles') return { data: { role: 'admin' }, error: null }
  const error = errors[`${q.table}.${q.op}`]
  if (error) return { data: null, error }
  return { data: { id: VEH, primary_image_url: IMAGE, business_id: ANSHUL }, error: null }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => makeFakeClient(respond, calls) }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => makeFakeClient(respond, calls) }))
jest.mock('@/lib/vehicles/server-storage', () => ({ removeVehicleImage: jest.fn(), removeVehicleImages: jest.fn() }))
jest.mock('@/lib/vehicles/type-validation', () => ({
  loadValidatedVehicleType: async () => ({ type: { id: 'vt-1' } }),
}))
jest.mock('@/lib/vehicles/capacity', () => ({ resolveLuggageCapacity: () => 2 }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

import {
  bulkToggleAdminAvailability,
  createAdminVehicle,
  toggleAdminVehicleAvailability,
  updateAdminVehicle,
} from '@/app/admin/(shell)/vehicles/actions'

const form = { ...VALID_VEHICLE, business_id: ANSHUL, primaryImageUrl: IMAGE }
const raw = { code: '22P02', message: 'invalid input syntax for type uuid: "x"' }

beforeEach(() => {
  calls = []
  errors = {}
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => jest.restoreAllMocks())

describe('createAdminVehicle / updateAdminVehicle', () => {
  it('keep the taken registration message', async () => {
    const taken = { code: '23505', message: 'duplicate key value violates unique constraint "vehicles_registration_number_key"' }
    errors = { 'vehicles.insert': taken, 'vehicles.update': taken }
    const error = 'A vehicle with registration number AUDIT123 is already registered.'
    await expect(createAdminVehicle(form)).resolves.toEqual({ error })
    await expect(updateAdminVehicle(VEH, form)).resolves.toEqual({ error })
  })

  it('name a year or seat count the database refuses', async () => {
    errors = {
      'vehicles.insert': { code: '23514', message: 'new row for relation "vehicles" violates check constraint "vehicles_year_check"' },
    }
    await expect(createAdminVehicle(form)).resolves.toEqual({
      error: 'The year must be between 1900 and next year.',
    })
    errors = {
      'vehicles.update': { code: '23514', message: 'new row for relation "vehicles" violates check constraint "vehicles_seats_check"' },
    }
    await expect(updateAdminVehicle(VEH, form)).resolves.toEqual({ error: 'Seats must be between 1 and 20.' })
  })

  it('say a vendor, category or type deleted meanwhile', async () => {
    const gone = { code: '23503', message: 'insert or update on table "vehicles" violates foreign key constraint "fk_vehicle_category"' }
    errors = { 'vehicles.insert': gone }
    await expect(createAdminVehicle(form)).resolves.toEqual({
      error: 'The selected vendor, category or vehicle type no longer exists. Refresh the page and try again.',
    })
  })

  it('never pass other database text through', async () => {
    errors = { 'vehicles.insert': raw, 'vehicles.update': raw }
    await expect(createAdminVehicle(form)).resolves.toEqual({ error: 'Could not create the vehicle. Please try again.' })
    await expect(updateAdminVehicle(VEH, form)).resolves.toEqual({ error: 'Could not update the vehicle. Please try again.' })
  })

  it('say the vehicle is gone, or give a plain message, when it cannot be loaded for editing', async () => {
    errors = { 'vehicles.select': { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } }
    await expect(updateAdminVehicle(VEH, form)).resolves.toEqual({
      error: 'This vehicle no longer exists. Refresh the page.',
    })
    errors = { 'vehicles.select': raw }
    await expect(updateAdminVehicle(VEH, form)).resolves.toEqual({
      error: 'Could not update the vehicle. Please try again.',
    })
    expect(calls.filter((c) => c.table === 'vehicles' && c.op === 'update')).toHaveLength(0)
  })
})

describe('availability', () => {
  it('never passes database text through', async () => {
    errors = { 'vehicles.update': raw }
    await expect(toggleAdminVehicleAvailability(VEH, false)).resolves.toEqual({
      error: 'Could not change the availability. Please try again.',
    })
    await expect(bulkToggleAdminAvailability([VEH], true)).resolves.toEqual({
      error: 'Could not change the availability of these vehicles. Please try again.',
    })
  })

  it('succeeds as before', async () => {
    await expect(toggleAdminVehicleAvailability(VEH, false)).resolves.toEqual({ success: true })
    await expect(bulkToggleAdminAvailability([VEH], true)).resolves.toEqual({ success: true })
  })
})
