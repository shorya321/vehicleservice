'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { revalidatePath } from 'next/cache'
import { requireAdminAction } from '@/lib/auth/admin-action'
import type { Database } from '@/lib/supabase/types'
import {
  ZONE_CHECK_FAILED,
  ZONE_IN_USE_FALLBACK,
  findZonesInUse,
  parseZoneIds,
  zoneUses,
  zonesInUseMessage,
  type ZoneUse,
} from './zone-delete-guard'
import { dbRefusalMessage, type KnownRefusals } from '@/lib/admin/actions/db-refusal'

/** A taken name or slug on create or edit (admin audit #4 batch 2). */
const ZONE_SAVE_REFUSALS: KnownRefusals = {
  unique: {
    zones_name_key: 'A zone with this name already exists. Use a different name.',
    zones_slug_key: 'A zone with this slug already exists. Use a different slug.',
  },
}

const PRICE_SAVE_FALLBACK = 'Could not save this price. Please try again.'
const PRICE_REFUSALS: KnownRefusals = {
  check: { zone_pricing_base_price_check: 'The price cannot be negative.' },
}

export interface Zone {
  id: string
  name: string
  slug: string
  description: string | null
  sort_order: number
  is_active: boolean
  created_at: string
  updated_at: string
  location_count?: number
}

type ZoneRow = Database['public']['Tables']['zones']['Row']

/** The columns are nullable with defaults; the admin UI reads them as always set. */
function toZone(row: ZoneRow): Zone {
  return {
    ...row,
    sort_order: row.sort_order ?? 0,
    is_active: row.is_active ?? false,
    created_at: row.created_at ?? '',
    updated_at: row.updated_at ?? '',
  }
}

export interface ZoneFilters {
  search?: string
  status?: string
  page?: number
  limit?: number
  /** Count assigned locations per zone. The pricing matrix never reads them. */
  includeLocationCounts?: boolean
}

export interface PaginatedZones {
  zones: Zone[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export interface ZonePricing {
  id: string
  from_zone_id: string
  to_zone_id: string
  base_price: number
  currency: string
  is_active: boolean
  from_zone?: Zone
  to_zone?: Zone
}

// Only the columns the pricing matrix actually reads. The matrix renders one
// cell per zone pair, so this grows quadratically with zone count. Fetching
// the full row plus both zone embeds is wasted bytes at 841 rows and up.
export type ZonePricingCell = Pick<
  ZonePricing,
  'from_zone_id' | 'to_zone_id' | 'base_price'
>

const PAGE_SIZE = 10

/**
 * Admin check for every export below. RLS already limits writes to admins, but
 * a blocked write reports success with zero rows, and the proxy's /admin gate
 * should not be the only check. Returns the message to show, or null for an
 * admin. Not exported, so it is not itself callable as a Server Action.
 */
async function adminDenial(): Promise<string | null> {
  const auth = await requireAdminAction()
  return 'error' in auth ? auth.error : null
}

/**
 * A PostgREST `ilike` value for a substring search, quoted so zone names with
 * commas and parentheses ("JLT (Jumeirah Lake Towers)") neither break the
 * `.or()` logic tree nor lose characters. LIKE wildcards match literally.
 */
function ilikeContains(term: string): string {
  const like = term.replace(/[\\%_]/g, '\\$&')
  return `"${`%${like}%`.replace(/[\\"]/g, '\\$&')}"`
}

/**
 * Location count per zone, for the given zones only. Uses the admin client so
 * each count is an index-only scan on locations.zone_id: under the admin's
 * JWT the locations RLS filter runs per row, and the old `locations(count)`
 * embed counted all ~111k rows on every page load, past the 8s statement
 * timeout on a cold database. An admin sees every location either way, so
 * the numbers are the same. Callers must have passed adminDenial().
 */
async function countLocationsByZone(zoneIds: string[]): Promise<Map<string, number>> {
  const admin = createAdminClient()
  const entries = await Promise.all(
    zoneIds.map(async (id): Promise<[string, number]> => {
      const { count, error } = await admin
        .from('locations')
        .select('id', { count: 'exact', head: true })
        .eq('zone_id', id)
      if (error) {
        console.error('Error counting zone locations:', { zoneId: id, code: error.code, message: error.message })
        return [id, 0]
      }
      return [id, count ?? 0]
    })
  )
  return new Map(entries)
}

export async function getZones(filters: ZoneFilters = {}): Promise<PaginatedZones> {
  const requestedPage = Math.max(1, filters.page || 1)
  const limit = filters.limit || PAGE_SIZE
  const empty = (page: number): PaginatedZones => ({ zones: [], total: 0, page, limit, totalPages: 0 })

  const denied = await adminDenial()
  if (denied) return empty(requestedPage)

  const supabase = await createClient()
  const search = filters.search?.trim()

  // One place for the filters, so the page query and the clamp count agree.
  const zonesQuery = (columns: string, head = false) => {
    let query = supabase.from('zones').select(columns, { count: 'exact', head })
    if (search) {
      const pattern = ilikeContains(search)
      query = query.or(`name.ilike.${pattern},slug.ilike.${pattern}`)
    }
    if (filters.status === 'active') query = query.eq('is_active', true)
    else if (filters.status === 'inactive') query = query.eq('is_active', false)
    return query
  }

  const fetchPage = (page: number) => {
    const offset = (page - 1) * limit
    return zonesQuery('*')
      .order('sort_order')
      .order('name')
      .range(offset, offset + limit - 1)
      .overrideTypes<ZoneRow[], { merge: false }>()
  }

  let page = requestedPage
  let result = await fetchPage(page)

  // A page past the end (stale link, or the last zones on it were deleted) is
  // a 416 from PostgREST. Show the last real page instead of an empty table.
  if (result.error?.code === 'PGRST103') {
    const { count: available } = await zonesQuery('id', true)
    page = Math.max(1, Math.ceil((available ?? 0) / limit))
    result = await fetchPage(page)
  }

  const { data: rows, error, count } = result
  if (error) {
    console.error('Error fetching zones:', { code: error.code, message: error.message, details: error.details })
    return empty(page)
  }

  const zones = (rows ?? []).map(toZone)
  const includeCounts = filters.includeLocationCounts ?? true
  const locationCounts = includeCounts && zones.length > 0
    ? await countLocationsByZone(zones.map((zone) => zone.id))
    : null
  const total = count || 0

  return {
    zones: locationCounts
      ? zones.map((zone) => ({ ...zone, location_count: locationCounts.get(zone.id) ?? 0 }))
      : zones,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  }
}

export async function getZone(id: string): Promise<Zone | null> {
  const denied = await adminDenial()
  if (denied) return null

  const supabase = await createClient()

  const { data, error } = await supabase
    .from('zones')
    .select('*')
    .eq('id', id)
    .single()

  if (error) {
    console.error('Error fetching zone:', error)
    return null
  }

  return toZone(data)
}

export async function createZone(formData: FormData) {
  const denied = await adminDenial()
  if (denied) return { error: denied }

  const supabase = await createClient()

  const name = formData.get('name') as string
  const slug = formData.get('slug') as string
  const description = formData.get('description') as string
  const sort_order = parseInt(formData.get('sort_order') as string) || 0
  const is_active = formData.get('is_active') === 'true'

  const { error } = await supabase
    .from('zones')
    .insert({
      name,
      slug,
      description: description || null,
      sort_order,
      is_active
    })

  if (error) {
    return { error: dbRefusalMessage('createZone', error, 'Could not create the zone. Please try again.', ZONE_SAVE_REFUSALS) }
  }

  revalidatePath('/admin/zones')
  return { success: true }
}

export async function updateZone(id: string, formData: FormData) {
  const denied = await adminDenial()
  if (denied) return { error: denied }

  const supabase = await createClient()

  const name = formData.get('name') as string
  const slug = formData.get('slug') as string
  const description = formData.get('description') as string
  const sort_order = parseInt(formData.get('sort_order') as string) || 0
  const is_active = formData.get('is_active') === 'true'

  const { error } = await supabase
    .from('zones')
    .update({
      name,
      slug,
      description: description || null,
      sort_order,
      is_active,
      updated_at: new Date().toISOString()
    })
    .eq('id', id)

  if (error) {
    return { error: dbRefusalMessage('updateZone', error, 'Could not update the zone. Please try again.', ZONE_SAVE_REFUSALS) }
  }

  revalidatePath('/admin/zones')
  revalidatePath(`/admin/zones/${id}`)
  return { success: true }
}

export async function deleteZone(id: string) {
  const denied = await adminDenial()
  if (denied) return { error: denied }

  const supabase = await createClient()

  // Deleting would cascade the zone's pricing and unzone its locations, and
  // bookings refuse it outright, so any of the three blocks the delete. A check
  // that cannot run blocks it too: never delete blind.
  let uses: ZoneUse[]
  try {
    uses = await zoneUses(supabase, id)
  } catch (error) {
    console.error('Error checking zone before delete:', error)
    return { error: ZONE_CHECK_FAILED }
  }
  if (uses.includes('locations')) {
    return { error: 'Cannot delete zone with assigned locations' }
  }
  if (uses.includes('pricing')) {
    return { error: 'Cannot delete zone with pricing rules' }
  }
  if (uses.includes('bookings')) {
    return { error: 'Cannot delete zone with bookings' }
  }

  const { error } = await supabase
    .from('zones')
    .delete()
    .eq('id', id)

  if (error) {
    return {
      error: dbRefusalMessage('deleteZone', error, 'Could not delete the zone. Please try again.', {
        foreignKey: ZONE_IN_USE_FALLBACK,
      }),
    }
  }

  revalidatePath('/admin/zones')
  return { success: true }
}

const PRICING_PAGE_SIZE = 1000

export async function getZonePricing(): Promise<ZonePricingCell[]> {
  const denied = await adminDenial()
  if (denied) return []

  const supabase = await createClient()

  // The caller builds a `from|to -> price` Map. PostgREST caps every response
  // at its max-rows setting (1000) even when a larger .range() is requested,
  // and the N x N matrix is far past that, so read it page by page in a stable
  // order. A short page means the end of the table.
  const rows: ZonePricingCell[] = []
  for (let from = 0; ; from += PRICING_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('zone_pricing')
      .select('from_zone_id, to_zone_id, base_price')
      .order('id')
      .range(from, from + PRICING_PAGE_SIZE - 1)

    if (error) {
      console.error('Error fetching zone pricing:', error)
      return []
    }

    rows.push(...data)
    if (data.length < PRICING_PAGE_SIZE) return rows
  }
}

export async function updateZonePricing(
  fromZoneId: string,
  toZoneId: string,
  price: number
) {
  const denied = await adminDenial()
  if (denied) return { error: denied }

  const supabase = await createClient()

  try {
    // First verify both zones exist
    const { data: zones, error: zonesError } = await supabase
      .from('zones')
      .select('id, name')
      .in('id', [fromZoneId, toZoneId])

    if (zonesError) {
      return { error: dbRefusalMessage('updateZonePricing (verify zones)', zonesError, PRICE_SAVE_FALLBACK) }
    }

    // Handle same-zone pricing (e.g., Zone F → Zone F)
    const isSameZone = fromZoneId === toZoneId
    const expectedZoneCount = isSameZone ? 1 : 2

    if (!zones || zones.length !== expectedZoneCount) {
      return { error: 'One or both zones do not exist' }
    }

    // Check if pricing exists
    const { data: existing, error: checkError } = await supabase
      .from('zone_pricing')
      .select('id')
      .eq('from_zone_id', fromZoneId)
      .eq('to_zone_id', toZoneId)
      .maybeSingle()

    if (checkError && checkError.code !== 'PGRST116') {
      return { error: dbRefusalMessage('updateZonePricing (find price)', checkError, PRICE_SAVE_FALLBACK) }
    }

    if (existing) {
      // Update existing
      const { error } = await supabase
        .from('zone_pricing')
        .update({
          base_price: price,
          updated_at: new Date().toISOString()
        })
        .eq('id', existing.id)

      if (error) {
        return { error: dbRefusalMessage('updateZonePricing (update)', error, PRICE_SAVE_FALLBACK, PRICE_REFUSALS) }
      }
    } else {
      // Create new - only if price is greater than 0
      if (price <= 0) {
        // Skip creating pricing for 0 or negative values
        return { success: true }
      }

      const { error } = await supabase
        .from('zone_pricing')
        .insert({
          from_zone_id: fromZoneId,
          to_zone_id: toZoneId,
          base_price: price,
          currency: 'AED',
          is_active: true
        })

      if (error) {
        console.error('Error creating zone pricing:', error)
        // Check for specific error types
        if (error.code === '23505') {
          return { error: 'Pricing for this zone combination already exists' }
        }
        if (error.code === '23503') {
          return { error: 'Invalid zone reference' }
        }
        return { error: dbRefusalMessage('updateZonePricing (create)', error, PRICE_SAVE_FALLBACK, PRICE_REFUSALS) }
      }
    }

    revalidatePath('/admin/zones/pricing')
    return { success: true }
  } catch (error) {
    console.error('Unexpected error in updateZonePricing:', error)
    return { error: 'An unexpected error occurred while updating pricing' }
  }
}

export async function toggleZoneStatus(id: string, is_active: boolean) {
  const denied = await adminDenial()
  if (denied) return { error: denied }

  const supabase = await createClient()

  const { error } = await supabase
    .from('zones')
    .update({
      is_active,
      updated_at: new Date().toISOString()
    })
    .eq('id', id)

  if (error) {
    return { error: dbRefusalMessage('toggleZoneStatus', error, 'Could not change the zone status. Please try again.') }
  }

  revalidatePath('/admin/zones')
  return { success: true }
}

export async function bulkDeleteZones(ids: string[]) {
  const denied = await adminDenial()
  if (denied) return { error: denied }

  const parsed = parseZoneIds(ids)
  if ('error' in parsed) return { error: parsed.error }

  const supabase = await createClient()

  // All or nothing: the same checks as deleteZone, for every selected zone,
  // before anything is deleted. Without them a bulk delete cascaded pricing and
  // unzoned locations with a success toast.
  try {
    const blocked = await findZonesInUse(supabase, parsed.ids)
    if (blocked.length > 0) return { error: zonesInUseMessage(blocked) }
  } catch (error) {
    console.error('Error checking zones before bulk delete:', error)
    return { error: ZONE_CHECK_FAILED }
  }

  const { error } = await supabase
    .from('zones')
    .delete()
    .in('id', parsed.ids)

  if (error) {
    return {
      error: dbRefusalMessage('bulkDeleteZones', error, 'Could not delete these zones. Please try again.', {
        foreignKey: ZONE_IN_USE_FALLBACK,
      }),
    }
  }

  revalidatePath('/admin/zones')
  return { success: true, count: parsed.ids.length }
}

export async function bulkToggleZoneStatus(ids: string[], is_active: boolean) {
  const denied = await adminDenial()
  if (denied) return { error: denied }

  const supabase = await createClient()

  const { error } = await supabase
    .from('zones')
    .update({ is_active, updated_at: new Date().toISOString() })
    .in('id', ids)

  if (error) {
    return {
      error: dbRefusalMessage('bulkToggleZoneStatus', error, 'Could not change the status of these zones. Please try again.'),
    }
  }

  revalidatePath('/admin/zones')
  return { success: true, count: ids.length }
}