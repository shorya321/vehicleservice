'use server'

import { AdminActionError, runAdminAction, type AdminActionResult } from '@/lib/admin/actions/action-result'
import { createClient } from '@/lib/supabase/server'
import { requireAdmin } from '@/lib/auth/actions'
import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { isForeignKeyViolation, isUuid, parseIdList } from '@/lib/admin/delete-guard'
import {
  ADDON_CHECK_FAILED,
  ADDON_IN_USE_FALLBACK,
  ADDON_NOUN,
  addonUses,
  bulkAddonBlockMessage,
  singleAddonBlockMessage,
} from './addon-delete-guard'

export interface Addon {
  id: string
  name: string
  description: string | null
  icon: string
  price: number
  pricing_type: 'fixed' | 'per_unit'
  max_quantity: number
  is_active: boolean
  category: string
  display_order: number
  /**
   * When true, every booking flow asks for one child age per selected unit and caps the total at
   * the booking's children + infants. Drives child seats without hardcoding the category string.
   */
  requires_child_age: boolean
  /**
   * Typical age range this addon suits. Both null = no fit check. Drives a NON-BLOCKING warning
   * when the customer enters an age outside it, never a hard validation.
   */
  child_age_min: number | null
  child_age_max: number | null
  created_at: string
  updated_at: string
}

export interface AddonFilters {
  search?: string
  category?: string | 'all'
  isActive?: boolean | 'all'
  page?: number
  limit?: number
}

export interface PaginatedAddons {
  addons: Addon[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export async function getAddons(filters: AddonFilters = {}): Promise<PaginatedAddons> {
  await requireAdmin()
  const supabase = await createClient()

  const page = filters.page || 1
  const limit = filters.limit || 10
  const from = (page - 1) * limit
  const to = from + limit - 1

  let query = supabase
    .from('addons')
    .select('*', { count: 'exact' })

  // Apply filters
  if (filters.search) {
    query = query.or(`name.ilike.%${filters.search}%,description.ilike.%${filters.search}%`)
  }

  if (filters.category && filters.category !== 'all') {
    query = query.eq('category', filters.category)
  }

  if (filters.isActive !== undefined && filters.isActive !== 'all') {
    query = query.eq('is_active', filters.isActive)
  }

  // Add sorting and pagination
  query = query
    .order('display_order', { ascending: true })
    .order('name', { ascending: true })
    .range(from, to)

  const { data, error, count } = await query

  if (error) {
    throw new Error(error.message)
  }

  return {
    addons: (data || []) as Addon[],
    total: count || 0,
    page,
    limit,
    totalPages: Math.ceil((count || 0) / limit)
  }
}

export async function getAddon(id: string): Promise<Addon | null> {
  await requireAdmin()
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('addons')
    .select('*')
    .eq('id', id)
    .single()

  if (error) {
    console.error('Error fetching addon:', error)
    return null
  }

  return data as Addon
}

export interface AddonFormData {
  name: string
  description?: string
  icon: string
  price: number
  pricing_type: 'fixed' | 'per_unit'
  max_quantity: number
  category: string
  display_order?: number
  is_active: boolean
  requires_child_age: boolean
  child_age_min: number | null
  child_age_max: number | null
}

/** A refused add-on write, in words the admin can act on (admin audit #4). */
function addonSaveMessage(error: { code?: string; message: string }, fallback: string): string {
  if (error.code === '23514' && error.message.includes('addons_child_age_band_valid')) {
    return 'Set both child ages between 0 and 12, with the minimum not above the maximum.'
  }
  return fallback
}

export async function createAddon(data: AddonFormData): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('createAddon', 'Could not create the add-on. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    const { error } = await supabase
      .from('addons')
      .insert({
        name: data.name,
        description: data.description || null,
        icon: data.icon,
        price: data.price,
        pricing_type: data.pricing_type,
        max_quantity: data.max_quantity,
        category: data.category,
        display_order: data.display_order || 0,
        is_active: data.is_active,
        requires_child_age: data.requires_child_age ?? false,
        child_age_min: data.child_age_min ?? null,
        child_age_max: data.child_age_max ?? null
      })

    if (error) {
      console.error('Add-on create failed:', error)
      throw new AdminActionError(addonSaveMessage(error, 'Could not create the add-on. Please try again.'))
    }

    revalidatePath('/admin/addons')
    return { success: true as const }
  })
}

export async function updateAddon(id: string, data: AddonFormData): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('updateAddon', 'Could not update the add-on. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    const { error } = await supabase
      .from('addons')
      .update({
        name: data.name,
        description: data.description || null,
        icon: data.icon,
        price: data.price,
        pricing_type: data.pricing_type,
        max_quantity: data.max_quantity,
        category: data.category,
        display_order: data.display_order || 0,
        is_active: data.is_active,
        requires_child_age: data.requires_child_age ?? false,
        child_age_min: data.child_age_min ?? null,
        child_age_max: data.child_age_max ?? null,
        updated_at: new Date().toISOString()
      })
      .eq('id', id)

    if (error) {
      console.error('Add-on update failed:', error)
      throw new AdminActionError(addonSaveMessage(error, 'Could not update the add-on. Please try again.'))
    }

    revalidatePath('/admin/addons')
    revalidatePath(`/admin/addons/${id}/edit`)
    return { success: true as const }
  })
}

export async function deleteAddon(id: string): Promise<{ success: true } | { error: string }> {
  await requireAdmin()
  if (!isUuid(id)) return { error: 'Invalid addon' }

  try {
    const message = singleAddonBlockMessage(await addonUses(createAdminClient(), id))
    if (message) return { error: message }
  } catch (err) {
    console.error('Addon delete check failed:', err)
    return { error: ADDON_CHECK_FAILED }
  }

  const supabase = await createClient()
  const { error } = await supabase
    .from('addons')
    .delete()
    .eq('id', id)

  if (error) {
    console.error('Addon delete failed:', error)
    return { error: isForeignKeyViolation(error) ? ADDON_IN_USE_FALLBACK : 'Failed to delete addon' }
  }

  revalidatePath('/admin/addons')
  return { success: true }
}

export async function toggleAddonStatus(id: string, isActive: boolean): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('toggleAddonStatus', 'Could not change the add-on status. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    const { error } = await supabase
      .from('addons')
      .update({
        is_active: isActive,
        updated_at: new Date().toISOString()
      })
      .eq('id', id)

    if (error) {
      console.error('Add-on status change failed:', error)
      throw new AdminActionError('Could not change the add-on status. Please try again.')
    }

    revalidatePath('/admin/addons')
    return { success: true as const }
  })
}

// Get all active addons for booking forms
export async function getActiveAddons() {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('addons')
    .select('id, name, description, icon, price, pricing_type, max_quantity, category')
    .eq('is_active', true)
    .order('display_order', { ascending: true })
    .order('name', { ascending: true })

  if (error) {
    throw new Error(error.message)
  }

  return data || []
}

// Get unique categories for filters
export async function getAddonCategories() {
  await requireAdmin()
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('addons')
    .select('category')
    .order('category')

  if (error) {
    throw new Error(error.message)
  }

  // Get unique categories
  const categories = Array.from(new Set(data?.map(d => d.category) || []))
  return categories
}

export async function bulkDeleteAddons(
  ids: string[]
): Promise<{ success: true; count: number } | { error: string }> {
  await requireAdmin()
  const parsed = parseIdList(ids, ADDON_NOUN)
  if ('error' in parsed) return parsed
  const admin = createAdminClient()

  try {
    const { data: addons, error: readError } = await admin
      .from('addons')
      .select('id, name')
      .in('id', parsed.ids)
    if (readError) throw readError
    // All or nothing: one blocked addon refuses the whole selection.
    const message = await bulkAddonBlockMessage(admin, addons ?? [])
    if (message) return { error: message }
  } catch (err) {
    console.error('Addon bulk delete check failed:', err)
    return { error: ADDON_CHECK_FAILED }
  }

  const supabase = await createClient()
  const { data: deleted, error } = await supabase
    .from('addons')
    .delete()
    .in('id', parsed.ids)
    .select('id')

  if (error) {
    console.error('Addon bulk delete failed:', error)
    return { error: isForeignKeyViolation(error) ? ADDON_IN_USE_FALLBACK : 'Failed to delete addons' }
  }

  revalidatePath('/admin/addons')
  return { success: true, count: deleted?.length ?? 0 }
}

export async function bulkToggleAddonStatus(ids: string[], isActive: boolean): Promise<AdminActionResult<{ count: number }>> {
  return runAdminAction('bulkToggleAddonStatus', 'Could not change the status of these add-ons. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    const { error } = await supabase
      .from('addons')
      .update({ is_active: isActive, updated_at: new Date().toISOString() })
      .in('id', ids)

    if (error) {
      console.error('Add-on bulk status change failed:', error)
      throw new AdminActionError('Could not change the status of these add-ons. Please try again.')
    }

    revalidatePath('/admin/addons')
    return { count: ids.length }
  })
}
