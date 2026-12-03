/**
 * Category delete. The database now keeps a deleted category's vehicle types
 * (vehicle_types.category_id ON DELETE SET NULL), so these tests cover what
 * the app still owns: vehicles keep blocking the delete, a failed check never
 * deletes blind, bulk ids are validated, blocked categories are named, raw
 * foreign-key text never reaches the toast, and the cached home fleet section
 * is refreshed after a delete.
 *
 * A deleted category's image is removed from storage, once nothing else uses
 * it; until 2026-12-03 every delete left the file behind for good.
 */
type Row = Record<string, string | null>

const db: Record<string, Row[]> = {}
const deleted: string[][] = []
const tagsUpdated: string[] = []
const removedImages: string[] = []
let failTable: string | null = null
let deleteError: { code?: string; message: string } | null = null
let role = 'admin'

function query(table: string) {
  let rows = [...(db[table] ?? [])]
  let isDelete = false
  let headCount = false
  const result = () => {
    if (failTable === table) return { data: null, count: null, error: { message: 'boom' } }
    return headCount ? { data: null, count: rows.length, error: null } : { data: rows, count: rows.length, error: null }
  }
  const finish = () => {
    if (deleteError) return Promise.resolve({ error: deleteError })
    deleted.push(rows.map((r) => r.id as string))
    db[table] = (db[table] ?? []).filter((r) => !rows.includes(r))
    return Promise.resolve({ error: null })
  }
  const builder = {
    select: (_cols?: string, opts?: { head?: boolean }) => {
      headCount = Boolean(opts?.head)
      return builder
    },
    delete: () => {
      isDelete = true
      return builder
    },
    eq: (col: string, value: string) => {
      rows = rows.filter((r) => r[col] === value)
      return isDelete ? finish() : builder
    },
    in: (col: string, values: string[]) => {
      rows = rows.filter((r) => values.includes(r[col] as string))
      return isDelete ? finish() : builder
    },
    single: async () => ({ data: rows[0] ?? null, error: null }),
    then: (resolve: (v: unknown) => unknown) => resolve(result()),
  }
  return builder
}

jest.mock('next/cache', () => ({
  revalidatePath: () => {},
  updateTag: (tag: string) => {
    tagsUpdated.push(tag)
  },
}))
jest.mock('@/lib/home/catalog', () => ({ HOME_CATALOG_TAG: 'home-catalog' }))
jest.mock('@/lib/storage/admin-image', () => ({
  deleteAdminImageByUrl: async (url: string, bucket: string) => {
    removedImages.push(`${bucket}:${url}`)
  },
}))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: (table: string) => query(table) }) }))
jest.mock('@/app/admin/(shell)/vehicle-categories/actions/upload', () => ({ uploadCategoryImage: async () => ({}) }))
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'admin-1' } } }) },
    from: (table: string) => {
      if (table === 'profiles') db.profiles = [{ id: 'admin-1', role }]
      return query(table)
    },
  }),
}))

import { bulkDeleteCategories, deleteCategory } from '@/app/admin/(shell)/vehicle-categories/actions'

const img = (name: string) => `https://x.supabase.co/storage/v1/object/public/vehicles/categories/${name}.jpeg`

const EMPTY = '11111111-1111-4111-8111-111111111111'
const WITH_TYPES = '22222222-2222-4222-8222-222222222222'
const WITH_VEHICLE = '33333333-3333-4333-8333-333333333333'
const WITH_VEHICLES_2 = '44444444-4444-4444-8444-444444444444'

beforeEach(() => {
  role = 'admin'
  failTable = null
  deleteError = null
  deleted.length = 0
  tagsUpdated.length = 0
  removedImages.length = 0
  db.vehicle_categories = [
    { id: EMPTY, name: 'Business', image_url: img('business') },
    { id: WITH_TYPES, name: 'Minibus', image_url: null },
    { id: WITH_VEHICLE, name: 'Executive' },
    { id: WITH_VEHICLES_2, name: 'Vans' },
  ]
  // Types are not a reason to refuse: the database keeps them.
  db.vehicle_types = [{ id: 't1', category_id: WITH_TYPES }]
  db.vehicles = [
    { id: 'v1', category_id: WITH_VEHICLE },
    { id: 'v2', category_id: WITH_VEHICLES_2 },
    { id: 'v3', category_id: WITH_VEHICLES_2 },
  ]
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

describe('deleteCategory', () => {
  it('deletes a category that only has vehicle types, and refreshes the home fleet cache', async () => {
    expect(await deleteCategory(WITH_TYPES)).toEqual({ success: true })
    expect(deleted).toEqual([[WITH_TYPES]])
    expect(tagsUpdated).toContain('home-catalog')
  })

  it('keeps refusing a category vehicles use, with the same message as before', async () => {
    expect(await deleteCategory(WITH_VEHICLE)).toEqual({
      error: 'Cannot delete category. 1 vehicles are using this category.',
    })
    expect(deleted).toEqual([])
  })

  it('refuses when the vehicle check cannot run, rather than deleting blind', async () => {
    failTable = 'vehicles'
    expect(await deleteCategory(EMPTY)).toEqual({ error: expect.stringContaining('Could not check') })
    expect(deleted).toEqual([])
  })

  it('turns a foreign-key failure into a readable message', async () => {
    deleteError = { code: '23503', message: 'update or delete on table "vehicle_categories" violates foreign key constraint' }
    const result = (await deleteCategory(EMPTY)) as { error: string }
    expect(result.error).not.toContain('foreign key')
    expect(result.error).toContain('still in use')
    expect(tagsUpdated).toEqual([])
  })

  it('still refuses a non-admin', async () => {
    role = 'customer'
    expect(await deleteCategory(EMPTY)).toEqual({ error: 'Only admins can delete vehicle categories' })
    expect(deleted).toEqual([])
  })
})

describe('bulkDeleteCategories', () => {
  it('deletes categories without vehicles, including ones with vehicle types', async () => {
    expect(await bulkDeleteCategories([EMPTY, WITH_TYPES])).toEqual({ success: true })
    expect(deleted).toEqual([[EMPTY, WITH_TYPES]])
    expect(tagsUpdated).toContain('home-catalog')
  })

  it('refuses the whole selection and names each category vehicles use', async () => {
    const result = (await bulkDeleteCategories([EMPTY, WITH_VEHICLE, WITH_VEHICLES_2])) as { error: string }
    expect(result.error).toContain('Executive (1 vehicle)')
    expect(result.error).toContain('Vans (2 vehicles)')
    expect(result.error).toContain('Nothing was deleted')
    expect(deleted).toEqual([])
  })

  it('refuses when the vehicle check cannot run', async () => {
    failTable = 'vehicles'
    expect(await bulkDeleteCategories([EMPTY])).toEqual({ error: expect.stringContaining('Could not check') })
    expect(deleted).toEqual([])
  })

  it('rejects an empty or malformed id list', async () => {
    expect(await bulkDeleteCategories([])).toEqual({ error: 'No categories selected' })
    expect(await bulkDeleteCategories(['not-a-uuid'])).toEqual({ error: 'Invalid category selection' })
    expect(deleted).toEqual([])
  })

  it('turns a foreign-key failure into a readable message', async () => {
    deleteError = { code: '23503', message: 'violates foreign key constraint' }
    const result = (await bulkDeleteCategories([EMPTY])) as { error: string }
    expect(result.error).not.toContain('foreign key')
    expect(result.error).toContain('still in use')
  })

  it('still refuses a non-admin', async () => {
    role = 'customer'
    expect(await bulkDeleteCategories([EMPTY])).toEqual({ error: 'Only admins can delete vehicle categories' })
    expect(deleted).toEqual([])
  })
})

describe('category images', () => {
  it('removes a deleted category image from storage', async () => {
    expect(await deleteCategory(EMPTY)).toEqual({ success: true })
    expect(removedImages).toEqual([`vehicles:${img('business')}`])
  })

  it('keeps an image another category still uses', async () => {
    db.vehicle_categories.push({ id: 'other', name: 'Business copy', image_url: img('business') })
    await deleteCategory(EMPTY)
    expect(removedImages).toEqual([])
  })

  it('removes nothing for a category without an image', async () => {
    await deleteCategory(WITH_TYPES)
    expect(removedImages).toEqual([])
  })

  it('removes nothing when vehicles block the delete', async () => {
    db.vehicle_categories = db.vehicle_categories.map((c) => (c.id === WITH_VEHICLE ? { ...c, image_url: img('exec') } : c))
    await deleteCategory(WITH_VEHICLE)
    expect(removedImages).toEqual([])
  })

  it('removes nothing when the delete fails', async () => {
    deleteError = { message: 'nope' }
    await deleteCategory(EMPTY)
    expect(removedImages).toEqual([])
  })

  it('keeps the image when the usage check cannot run, but still deletes', async () => {
    failTable = 'vehicle_categories'
    expect(await deleteCategory(EMPTY)).toEqual({ success: true })
    expect(removedImages).toEqual([])
  })

  it('bulk delete removes each image once', async () => {
    db.vehicle_categories = db.vehicle_categories.map((c) => (c.id === WITH_TYPES ? { ...c, image_url: img('business') } : c))
    db.vehicle_categories.push({ id: '55555555-5555-4555-8555-555555555555', name: 'Luxury', image_url: img('luxury') })
    expect(await bulkDeleteCategories([EMPTY, WITH_TYPES, '55555555-5555-4555-8555-555555555555'])).toEqual({ success: true })
    expect(removedImages.sort()).toEqual([`vehicles:${img('business')}`, `vehicles:${img('luxury')}`])
  })

  it('bulk delete removes nothing when vehicles block it', async () => {
    await bulkDeleteCategories([EMPTY, WITH_VEHICLE])
    expect(removedImages).toEqual([])
  })
})
