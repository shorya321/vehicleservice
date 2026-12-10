'use server'

import { AdminActionError, runAdminAction, type AdminActionResult } from '@/lib/admin/actions/action-result'
import { createClient } from '@/lib/supabase/server'
import { requireAdmin } from '@/lib/auth/actions'
import { revalidatePath, updateTag } from 'next/cache'
import { uploadBlogImage } from './actions/upload'
import { deleteAdminImageByUrl } from '@/lib/storage/admin-image'
import { removeUnusedBlogImages } from '@/lib/blog/image-cleanup'
import { blogFaqsSchema, blogSectionsSchema, cleanFaqs, sectionsToHtml, type BlogSection } from '@/lib/blog/sections'
import { normaliseImageAlt } from '@/lib/blog/image-alt'

export interface BlogPostFilters {
  search?: string
  categoryId?: string | 'all'
  status?: string | 'all'
  isFeatured?: boolean | 'all'
  page?: number
  limit?: number
}

export interface BlogPostWithRelations {
  id: string
  title: string
  slug: string
  excerpt: string | null
  content: string | null
  /** jsonb `[{title, body}]`; read through `getPostSections`. */
  sections: unknown
  /** jsonb `[{question, answer}]`; read through `getPostFaqs`. */
  faqs: unknown
  featured_image_url: string | null
  featured_image_alt: string | null
  category_id: string | null
  author_id: string | null
  status: 'draft' | 'published' | 'archived' | null
  is_featured: boolean | null
  meta_title: string | null
  meta_description: string | null
  meta_keywords: string | null
  published_at: string | null
  reading_time_minutes: number | null
  view_count: number | null
  created_at: string | null
  updated_at: string | null
  category: { id: string; name: string; slug: string } | null
  author: { id: string; full_name: string | null; email: string; avatar_url: string | null } | null
  tags: { id: string; name: string; slug: string }[]
}

export interface PaginatedBlogPosts {
  posts: BlogPostWithRelations[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export async function getBlogPosts(
  filters: BlogPostFilters = {}
): Promise<PaginatedBlogPosts> {
  await requireAdmin()
  const supabase = await createClient()

  const page = filters.page || 1
  const limit = filters.limit || 10
  const from = (page - 1) * limit
  const to = from + limit - 1

  let query = supabase
    .from('blog_posts')
    .select(`
      *,
      category:category_id(id, name, slug),
      author:author_id(id, full_name, email, avatar_url)
    `, { count: 'exact' })

  if (filters.search) {
    query = query.or(`title.ilike.%${filters.search}%,slug.ilike.%${filters.search}%`)
  }

  if (filters.categoryId && filters.categoryId !== 'all') {
    query = query.eq('category_id', filters.categoryId)
  }

  if (filters.status && filters.status !== 'all') {
    query = query.eq('status', filters.status as 'draft' | 'published' | 'archived')
  }

  if (filters.isFeatured !== undefined && filters.isFeatured !== 'all') {
    query = query.eq('is_featured', filters.isFeatured)
  }

  query = query
    .order('created_at', { ascending: false })
    .range(from, to)

  const { data, error, count } = await query

  if (error) {
    console.error('[Blog] Error fetching posts:', error)
    throw new Error(error.message)
  }

  // Fetch tags for each post
  const posts = data || []
  const postIds = posts.map(p => p.id)

  let tagsMap: Record<string, { id: string; name: string; slug: string }[]> = {}
  if (postIds.length > 0) {
    const { data: postTags } = await supabase
      .from('blog_post_tags')
      .select('post_id, tag:tag_id(id, name, slug)')
      .in('post_id', postIds)

    if (postTags) {
      for (const pt of postTags) {
        if (!tagsMap[pt.post_id]) tagsMap[pt.post_id] = []
        if (pt.tag) tagsMap[pt.post_id].push(pt.tag as any)
      }
    }
  }

  const postsWithTags = posts.map(post => ({
    ...post,
    category: post.category as any,
    author: post.author as any,
    tags: tagsMap[post.id] || [],
  }))

  return {
    posts: postsWithTags,
    total: count || 0,
    page,
    limit,
    totalPages: Math.ceil((count || 0) / limit),
  }
}

export async function getBlogPost(id: string): Promise<BlogPostWithRelations | null> {
  await requireAdmin()
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('blog_posts')
    .select(`
      *,
      category:category_id(id, name, slug),
      author:author_id(id, full_name, email, avatar_url)
    `)
    .eq('id', id)
    .single()

  if (error) {
    console.error('[Blog] Error fetching post:', error)
    return null
  }

  // Fetch tags
  const { data: postTags } = await supabase
    .from('blog_post_tags')
    .select('tag:tag_id(id, name, slug)')
    .eq('post_id', id)

  const tags = postTags?.map(pt => pt.tag as any).filter(Boolean) || []

  return {
    ...data,
    category: data.category as any,
    author: data.author as any,
    tags,
  }
}

export interface BlogPostFormData {
  title: string
  slug: string
  excerpt?: string
  sections: BlogSection[]
  category_id?: string
  status: 'draft' | 'published' | 'archived'
  is_featured: boolean
  reading_time_minutes?: number
  tag_ids?: string[]
  imageBase64?: string | null
  existingImage?: string | null
  featured_image_alt?: string
}

function calculateReadingTime(content: string): number {
  const text = content.replace(/<[^>]*>/g, '').trim()
  const wordCount = text.split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.ceil(wordCount / 200))
}

/**
 * Validates the sections and builds the columns they feed: the sections
 * themselves, the HTML mirror in `content` (excerpts read it) and reading time.
 */
function buildBody(sections: unknown) {
  const parsed = blogSectionsSchema.safeParse(sections)
  if (!parsed.success) {
    throw new AdminActionError(parsed.error.issues[0]?.message ?? 'Check the content sections')
  }
  const content = sectionsToHtml(parsed.data)
  return {
    sections: parsed.data,
    content,
    reading_time_minutes: calculateReadingTime(content),
  }
}

/** A refused blog write, in words the admin can act on (admin audit #4). */
function blogSlugMessage(error: { code?: string; message: string }, noun: string, fallback: string): string {
  if (error.code === '23505' && error.message.includes('_slug_key')) {
    return `${noun} with this slug already exists. Use a different slug.`
  }
  return fallback
}

export async function createBlogPost(data: BlogPostFormData): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('createBlogPost', 'Could not create the post. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    // Get current admin user
    const { data: { user } } = await supabase.auth.getUser()

    // Checked before the upload, so a refused post never leaves a photo behind.
    const body = buildBody(data.sections)
    const imageAlt = normaliseImageAlt(data.featured_image_alt, data.imageBase64 || null)

    // Handle image upload
    let imageUrl: string | null = null
    if (data.imageBase64) {
      const uploadResult = await uploadBlogImage(data.slug, data.imageBase64)
      if (uploadResult.error) {
        throw new AdminActionError(uploadResult.error)
      }
      imageUrl = uploadResult.imageUrl
    }

    const { data: post, error } = await supabase
      .from('blog_posts')
      .insert({
        title: data.title,
        slug: data.slug.toLowerCase(),
        excerpt: data.excerpt || null,
        ...body,
        featured_image_url: imageUrl,
        featured_image_alt: imageUrl ? imageAlt : null,
        category_id: data.category_id || null,
        author_id: user?.id || null,
        status: data.status,
        is_featured: data.is_featured,
        published_at: data.status === 'published' ? new Date().toISOString() : null,
      })
      .select('id')
      .single()

    if (error) {
      console.error('[Blog] Error creating post:', error)
      // Nothing points at the photo just uploaded.
      if (imageUrl) await deleteAdminImageByUrl(imageUrl, 'vehicles')
      throw new AdminActionError(blogSlugMessage(error, 'A post', 'Could not create the post. Please try again.'))
    }

    // Insert tags
    if (data.tag_ids && data.tag_ids.length > 0 && post) {
      const tagInserts = data.tag_ids.map(tag_id => ({
        post_id: post.id,
        tag_id,
      }))
      await supabase.from('blog_post_tags').insert(tagInserts)
    }

    revalidatePath('/admin/blog/posts')
    updateTag('blog-posts')
    return { success: true as const }
  })
}

export async function updateBlogPost(id: string, data: BlogPostFormData): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('updateBlogPost', 'Could not update the post. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    // Checked before the upload, so a refused save never leaves a photo behind.
    const body = buildBody(data.sections)
    const imageAlt = normaliseImageAlt(data.featured_image_alt, data.imageBase64 || data.existingImage || null)

    // Handle image
    let imageUrl = data.existingImage || null
    if (data.imageBase64) {
      const uploadResult = await uploadBlogImage(data.slug, data.imageBase64)
      if (uploadResult.error) {
        throw new AdminActionError(uploadResult.error)
      }
      imageUrl = uploadResult.imageUrl
    }

    // Get existing post to check if publishing for the first time, and to pick up
    // the previous image so its storage object can be cleaned up after the update.
    // The form only sends back `existingImage` when the image is unchanged, so it
    // can't be relied on here.
    const { data: existing } = await supabase
      .from('blog_posts')
      .select('status, published_at, featured_image_url')
      .eq('id', id)
      .single()

    const publishedAt = data.status === 'published' && existing?.status !== 'published'
      ? new Date().toISOString()
      : existing?.published_at || null

    const { error } = await supabase
      .from('blog_posts')
      .update({
        title: data.title,
        slug: data.slug.toLowerCase(),
        excerpt: data.excerpt || null,
        ...body,
        featured_image_url: imageUrl,
        featured_image_alt: imageUrl ? imageAlt : null,
        category_id: data.category_id || null,
        status: data.status,
        is_featured: data.is_featured,
        published_at: publishedAt,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)

    if (error) {
      console.error('[Blog] Error updating post:', error)
      // Only a photo uploaded by this save; a kept photo is still the post's.
      if (data.imageBase64 && imageUrl) await deleteAdminImageByUrl(imageUrl, 'vehicles')
      throw new AdminActionError(blogSlugMessage(error, 'A post', 'Could not update the post. Please try again.'))
    }

    // Only after the row commits, and only if nothing else still points at it.
    // Legacy uploads used a fixed per-slug path, so an old URL could in principle
    // be shared by a duplicated record.
    if (existing?.featured_image_url && existing.featured_image_url !== imageUrl) {
      const { count } = await supabase
        .from('blog_posts')
        .select('id', { count: 'exact', head: true })
        .eq('featured_image_url', existing.featured_image_url)

      if (count === 0) {
        await deleteAdminImageByUrl(existing.featured_image_url, 'vehicles')
      }
    }

    // Replace tags
    await supabase.from('blog_post_tags').delete().eq('post_id', id)
    if (data.tag_ids && data.tag_ids.length > 0) {
      const tagInserts = data.tag_ids.map(tag_id => ({
        post_id: id,
        tag_id,
      }))
      await supabase.from('blog_post_tags').insert(tagInserts)
    }

    revalidatePath('/admin/blog/posts')
    revalidatePath(`/admin/blog/posts/${id}/edit`)
    updateTag('blog-posts')
    return { success: true as const }
  })
}

/** Saved from the FAQ tab, separately from the post form. Fully blank rows are dropped. */
export async function updateBlogPostFaqs(
  id: string,
  faqs: { question: string; answer: string }[]
): Promise<{ error?: string }> {
  await requireAdmin()

  const parsed = blogFaqsSchema.safeParse(cleanFaqs(Array.isArray(faqs) ? faqs : []))
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Check the questions' }
  }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('blog_posts')
    .update({ faqs: parsed.data, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('slug')
    .single()

  if (error) {
    console.error('[Blog] Error saving FAQs:', error)
    return { error: 'Could not save the FAQs. Please try again.' }
  }

  revalidatePath(`/admin/blog/posts/${id}/edit`)
  revalidatePath(`/blog/${data.slug}`)
  updateTag('blog-posts')
  return {}
}

export async function deleteBlogPost(id: string): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('deleteBlogPost', 'Could not delete the post. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    const { data: deleted, error } = await supabase
      .from('blog_posts')
      .delete()
      .eq('id', id)
      .select('featured_image_url')

    if (error) {
      console.error('[Blog] Error deleting post:', error)
      throw new AdminActionError('Could not delete the post. Please try again.')
    }

    await removeUnusedBlogImages((deleted ?? []).map((row) => row.featured_image_url))

    revalidatePath('/admin/blog/posts')
    updateTag('blog-posts')
    return { success: true as const }
  })
}

export async function toggleBlogPostStatus(id: string, status: 'draft' | 'published' | 'archived'): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('toggleBlogPostStatus', 'Could not change the post status. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    const updateData: Record<string, unknown> = {
      status,
      updated_at: new Date().toISOString(),
    }

    if (status === 'published') {
      updateData.published_at = new Date().toISOString()
    }

    const { error } = await supabase
      .from('blog_posts')
      .update(updateData)
      .eq('id', id)

    if (error) {
      console.error('[Blog] Error toggling post status:', error)
      throw new AdminActionError('Could not change the post status. Please try again.')
    }

    revalidatePath('/admin/blog/posts')
    updateTag('blog-posts')
    return { success: true as const }
  })
}

export async function toggleBlogPostFeatured(id: string, isFeatured: boolean): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('toggleBlogPostFeatured', 'Could not change the featured setting. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    const { error } = await supabase
      .from('blog_posts')
      .update({
        is_featured: isFeatured,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)

    if (error) {
      console.error('[Blog] Error toggling featured:', error)
      throw new AdminActionError('Could not change the featured setting. Please try again.')
    }

    revalidatePath('/admin/blog/posts')
    updateTag('blog-posts')
    return { success: true as const }
  })
}

export async function bulkDeleteBlogPosts(ids: string[]): Promise<AdminActionResult<{ count: number }>> {
  return runAdminAction('bulkDeleteBlogPosts', 'Could not delete these posts. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    // Delete tag associations first
    await supabase.from('blog_post_tags').delete().in('post_id', ids)

    const { data: deleted, error } = await supabase
      .from('blog_posts')
      .delete()
      .in('id', ids)
      .select('featured_image_url')

    if (error) {
      console.error('[Blog] Error bulk deleting posts:', error)
      throw new AdminActionError('Could not delete these posts. Please try again.')
    }

    await removeUnusedBlogImages((deleted ?? []).map((row) => row.featured_image_url))

    revalidatePath('/admin/blog/posts')
    updateTag('blog-posts')
    return { count: ids.length }
  })
}

export async function bulkToggleBlogPostStatus(ids: string[], status: 'draft' | 'published' | 'archived'): Promise<AdminActionResult<{ count: number }>> {
  return runAdminAction('bulkToggleBlogPostStatus', 'Could not change the status of these posts. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    const updateData: Record<string, unknown> = {
      status,
      updated_at: new Date().toISOString(),
    }

    if (status === 'published') {
      updateData.published_at = new Date().toISOString()
    }

    const { error } = await supabase
      .from('blog_posts')
      .update(updateData)
      .in('id', ids)

    if (error) {
      console.error('[Blog] Error bulk changing post status:', error)
      throw new AdminActionError('Could not change the status of these posts. Please try again.')
    }

    revalidatePath('/admin/blog/posts')
    updateTag('blog-posts')
    return { count: ids.length }
  })
}

export async function bulkToggleBlogPostFeatured(ids: string[], isFeatured: boolean): Promise<AdminActionResult<{ count: number }>> {
  return runAdminAction('bulkToggleBlogPostFeatured', 'Could not change the featured setting of these posts. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    const { error } = await supabase
      .from('blog_posts')
      .update({ is_featured: isFeatured, updated_at: new Date().toISOString() })
      .in('id', ids)

    if (error) {
      console.error('[Blog] Error bulk changing featured:', error)
      throw new AdminActionError('Could not change the featured setting of these posts. Please try again.')
    }

    revalidatePath('/admin/blog/posts')
    updateTag('blog-posts')
    return { count: ids.length }
  })
}
