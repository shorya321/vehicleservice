/**
 * Admin audit #4: blog refusals must reach the admin in production, where a thrown
 * message is replaced by a generic one. A duplicate slug showed raw database text in dev,
 * and content or alt-text refusals came after the photo upload, leaving it behind.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let writeError: { code?: string; message: string } | null
let upload: { imageUrl: string | null; error: string | null }
const deletedImages: string[] = []
const uploads: string[] = []

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.op === 'select') return { data: { id: 'post-1', status: 'draft', published_at: null, featured_image_url: null, image_url: null }, error: null }
  if (writeError && q.table !== 'blog_post_tags') return { data: null, error: writeError }
  // A delete followed by .select() returns the removed rows as a list, as PostgREST does.
  if (q.op === 'delete') return { data: [], error: null }
  return { data: { id: 'post-1' }, error: null }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => makeFakeClient(respond, calls) }))
jest.mock('@/lib/auth/actions', () => ({ requireAdmin: async () => ({ id: 'admin-1' }) }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), updateTag: jest.fn(), unstable_cache: (fn: unknown) => fn }))
jest.mock('@/lib/storage/admin-image', () => ({
  deleteAdminImageByUrl: async (url: string) => { deletedImages.push(url) },
}))
jest.mock('@/app/admin/(shell)/blog/posts/actions/upload', () => ({
  uploadBlogImage: async (slug: string) => { uploads.push(slug); return upload },
}))

import {
  bulkDeleteBlogPosts,
  bulkToggleBlogPostFeatured,
  bulkToggleBlogPostStatus,
  createBlogPost,
  deleteBlogPost,
  toggleBlogPostFeatured,
  toggleBlogPostStatus,
  updateBlogPost,
  type BlogPostFormData,
} from '@/app/admin/(shell)/blog/posts/actions'
import {
  bulkToggleBlogCategoryStatus,
  createBlogCategory,
  toggleBlogCategoryStatus,
  updateBlogCategory,
  type BlogCategoryFormData,
} from '@/app/admin/(shell)/blog/categories/actions'
import { createBlogTag, updateBlogTag } from '@/app/admin/(shell)/blog/tags/actions'
import { unwrapAdminResult } from '@/lib/admin/actions/unwrap'

const NEW_PHOTO = 'https://x/vehicles/blog/new.webp'
const clash = (table: string) => ({ code: '23505', message: `duplicate key value violates unique constraint "${table}_slug_key"` })

const post = (over: Partial<BlogPostFormData> = {}): BlogPostFormData =>
  ({
    title: 'AUDIT post',
    slug: 'audit-post',
    sections: [{ title: 'Intro', body: '<p>Hello</p>' }],
    status: 'draft',
    is_featured: false,
    tag_ids: [],
    imageBase64: null,
    existingImage: null,
    ...over,
  }) as unknown as BlogPostFormData

const category = (over: Partial<BlogCategoryFormData> = {}): BlogCategoryFormData => ({
  name: 'AUDIT cat',
  slug: 'audit-cat',
  is_active: true,
  imageBase64: null,
  existingImage: null,
  ...over,
})

beforeEach(() => {
  calls = []
  writeError = null
  upload = { imageUrl: NEW_PHOTO, error: null }
  deletedImages.length = 0
  uploads.length = 0
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('blog posts', () => {
  it('create and update return success', async () => {
    await expect(createBlogPost(post())).resolves.toEqual({ success: true })
    await expect(updateBlogPost('post-1', post())).resolves.toEqual({ success: true })
  })

  it('say the slug is taken and remove the new photo', async () => {
    writeError = clash('blog_posts')
    const error = 'A post with this slug already exists. Use a different slug.'
    await expect(createBlogPost(post({ imageBase64: 'data:x' }))).resolves.toEqual({ error })
    await expect(updateBlogPost('post-1', post({ imageBase64: 'data:x' }))).resolves.toEqual({ error })
    expect(deletedImages).toEqual([NEW_PHOTO, NEW_PHOTO])
  })

  it('refuse too-long alt text before uploading anything', async () => {
    const result = await createBlogPost(post({ imageBase64: 'data:x', featured_image_alt: 'a'.repeat(161) }))
    expect(result).toEqual({ error: 'Keep the image description under 160 characters' })
    expect(uploads).toEqual([])
    expect(calls.filter((c) => c.op !== 'select')).toHaveLength(0)
  })

  it('refuse broken content before uploading anything', async () => {
    const result = await createBlogPost(post({ imageBase64: 'data:x', sections: 'nope' as never }))
    expect(result).toHaveProperty('error')
    expect((result as unknown as { error: string }).error).not.toMatch(/Server Components/)
    expect(uploads).toEqual([])
  })

  it('return the upload refusal', async () => {
    upload = { imageUrl: null, error: 'Invalid image format' }
    await expect(updateBlogPost('post-1', post({ imageBase64: 'data:x' }))).resolves.toEqual({ error: 'Invalid image format' })
  })

  it('delete, toggles and bulk actions return results instead of throwing database text', async () => {
    await expect(deleteBlogPost('p')).resolves.toEqual({ success: true })
    await expect(toggleBlogPostStatus('p', 'published')).resolves.toEqual({ success: true })
    await expect(toggleBlogPostFeatured('p', true)).resolves.toEqual({ success: true })
    await expect(bulkDeleteBlogPosts(['a', 'b'])).resolves.toEqual({ count: 2 })
    await expect(bulkToggleBlogPostStatus(['a'], 'draft')).resolves.toEqual({ count: 1 })
    await expect(bulkToggleBlogPostFeatured(['a'], false)).resolves.toEqual({ count: 1 })

    writeError = { message: 'permission denied for table blog_posts' }
    await expect(deleteBlogPost('p')).resolves.toEqual({ error: 'Could not delete the post. Please try again.' })
    await expect(toggleBlogPostStatus('p', 'published')).resolves.toEqual({ error: 'Could not change the post status. Please try again.' })
    await expect(toggleBlogPostFeatured('p', true)).resolves.toEqual({ error: 'Could not change the featured setting. Please try again.' })
    await expect(bulkDeleteBlogPosts(['a'])).resolves.toEqual({ error: 'Could not delete these posts. Please try again.' })
    await expect(bulkToggleBlogPostStatus(['a'], 'draft')).resolves.toEqual({ error: 'Could not change the status of these posts. Please try again.' })
    await expect(bulkToggleBlogPostFeatured(['a'], true)).resolves.toEqual({ error: 'Could not change the featured setting of these posts. Please try again.' })
  })
})

describe('blog categories', () => {
  it('create and update return success', async () => {
    await expect(createBlogCategory(category())).resolves.toEqual({ success: true })
    await expect(updateBlogCategory('c', category())).resolves.toEqual({ success: true })
  })

  it('say the slug is taken and remove the new photo', async () => {
    writeError = clash('blog_categories')
    const error = 'A category with this slug already exists. Use a different slug.'
    await expect(createBlogCategory(category({ imageBase64: 'data:x' }))).resolves.toEqual({ error })
    await expect(updateBlogCategory('c', category({ imageBase64: 'data:x' }))).resolves.toEqual({ error })
    expect(deletedImages).toEqual([NEW_PHOTO, NEW_PHOTO])
  })

  it('refuse too-long alt text before uploading anything', async () => {
    const result = await updateBlogCategory('c', category({ imageBase64: 'data:x', image_alt: 'a'.repeat(161) }))
    expect(result).toEqual({ error: 'Keep the image description under 160 characters' })
    expect(uploads).toEqual([])
  })

  it('status toggles return results', async () => {
    await expect(toggleBlogCategoryStatus('c', true)).resolves.toEqual({ success: true })
    await expect(bulkToggleBlogCategoryStatus(['a', 'b'], true)).resolves.toEqual({ count: 2 })
    writeError = { message: 'boom' }
    await expect(toggleBlogCategoryStatus('c', true)).resolves.toEqual({ error: 'Could not change the category status. Please try again.' })
    await expect(bulkToggleBlogCategoryStatus(['a'], true)).resolves.toEqual({ error: 'Could not change the status of these categories. Please try again.' })
  })
})

describe('blog tags', () => {
  it('create and update return success', async () => {
    await expect(createBlogTag('AUDIT')).resolves.toEqual({ success: true })
    await expect(updateBlogTag('t', 'AUDIT')).resolves.toEqual({ success: true })
  })

  it('say the name is taken', async () => {
    writeError = clash('blog_tags')
    const error = 'A tag with this name already exists.'
    await expect(createBlogTag('AUDIT')).resolves.toEqual({ error })
    await expect(updateBlogTag('t', 'AUDIT')).resolves.toEqual({ error })
  })

  it('never pass other database text through', async () => {
    writeError = { message: 'boom' }
    await expect(createBlogTag('AUDIT')).resolves.toEqual({ error: 'Could not create the tag. Please try again.' })
    await expect(updateBlogTag('t', 'AUDIT')).resolves.toEqual({ error: 'Could not update the tag. Please try again.' })
  })
})

describe('unwrapAdminResult (client side)', () => {
  it('passes a success through and turns { error } into a thrown Error in the browser', () => {
    expect(unwrapAdminResult({ count: 2 })).toEqual({ count: 2 })
    expect(() => unwrapAdminResult({ error: 'A tag with this name already exists.' })).toThrow('A tag with this name already exists.')
  })
})
