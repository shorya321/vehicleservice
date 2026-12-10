/**
 * Removes the uploaded files of a deleted business (vendor audit #6: logos stayed in the
 * business-logos bucket for good after the business was deleted).
 *
 * Every file a business uploads, its logo and its favicon, is stored under its own folder
 * `business-logos/<businessId>/` (app/api/business/branding/upload and /favicon), named
 * from the signed-in session, never from input. Once the business row is gone, that
 * folder belongs to nobody, so it is removed whole, which also catches an old copy that a
 * failed replace left behind.
 *
 * Guards: the id must be a business id (a UUID, so it can never name the bucket root or
 * another folder); the business row must really be gone; a file another business still
 * shows is kept. Any failed check keeps every file. Never throws: the business is already
 * deleted, so a failure leaves unused files and a log line, never an error for the admin.
 *
 * Server-only: call it with the service-role client, after the delete has succeeded.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/types'

export const BUSINESS_FILES_BUCKET = 'business-logos'

const BUSINESS_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Client = SupabaseClient<Database>

/** The paths in this folder that a remaining business still shows, or null when the check failed. */
async function stillShownPaths(client: Client, businessId: string): Promise<Set<string> | null> {
  const marker = `/${BUSINESS_FILES_BUCKET}/${businessId}/`
  const shown = new Set<string>()
  for (const column of ['logo_url', 'favicon_url'] as const) {
    const { data, error } = await client
      .from('business_accounts')
      .select('logo_url, favicon_url')
      .like(column, `%${marker}%`)
    if (error) {
      console.error(`[Business files] ${businessId}: ${column} use check failed, files kept:`, error)
      return null
    }
    for (const row of data ?? []) {
      const url = row[column]
      if (url) shown.add(`${businessId}/${url.slice(url.indexOf(marker) + marker.length)}`)
    }
  }
  return shown
}

export async function removeDeletedBusinessFiles(client: Client, businessId: string): Promise<void> {
  if (!BUSINESS_ID.test(businessId)) {
    console.error('[Business files] Refusing to clean a folder that is not a business id:', businessId)
    return
  }

  try {
    const { count, error: existsError } = await client
      .from('business_accounts')
      .select('id', { count: 'exact', head: true })
      .eq('id', businessId)
    if (existsError || count !== 0) {
      if (existsError) console.error(`[Business files] ${businessId}: existence check failed, files kept:`, existsError)
      return
    }

    const { data: entries, error: listError } = await client.storage
      .from(BUSINESS_FILES_BUCKET)
      .list(businessId, { limit: 1000 })
    if (listError) {
      console.error(`[Business files] ${businessId}: could not list the folder, files kept:`, listError)
      return
    }

    // A null id is a sub-folder: businesses never create one, so leave it alone.
    const files = (entries ?? []).filter((entry) => entry.id !== null).map((entry) => `${businessId}/${entry.name}`)
    if (files.length === 0) return

    const shown = await stillShownPaths(client, businessId)
    if (shown === null) return

    const paths = files.filter((path) => !shown.has(path))
    if (paths.length === 0) return

    const { error } = await client.storage.from(BUSINESS_FILES_BUCKET).remove(paths)
    if (error) console.error(`[Business files] ${businessId}: could not remove files:`, { paths, error })
  } catch (error: unknown) {
    console.error(`[Business files] ${businessId}: clean-up failed, files kept:`, error)
  }
}
