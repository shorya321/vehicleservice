/**
 * Deleting a blog post or blog category in admin removed the row but left its uploaded
 * image in storage for good (proven in the browser 2026-12-10, vendor audit #6). The image
 * is now removed after the row is gone, unless something still uses the same file.
 *
 * Only the post's or category's own upload under `vehicles/blog/` is ever removed. Shared
 * CMS library images (`vehicles/cms/...`) and outside links are never touched.
 */
import { createFakeDb, fakeClient, type FakeDb } from './support/fake-supabase'

const db: FakeDb = createFakeDb()
const removedImages: string[] = []

jest.mock('next/cache', () => ({ revalidatePath: () => {}, updateTag: () => {} }))
jest.mock('@/lib/auth/actions', () => ({ requireAdmin: async () => ({ id: 'admin-1' }) }))
jest.mock('@/app/admin/(shell)/blog/posts/actions/upload', () => ({ uploadBlogImage: async () => ({}) }))
jest.mock('@/lib/storage/admin-image', () => ({
  deleteAdminImageByUrl: async (url: string) => {
    removedImages.push(url)
  },
}))
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => fakeClient(db) }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => fakeClient(db) }))

import { bulkDeleteBlogPosts, deleteBlogPost } from '@/app/admin/(shell)/blog/posts/actions'
import { bulkDeleteBlogCategories, deleteBlogCategory } from '@/app/admin/(shell)/blog/categories/actions'

const STORAGE = 'https://x.supabase.co/storage/v1/object/public/vehicles'
const blogImg = (name: string) => `${STORAGE}/blog/${name}/featured.webp`
const catImg = (name: string) => `${STORAGE}/blog/categories/${name}/featured.webp`
const CMS_IMG = `${STORAGE}/cms/library-photo.jpg`
const OUTSIDE = 'https://images.example.com/photo.jpg'

beforeEach(() => {
  db.failTable = null
  db.deleteError = null
  db.deleted.length = 0
  removedImages.length = 0
  db.tables = {
    blog_posts: [
      { id: 'p-own', slug: 'own', featured_image_url: blogImg('own'), category_id: null },
      { id: 'p-none', slug: 'none', featured_image_url: null, category_id: null },
      { id: 'p-shared-a', slug: 'shared-a', featured_image_url: blogImg('shared'), category_id: null },
      { id: 'p-shared-b', slug: 'shared-b', featured_image_url: blogImg('shared'), category_id: null },
      { id: 'p-cms', slug: 'cms', featured_image_url: CMS_IMG, category_id: null },
      { id: 'p-outside', slug: 'outside', featured_image_url: OUTSIDE, category_id: null },
      { id: 'p-og', slug: 'og', featured_image_url: blogImg('og'), category_id: null },
      { id: 'p-in-cat', slug: 'in-cat', featured_image_url: blogImg('in-cat'), category_id: 'c-used' },
      { id: 'p-cat-img', slug: 'cat-img', featured_image_url: catImg('both'), category_id: null },
    ],
    blog_post_tags: [],
    blog_categories: [
      { id: 'c-own', slug: 'own', image_url: catImg('own') },
      { id: 'c-none', slug: 'none', image_url: null },
      { id: 'c-used', slug: 'used', image_url: catImg('used') },
      { id: 'c-both', slug: 'both', image_url: catImg('both') },
      { id: 'c-shared-a', slug: 'shared-a', image_url: catImg('shared') },
      { id: 'c-shared-b', slug: 'shared-b', image_url: catImg('shared') },
    ],
    seo_meta: [{ id: 's1', og_image_url: blogImg('og') }],
  }
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

describe('deleteBlogPost', () => {
  it('removes the post image after the post is deleted', async () => {
    expect(await deleteBlogPost('p-own')).not.toHaveProperty('error')
    expect(db.tables.blog_posts.find((p) => p.id === 'p-own')).toBeUndefined()
    expect(removedImages).toEqual([blogImg('own')])
  })

  it('removes nothing for a post without an image', async () => {
    await deleteBlogPost('p-none')
    expect(removedImages).toEqual([])
  })

  it('keeps an image another post still uses', async () => {
    await deleteBlogPost('p-shared-a')
    expect(removedImages).toEqual([])
  })

  it('keeps an image a blog category uses', async () => {
    await deleteBlogPost('p-cat-img')
    expect(removedImages).toEqual([])
  })

  it('keeps an image an SEO share image uses', async () => {
    await deleteBlogPost('p-og')
    expect(removedImages).toEqual([])
  })

  it('never removes a shared CMS library image or an outside link', async () => {
    await deleteBlogPost('p-cms')
    await deleteBlogPost('p-outside')
    expect(removedImages).toEqual([])
  })

  it('keeps the image when the delete fails', async () => {
    db.deleteError = { message: 'boom' }
    expect(await deleteBlogPost('p-own')).toHaveProperty('error')
    expect(removedImages).toEqual([])
  })

  it('keeps the image when the in-use check fails, and the post stays deleted', async () => {
    db.failTable = 'seo_meta'
    expect(await deleteBlogPost('p-own')).not.toHaveProperty('error')
    expect(db.tables.blog_posts.find((p) => p.id === 'p-own')).toBeUndefined()
    expect(removedImages).toEqual([])
  })
})

describe('bulkDeleteBlogPosts', () => {
  it('removes the images of every deleted post', async () => {
    await bulkDeleteBlogPosts(['p-own', 'p-none', 'p-in-cat'])
    expect(removedImages.sort()).toEqual([blogImg('in-cat'), blogImg('own')].sort())
  })

  it('removes a shared image only when every post using it is deleted', async () => {
    await bulkDeleteBlogPosts(['p-shared-a'])
    expect(removedImages).toEqual([])
    await bulkDeleteBlogPosts(['p-shared-b'])
    expect(removedImages).toEqual([blogImg('shared')])
  })

  it('removes a shared image once when both posts go together', async () => {
    await bulkDeleteBlogPosts(['p-shared-a', 'p-shared-b'])
    expect(removedImages).toEqual([blogImg('shared')])
  })

  it('keeps every image when the delete fails', async () => {
    db.deleteError = { message: 'boom' }
    expect(await bulkDeleteBlogPosts(['p-own', 'p-in-cat'])).toHaveProperty('error')
    expect(removedImages).toEqual([])
  })
})

describe('deleteBlogCategory', () => {
  it('removes the category image after the category is deleted', async () => {
    expect(await deleteBlogCategory('c-own')).not.toHaveProperty('error')
    expect(removedImages).toEqual([catImg('own')])
  })

  it('removes nothing for a category without an image', async () => {
    await deleteBlogCategory('c-none')
    expect(removedImages).toEqual([])
  })

  it('refuses a category posts still use, and keeps its image', async () => {
    expect(await deleteBlogCategory('c-used')).toHaveProperty('error')
    expect(removedImages).toEqual([])
  })

  it('keeps an image a blog post uses', async () => {
    await deleteBlogCategory('c-both')
    expect(removedImages).toEqual([])
  })

  it('keeps an image another category still uses', async () => {
    await deleteBlogCategory('c-shared-a')
    expect(removedImages).toEqual([])
  })

  it('keeps the image when the delete fails', async () => {
    db.deleteError = { message: 'boom' }
    expect(await deleteBlogCategory('c-own')).toHaveProperty('error')
    expect(removedImages).toEqual([])
  })
})

describe('bulkDeleteBlogCategories', () => {
  it('removes the images of every deleted category, shared ones once', async () => {
    await bulkDeleteBlogCategories(['c-own', 'c-none', 'c-shared-a', 'c-shared-b'])
    expect(removedImages.sort()).toEqual([catImg('own'), catImg('shared')].sort())
  })

  it('refuses when a category is in use and removes nothing', async () => {
    expect(await bulkDeleteBlogCategories(['c-own', 'c-used'])).toHaveProperty('error')
    expect(removedImages).toEqual([])
  })
})
