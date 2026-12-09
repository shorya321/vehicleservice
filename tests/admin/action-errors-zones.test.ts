/**
 * Admin audit #4 batch 2: zone refusals reach the admin as sentences. A taken zone name
 * used to show 'duplicate key value violates unique constraint "zones_name_key"' (proven
 * in the browser on Create Zone); every other zone write passed Postgres text through too.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let errors: Partial<Record<string, { code?: string; message: string }>>
let existingPrice: { id: string } | null

const ZONE_A = '11111111-1111-4111-8111-111111111111'
const ZONE_B = '22222222-2222-4222-8222-222222222222'

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'profiles') return { data: { role: 'admin' }, error: null }
  const key = `${q.table}.${q.op}`
  const error = errors[key]
  if (error) return { data: null, error }
  if (key === 'zones.select') return { data: [{ id: ZONE_A }, { id: ZONE_B }], error: null }
  if (key === 'zone_pricing.select') return { data: existingPrice, error: null }
  // Delete guards look for rows that still use the zone: none.
  return { data: [], error: null }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => makeFakeClient(respond, calls) }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => makeFakeClient(respond, calls) }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

import {
  bulkDeleteZones,
  bulkToggleZoneStatus,
  createZone,
  deleteZone,
  toggleZoneStatus,
  updateZone,
  updateZonePricing,
} from '@/app/admin/(shell)/zones/actions'
import { assignLocationToZone, bulkAssignLocationsToZone } from '@/app/admin/(shell)/zones/[id]/locations/actions'
import { ZONE_IN_USE_FALLBACK } from '@/app/admin/(shell)/zones/zone-delete-guard'

function zoneForm(): FormData {
  const form = new FormData()
  form.append('name', 'AUDIT Zone')
  form.append('slug', 'audit-zone')
  form.append('sort_order', '0')
  form.append('is_active', 'true')
  return form
}

const nameTaken = { code: '23505', message: 'duplicate key value violates unique constraint "zones_name_key"' }
const slugTaken = { code: '23505', message: 'duplicate key value violates unique constraint "zones_slug_key"' }
const raw = { code: '22P02', message: 'invalid input syntax for type uuid: "x"' }
const fkRefusal = { code: '23503', message: 'insert or update on table "locations" violates foreign key constraint "locations_zone_id_fkey"' }

beforeEach(() => {
  calls = []
  errors = {}
  existingPrice = null
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => jest.restoreAllMocks())

describe('createZone / updateZone', () => {
  it('succeed as before', async () => {
    await expect(createZone(zoneForm())).resolves.toEqual({ success: true })
    await expect(updateZone(ZONE_A, zoneForm())).resolves.toEqual({ success: true })
  })

  it('say the name is taken', async () => {
    errors = { 'zones.insert': nameTaken, 'zones.update': nameTaken }
    const error = 'A zone with this name already exists. Use a different name.'
    await expect(createZone(zoneForm())).resolves.toEqual({ error })
    await expect(updateZone(ZONE_A, zoneForm())).resolves.toEqual({ error })
  })

  it('say the slug is taken', async () => {
    errors = { 'zones.insert': slugTaken, 'zones.update': slugTaken }
    const error = 'A zone with this slug already exists. Use a different slug.'
    await expect(createZone(zoneForm())).resolves.toEqual({ error })
    await expect(updateZone(ZONE_A, zoneForm())).resolves.toEqual({ error })
  })

  it('never pass other database text through', async () => {
    errors = { 'zones.insert': raw, 'zones.update': raw }
    await expect(createZone(zoneForm())).resolves.toEqual({ error: 'Could not create the zone. Please try again.' })
    await expect(updateZone(ZONE_A, zoneForm())).resolves.toEqual({ error: 'Could not update the zone. Please try again.' })
  })
})

describe('deleteZone / bulkDeleteZones', () => {
  it('keep the in-use message for a foreign key refusal', async () => {
    errors = { 'zones.delete': { code: '23503', message: 'violates foreign key constraint "bookings_from_zone_id_fkey"' } }
    await expect(deleteZone(ZONE_A)).resolves.toEqual({ error: ZONE_IN_USE_FALLBACK })
    await expect(bulkDeleteZones([ZONE_A, ZONE_B])).resolves.toEqual({ error: ZONE_IN_USE_FALLBACK })
  })

  it('never pass other database text through', async () => {
    errors = { 'zones.delete': raw }
    await expect(deleteZone(ZONE_A)).resolves.toEqual({ error: 'Could not delete the zone. Please try again.' })
    await expect(bulkDeleteZones([ZONE_A, ZONE_B])).resolves.toEqual({
      error: 'Could not delete these zones. Please try again.',
    })
  })
})

describe('toggleZoneStatus / bulkToggleZoneStatus', () => {
  it('succeed as before', async () => {
    await expect(toggleZoneStatus(ZONE_A, false)).resolves.toEqual({ success: true })
    await expect(bulkToggleZoneStatus([ZONE_A, ZONE_B], true)).resolves.toEqual({ success: true, count: 2 })
  })

  it('never pass database text through', async () => {
    errors = { 'zones.update': raw }
    await expect(toggleZoneStatus(ZONE_A, false)).resolves.toEqual({
      error: 'Could not change the zone status. Please try again.',
    })
    await expect(bulkToggleZoneStatus([ZONE_A, ZONE_B], true)).resolves.toEqual({
      error: 'Could not change the status of these zones. Please try again.',
    })
  })
})

describe('updateZonePricing', () => {
  const fallback = 'Could not save this price. Please try again.'

  it('saves as before', async () => {
    await expect(updateZonePricing(ZONE_A, ZONE_B, 120)).resolves.toEqual({ success: true })
    existingPrice = { id: 'price-1' }
    await expect(updateZonePricing(ZONE_A, ZONE_B, 130)).resolves.toEqual({ success: true })
  })

  it('never passes text from the zone or price lookups through', async () => {
    errors = { 'zones.select': raw }
    await expect(updateZonePricing(ZONE_A, ZONE_B, 120)).resolves.toEqual({ error: fallback })
    errors = { 'zone_pricing.select': raw }
    await expect(updateZonePricing(ZONE_A, ZONE_B, 120)).resolves.toEqual({ error: fallback })
  })

  it('names a negative price on update and create', async () => {
    const negative = {
      code: '23514',
      message: 'new row for relation "zone_pricing" violates check constraint "zone_pricing_base_price_check"',
    }
    existingPrice = { id: 'price-1' }
    errors = { 'zone_pricing.update': negative }
    await expect(updateZonePricing(ZONE_A, ZONE_B, -5)).resolves.toEqual({ error: 'The price cannot be negative.' })
    existingPrice = null
    errors = { 'zone_pricing.insert': negative }
    await expect(updateZonePricing(ZONE_A, ZONE_B, 5)).resolves.toEqual({ error: 'The price cannot be negative.' })
  })

  it('keeps its existing create messages', async () => {
    errors = { 'zone_pricing.insert': { code: '23505', message: 'duplicate key value violates unique constraint "zone_pricing_from_zone_id_to_zone_id_key"' } }
    await expect(updateZonePricing(ZONE_A, ZONE_B, 120)).resolves.toEqual({
      error: 'Pricing for this zone combination already exists',
    })
    errors = { 'zone_pricing.insert': { code: '23503', message: 'violates foreign key constraint "zone_pricing_to_zone_id_fkey"' } }
    await expect(updateZonePricing(ZONE_A, ZONE_B, 120)).resolves.toEqual({ error: 'Invalid zone reference' })
  })

  it('never passes other write text through', async () => {
    existingPrice = { id: 'price-1' }
    errors = { 'zone_pricing.update': raw }
    await expect(updateZonePricing(ZONE_A, ZONE_B, 120)).resolves.toEqual({ error: fallback })
    existingPrice = null
    errors = { 'zone_pricing.insert': raw }
    await expect(updateZonePricing(ZONE_A, ZONE_B, 120)).resolves.toEqual({ error: fallback })
  })
})

describe('assignLocationToZone / bulkAssignLocationsToZone', () => {
  it('succeed as before', async () => {
    await expect(assignLocationToZone('loc-1', ZONE_A)).resolves.toEqual({ success: true })
    await expect(bulkAssignLocationsToZone(['loc-1', 'loc-2'], null)).resolves.toEqual({ success: true })
  })

  it('say the zone is gone when it was deleted meanwhile', async () => {
    errors = { 'locations.update': fkRefusal }
    const error = 'This zone no longer exists. Refresh the page and try again.'
    await expect(assignLocationToZone('loc-1', ZONE_A)).resolves.toEqual({ error })
    await expect(bulkAssignLocationsToZone(['loc-1'], ZONE_A)).resolves.toEqual({ error })
  })

  it('never pass other database text through', async () => {
    errors = { 'locations.update': raw }
    await expect(assignLocationToZone('loc-1', ZONE_A)).resolves.toEqual({
      error: 'Could not update the location. Please try again.',
    })
    await expect(bulkAssignLocationsToZone(['loc-1'], ZONE_A)).resolves.toEqual({
      error: 'Could not update these locations. Please try again.',
    })
  })
})
