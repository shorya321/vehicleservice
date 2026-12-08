/**
 * Admin audit #4: add-on, contact and vendor application actions threw raw database text,
 * which production replaces with a generic message. They now return `{ error }` with a
 * plain message; a child-age range the database refuses is explained.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let writeError: { code?: string; message: string } | null
const removedImages: unknown[] = []

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.op === 'select') return { data: [], error: null }
  if (writeError) return { data: null, error: writeError }
  return { data: null, error: null }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => makeFakeClient(respond, calls) }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => makeFakeClient(respond, calls) }))
jest.mock('@/lib/auth/actions', () => ({ requireAdmin: async () => ({ id: 'admin-1' }) }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), updateTag: jest.fn(), unstable_cache: (fn: unknown) => fn }))
jest.mock('@/lib/vehicles/server-storage', () => ({
  removeVehicleImages: async (images: unknown[]) => { removedImages.push(...images) },
}))
jest.mock('@/lib/email/services/contact-emails', () => ({ sendContactReplyEmail: jest.fn() }))

import { bulkToggleAddonStatus, createAddon, toggleAddonStatus, updateAddon } from '@/app/admin/(shell)/addons/actions'
import { bulkDeleteSubmissions, bulkUpdateSubmissionStatus } from '@/app/admin/(shell)/contact/actions'
import { bulkDeleteVendorApplications, deleteVendorApplication } from '@/app/admin/(shell)/vendor-applications/actions'

type AddonForm = Parameters<typeof createAddon>[0]
const addon = { name: 'AUDIT seat', icon: 'baby', price: 10, pricing_type: 'fixed', max_quantity: 1, category: 'child', is_active: true } as unknown as AddonForm

beforeEach(() => {
  calls = []
  writeError = null
  removedImages.length = 0
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('add-ons', () => {
  it('return success', async () => {
    await expect(createAddon(addon)).resolves.toEqual({ success: true })
    await expect(updateAddon('a', addon)).resolves.toEqual({ success: true })
    await expect(toggleAddonStatus('a', true)).resolves.toEqual({ success: true })
    await expect(bulkToggleAddonStatus(['a', 'b'], true)).resolves.toEqual({ count: 2 })
  })

  it('explain a child-age range the database refuses', async () => {
    writeError = { code: '23514', message: 'new row for relation "addons" violates check constraint "addons_child_age_band_valid"' }
    const error = 'Set both child ages between 0 and 12, with the minimum not above the maximum.'
    await expect(createAddon(addon)).resolves.toEqual({ error })
    await expect(updateAddon('a', addon)).resolves.toEqual({ error })
  })

  it('never pass other database text through', async () => {
    writeError = { message: 'permission denied for table addons' }
    await expect(createAddon(addon)).resolves.toEqual({ error: 'Could not create the add-on. Please try again.' })
    await expect(updateAddon('a', addon)).resolves.toEqual({ error: 'Could not update the add-on. Please try again.' })
    await expect(toggleAddonStatus('a', true)).resolves.toEqual({ error: 'Could not change the add-on status. Please try again.' })
    await expect(bulkToggleAddonStatus(['a'], true)).resolves.toEqual({ error: 'Could not change the status of these add-ons. Please try again.' })
  })
})

describe('contact submissions', () => {
  it('return the count', async () => {
    await expect(bulkDeleteSubmissions(['a', 'b'])).resolves.toEqual({ count: 2 })
    await expect(bulkUpdateSubmissionStatus(['a'], 'read')).resolves.toEqual({ count: 1 })
  })

  it('return a plain message instead of throwing', async () => {
    writeError = { message: 'boom' }
    await expect(bulkDeleteSubmissions(['a'])).resolves.toEqual({ error: 'Could not delete these messages. Please try again.' })
    await expect(bulkUpdateSubmissionStatus(['a'], 'read')).resolves.toEqual({ error: 'Could not change the status of these messages. Please try again.' })
  })
})

describe('vendor applications', () => {
  it('return success and the count', async () => {
    await expect(deleteVendorApplication('v')).resolves.toEqual({ success: true })
    await expect(bulkDeleteVendorApplications(['a', 'b'])).resolves.toEqual({ count: 2 })
    await expect(bulkDeleteVendorApplications([])).resolves.toEqual({ count: 0 })
  })

  it('return a plain message and keep the photos when the delete is refused', async () => {
    writeError = { code: 'P0001', message: 'trigger said no' }
    await expect(deleteVendorApplication('v')).resolves.toEqual({ error: 'Could not delete this application. Please try again.' })
    await expect(bulkDeleteVendorApplications(['a'])).resolves.toEqual({ error: 'Could not delete these applications. Please try again.' })
    expect(removedImages).toEqual([])
  })
})
