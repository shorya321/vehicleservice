/**
 * Admin audit #4: location refusals must reach the admin in production, where a thrown
 * message is replaced by a generic one. A location still used by routes, bookings or
 * quotes cannot be deleted (foreign keys); the admin used to see only "Failed to delete
 * location" in dev and the generic text in production.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let role: string
let writeError: { code?: string; message: string } | null

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'profiles') return { data: { role }, error: null }
  if (writeError) return { data: null, error: writeError }
  return { data: { id: 'loc-1' }, error: null }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => makeFakeClient(respond, calls) }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

import {
  bulkDeleteLocations,
  createLocation,
  deleteLocation,
  updateLocation,
} from '@/app/admin/(shell)/locations/actions'
import type { LocationFormData } from '@/lib/types/location'

const form = { name: 'AUDIT Place', country_code: 'AE' } as LocationFormData
const inUse = { code: '23503', message: 'update or delete on table "locations" violates foreign key constraint "routes_origin_location_id_fkey"' }
const slugClash = { code: '23505', message: 'duplicate key value violates unique constraint "idx_locations_slug"' }

beforeEach(() => {
  calls = []
  role = 'admin'
  writeError = null
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

const writes = () => calls.filter((c) => c.table === 'locations')

describe('createLocation / updateLocation', () => {
  it('return the location on success', async () => {
    await expect(createLocation(form)).resolves.toEqual({ location: { id: 'loc-1' } })
    await expect(updateLocation('loc-1', form)).resolves.toEqual({ location: { id: 'loc-1' } })
  })

  it('say when the name is already taken', async () => {
    writeError = slugClash
    const message = 'A location with this name already exists. Use a different name.'
    await expect(createLocation(form)).resolves.toEqual({ error: message })
    await expect(updateLocation('loc-1', form)).resolves.toEqual({ error: message })
  })

  it('never pass other database text through', async () => {
    writeError = { code: '22P02', message: 'invalid input syntax for type uuid: "x"' }
    await expect(createLocation(form)).resolves.toEqual({ error: 'Could not create the location. Please try again.' })
    await expect(updateLocation('loc-1', form)).resolves.toEqual({ error: 'Could not update the location. Please try again.' })
  })

  it('refuse a non-admin without writing', async () => {
    role = 'customer'
    await expect(createLocation(form)).resolves.toEqual({ error: 'Only admins can change locations.' })
    expect(writes()).toHaveLength(0)
  })
})

describe('deleteLocation', () => {
  it('returns success', async () => {
    await expect(deleteLocation('loc-1')).resolves.toEqual({ success: true })
  })

  it('explains why a location in use cannot be deleted', async () => {
    writeError = inUse
    await expect(deleteLocation('loc-1')).resolves.toEqual({
      error: 'This location is used by routes, bookings or quotes, so it cannot be deleted. Make it inactive instead.',
    })
  })

  it('gives a plain message for anything else', async () => {
    writeError = { message: 'boom' }
    await expect(deleteLocation('loc-1')).resolves.toEqual({ error: 'Could not delete the location. Please try again.' })
  })
})

describe('bulkDeleteLocations', () => {
  it('returns the count', async () => {
    await expect(bulkDeleteLocations(['a', 'b'])).resolves.toEqual({ success: true, count: 2 })
  })

  it('says none were deleted when one is in use (the delete is all or nothing)', async () => {
    writeError = inUse
    await expect(bulkDeleteLocations(['a', 'b'])).resolves.toEqual({
      error: 'Some of these locations are used by routes, bookings or quotes, so none were deleted. Make them inactive instead.',
    })
  })
})
