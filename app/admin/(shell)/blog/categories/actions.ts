'use server'

import { AdminActionError, runAdminAction, type AdminActionResult } from '@/lib/admin/actions/action-result'
import { createClient } from '@/lib/supabase/server'
import { requireAdmin } from '@/lib/auth/actions'
import { revalidatePath, updateTag } from 'next/cache'
import { uploadBlogImage } from '../posts/actions/upload'
import { deleteAdminImageByUrl } from '@/lib/storage/admin-image'
import { removeUnusedBlogImages } from '@/lib/blog/image-cleanup'
import { normaliseImageAlt } from '@/lib/blog/image-alt'

export interface BlogCategoryFilters {
  search?: string
  isActive?: boolean | 'all'
  page?: number
  limit?: number
}

export interface BlogCategory {
  id: string
  name: string
  slug: string
  description: string | null
  image_url: string | null
  image_alt: string | null
  sort_order: number | null
  is_active: boolean | null
  created_at: string | null
  updated_at: string | null
  post_count?: number
}

export interface PaginatedBlogCategories {
  categories: BlogCategory[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export async function getBlogCategories(
  filters: BlogCategoryFilters = {}
): Promise<PaginatedBlogCategories> {
  await requireAdmin()
  const supabase = await createClient()

  const page = filters.page || 1
  const limit = filters.limit || 10
  const from = (page - 1) * limit
  const to = from + limit - 1

  let query = supabase
    .from('blog_categories')
    .select('*', { count: 'exact' })

  if (filters.search) {
    query = query.or(`name.ilike.%${filters.search}%,slug.ilike.%${filters.search}%`)
  }

  if (filters.isActive !== undefined && filters.isActive !== 'all') {
    query = query.eq('is_active', filters.isActive)
  }

  query = query
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true })
    .range(from, to)

  const { data, error, count } = await query

  if (error) {
    console.error('[Blog] Error fetching categories:', error)
    throw new Error(error.message)
  }

  return {
    categories: (data || []) as BlogCategory[],
    total: count || 0,
    page,
    limit,
    totalPages: Math.ceil((count || 0) / limit),
  }
}

export async function getBlogCategory(id: string): Promise<BlogCategory | null> {
  await requireAdmin()
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('blog_categories')
    .select('*')
    .eq('id', id)
    .single()

  if (error) {
    console.error('[Blog] Error fetching category:', error)
    return null
  }

  return data as BlogCategory
}

export async function getAllBlogCategories() {
  await requireAdmin()
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('blog_categories')
    .select('id, name, slug')
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true })

  if (error) {
    console.error('[Blog] Error fetching all categories:', error)
    return []
  }

  return data || []
}

export interface BlogCategoryFormData {
  name: string
  slug: string
  description?: string
  sort_order?: number
  is_active: boolean
  imageBase64?: string | null
  existingImage?: string | null
  image_alt?: string
}

/** A refused category write, in words the admin can act on (admin audit #4). */
function categorySaveMessage(error: { code?: string; message: string }, fallback: string): string {
  if (error.code === '23505' && error.message.includes('blog_categories_slug_key')) {
    return 'A category with this slug already exists. Use a different slug.'
  }
  return fallback
}

export async function createBlogCategory(data: BlogCategoryFormData): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('createBlogCategory', 'Could not create the category. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    // Checked before the upload, so a refused category never leaves a photo behind.
    const imageAlt = normaliseImageAlt(data.image_alt, data.imageBase64 || null)

    let imageUrl: string | null = null
    if (data.imageBase64) {
      const uploadResult = await uploadBlogImage(`categories/${data.slug}`, data.imageBase64)
      if (uploadResult.error) throw new AdminActionError(uploadResult.error)
      imageUrl = uploadResult.imageUrl
    }

    const { error } = await supabase
      .from('blog_categories')
      .insert({
        name: data.name,
        slug: data.slug.toLowerCase(),
        description: data.description || null,
        image_url: imageUrl,
        image_alt: imageUrl ? imageAlt : null,
        sort_order: data.sort_order || null,
        is_active: data.is_active,
      })

    if (error) {
      console.error('[Blog] Error creating category:', error)
      // Nothing points at the photo just uploaded.
      if (imageUrl) await deleteAdminImageByUrl(imageUrl, 'vehicles')
      throw new AdminActionError(categorySaveMessage(error, 'Could not create the category. Please try again.'))
    }

    revalidatePath('/admin/blog/categories')
    updateTag('blog-categories')
    return { success: true as const }
  })
}

export async function updateBlogCategory(id: string, data: BlogCategoryFormData): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('updateBlogCategory', 'Could not update the category. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    // Read the current image before overwriting it, so the old storage object can
    // be cleaned up once the update commits. The form only sends back
    // `existingImage` when the image is unchanged, so it can't be relied on here.
    const { data: existing } = await supabase
      .from('blog_categories')
      .select('image_url')
      .eq('id', id)
      .single()

    // Checked before the upload, so a refused save never leaves a photo behind.
    const imageAlt = normaliseImageAlt(data.image_alt, data.imageBase64 || data.existingImage || null)

    let imageUrl = data.existingImage || null
    if (data.imageBase64) {
      const uploadResult = await uploadBlogImage(`categories/${data.slug}`, data.imageBase64)
      if (uploadResult.error) throw new AdminActionError(uploadResult.error)
      imageUrl = uploadResult.imageUrl
    }

    const { error } = await supabase
      .from('blog_categories')
      .update({
        name: data.name,
        slug: data.slug.toLowerCase(),
        description: data.description || null,
        image_url: imageUrl,
        image_alt: imageUrl ? imageAlt : null,
        sort_order: data.sort_order || null,
        is_active: data.is_active,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)

    if (error) {
      console.error('[Blog] Error updating category:', error)
      // Only a photo uploaded by this save; a kept photo is still the category's.
      if (data.imageBase64 && imageUrl) await deleteAdminImageByUrl(imageUrl, 'vehicles')
      throw new AdminActionError(categorySaveMessage(error, 'Could not update the category. Please try again.'))
    }

    // Only after the row commits, and only if nothing else still points at it.
    // Legacy uploads used a fixed per-slug path, so an old URL could in principle
    // be shared by a duplicated record.
    if (existing?.image_url && existing.image_url !== imageUrl) {
      const { count } = await supabase
        .from('blog_categories')
        .select('id', { count: 'exact', head: true })
        .eq('image_url', existing.image_url)

      if (count === 0) {
        await deleteAdminImageByUrl(existing.image_url, 'vehicles')
      }
    }

    revalidatePath('/admin/blog/categories')
    revalidatePath(`/admin/blog/categories/${id}/edit`)
    updateTag('blog-categories')
    return { success: true as const }
  })
}

interface DeleteBlogCategoryResult {
  error?: string
  count?: number
}

// Errors are returned, not thrown: production builds replace a thrown Server
// Action message with a generic digest, so the admin would never see why.
export async function deleteBlogCategory(id: string): Promise<DeleteBlogCategoryResult> {
  await requireAdmin()
  const supabase = await createClient()

  // Check if posts use this category
  const { count, error: countError } = await supabase
    .from('blog_posts')
    .select('*', { count: 'exact', head: true })
    .eq('category_id', id)

  if (countError) {
    console.error('[Blog] Error checking category posts:', countError)
    return { error: 'Failed to delete category.' }
  }

  if (count && count > 0) {
    return {
      error: `Cannot delete category. ${count} blog post${count > 1 ? 's use' : ' uses'} this category. Move or delete ${count > 1 ? 'them' : 'it'} first.`,
    }
  }

  const { data: deleted, error } = await supabase
    .from('blog_categories')
    .delete()
    .eq('id', id)
    .select('image_url')

  if (error) {
    console.error('[Blog] Error deleting category:', error)
    return { error: 'Failed to delete category.' }
  }

  await removeUnusedBlogImages((deleted ?? []).map((row) => row.image_url))

  revalidatePath('/admin/blog/categories')
  updateTag('blog-categories')
  return {}
}

export async function toggleBlogCategoryStatus(id: string, isActive: boolean): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('toggleBlogCategoryStatus', 'Could not change the category status. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    const { error } = await supabase
      .from('blog_categories')
      .update({
        is_active: isActive,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)

    if (error) {
      console.error('[Blog] Error toggling category status:', error)
      throw new AdminActionError('Could not change the category status. Please try again.')
    }

    revalidatePath('/admin/blog/categories')
    updateTag('blog-categories')
    return { success: true as const }
  })
}

export async function bulkDeleteBlogCategories(ids: string[]): Promise<DeleteBlogCategoryResult> {
  await requireAdmin()
  const supabase = await createClient()

  // Same rule as single delete. The FK is ON DELETE SET NULL, so skipping this
  // check would silently strip the category from those posts.
  const { data: usedBy, error: usedError } = await supabase
    .from('blog_posts')
    .select('category:category_id(name)')
    .in('category_id', ids)

  if (usedError) {
    console.error('[Blog] Error checking category posts:', usedError)
    return { error: 'Failed to delete categories.' }
  }

  if (usedBy && usedBy.length > 0) {
    const names = Array.from(
      new Set(usedBy.map((row) => row.category?.name).filter((name): name is string => !!name))
    )
    return {
      error: `Cannot delete. Blog posts still use: ${names.join(', ')}. Nothing was deleted.`,
    }
  }

  const { data: deleted, error } = await supabase
    .from('blog_categories')
    .delete()
    .in('id', ids)
    .select('image_url')

  if (error) {
    console.error('[Blog] Error bulk deleting categories:', error)
    return { error: 'Failed to delete categories.' }
  }

  await removeUnusedBlogImages((deleted ?? []).map((row) => row.image_url))

  revalidatePath('/admin/blog/categories')
  updateTag('blog-categories')
  return { count: ids.length }
}

export async function bulkToggleBlogCategoryStatus(ids: string[], isActive: boolean): Promise<AdminActionResult<{ count: number }>> {
  return runAdminAction('bulkToggleBlogCategoryStatus', 'Could not change the status of these categories. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    const { error } = await supabase
      .from('blog_categories')
      .update({ is_active: isActive, updated_at: new Date().toISOString() })
      .in('id', ids)

    if (error) {
      console.error('[Blog] Error bulk changing category status:', error)
      throw new AdminActionError('Could not change the status of these categories. Please try again.')
    }

    revalidatePath('/admin/blog/categories')
    updateTag('blog-categories')
    return { count: ids.length }
  })
}
