/**
 * Admin audit #4 batch 2: currency and general settings refusals reach the admin as
 * sentences, never as database or storage text. A failed read of the settings row also
 * no longer falls through to inserting a second site_settings row.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let errors: Partial<Record<string, { code?: string; message: string }>>
let storageError: { message: string } | null

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'profiles') return { data: { role: 'admin' }, error: null }
  const error = errors[`${q.table}.${q.op}`]
  if (error) return { data: null, error }
  if (q.table === 'currency_settings') return { data: { is_enabled: true, is_default: false }, error: null }
  if (q.table === 'site_settings') return { data: { id: 'settings-1' }, error: null }
  return { data: null, error: null }
}

function client() {
  return {
    ...makeFakeClient(respond, calls),
    storage: {
      from: () => ({
        upload: async () => ({ error: storageError }),
        remove: async () => ({ error: storageError }),
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://x.supabase.co/storage/v1/object/public/user-uploads/${path}` } }),
      }),
    },
  }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => client() }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => client() }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), updateTag: jest.fn() }))
jest.mock('@/lib/site-settings/schema', () => ({
  siteSettingsSchema: { safeParse: (value: unknown) => ({ success: true, data: value }) },
}))

import {
  setDefaultCurrency,
  toggleCurrencyEnabled,
  toggleCurrencyFeatured,
  updateCurrencyOrder,
} from '@/app/admin/(shell)/settings/currencies/actions'
import { removeSiteLogo, updateSiteSettings, uploadSiteLogo } from '@/app/admin/(shell)/settings/general/actions'
import type { SiteSettingsConfig } from '@/lib/site-settings/types'

const raw = { code: '57014', message: 'canceling statement due to statement timeout' }
const config = {} as SiteSettingsConfig

function logoForm(): FormData {
  const form = new FormData()
  form.append('file', new File(['x'], 'logo.png', { type: 'image/png' }))
  form.append('type', 'header')
  return form
}

beforeEach(() => {
  calls = []
  errors = {}
  storageError = null
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => jest.restoreAllMocks())

describe('currency settings', () => {
  it('succeed as before', async () => {
    await expect(toggleCurrencyEnabled('USD', true)).resolves.toEqual({ success: true })
    await expect(setDefaultCurrency('USD')).resolves.toEqual({ success: true })
  })

  it('never pass database text through', async () => {
    errors = { 'currency_settings.update': raw }
    await expect(toggleCurrencyEnabled('USD', false)).resolves.toEqual({
      success: false,
      error: 'Could not update USD. Please try again.',
    })
    await expect(toggleCurrencyFeatured('USD', true)).resolves.toEqual({
      success: false,
      error: 'Could not update USD. Please try again.',
    })
    await expect(setDefaultCurrency('USD')).resolves.toEqual({
      success: false,
      error: 'Could not make USD the default currency. Please try again.',
    })
    await expect(updateCurrencyOrder('USD', 3)).resolves.toEqual({
      success: false,
      error: 'Could not change the order. Please try again.',
    })
  })
})

describe('general settings', () => {
  it('save as before', async () => {
    await expect(updateSiteSettings(config)).resolves.toEqual({ success: true })
    expect(calls.filter((c) => c.table === 'site_settings' && c.op === 'update')).toHaveLength(1)
  })

  it('never pass database text through on save', async () => {
    errors = { 'site_settings.update': raw }
    await expect(updateSiteSettings(config)).resolves.toEqual({
      success: false,
      error: 'Could not save the settings. Please try again.',
    })
  })

  it('never insert a second settings row when the read fails', async () => {
    errors = { 'site_settings.select': raw }
    await expect(updateSiteSettings(config)).resolves.toEqual({
      success: false,
      error: 'Could not save the settings. Please try again.',
    })
    expect(calls.filter((c) => c.table === 'site_settings' && c.op !== 'select')).toHaveLength(0)
  })

  it('still create the row when there is none yet', async () => {
    errors = { 'site_settings.select': { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } }
    await expect(updateSiteSettings(config)).resolves.toEqual({ success: true })
    expect(calls.filter((c) => c.table === 'site_settings' && c.op === 'insert')).toHaveLength(1)
  })

  it('say a favicon type the storage bucket refuses cannot be uploaded, instead of inviting a retry', async () => {
    // user-uploads allows ICO since migration 20261209054110; should the bucket ever
    // refuse a type again, the message names what works instead of inviting a retry.
    storageError = { message: 'mime type image/x-icon is not supported' }
    const form = new FormData()
    form.append('file', new File(['x'], 'favicon.ico', { type: 'image/x-icon' }))
    form.append('type', 'favicon')
    await expect(uploadSiteLogo(form)).resolves.toEqual({
      url: null,
      error: 'This file type cannot be uploaded. Use a PNG, SVG or ICO favicon.',
    })
  })

  it('never pass storage text through on logo upload or removal', async () => {
    storageError = { message: 'The object exceeded the maximum allowed size' }
    await expect(uploadSiteLogo(logoForm())).resolves.toEqual({
      url: null,
      error: 'Could not upload the logo. Please try again.',
    })
    await expect(
      removeSiteLogo('https://x.supabase.co/storage/v1/object/public/user-uploads/site-logos/header_logo_1.png')
    ).resolves.toEqual({ success: false, error: 'Could not remove the logo. Please try again.' })
  })
})
