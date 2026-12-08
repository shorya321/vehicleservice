'use server'

import { AdminActionError, runAdminAction, type AdminActionResult } from '@/lib/admin/actions/action-result'
import { createClient } from '@/lib/supabase/server'
import { requireAdmin } from '@/lib/auth/actions'
import { revalidatePath, updateTag } from 'next/cache'

export interface BlogTag {
  id: string
  name: string
  slug: string
  created_at: string | null
  post_count?: number
}

export async function getBlogTags(): Promise<BlogTag[]> {
  await requireAdmin()
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('blog_tags')
    .select('*')
    .order('name', { ascending: true })

  if (error) {
    console.error('[Blog] Error fetching tags:', error)
    throw new Error(error.message)
  }

  // Get post counts for each tag
  const tags = data || []
  const tagIds = tags.map(t => t.id)

  if (tagIds.length > 0) {
    const { data: tagCounts } = await supabase
      .from('blog_post_tags')
      .select('tag_id')
      .in('tag_id', tagIds)

    if (tagCounts) {
      const countMap: Record<string, number> = {}
      for (const tc of tagCounts) {
        countMap[tc.tag_id] = (countMap[tc.tag_id] || 0) + 1
      }
      return tags.map(tag => ({ ...tag, post_count: countMap[tag.id] || 0 }))
    }
  }

  return tags.map(tag => ({ ...tag, post_count: 0 }))
}

export async function getAllBlogTags() {
  await requireAdmin()
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('blog_tags')
    .select('id, name, slug')
    .order('name', { ascending: true })

  if (error) {
    console.error('[Blog] Error fetching all tags:', error)
    return []
  }

  return data || []
}

export async function createBlogTag(name: string): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('createBlogTag', 'Could not create the tag. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')

    const { error } = await supabase
      .from('blog_tags')
      .insert({ name, slug })

    if (error) {
      console.error('[Blog] Error creating tag:', error)
      // The slug is built from the name, so a taken slug means a taken name.
      throw new AdminActionError(
        error.code === '23505' ? 'A tag with this name already exists.' : 'Could not create the tag. Please try again.'
      )
    }

    revalidatePath('/admin/blog/tags')
    updateTag('blog-tags')
    return { success: true as const }
  })
}

export async function updateBlogTag(id: string, name: string): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('updateBlogTag', 'Could not update the tag. Please try again.', async () => {
    await requireAdmin()
    const supabase = await createClient()

    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')

    const { error } = await supabase
      .from('blog_tags')
      .update({ name, slug })
      .eq('id', id)

    if (error) {
      console.error('[Blog] Error updating tag:', error)
      // The slug is built from the name, so a taken slug means a taken name.
      throw new AdminActionError(
        error.code === '23505' ? 'A tag with this name already exists.' : 'Could not update the tag. Please try again.'
      )
    }

    revalidatePath('/admin/blog/tags')
    updateTag('blog-tags')
    return { success: true as const }
  })
}

interface DeleteBlogTagResult {
  error?: string
}

// Errors are returned, not thrown: production builds replace a thrown Server
// Action message with a generic digest, so the admin would never see why.
export async function deleteBlogTag(id: string): Promise<DeleteBlogTagResult> {
  await requireAdmin()
  const supabase = await createClient()

  // Check post count. The FK cascades, so deleting an in-use tag would
  // silently untag those posts.
  const { count, error: countError } = await supabase
    .from('blog_post_tags')
    .select('*', { count: 'exact', head: true })
    .eq('tag_id', id)

  if (countError) {
    console.error('[Blog] Error checking tag posts:', countError)
    return { error: 'Failed to delete tag.' }
  }

  if (count && count > 0) {
    return {
      error: `Cannot delete tag. ${count} blog post${count > 1 ? 's use' : ' uses'} this tag. Remove it from ${count > 1 ? 'them' : 'that post'} first.`,
    }
  }

  const { error } = await supabase
    .from('blog_tags')
    .delete()
    .eq('id', id)

  if (error) {
    console.error('[Blog] Error deleting tag:', error)
    return { error: 'Failed to delete tag.' }
  }

  revalidatePath('/admin/blog/tags')
  updateTag('blog-tags')
  return {}
}
