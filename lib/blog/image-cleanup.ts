import { createAdminClient } from '@/lib/supabase/admin'
import { deleteAdminImageByUrl } from '@/lib/storage/admin-image'
import { storagePathFromUrl } from '@/lib/storage/paths'

const BUCKET = 'vehicles'
/** Blog post and category uploads live here (see uploadBlogImage). */
const BLOG_UPLOAD_PREFIX = 'blog/'

/** Every column that can point at a blog upload, checked before a file is removed. */
const IMAGE_REFERENCES = [
  { table: 'blog_posts', column: 'featured_image_url' },
  { table: 'blog_categories', column: 'image_url' },
  { table: 'seo_meta', column: 'og_image_url' },
] as const

async function isStillUsed(
  admin: ReturnType<typeof createAdminClient>,
  url: string
): Promise<boolean> {
  for (const { table, column } of IMAGE_REFERENCES) {
    const { count, error } = await admin
      .from(table)
      .select('id', { count: 'exact', head: true })
      .eq(column, url)
    if (error) {
      // Unknown means in use: a failed check must never delete a live image.
      console.error(`[Blog] Image use check on ${table} failed, image kept:`, error)
      return true
    }
    if ((count ?? 0) > 0) return true
  }
  return false
}

/**
 * Removes the images of blog posts or categories that were just deleted (vendor audit #6:
 * the files stayed in storage for good). Call it only after the delete succeeded, with the
 * image URLs of the rows it removed.
 *
 * Only a blog upload (`vehicles/blog/...`) is removed, and only when no post, category or
 * SEO share image still uses it. Shared CMS library images and outside links are never
 * touched. Never throws: the rows are already gone, so a failure leaves an unused file and
 * a log line, never an error for the admin.
 */
export async function removeUnusedBlogImages(urls: Array<string | null | undefined>): Promise<void> {
  const candidates = [...new Set(urls.filter((url): url is string => Boolean(url)))].filter((url) =>
    (storagePathFromUrl(url, BUCKET) ?? '').startsWith(BLOG_UPLOAD_PREFIX)
  )
  if (candidates.length === 0) return

  try {
    const admin = createAdminClient()
    for (const url of candidates) {
      if (!(await isStillUsed(admin, url))) await deleteAdminImageByUrl(url, BUCKET)
    }
  } catch (error: unknown) {
    console.error('[Blog] Image cleanup failed, images kept:', error)
  }
}
