"use server"

import { AdminActionError, runAdminAction, type AdminActionResult } from '@/lib/admin/actions/action-result'
import { createClient } from "@/lib/supabase/server"
import {
  LocationFilters,
  PaginatedLocations,
  LocationFormData,
  LocationWithType
} from "@/lib/types/location"
import { revalidatePath } from "next/cache"
import { generateSlug, getCountrySlug } from "@/lib/utils/slug"

export async function getLocations(filters: LocationFilters = {}): Promise<PaginatedLocations> {
  const supabase = await createClient()
  
  const { 
    search = '', 
    type = 'all', 
    status = 'all',
    country = 'all',
    allowPickup,
    allowDropoff,
    page = 1, 
    limit = 10
  } = filters

  // Build query - join location_types for dynamic type data
  let query = supabase
    .from('locations')
    .select('*, location_types(*)', { count: 'exact' })

  // Apply search filter
  if (search) {
    query = query.or(`name.ilike.%${search}%,city.ilike.%${search}%,address.ilike.%${search}%`)
  }

  // Apply type filter via location_types table
  if (type !== 'all') {
    const { data: lt } = await supabase.from('location_types').select('id').eq('name', type).single()
    if (lt) {
      query = query.eq('location_type_id', lt.id)
    }
  }

  // Apply status filter  
  if (status === 'active') {
    query = query.eq('is_active', true)
  } else if (status === 'inactive') {
    query = query.eq('is_active', false)
  }

  // Apply country filter
  if (country && country !== 'all') {
    query = query.eq('country_code', country)
  }

  // Apply service filters
  if (allowPickup !== null && allowPickup !== undefined) {
    query = query.eq('allow_pickup', allowPickup)
  }

  if (allowDropoff !== null && allowDropoff !== undefined) {
    query = query.eq('allow_dropoff', allowDropoff)
  }

  // Apply pagination
  const from = (page - 1) * limit
  const to = from + limit - 1
  
  // The plain list reads the first rows straight from idx_locations_name. A
  // search must not: Postgres would walk that index and, for a term that
  // matches nothing, visit every row. NULLS FIRST is an order the index cannot
  // serve, so a search keeps its trigram plan. name is NOT NULL, so the rows
  // come back in the same order either way.
  query = query
    .order('name', { ascending: true, nullsFirst: search ? true : undefined })
    .range(from, to)

  const { data: locations, error, count } = await query

  if (error) {
    console.error('Error fetching locations:', error)
    throw new Error('Failed to fetch locations')
  }

  return {
    // Type-only: location_types.color_config is jsonb holding a LocationTypeColorConfig.
    locations: (locations || []) as unknown as LocationWithType[],
    total: count || 0,
    page,
    limit,
    totalPages: Math.ceil((count || 0) / limit)
  }
}

export async function createLocation(data: LocationFormData): Promise<AdminActionResult<{ location: { id: string } }>> {
  return runAdminAction('createLocation', 'Could not create the location. Please try again.', async () => {
    const supabase = await createClient()

    // Check if user is admin
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      throw new AdminActionError('Your session has ended. Sign in again.')
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

    if (profile?.role !== 'admin') {
      throw new AdminActionError('Only admins can change locations.')
    }

    // Generate slug and country_slug
    const slug = generateSlug(data.name)
    const country_slug = getCountrySlug(data.country_code)

    const { data: location, error } = await supabase
      .from('locations')
      .insert({
        name: data.name,
        location_type_id: data.location_type_id,
        address: data.address,
        country_code: data.country_code,
        city: data.city,
        latitude: data.latitude,
        longitude: data.longitude,
        timezone: data.timezone,
        allow_pickup: data.allow_pickup,
        allow_dropoff: data.allow_dropoff,
        is_active: data.is_active,
        slug,
        country_slug,
      })
      .select('*, location_types(*)')
      .single()

    if (error) {
      console.error('Error creating location:', error)
      throw new AdminActionError(locationSaveMessage(error, 'Could not create the location. Please try again.'))
    }

    revalidatePath('/admin/locations')
    return { location }
  })
}

export async function updateLocation(id: string, data: Partial<LocationFormData>): Promise<AdminActionResult<{ location: { id: string } }>> {
  return runAdminAction('updateLocation', 'Could not update the location. Please try again.', async () => {
    const supabase = await createClient()

    // Check if user is admin
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      throw new AdminActionError('Your session has ended. Sign in again.')
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

    if (profile?.role !== 'admin') {
      throw new AdminActionError('Only admins can change locations.')
    }

    // Prepare update data. Exclude old type field
    const { type: _type, ...cleanData } = data as Record<string, unknown>
    const updateData: Record<string, unknown> = { ...cleanData }

    // If name is being updated, regenerate slug
    if (data.name) {
      updateData.slug = generateSlug(data.name)
    }

    // If country_code is being updated, regenerate country_slug
    if (data.country_code) {
      updateData.country_slug = getCountrySlug(data.country_code)
    }

    const { data: location, error } = await supabase
      .from('locations')
      .update(updateData)
      .eq('id', id)
      .select('*, location_types(*)')
      .single()

    if (error) {
      console.error('Error updating location:', error)
      throw new AdminActionError(locationSaveMessage(error, 'Could not update the location. Please try again.'))
    }

    revalidatePath('/admin/locations')
    revalidatePath(`/admin/locations/${id}/edit`)
    return { location }
  })
}

export async function deleteLocation(id: string): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('deleteLocation', 'Could not delete the location. Please try again.', async () => {
    const supabase = await createClient()

    // Check if user is admin
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      throw new AdminActionError('Your session has ended. Sign in again.')
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

    if (profile?.role !== 'admin') {
      throw new AdminActionError('Only admins can change locations.')
    }

    const { error } = await supabase
      .from('locations')
      .delete()
      .eq('id', id)

    if (error) {
      console.error('Error deleting location:', error)
      throw new AdminActionError(
        error.code === '23503'
          ? 'This location is used by routes, bookings or quotes, so it cannot be deleted. Make it inactive instead.'
          : 'Could not delete the location. Please try again.'
      )
    }

    revalidatePath('/admin/locations')
    return { success: true as const }
  })
}

/** A refused location write, in words the admin can act on (admin audit #4). */
function locationSaveMessage(error: { code?: string; message: string }, fallback: string): string {
  if (error.code !== '23505') return fallback
  // The slug is built from the name, so a taken slug means a taken name.
  if (error.message.includes('idx_locations_slug')) return 'A location with this name already exists. Use a different name.'
  if (error.message.includes('google_place_id')) return 'This place is already saved as another location.'
  return fallback
}

export async function getCountries(): Promise<string[]> {
  const supabase = await createClient()
  
  const { data, error } = await supabase
    .from('locations')
    .select('country_code')
    .order('country_code')

  if (error) {
    console.error('Error fetching countries:', error)
    return []
  }

  // Get unique country codes
  const uniqueCountries = Array.from(new Set(data?.map(item => item.country_code) || []))
  return uniqueCountries
}

export async function bulkDeleteLocations(ids: string[]): Promise<AdminActionResult<{ success: true; count: number }>> {
  return runAdminAction('bulkDeleteLocations', 'Could not delete these locations. Please try again.', async () => {
    const supabase = await createClient()

    // Check if user is admin
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      throw new AdminActionError('Your session has ended. Sign in again.')
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

    if (profile?.role !== 'admin') {
      throw new AdminActionError('Only admins can change locations.')
    }

    const { error } = await supabase
      .from('locations')
      .delete()
      .in('id', ids)

    if (error) {
      console.error('Error bulk deleting locations:', error)
      // One statement: a single location in use refuses the whole delete.
      throw new AdminActionError(
        error.code === '23503'
          ? 'Some of these locations are used by routes, bookings or quotes, so none were deleted. Make them inactive instead.'
          : 'Could not delete these locations. Please try again.'
      )
    }

    revalidatePath('/admin/locations')
    return { success: true as const, count: ids.length }
  })
}
