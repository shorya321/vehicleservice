/**
 * Admin audit #4 batch 2: vehicle category refusals reach the admin as sentences, and a
 * refused save no longer leaves the photo it just uploaded in storage. A taken slug used
 * to show 'duplicate key value violates unique constraint "vehicle_categories_new_slug_key"'.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
/** Delete paths read the image links as a list; save paths read one row. */
let categoryRowsAsList = false
let errors: Partial<Record<string, { code?: string; message: string }>>
const removedImages: string[] = []

const UPLOADED = 'https://x.supabase.co/storage/v1/object/public/vehicles/categories/audit/new.png'
const KEPT = 'https://x.supabase.co/storage/v1/object/public/vehicles/categories/audit/kept.png'
const CAT_A = '11111111-1111-4111-8111-111111111111'

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'profiles') return { data: { role: 'admin' }, error: null }
  const error = errors[`${q.table}.${q.op}`]
  if (error) return { data: null, error }
  if (q.table === 'vehicle_categories' && q.op === 'select') {
    return { data: categoryRowsAsList ? [{ image_url: KEPT }] : { image_url: KEPT }, error: null }
  }
  if (q.table === 'vehicles') return { data: [], error: null }
  return { data: { id: CAT_A }, error: null }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => makeFakeClient(respond, calls) }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => makeFakeClient(respond, calls) }))
jest.mock('next/cache', () => ({
  revalidatePath: jest.fn(),
  updateTag: jest.fn(),
  unstable_cache: (fn: unknown) => fn,
}))
jest.mock('@/app/admin/(shell)/vehicle-categories/actions/upload', () => ({
  uploadCategoryImage: async () => ({ imageUrl: UPLOADED, error: null }),
}))
jest.mock('@/lib/storage/admin-image', () => ({
  deleteAdminImageByUrl: async (url: string, bucket: string) => {
    removedImages.push(`${bucket}:${url}`)
  },
}))

import {
  bulkDeleteCategories,
  createCategory,
  deleteCategory,
  updateCategory,
} from '@/app/admin/(shell)/vehicle-categories/actions'

const slugTaken = {
  code: '23505',
  message: 'duplicate key value violates unique constraint "vehicle_categories_new_slug_key"',
}
const raw = { code: '22P02', message: 'invalid input syntax for type uuid: "x"' }
const TAKEN = 'A category with this slug already exists. Use a different name or slug.'

beforeEach(() => {
  calls = []
  errors = {}
  categoryRowsAsList = false
  removedImages.length = 0
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => jest.restoreAllMocks())

describe('createCategory', () => {
  it('says the slug is taken and drops the photo it uploaded', async () => {
    errors = { 'vehicle_categories.insert': slugTaken }
    await expect(createCategory({ name: 'Business', imageBase64: 'data:image/png;base64,AA==' })).resolves.toEqual({
      error: TAKEN,
    })
    expect(removedImages).toEqual([`vehicles:${UPLOADED}`])
  })

  it('never passes other database text through, and touches no storage without an upload', async () => {
    errors = { 'vehicle_categories.insert': raw }
    await expect(createCategory({ name: 'Business' })).resolves.toEqual({
      error: 'Could not create the category. Please try again.',
    })
    expect(removedImages).toEqual([])
  })

  it('keeps the photo when the save succeeds', async () => {
    await expect(createCategory({ name: 'Business', imageBase64: 'data:image/png;base64,AA==' })).resolves.toEqual({
      data: { id: CAT_A },
    })
    expect(removedImages).toEqual([])
  })
})

describe('updateCategory', () => {
  it('says the slug is taken, drops the new photo and keeps the old one', async () => {
    errors = { 'vehicle_categories.update': slugTaken }
    await expect(
      updateCategory(CAT_A, { name: 'Business', imageBase64: 'data:image/png;base64,AA==', existingImage: KEPT })
    ).resolves.toEqual({ error: TAKEN })
    expect(removedImages).toEqual([`vehicles:${UPLOADED}`])
  })

  it('never removes the kept photo when a save without a new photo is refused', async () => {
    errors = { 'vehicle_categories.update': raw }
    await expect(updateCategory(CAT_A, { name: 'Business', existingImage: KEPT })).resolves.toEqual({
      error: 'Could not update the category. Please try again.',
    })
    expect(removedImages).toEqual([])
  })
})

describe('deleteCategory / bulkDeleteCategories', () => {
  it('never pass non foreign key database text through', async () => {
    categoryRowsAsList = true
    errors = { 'vehicle_categories.delete': raw }
    await expect(deleteCategory(CAT_A)).resolves.toEqual({ error: 'Could not delete the category. Please try again.' })
    await expect(bulkDeleteCategories([CAT_A])).resolves.toEqual({
      error: 'Could not delete these categories. Please try again.',
    })
    expect(removedImages).toEqual([])
  })
})
