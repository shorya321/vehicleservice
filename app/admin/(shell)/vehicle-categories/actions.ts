"use server"

import { createClient } from "@/lib/supabase/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { revalidatePath, updateTag } from "next/cache"
import { uploadCategoryImage } from "./actions/upload"
import { deleteAdminImageByUrl } from "@/lib/storage/admin-image"
import { HOME_CATALOG_TAG } from "@/lib/home/catalog"
import {
  CATEGORY_CHECK_FAILED,
  CATEGORY_IN_USE_FALLBACK,
  categoriesInUseMessage,
  countVehiclesByCategory,
  parseCategoryIds,
} from "./category-delete-guard"
import { dbRefusalMessage, type KnownRefusals } from "@/lib/admin/actions/db-refusal"

/** The slug is built from the name when left blank, so a clash can come from either. */
const CATEGORY_SAVE_REFUSALS: KnownRefusals = {
  unique: {
    vehicle_categories_new_slug_key: 'A category with this slug already exists. Use a different name or slug.',
  },
}

export interface CategoryFilters {
  search?: string
  page?: number
  limit?: number
  sortBy?: 'name' | 'sort_order' | 'created_at'
  sortOrder?: 'asc' | 'desc'
}

export interface CategoryFormData {
  name: string
  slug?: string
  description?: string
  sort_order?: number
  imageBase64?: string | null
  existingImage?: string | null
}

export async function getCategories(filters: CategoryFilters = {}) {
  const supabase = await createClient()
  
  const page = filters.page || 1
  const limit = filters.limit || 10
  const from = (page - 1) * limit
  const to = from + limit - 1
  const sortBy = filters.sortBy || 'sort_order'
  const sortOrder = filters.sortOrder || 'asc'

  let query = supabase
    .from('vehicle_categories')
    .select('*', { count: 'exact' })
    .order(sortBy, { ascending: sortOrder === 'asc' })
    .range(from, to)

  // Search filter
  if (filters.search) {
    query = query.or(`name.ilike.%${filters.search}%,description.ilike.%${filters.search}%`)
  }

  const { data: categories, error, count } = await query

  if (error) {
    console.error('Error fetching vehicle categories:', error)
    return { categories: [], total: 0, page, totalPages: 0 }
  }

  const total = count || 0
  const totalPages = Math.ceil(total / limit)

  return {
    categories: categories || [],
    total,
    page,
    totalPages,
  }
}

export async function getCategory(id: string) {
  const supabase = await createClient()
  
  const { data, error } = await supabase
    .from('vehicle_categories')
    .select('*')
    .eq('id', id)
    .single()

  if (error) {
    console.error('Error fetching category:', error)
    return { error: error.message }
  }

  return { data }
}

export async function createCategory(formData: CategoryFormData) {
  const supabase = await createClient()

  // Check if user is admin
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { error: 'Unauthorized' }
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (profile?.role !== 'admin') {
    return { error: 'Only admins can create vehicle categories' }
  }

  // Generate slug from name if not provided
  const slug = formData.slug || formData.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  
  // Handle image upload if provided
  let imageUrl = null
  if (formData.imageBase64) {
    const uploadResult = await uploadCategoryImage(slug, formData.imageBase64)
    if (uploadResult.error) {
      return { error: uploadResult.error }
    }
    imageUrl = uploadResult.imageUrl ?? null
  }
  
  // Create category
  const categoryData = {
    name: formData.name,
    slug: slug,
    description: formData.description || null,
    sort_order: formData.sort_order || 999,
    image_url: imageUrl,
  }

  const { data, error } = await supabase
    .from('vehicle_categories')
    .insert([categoryData])
    .select()
    .single()

  if (error) {
    // Nothing points at the photo just uploaded, so drop it rather than leave it behind.
    if (imageUrl) await deleteAdminImageByUrl(imageUrl, 'vehicles')
    return {
      error: dbRefusalMessage('createCategory', error, 'Could not create the category. Please try again.', CATEGORY_SAVE_REFUSALS),
    }
  }

  revalidatePath('/admin/vehicle-categories')
  return { data }
}

export async function updateCategory(id: string, formData: CategoryFormData) {
  const supabase = await createClient()

  // Check if user is admin
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { error: 'Unauthorized' }
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (profile?.role !== 'admin') {
    return { error: 'Only admins can update vehicle categories' }
  }

  // Generate slug from name if not provided
  const slug = formData.slug || formData.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

  // Read the current image before overwriting it, so the old storage object can
  // be cleaned up once the update commits. The form only sends back
  // `existingImage` when the image is unchanged, so it can't be relied on here.
  const { data: existing } = await supabase
    .from('vehicle_categories')
    .select('image_url')
    .eq('id', id)
    .single()

  // Handle image upload if provided
  let imageUrl = formData.existingImage || null
  if (formData.imageBase64) {
    const uploadResult = await uploadCategoryImage(slug, formData.imageBase64)
    if (uploadResult.error) {
      return { error: uploadResult.error }
    }
    imageUrl = uploadResult.imageUrl ?? null
  }
  
  const { data, error } = await supabase
    .from('vehicle_categories')
    .update({
      name: formData.name,
      slug: slug,
      description: formData.description || null,
      sort_order: formData.sort_order || 999,
      image_url: imageUrl,
    })
    .eq('id', id)
    .select()
    .single()

  if (error) {
    // Only a photo uploaded by this save; a kept photo is still the row's.
    if (formData.imageBase64 && imageUrl) await deleteAdminImageByUrl(imageUrl, 'vehicles')
    return {
      error: dbRefusalMessage('updateCategory', error, 'Could not update the category. Please try again.', CATEGORY_SAVE_REFUSALS),
    }
  }

  // Only after the row commits, and only if nothing else still points at it.
  // Legacy uploads used a fixed per-slug path, so an old URL could in principle
  // be shared by a duplicated record.
  if (existing?.image_url && existing.image_url !== imageUrl) {
    const { count } = await supabase
      .from('vehicle_categories')
      .select('id', { count: 'exact', head: true })
      .eq('image_url', existing.image_url)

    if (count === 0) {
      await deleteAdminImageByUrl(existing.image_url, 'vehicles')
    }
  }

  revalidatePath('/admin/vehicle-categories')
  revalidatePath(`/admin/vehicle-categories/${id}/edit`)
  return { data }
}

export async function deleteCategory(id: string) {
  const supabase = await createClient()

  // Check if user is admin
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { error: 'Unauthorized' }
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (profile?.role !== 'admin') {
    return { error: 'Only admins can delete vehicle categories' }
  }

  // Vehicles block the delete. Vehicle types do not: the database keeps them
  // and moves them to "No category" (vehicle_types.category_id ON DELETE SET
  // NULL). A check that cannot run blocks it too: never delete blind.
  const { count, error: checkError } = await supabase
    .from('vehicles')
    .select('*', { count: 'exact', head: true })
    .eq('category_id', id)

  if (checkError) {
    console.error('Error checking category before delete:', checkError)
    return { error: CATEGORY_CHECK_FAILED }
  }

  if (count && count > 0) {
    return { error: `Cannot delete category. ${count} vehicles are using this category.` }
  }

  const imageUrls = await categoryImageUrls(supabase.from('vehicle_categories').select('image_url').eq('id', id))

  const { error } = await supabase
    .from('vehicle_categories')
    .delete()
    .eq('id', id)

  if (error) {
    return {
      error: dbRefusalMessage('deleteCategory', error, 'Could not delete the category. Please try again.', {
        foreignKey: CATEGORY_IN_USE_FALLBACK,
      }),
    }
  }

  await removeUnusedCategoryImages(imageUrls)

  revalidatePath('/admin/vehicle-categories')
  // The home fleet section is cached and grouped by category.
  updateTag(HOME_CATALOG_TAG)
  return { success: true }
}

export async function bulkDeleteCategories(ids: string[]) {
  const supabase = await createClient()

  // Check if user is admin
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { error: 'Unauthorized' }
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (profile?.role !== 'admin') {
    return { error: 'Only admins can delete vehicle categories' }
  }

  const parsed = parseCategoryIds(ids)
  if ('error' in parsed) return { error: parsed.error }

  // All or nothing: any selected category that vehicles use blocks the whole
  // delete, named in the message. Vehicle types do not block: the database
  // keeps them under "No category".
  const { data: vehiclesUsingCategories, error: checkError } = await supabase
    .from('vehicles')
    .select('category_id')
    .in('category_id', parsed.ids)

  if (checkError) {
    console.error('Error checking categories before bulk delete:', checkError)
    return { error: CATEGORY_CHECK_FAILED }
  }

  const vehicleCounts = countVehiclesByCategory(vehiclesUsingCategories ?? [])
  if (vehicleCounts.size > 0) {
    const { data: rows } = await supabase
      .from('vehicle_categories')
      .select('id, name')
      .in('id', [...vehicleCounts.keys()])
    const names = new Map((rows ?? []).map((row) => [row.id, row.name]))
    const blocked = parsed.ids
      .filter((id) => vehicleCounts.has(id))
      .map((id) => ({ name: names.get(id) ?? 'Unnamed category', vehicles: vehicleCounts.get(id) ?? 0 }))
    return { error: categoriesInUseMessage(blocked) }
  }

  const imageUrls = await categoryImageUrls(
    supabase.from('vehicle_categories').select('image_url').in('id', parsed.ids)
  )

  const { error } = await supabase
    .from('vehicle_categories')
    .delete()
    .in('id', parsed.ids)

  if (error) {
    return {
      error: dbRefusalMessage('bulkDeleteCategories', error, 'Could not delete these categories. Please try again.', {
        foreignKey: CATEGORY_IN_USE_FALLBACK,
      }),
    }
  }

  await removeUnusedCategoryImages(imageUrls)

  revalidatePath('/admin/vehicle-categories')
  // The home fleet section is cached and grouped by category.
  updateTag(HOME_CATALOG_TAG)
  return { success: true }
}

/** The image links of the categories about to be deleted. A failed read only skips the cleanup. */
async function categoryImageUrls(
  query: PromiseLike<{ data: Array<{ image_url: string | null }> | null; error: unknown }>
): Promise<string[]> {
  const { data, error } = await query
  if (error) {
    console.error('Category image lookup failed, images kept:', error)
    return []
  }
  return [...new Set((data ?? []).map((row) => row.image_url).filter((url): url is string => Boolean(url)))]
}

/**
 * Best effort, after the delete committed: an image no remaining category
 * points at is removed from storage. Checked with the admin client so RLS can
 * never make an image in use look unused; a category the delete did not remove
 * still points at its image, so its file is kept. Never throws.
 */
async function removeUnusedCategoryImages(urls: string[]): Promise<void> {
  if (urls.length === 0) return
  const admin = createAdminClient()
  for (const url of urls) {
    const { count, error } = await admin
      .from('vehicle_categories')
      .select('id', { count: 'exact', head: true })
      .eq('image_url', url)
    if (error) {
      console.error('Category image check failed, image kept:', error)
      continue
    }
    if (count === 0) await deleteAdminImageByUrl(url, 'vehicles')
  }
}

export async function getCategoryUsageCount(id: string) {
  const supabase = await createClient()
  
  const { count, error } = await supabase
    .from('vehicles')
    .select('*', { count: 'exact', head: true })
    .eq('category_id', id)

  if (error) {
    console.error('Error getting category usage count:', error)
    return 0
  }

  return count || 0
}

/** How many vehicle types sit in the category. They survive a delete as "No category". */
export async function getCategoryVehicleTypeCount(id: string): Promise<number> {
  const supabase = await createClient()

  const { count, error } = await supabase
    .from('vehicle_types')
    .select('id', { count: 'exact', head: true })
    .eq('category_id', id)

  if (error) {
    console.error('Error getting category vehicle type count:', error)
    return 0
  }

  return count || 0
}
