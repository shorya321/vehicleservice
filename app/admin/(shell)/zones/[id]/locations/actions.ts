'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { requireAdminAction } from '@/lib/auth/admin-action'
import { dbRefusalMessage, type KnownRefusals } from '@/lib/admin/actions/db-refusal'

/** The zone was deleted while the page was open (locations_zone_id_fkey). */
const ZONE_GONE: KnownRefusals = {
  foreignKey: 'This zone no longer exists. Refresh the page and try again.',
}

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

export interface LocationWithZone {
  id: string
  name: string
  city: string | null
  country_code: string
  zone_id: string | null
  zone_name?: string
  location_type_label?: string
}

export interface PaginatedLocationsWithZones {
  locations: LocationWithZone[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export interface LocationZoneFilters {
  search?: string
  zoneFilter?: string
  page?: number
  limit?: number
}

export async function getLocationsWithZones(
  filters: LocationZoneFilters = {}
): Promise<PaginatedLocationsWithZones> {
  const denied = await adminDenial()
  if (denied) return { locations: [], total: 0, page: filters.page || 1, limit: filters.limit || PAGE_SIZE, totalPages: 0 }

  const supabase = await createClient()
  const page = filters.page || 1
  const limit = filters.limit || PAGE_SIZE
  const offset = (page - 1) * limit

  let query = supabase
    .from('locations')
    .select(`
      id,
      name,
      city,
      country_code,
      zone_id,
      zones(name),
      location_types(label)
    `, { count: 'exact' })

  if (filters.search) {
    const search = `%${filters.search}%`
    query = query.or(`name.ilike.${search},city.ilike.${search},country_code.ilike.${search}`)
  }

  if (filters.zoneFilter && filters.zoneFilter !== 'all') {
    if (filters.zoneFilter === 'unassigned') {
      query = query.is('zone_id', null)
    } else {
      query = query.eq('zone_id', filters.zoneFilter)
    }
  }

  // Same plan split as the All Locations list: the plain list uses
  // idx_locations_name, a search keeps its trigram plan via NULLS FIRST (an
  // order that index cannot serve). name is NOT NULL, so the order is unchanged.
  query = query
    .order('name', { ascending: true, nullsFirst: filters.search ? true : undefined })
    .range(offset, offset + limit - 1)

  const { data, error, count } = await query

  if (error) {
    console.error('Error fetching locations:', error)
    return { locations: [], total: 0, page, limit, totalPages: 0 }
  }

  const total = count || 0

  return {
    locations: (data || []).map(location => ({
      id: location.id,
      name: location.name,
      city: location.city,
      country_code: location.country_code,
      zone_id: location.zone_id,
      zone_name: location.zones?.name,
      location_type_label: (location as any).location_types?.label,
    })),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  }
}

export async function assignLocationToZone(locationId: string, zoneId: string | null) {
  const denied = await adminDenial()
  if (denied) return { error: denied }

  const supabase = await createClient()

  const { error } = await supabase
    .from('locations')
    .update({ 
      zone_id: zoneId
    })
    .eq('id', locationId)

  if (error) {
    return { error: dbRefusalMessage('assignLocationToZone', error, 'Could not update the location. Please try again.', ZONE_GONE) }
  }

  revalidatePath('/admin/zones')
  revalidatePath(`/admin/zones/${zoneId}/locations`)
  return { success: true }
}

export async function bulkAssignLocationsToZone(locationIds: string[], zoneId: string | null) {
  const denied = await adminDenial()
  if (denied) return { error: denied }

  const supabase = await createClient()

  const { error } = await supabase
    .from('locations')
    .update({ 
      zone_id: zoneId
    })
    .in('id', locationIds)

  if (error) {
    return {
      error: dbRefusalMessage('bulkAssignLocationsToZone', error, 'Could not update these locations. Please try again.', ZONE_GONE),
    }
  }

  revalidatePath('/admin/zones')
  revalidatePath(`/admin/zones/${zoneId}/locations`)
  return { success: true }
}