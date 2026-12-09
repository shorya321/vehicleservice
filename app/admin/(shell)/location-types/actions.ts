'use server'

import { createClient } from '@/lib/supabase/server'
import { requireAdmin } from '@/lib/auth/actions'
import { revalidatePath } from 'next/cache'
import { LocationTypeRecord, LocationTypeColorConfig } from '@/lib/types/location-type'
import { dbRefusalMessage, type KnownRefusals } from '@/lib/admin/actions/db-refusal'
import { ABBREVIATION_MESSAGE, normaliseAbbreviation } from './abbreviation'

const TAKEN_ABBREVIATION = 'A location type with this abbreviation already exists. Use a different abbreviation.'

/** Taken name or abbreviation (admin audit #4 batch 2). Edit never changes the name. */
const TYPE_SAVE_REFUSALS: KnownRefusals = {
  unique: {
    location_types_name_key: 'A location type with this name already exists.',
    location_types_abbreviation_key: TAKEN_ABBREVIATION,
  },
}

type AnyClient = any

export interface LocationTypeStats {
  total: number
  active: number
  inactive: number
}

export interface LocationTypeFilters {
  search?: string
  status?: string
  page?: number
  limit?: number
}

export interface PaginatedLocationTypes {
  locationTypes: LocationTypeRecord[]
  total: number
  page: number
  limit: number
  totalPages: number
}

const PAGE_SIZE = 10

export async function getLocationTypesAdmin(
  filters: LocationTypeFilters = {}
): Promise<PaginatedLocationTypes> {
  await requireAdmin()
  const supabase: AnyClient = await createClient()
  const page = filters.page || 1
  const limit = filters.limit || PAGE_SIZE
  const offset = (page - 1) * limit

  let query = supabase
    .from('location_types')
    .select('*', { count: 'exact' })

  if (filters.search) {
    query = query.or(`label.ilike.%${filters.search}%,name.ilike.%${filters.search}%`)
  }

  if (filters.status === 'active') {
    query = query.eq('is_active', true)
  } else if (filters.status === 'inactive') {
    query = query.eq('is_active', false)
  }

  query = query
    .order('sort_order', { ascending: true })
    .range(offset, offset + limit - 1)

  const { data, error, count } = await query

  if (error) throw new Error(error.message)

  const total = count || 0

  return {
    locationTypes: (data || []) as LocationTypeRecord[],
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  }
}

export async function getLocationTypeStats(): Promise<LocationTypeStats> {
  await requireAdmin()
  const supabase: AnyClient = await createClient()

  const { data, error } = await supabase
    .from('location_types')
    .select('id, is_active')

  if (error) throw new Error(error.message)

  const types = (data || []) as { id: string; is_active: boolean }[]
  const active = types.filter((t) => t.is_active).length

  return {
    total: types.length,
    active,
    inactive: types.length - active,
  }
}

export async function getLocationTypeById(
  id: string
): Promise<LocationTypeRecord | null> {
  await requireAdmin()
  const supabase: AnyClient = await createClient()

  const { data, error } = await supabase
    .from('location_types')
    .select('*')
    .eq('id', id)
    .single()

  if (error) return null
  return data as LocationTypeRecord
}

export async function createLocationType(input: {
  name: string
  label: string
  icon_name: string
  color_config: LocationTypeColorConfig
  abbreviation: string
  sort_order: number
  is_active: boolean
}): Promise<{ success: boolean; error?: string }> {
  await requireAdmin()

  // The form checks this too; the server must not trust that it ran.
  const abbreviation = normaliseAbbreviation(input.abbreviation)
  if (!abbreviation) return { success: false, error: ABBREVIATION_MESSAGE }

  const supabase: AnyClient = await createClient()

  const { error } = await supabase.from('location_types').insert({
    name: input.name.toLowerCase().replace(/\s+/g, '-'),
    label: input.label,
    icon_name: input.icon_name,
    color_config: input.color_config,
    abbreviation,
    sort_order: input.sort_order,
    is_active: input.is_active,
  })

  if (error) {
    return {
      success: false,
      error: dbRefusalMessage('createLocationType', error, 'Could not create the location type. Please try again.', TYPE_SAVE_REFUSALS),
    }
  }

  revalidatePath('/admin/location-types')
  revalidatePath('/admin/locations')
  return { success: true }
}

export async function updateLocationType(
  id: string,
  input: {
    label: string
    icon_name: string
    color_config: LocationTypeColorConfig
    abbreviation: string
    sort_order: number
    is_active: boolean
  }
): Promise<{ success: boolean; error?: string }> {
  await requireAdmin()

  const abbreviation = normaliseAbbreviation(input.abbreviation)
  if (!abbreviation) return { success: false, error: ABBREVIATION_MESSAGE }

  const supabase: AnyClient = await createClient()

  const { error } = await supabase
    .from('location_types')
    .update({
      label: input.label,
      icon_name: input.icon_name,
      color_config: input.color_config,
      abbreviation,
      sort_order: input.sort_order,
      is_active: input.is_active,
    })
    .eq('id', id)

  if (error) {
    return {
      success: false,
      error: dbRefusalMessage('updateLocationType', error, 'Could not update the location type. Please try again.', TYPE_SAVE_REFUSALS),
    }
  }

  revalidatePath('/admin/location-types')
  revalidatePath('/admin/locations')
  return { success: true }
}

export async function deleteLocationType(
  id: string
): Promise<{ success: boolean; error?: string }> {
  await requireAdmin()
  const supabase: AnyClient = await createClient()

  const { count, error: checkError } = await supabase
    .from('locations')
    .select('*', { count: 'exact', head: true })
    .eq('location_type_id', id)

  // A check that cannot run blocks the delete: never delete blind.
  if (checkError) {
    console.error('[admin] deleteLocationType usage check failed:', checkError)
    return {
      success: false,
      error: 'Could not check whether this location type is in use. Nothing was deleted. Please try again.',
    }
  }

  if (count && count > 0) {
    return {
      success: false,
      error: `Cannot delete: ${count} location(s) use this type. Reassign them first or deactivate instead.`,
    }
  }

  const { error } = await supabase
    .from('location_types')
    .delete()
    .eq('id', id)

  if (error) {
    return {
      success: false,
      // Locations added after the check above still block the delete (locations_location_type_id_fkey).
      error: dbRefusalMessage('deleteLocationType', error, 'Could not delete the location type. Please try again.', {
        foreignKey:
          'This location type is used by locations, so it cannot be deleted. Reassign them first or deactivate it instead.',
      }),
    }
  }

  revalidatePath('/admin/location-types')
  revalidatePath('/admin/locations')
  return { success: true }
}

export async function toggleLocationTypeStatus(
  id: string,
  isActive: boolean
): Promise<{ success: boolean; error?: string }> {
  await requireAdmin()
  const supabase: AnyClient = await createClient()

  const { error } = await supabase
    .from('location_types')
    .update({ is_active: isActive })
    .eq('id', id)

  if (error) {
    return {
      success: false,
      error: dbRefusalMessage('toggleLocationTypeStatus', error, 'Could not change the location type status. Please try again.'),
    }
  }

  revalidatePath('/admin/location-types')
  revalidatePath('/admin/locations')
  return { success: true }
}

export async function bulkToggleLocationTypeStatus(
  ids: string[],
  isActive: boolean
): Promise<{ success: boolean; error?: string; count?: number }> {
  await requireAdmin()
  const supabase: AnyClient = await createClient()

  const { error } = await supabase
    .from('location_types')
    .update({ is_active: isActive })
    .in('id', ids)

  if (error) {
    return {
      success: false,
      error: dbRefusalMessage(
        'bulkToggleLocationTypeStatus',
        error,
        'Could not change the status of these location types. Please try again.'
      ),
    }
  }

  revalidatePath('/admin/location-types')
  revalidatePath('/admin/locations')
  return { success: true, count: ids.length }
}

/** Deletes one by one through deleteLocationType so types still in use are kept. */
export async function bulkDeleteLocationTypes(
  ids: string[]
): Promise<{ success: boolean; count: number; failed: string[] }> {
  let count = 0
  const failed: string[] = []
  for (const id of ids) {
    const result = await deleteLocationType(id)
    if (result.success) count++
    else failed.push(result.error ?? 'Failed to delete')
  }
  return { success: failed.length === 0, count, failed }
}
