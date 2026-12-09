'use server'

import { updateTag, revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import type { SiteSettingsConfig } from '@/lib/site-settings/types'
import type { Json } from '@/lib/supabase/types'
import { siteSettingsSchema } from '@/lib/site-settings/schema'
import { dbRefusalMessage } from '@/lib/admin/actions/db-refusal'

const SAVE_FAILED = 'Could not save the settings. Please try again.'

/** Postgres no_data_found from .single(): there is no settings row yet. */
const ROW_NOT_FOUND = 'PGRST116'

async function requireAdmin(): Promise<{ userId: string } | { error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { error: 'Unauthorized' }
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (!profile || profile.role !== 'admin') {
    return { error: 'Unauthorized' }
  }

  return { userId: user.id }
}

export async function updateSiteSettings(
  config: SiteSettingsConfig
): Promise<{ success: boolean; error?: string }> {
  try {
    const parsed = siteSettingsSchema.safeParse(config)
    if (!parsed.success) {
      return { success: false, error: 'Invalid settings data' }
    }

    const auth = await requireAdmin()
    if ('error' in auth) {
      return { success: false, error: auth.error }
    }

    const validatedConfig = parsed.data
    const adminClient = createAdminClient()

    // Get existing row ID. Only "no row yet" may fall through to the insert: a failed
    // read (timeout, network) would otherwise add a second settings row.
    const { data: existing, error: readError } = await adminClient
      .from('site_settings')
      .select('id')
      .limit(1)
      .single()

    if (readError && readError.code !== ROW_NOT_FOUND) {
      return { success: false, error: dbRefusalMessage('updateSiteSettings (read)', readError, SAVE_FAILED) }
    }

    if (existing) {
      const { error } = await adminClient
        .from('site_settings')
        .update({
          config: validatedConfig as unknown as Json,
          updated_at: new Date().toISOString(),
          updated_by: auth.userId,
        })
        .eq('id', existing.id)

      if (error) {
        return { success: false, error: dbRefusalMessage('updateSiteSettings (update)', error, SAVE_FAILED) }
      }
    } else {
      const { error } = await adminClient
        .from('site_settings')
        .insert({
          config: validatedConfig as unknown as Json,
          updated_by: auth.userId,
        })

      if (error) {
        return { success: false, error: dbRefusalMessage('updateSiteSettings (insert)', error, SAVE_FAILED) }
      }
    }

    updateTag('site-settings')
    revalidatePath('/admin/settings/general')

    return { success: true }
  } catch (error) {
    console.error('[SiteSettings] Error in updateSiteSettings:', error)
    return { success: false, error: 'Failed to update site settings' }
  }
}

export async function uploadSiteLogo(
  formData: FormData
): Promise<{ url: string | null; error?: string }> {
  try {
    const auth = await requireAdmin()
    if ('error' in auth) {
      return { url: null, error: auth.error }
    }

    const file = formData.get('file') as File | null
    const logoType = formData.get('type') as string | null

    if (!file) {
      return { url: null, error: 'No file provided' }
    }

    const isFavicon = logoType === 'favicon'
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']
    const faviconTypes = ['image/png', 'image/svg+xml', 'image/x-icon', 'image/vnd.microsoft.icon']
    if (!(isFavicon ? faviconTypes : allowedTypes).includes(file.type)) {
      return {
        url: null,
        error: isFavicon ? 'Invalid file type. Allowed: PNG, SVG, ICO' : 'Invalid file type. Allowed: JPEG, PNG, WebP, SVG',
      }
    }

    const maxSize = 2 * 1024 * 1024
    if (file.size > maxSize) {
      return { url: null, error: 'File too large. Maximum size: 2MB' }
    }

    const MIME_TO_EXT: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'image/svg+xml': 'svg',
      'image/x-icon': 'ico',
      'image/vnd.microsoft.icon': 'ico',
    }
    const ext = MIME_TO_EXT[file.type] ?? 'png'
    // Whitelisted, since the type arrives from the client and becomes a path.
    const PREFIX_BY_TYPE: Record<string, string> = {
      header: 'header_logo',
      header_dark: 'header_logo_dark',
      footer: 'footer_logo',
      footer_dark: 'footer_logo_dark',
      admin: 'admin_logo',
      admin_dark: 'admin_logo_dark',
      favicon: 'favicon',
    }
    const prefix = PREFIX_BY_TYPE[logoType ?? ''] ?? 'header_logo'
    const fileName = `site-logos/${prefix}_${Date.now()}.${ext}`

    const adminClient = createAdminClient()

    const { error: uploadError } = await adminClient.storage
      .from('user-uploads')
      .upload(fileName, file, {
        cacheControl: '3600',
        upsert: false,
      })

    if (uploadError) {
      const message = dbRefusalMessage('uploadSiteLogo', uploadError, 'Could not upload the logo. Please try again.')
      // A type the user-uploads bucket refuses: retrying can never help, so say what
      // will work instead. (The bucket allows ICO since migration 20261209054110.)
      if (/mime type .+ is not supported/i.test(uploadError.message)) {
        return {
          url: null,
          error: isFavicon
            ? 'This file type cannot be uploaded. Use a PNG, SVG or ICO favicon.'
            : 'This file type cannot be uploaded. Use JPEG, PNG, WebP or SVG.',
        }
      }
      return { url: null, error: message }
    }

    const { data: urlData } = adminClient.storage
      .from('user-uploads')
      .getPublicUrl(fileName)

    return { url: urlData.publicUrl }
  } catch (error) {
    console.error('[SiteSettings] Error in uploadSiteLogo:', error)
    return { url: null, error: 'Failed to upload logo' }
  }
}

export async function removeSiteLogo(
  url: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await requireAdmin()
    if ('error' in auth) {
      return { success: false, error: auth.error }
    }

    const pathMatch = url.match(/user-uploads\/(.+)$/)
    if (!pathMatch) {
      return { success: false, error: 'Invalid logo URL' }
    }

    const filePath = pathMatch[1]
    if (!filePath.startsWith('site-logos/')) {
      return { success: false, error: 'Invalid logo path' }
    }
    const adminClient = createAdminClient()

    const { error } = await adminClient.storage
      .from('user-uploads')
      .remove([filePath])

    if (error) {
      return { success: false, error: dbRefusalMessage('removeSiteLogo', error, 'Could not remove the logo. Please try again.') }
    }

    return { success: true }
  } catch (error) {
    console.error('[SiteSettings] Error in removeSiteLogo:', error)
    return { success: false, error: 'Failed to remove logo' }
  }
}
