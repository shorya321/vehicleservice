/**
 * Deleting a user left their profile photo in the user-uploads bucket for good (proven in
 * the browser 2026-12-10, vendor audit #6). The photo is collected before the delete,
 * because the profile row that names it is cascaded away, and removed only after.
 *
 * Only the user's own upload (`avatars/<userId>-...`) is ever removed: the URL comes from a
 * row its owner can edit, so it must never be able to name somebody else's file.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { createFakeDb, fakeClient, type FakeDb } from '../admin/support/fake-supabase'
import { getOwnedAvatars, removeOwnedAvatars, type OwnedAvatar } from '@/lib/storage/avatar-cleanup'

const BASE = 'https://x.supabase.co/storage/v1/object/public/user-uploads'
const U1 = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const U3 = '33333333-3333-4333-8333-333333333333'
const own = (id: string, ts = '1700000000000') => `${BASE}/avatars/${id}-${ts}.jpg`

let db: FakeDb
let removed: string[][]
let storageError: { message: string } | null
let storageThrows: boolean

function client(): SupabaseClient {
  return {
    ...fakeClient(db),
    storage: {
      from: (bucket: string) => ({
        remove: async (paths: string[]) => {
          if (storageThrows) throw new Error('network down')
          removed.push([bucket, ...paths])
          return { data: null, error: storageError }
        },
      }),
    },
  } as unknown as SupabaseClient
}

beforeEach(() => {
  db = createFakeDb()
  removed = []
  storageError = null
  storageThrows = false
  db.tables.profiles = [
    { id: U1, avatar_url: own(U1) },
    { id: U2, avatar_url: null },
    // Points at U1's file: a profile URL is editable by its owner.
    { id: U3, avatar_url: own(U1, '1600000000000') },
  ]
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => jest.restoreAllMocks())

describe('getOwnedAvatars', () => {
  it('returns each user\'s own photo with its storage path', async () => {
    await expect(getOwnedAvatars(client(), [U1, U2])).resolves.toEqual([
      { userId: U1, url: own(U1), path: `avatars/${U1}-1700000000000.jpg` },
    ])
  })

  it('ignores a URL that names another user\'s file', async () => {
    await expect(getOwnedAvatars(client(), [U3])).resolves.toEqual([])
  })

  it('ignores outside links and other folders', async () => {
    db.tables.profiles = [
      { id: U1, avatar_url: 'https://lh3.googleusercontent.com/a/photo.jpg' },
      { id: U2, avatar_url: `${BASE}/documents/${U2}-1.jpg` },
      { id: U3, avatar_url: `${BASE}/avatars/${U3}-1/../../x.jpg` },
    ]
    await expect(getOwnedAvatars(client(), [U1, U2, U3])).resolves.toEqual([])
  })

  it('reads nothing for no users', async () => {
    db.failTable = 'profiles'
    await expect(getOwnedAvatars(client(), [])).resolves.toEqual([])
    expect(console.error).not.toHaveBeenCalled()
  })

  it('returns nothing and logs when the read fails, so no file is touched', async () => {
    db.failTable = 'profiles'
    await expect(getOwnedAvatars(client(), [U1])).resolves.toEqual([])
    expect(console.error).toHaveBeenCalled()
  })
})

describe('removeOwnedAvatars', () => {
  const gone = (id: string, url = own(id)): OwnedAvatar => ({
    userId: id,
    url,
    path: new URL(url).pathname.split('/user-uploads/')[1],
  })

  it('removes the photos of deleted users from the user-uploads bucket', async () => {
    db.tables.profiles = []
    await removeOwnedAvatars(client(), [gone(U1), gone(U2)])
    expect(removed).toEqual([['user-uploads', `avatars/${U1}-1700000000000.jpg`, `avatars/${U2}-1700000000000.jpg`]])
  })

  it('keeps a photo another profile still shows', async () => {
    db.tables.profiles = [{ id: U3, avatar_url: own(U1) }]
    await removeOwnedAvatars(client(), [gone(U1), gone(U2)])
    expect(removed).toEqual([['user-uploads', `avatars/${U2}-1700000000000.jpg`]])
  })

  it('keeps every photo when the in-use check fails', async () => {
    db.failTable = 'profiles'
    await removeOwnedAvatars(client(), [gone(U1)])
    expect(removed).toEqual([])
    expect(console.error).toHaveBeenCalled()
  })

  it('does nothing for an empty list', async () => {
    await removeOwnedAvatars(client(), [])
    expect(removed).toEqual([])
  })

  it('logs a storage error and never throws', async () => {
    db.tables.profiles = []
    storageError = { message: 'boom' }
    await expect(removeOwnedAvatars(client(), [gone(U1)])).resolves.toBeUndefined()
    expect(console.error).toHaveBeenCalled()
  })

  it('logs a thrown storage call and never throws', async () => {
    db.tables.profiles = []
    storageThrows = true
    await expect(removeOwnedAvatars(client(), [gone(U1)])).resolves.toBeUndefined()
    expect(console.error).toHaveBeenCalled()
  })
})
