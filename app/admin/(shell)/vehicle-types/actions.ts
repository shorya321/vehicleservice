'use server'

import { AdminActionError, runAdminAction, type AdminActionResult } from '@/lib/admin/actions/action-result'
import { createClient } from '@/lib/supabase/server'
import { requireAdmin } from '@/lib/auth/actions'
import { revalidatePath, updateTag } from 'next/cache'
import { HOME_CATALOG_TAG } from '@/lib/home/catalog'
import { VehicleType, VehicleTypeWithCategory } from '@/lib/types/vehicle'
import { uploadVehicleTypeImage } from './actions/upload'
import { deleteAdminImageByUrl } from '@/lib/storage/admin-image'
import { createAdminClient } from '@/lib/supabase/admin'
import { isForeignKeyViolation, isUuid, parseIdList } from '@/lib/admin/delete-guard'
import {
  bulkTypeBlockMessage,
  singleTypeBlockMessage,
  TYPE_CHECK_FAILED,
  TYPE_IN_USE_FALLBACK,
  TYPE_NOUN,
  typeUses,
} from './type-delete-guard'

export interface VehicleTypeFilters {
  search?: string
  categoryId?: string | 'all'
  isActive?: boolean | 'all'
  page?: number
  limit?: number
}

export interface PaginatedVehicleTypes {
  vehicleTypes: VehicleTypeWithCategory[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export async function getVehicleTypes(
  filters: VehicleTypeFilters = {}
): Promise<PaginatedVehicleTypes> {
  await requireAdmin()
  const supabase = await createClient()

  const page = filters.page || 1
  const limit = filters.limit || 10
  const from = (page - 1) * limit
  const to = from + limit - 1

  // Build query
  let query = supabase
    .from('vehicle_types')
    .select(`
      *,
      category:category_id(*)
    `, { count: 'exact' })

  // Apply filters
  if (filters.search) {
    query = query.or(`name.ilike.%${filters.search}%,slug.ilike.%${filters.search}%`)
  }

  if (filters.categoryId && filters.categoryId !== 'all') {
    query = query.eq('category_id', filters.categoryId)
  }

  if (filters.isActive !== undefined && filters.isActive !== 'all') {
    query = query.eq('is_active', filters.isActive)
  }

  // Add sorting and pagination
  query = query
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true })
    .range(from, to)

  const { data, error, count } = await query

  if (error) {
    throw new Error(error.message)
  }

  return {
    vehicleTypes: (data || []) as VehicleTypeWithCategory[],
    total: count || 0,
    page,
    limit,
    totalPages: Math.ceil((count || 0) / limit)
  }
}

export async function getVehicleType(id: string): Promise<VehicleTypeWithCategory | null> {
  await requireAdmin()
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('vehicle_types')
    .select(`
      *,
      category:category_id(*)
    `)
    .eq('id', id)
    .single()

  if (error) {
    console.error('Error fetching vehicle type:', error)
    return null
  }

  return data as VehicleTypeWithCategory
}

export interface VehicleTypeFormData {
  name: string
  slug: string
  description?: string
  category_id?: string
  passenger_capacity: number
  luggage_capacity: number
  price_multiplier?: number
  business_price_multiplier?: number
  sort_order?: number
  is_active: boolean
  imageBase64?: string | null
  existingImage?: string | null
}

/** A refused vehicle type write, in words the admin can act on (admin audit #4). */
function vehicleTypeSaveMessage(error: { code?: string; message: string }, fallback: string): string {
  if (error.code === '23505' && error.message.includes('vehicle_types_slug_key')) {
    return 'A vehicle type with this slug already exists. Use a different slug.'
  }
  return fallback
}

export async function createVehicleType(data: VehicleTypeFormData): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('createVehicleType', 'Could not create the vehicle type. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    // Handle image upload if provided
    let imageUrl = null
    if (data.imageBase64) {
      const uploadResult = await uploadVehicleTypeImage(data.slug, data.imageBase64)
      if (uploadResult.error) {
        throw new AdminActionError(uploadResult.error)
      }
      imageUrl = uploadResult.imageUrl ?? null
    }

    const { error } = await supabase
      .from('vehicle_types')
      .insert({
        name: data.name,
        slug: data.slug.toLowerCase(),
        description: data.description || null,
        category_id: data.category_id || null,
        passenger_capacity: data.passenger_capacity,
        luggage_capacity: data.luggage_capacity,
        price_multiplier: data.price_multiplier || 1.0,
        business_price_multiplier: data.business_price_multiplier || 1.0,
        sort_order: data.sort_order || null,
        is_active: data.is_active,
        image_url: imageUrl
      })

    if (error) {
      console.error('Vehicle type create failed:', error)
      // Nothing points at the photo just uploaded, so drop it rather than leave it behind.
      if (data.imageBase64 && imageUrl) await deleteAdminImageByUrl(imageUrl, 'vehicles')
      throw new AdminActionError(vehicleTypeSaveMessage(error, 'Could not create the vehicle type. Please try again.'))
    }

    revalidatePath('/admin/vehicle-types')
    // The home fleet section caches vehicle types; a stale entry would point at a deleted image.
    updateTag(HOME_CATALOG_TAG)
    return { success: true as const }
  })
}

export async function updateVehicleType(id: string, data: VehicleTypeFormData): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('updateVehicleType', 'Could not update the vehicle type. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    // Read the current image before overwriting it, so the old storage object can
    // be cleaned up once the update commits. The form only sends back
    // `existingImage` when the image is unchanged, so it can't be relied on here.
    const { data: existing } = await supabase
      .from('vehicle_types')
      .select('image_url')
      .eq('id', id)
      .single()

    // Handle image upload if provided
    let imageUrl = data.existingImage || null
    if (data.imageBase64) {
      const uploadResult = await uploadVehicleTypeImage(data.slug, data.imageBase64)
      if (uploadResult.error) {
        throw new AdminActionError(uploadResult.error)
      }
      imageUrl = uploadResult.imageUrl ?? null
    }

    const { error } = await supabase
      .from('vehicle_types')
      .update({
        name: data.name,
        slug: data.slug.toLowerCase(),
        description: data.description || null,
        category_id: data.category_id || null,
        passenger_capacity: data.passenger_capacity,
        luggage_capacity: data.luggage_capacity,
        price_multiplier: data.price_multiplier || 1.0,
        business_price_multiplier: data.business_price_multiplier || 1.0,
        sort_order: data.sort_order || null,
        is_active: data.is_active,
        image_url: imageUrl,
        updated_at: new Date().toISOString()
      })
      .eq('id', id)

    if (error) {
      console.error('Vehicle type update failed:', error)
      // Only a photo uploaded by this save; a kept photo is still the row's.
      if (data.imageBase64 && imageUrl) await deleteAdminImageByUrl(imageUrl, 'vehicles')
      throw new AdminActionError(vehicleTypeSaveMessage(error, 'Could not update the vehicle type. Please try again.'))
    }

    // Only after the row commits, and only if nothing else still points at it.
    // Legacy uploads used a fixed per-slug path, so an old URL could in principle
    // be shared by a duplicated record.
    if (existing?.image_url && existing.image_url !== imageUrl) {
      const { count } = await supabase
        .from('vehicle_types')
        .select('id', { count: 'exact', head: true })
        .eq('image_url', existing.image_url)

      if (count === 0) {
        await deleteAdminImageByUrl(existing.image_url, 'vehicles')
      }
    }

    revalidatePath('/admin/vehicle-types')
    // The home fleet section caches vehicle types; a stale entry would point at a deleted image.
    updateTag(HOME_CATALOG_TAG)
    revalidatePath(`/admin/vehicle-types/${id}/edit`)
    return { success: true as const }
  })
}

export async function deleteVehicleType(id: string): Promise<{ success: true } | { error: string }> {
  await requireAdmin()
  if (!isUuid(id)) return { error: 'Invalid vehicle type' }
  const admin = createAdminClient()

  try {
    const message = singleTypeBlockMessage(await typeUses(admin, id))
    if (message) return { error: message }
  } catch (err) {
    console.error('Vehicle type delete check failed:', err)
    return { error: TYPE_CHECK_FAILED }
  }

  const supabase = await createClient()
  const { data: deleted, error } = await supabase
    .from('vehicle_types')
    .delete()
    .eq('id', id)
    .select('id, image_url')

  if (error) {
    console.error('Vehicle type delete failed:', error)
    return { error: isForeignKeyViolation(error) ? TYPE_IN_USE_FALLBACK : 'Failed to delete vehicle type' }
  }

  await removeUnusedTypeImages(admin, deleted ?? [])
  revalidatePath('/admin/vehicle-types')
  // The home fleet section caches vehicle types; a stale entry would point at a deleted image.
  updateTag(HOME_CATALOG_TAG)
  return { success: true }
}

/** Best effort, after the rows are gone: an image no other type points at is removed from storage. */
async function removeUnusedTypeImages(
  admin: ReturnType<typeof createAdminClient>,
  deleted: Array<{ image_url: string | null }>
): Promise<void> {
  const urls = [...new Set(deleted.map((row) => row.image_url).filter((url): url is string => Boolean(url)))]
  for (const url of urls) {
    const { count, error } = await admin
      .from('vehicle_types')
      .select('id', { count: 'exact', head: true })
      .eq('image_url', url)
    if (error) {
      console.error('Vehicle type image check failed, image kept:', error)
      continue
    }
    if (count === 0) await deleteAdminImageByUrl(url, 'vehicles')
  }
}

export async function toggleVehicleTypeStatus(id: string, isActive: boolean): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('toggleVehicleTypeStatus', 'Could not change the vehicle type status. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    const { error } = await supabase
      .from('vehicle_types')
      .update({ 
        is_active: isActive,
        updated_at: new Date().toISOString()
      })
      .eq('id', id)

    if (error) {
      console.error('Vehicle type status change failed:', error)
      throw new AdminActionError('Could not change the vehicle type status. Please try again.')
    }

    revalidatePath('/admin/vehicle-types')
    // The home fleet section caches vehicle types; a stale entry would point at a deleted image.
    updateTag(HOME_CATALOG_TAG)
    return { success: true as const }
  })
}

export async function bulkDeleteVehicleTypes(
  ids: string[]
): Promise<{ success: true; count: number } | { error: string }> {
  await requireAdmin()
  const parsed = parseIdList(ids, TYPE_NOUN)
  if ('error' in parsed) return parsed
  const admin = createAdminClient()

  try {
    const { data: types, error: readError } = await admin
      .from('vehicle_types')
      .select('id, name')
      .in('id', parsed.ids)
    if (readError) throw readError
    // All or nothing: one blocked type refuses the whole selection.
    const message = await bulkTypeBlockMessage(admin, types ?? [])
    if (message) return { error: message }
  } catch (err) {
    console.error('Vehicle type bulk delete check failed:', err)
    return { error: TYPE_CHECK_FAILED }
  }

  const supabase = await createClient()
  const { data: deleted, error } = await supabase
    .from('vehicle_types')
    .delete()
    .in('id', parsed.ids)
    .select('id, image_url')

  if (error) {
    console.error('Vehicle type bulk delete failed:', error)
    return { error: isForeignKeyViolation(error) ? TYPE_IN_USE_FALLBACK : 'Failed to delete vehicle types' }
  }

  await removeUnusedTypeImages(admin, deleted ?? [])
  revalidatePath('/admin/vehicle-types')
  // The home fleet section caches vehicle types; a stale entry would point at a deleted image.
  updateTag(HOME_CATALOG_TAG)
  return { success: true, count: deleted?.length ?? 0 }
}

export async function bulkToggleVehicleTypeStatus(ids: string[], isActive: boolean): Promise<AdminActionResult<{ count: number }>> {
  return runAdminAction('bulkToggleVehicleTypeStatus', 'Could not change the status of these vehicle types. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    const { error } = await supabase
      .from('vehicle_types')
      .update({ is_active: isActive, updated_at: new Date().toISOString() })
      .in('id', ids)

    if (error) {
      console.error('Vehicle type bulk status change failed:', error)
      throw new AdminActionError('Could not change the status of these vehicle types. Please try again.')
    }

    revalidatePath('/admin/vehicle-types')
    // The home fleet section caches vehicle types; a stale entry would point at a deleted image.
    updateTag(HOME_CATALOG_TAG)
    return { count: ids.length }
  })
}

// Get all active vehicle types for form selects
export async function getActiveVehicleTypes() {
  await requireAdmin()
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('vehicle_types')
    .select('id, name, passenger_capacity, luggage_capacity')
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true })

  if (error) {
    throw new Error(error.message)
  }

  return data || []
}
