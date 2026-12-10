/**
 * Deleting a business left its logo and favicon in the business-logos bucket for good
 * (vendor audit #6: two deleted businesses' logos were still there on 2026-12-10). Every
 * file a business uploads lives in its own folder, `business-logos/<businessId>/`, so once
 * the business is gone that whole folder belongs to nobody and is removed.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { removeDeletedBusinessFiles } from '@/lib/storage/business-files-cleanup'

const BIZ = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const URL_BASE = 'https://x.supabase.co/storage/v1/object/public/business-logos'

interface Account { id: string; logo_url: string | null; favicon_url: string | null }

let accounts: Account[]
let folder: Array<{ name: string; id: string | null }>
let listed: string[]
let removed: string[][]
let failTable: boolean
let failList: boolean
let removeError: { message: string } | null
let removeThrows: boolean

// A pattern from `.like()`: `%` matches anything, everything else is literal.
const likeToRegExp = (pattern: string): RegExp =>
  new RegExp(`^${pattern.split('%').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`)

function client(): SupabaseClient {
  return {
    from: (table: string) => {
      if (table !== 'business_accounts') throw new Error(`unexpected table ${table}`)
      let rows = [...accounts]
      let head = false
      const builder = {
        select: (_cols: string, opts?: { head?: boolean }) => {
          head = Boolean(opts?.head)
          return builder
        },
        eq: (col: keyof Account, value: string) => {
          rows = rows.filter((r) => r[col] === value)
          return builder
        },
        like: (col: keyof Account, pattern: string) => {
          rows = rows.filter((r) => r[col] !== null && likeToRegExp(pattern).test(r[col] as string))
          return builder
        },
        then: (ok: (v: unknown) => unknown, fail?: (e: unknown) => unknown) =>
          Promise.resolve(
            failTable
              ? { data: null, count: null, error: { message: 'timeout' } }
              : head
                ? { data: null, count: rows.length, error: null }
                : { data: rows, count: rows.length, error: null }
          ).then(ok, fail),
      }
      return builder
    },
    storage: {
      from: (bucket: string) => ({
        list: async (prefix: string) => {
          listed.push(`${bucket}:${prefix}`)
          return failList ? { data: null, error: { message: 'list failed' } } : { data: folder, error: null }
        },
        remove: async (paths: string[]) => {
          if (removeThrows) throw new Error('network down')
          removed.push([bucket, ...paths])
          return { data: null, error: removeError }
        },
      }),
    },
  } as unknown as SupabaseClient
}

beforeEach(() => {
  accounts = [{ id: OTHER, logo_url: `${URL_BASE}/${OTHER}/logo_1.png`, favicon_url: null }]
  folder = [
    { name: 'logo_1700000000000.png', id: 'f1' },
    { name: 'favicon_1700000000001.ico', id: 'f2' },
    { name: 'logo_1600000000000.png', id: 'f3' },
  ]
  listed = []
  removed = []
  failTable = false
  failList = false
  removeError = null
  removeThrows = false
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => jest.restoreAllMocks())

it('removes every file in the deleted business folder', async () => {
  await removeDeletedBusinessFiles(client(), BIZ)
  expect(listed).toEqual([`business-logos:${BIZ}`])
  expect(removed).toEqual([
    ['business-logos', `${BIZ}/logo_1700000000000.png`, `${BIZ}/favicon_1700000000001.ico`, `${BIZ}/logo_1600000000000.png`],
  ])
})

it('touches nothing while the business still exists', async () => {
  accounts.push({ id: BIZ, logo_url: null, favicon_url: null })
  await removeDeletedBusinessFiles(client(), BIZ)
  expect(listed).toEqual([])
  expect(removed).toEqual([])
})

it('keeps a file another business still shows as its logo or favicon', async () => {
  accounts.push({ id: '33333333-3333-4333-8333-333333333333', logo_url: `${URL_BASE}/${BIZ}/logo_1700000000000.png`, favicon_url: null })
  accounts.push({ id: '44444444-4444-4444-8444-444444444444', logo_url: null, favicon_url: `${URL_BASE}/${BIZ}/favicon_1700000000001.ico` })
  await removeDeletedBusinessFiles(client(), BIZ)
  expect(removed).toEqual([['business-logos', `${BIZ}/logo_1600000000000.png`]])
})

it('never lists anything for an id that is not a business id', async () => {
  for (const bad of ['', '.', '..', `${BIZ}/..`, 'avatars', `${BIZ}/x`]) {
    await removeDeletedBusinessFiles(client(), bad)
  }
  expect(listed).toEqual([])
  expect(removed).toEqual([])
})

it('skips sub-folders, which a business never creates', async () => {
  folder.push({ name: 'nested', id: null })
  await removeDeletedBusinessFiles(client(), BIZ)
  expect(removed[0]).not.toContain(`${BIZ}/nested`)
})

it('does nothing for an empty folder', async () => {
  folder = []
  await removeDeletedBusinessFiles(client(), BIZ)
  expect(removed).toEqual([])
})

it('keeps every file when the database check fails', async () => {
  failTable = true
  await removeDeletedBusinessFiles(client(), BIZ)
  expect(removed).toEqual([])
  expect(console.error).toHaveBeenCalled()
})

it('keeps every file when the folder cannot be listed', async () => {
  failList = true
  await removeDeletedBusinessFiles(client(), BIZ)
  expect(removed).toEqual([])
  expect(console.error).toHaveBeenCalled()
})

it('logs a storage error and never throws', async () => {
  removeError = { message: 'boom' }
  await expect(removeDeletedBusinessFiles(client(), BIZ)).resolves.toBeUndefined()
  expect(console.error).toHaveBeenCalled()
})

it('logs a thrown storage call and never throws', async () => {
  removeThrows = true
  await expect(removeDeletedBusinessFiles(client(), BIZ)).resolves.toBeUndefined()
  expect(console.error).toHaveBeenCalled()
})
