/**
 * Admin audit #4 batch 2: location type and service code refusals reach the admin as
 * sentences. Deleting a type still used by locations, or a code still used by trip
 * number sequences, could pass Postgres foreign key text to the toast whenever the
 * usage pre-check failed or lost a race; other writes passed raw text through too.
 * The bulk bar shows each single delete's message, so these cover bulk delete as well.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let errors: Partial<Record<string, { code?: string; message: string }>>
let usage: { count: number | null; error: { message: string } | null }

function respond(q: FakeQuery): { data: unknown; error: unknown; count?: number | null } {
  const key = `${q.table}.${q.op}`
  if (key === 'locations.select' || key === 'trip_number_counters.select') {
    return { data: null, count: usage.count, error: usage.error }
  }
  const error = errors[key]
  if (error) return { data: null, error }
  // Code edits return the rows they changed; an empty list now means the code is gone.
  if (key === 'service_codes.update') return { data: [{ code: 'AUD' }], error: null }
  return { data: null, error: null }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => makeFakeClient(respond, calls) }))
jest.mock('@/lib/auth/actions', () => ({ requireAdmin: async () => ({ id: 'admin-1' }) }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

import {
  bulkDeleteLocationTypes,
  bulkToggleLocationTypeStatus,
  createLocationType,
  deleteLocationType,
  toggleLocationTypeStatus,
  updateLocationType,
} from '@/app/admin/(shell)/location-types/actions'
import {
  bulkDeleteServiceCodes,
  bulkToggleServiceCodeStatus,
  createServiceCode,
  deleteServiceCode,
  toggleServiceCodeStatus,
  updateServiceCode,
} from '@/app/admin/(shell)/service-codes/actions'

const raw = { code: '22P02', message: 'invalid input syntax for type uuid: "x"' }
const unique = (name: string) => ({ code: '23505', message: `duplicate key value violates unique constraint "${name}"` })
const fk = (name: string) => ({ code: '23503', message: `update or delete violates foreign key constraint "${name}"` })

const typeInput = {
  name: 'Audit Type',
  label: 'Audit Type',
  icon_name: 'MapPin',
  color_config: {} as never,
  abbreviation: 'Q',
  sort_order: 0,
  is_active: true,
}
const codeInput = { code: 'AUD', description: 'Audit', service_type: 'transfer', is_active: true }

const deletes = (table: string) => calls.filter((c) => c.table === table && c.op === 'delete')

beforeEach(() => {
  calls = []
  errors = {}
  usage = { count: 0, error: null }
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => jest.restoreAllMocks())

describe('location types', () => {
  it('save as before', async () => {
    await expect(createLocationType(typeInput)).resolves.toEqual({ success: true })
    await expect(updateLocationType('t-1', typeInput)).resolves.toEqual({ success: true })
  })

  it('name the taken name or abbreviation', async () => {
    errors = { 'location_types.insert': unique('location_types_name_key') }
    await expect(createLocationType(typeInput)).resolves.toEqual({
      success: false,
      error: 'A location type with this name already exists.',
    })
    const abbreviation = 'A location type with this abbreviation already exists. Use a different abbreviation.'
    errors = { 'location_types.insert': unique('location_types_abbreviation_key') }
    await expect(createLocationType(typeInput)).resolves.toEqual({ success: false, error: abbreviation })
    errors = { 'location_types.update': unique('location_types_abbreviation_key') }
    await expect(updateLocationType('t-1', typeInput)).resolves.toEqual({ success: false, error: abbreviation })
  })

  it('never pass other database text through on save or status change', async () => {
    errors = { 'location_types.insert': raw, 'location_types.update': raw }
    await expect(createLocationType(typeInput)).resolves.toEqual({
      success: false,
      error: 'Could not create the location type. Please try again.',
    })
    await expect(updateLocationType('t-1', typeInput)).resolves.toEqual({
      success: false,
      error: 'Could not update the location type. Please try again.',
    })
    await expect(toggleLocationTypeStatus('t-1', false)).resolves.toEqual({
      success: false,
      error: 'Could not change the location type status. Please try again.',
    })
    await expect(bulkToggleLocationTypeStatus(['t-1', 't-2'], true)).resolves.toEqual({
      success: false,
      error: 'Could not change the status of these location types. Please try again.',
    })
  })

  it('explain a delete refused because locations still use the type', async () => {
    errors = { 'location_types.delete': fk('locations_location_type_id_fkey') }
    const error = 'This location type is used by locations, so it cannot be deleted. Reassign them first or deactivate it instead.'
    await expect(deleteLocationType('t-1')).resolves.toEqual({ success: false, error })
    await expect(bulkDeleteLocationTypes(['t-1'])).resolves.toEqual({ success: false, count: 0, failed: [error] })
  })

  it('never delete when the usage check fails', async () => {
    usage = { count: null, error: { message: 'canceling statement due to statement timeout' } }
    await expect(deleteLocationType('t-1')).resolves.toEqual({
      success: false,
      error: 'Could not check whether this location type is in use. Nothing was deleted. Please try again.',
    })
    expect(deletes('location_types')).toHaveLength(0)
  })

  it('never pass other delete text through', async () => {
    errors = { 'location_types.delete': raw }
    await expect(deleteLocationType('t-1')).resolves.toEqual({
      success: false,
      error: 'Could not delete the location type. Please try again.',
    })
  })

  it('keep the in-use count message', async () => {
    usage = { count: 3, error: null }
    await expect(deleteLocationType('t-1')).resolves.toEqual({
      success: false,
      error: 'Cannot delete: 3 location(s) use this type. Reassign them first or deactivate instead.',
    })
    expect(deletes('location_types')).toHaveLength(0)
  })
})

describe('service codes', () => {
  it('save as before, and keep the taken-code message', async () => {
    await expect(createServiceCode(codeInput)).resolves.toEqual({ success: true })
    errors = { 'service_codes.insert': unique('service_codes_pkey') }
    await expect(createServiceCode(codeInput)).resolves.toEqual({ success: false, error: 'Code "AUD" already exists' })
  })

  it('never pass other database text through on save or status change', async () => {
    errors = { 'service_codes.insert': raw, 'service_codes.update': raw }
    await expect(createServiceCode(codeInput)).resolves.toEqual({
      success: false,
      error: 'Could not create the service code. Please try again.',
    })
    await expect(updateServiceCode('AUD', codeInput)).resolves.toEqual({
      success: false,
      error: 'Could not update the service code. Please try again.',
    })
    await expect(toggleServiceCodeStatus('AUD', false)).resolves.toEqual({
      success: false,
      error: 'Could not change the service code status. Please try again.',
    })
    await expect(bulkToggleServiceCodeStatus(['AUD', 'XYZ'], true)).resolves.toEqual({
      success: false,
      error: 'Could not change the status of these service codes. Please try again.',
    })
  })

  it('explain a delete refused because trip numbers use the code', async () => {
    errors = { 'service_codes.delete': fk('trip_number_counters_service_code_fkey') }
    const error = 'Cannot delete: code "AUD" is used by trip numbers. Deactivate it instead.'
    await expect(deleteServiceCode('AUD')).resolves.toEqual({ success: false, error })
    await expect(bulkDeleteServiceCodes(['AUD'])).resolves.toEqual({ success: false, count: 0, failed: [error] })
  })

  it('never delete when the usage check fails', async () => {
    usage = { count: null, error: { message: 'canceling statement due to statement timeout' } }
    await expect(deleteServiceCode('AUD')).resolves.toEqual({
      success: false,
      error: 'Could not check whether code "AUD" is in use. Nothing was deleted. Please try again.',
    })
    expect(deletes('service_codes')).toHaveLength(0)
  })

  it('never pass other delete text through', async () => {
    errors = { 'service_codes.delete': raw }
    await expect(deleteServiceCode('AUD')).resolves.toEqual({
      success: false,
      error: 'Could not delete the service code. Please try again.',
    })
  })
})
