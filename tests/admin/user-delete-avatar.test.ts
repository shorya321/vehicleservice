/**
 * Every path that deletes a user also removes that user's profile photo (vendor audit #6).
 * The photo is read before the delete, because the cascade removes the profile row that
 * names it, and removed only once the delete has succeeded: a refused or failed delete
 * leaves the photo where it is.
 */
import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let events: string[]
let failAuthFor: string[]

const ADMIN = 'admin-1'
const filterValue = (q: FakeQuery, col: string): unknown => q.filters.find(([, c]) => c === col)?.[2]

function respond(q: FakeQuery): { data: unknown; error: unknown; count?: number } {
  if (q.table === 'profiles' && q.columns === 'id') return { data: [{ id: 'other-admin' }], error: null }
  if (q.table === 'profiles') {
    const role = filterValue(q, 'id') === ADMIN ? 'admin' : 'customer'
    return { data: { role, email: 'customer@example.invalid' }, error: null }
  }
  if (q.table === 'vendor_direct_bookings' && filterValue(q, 'created_by') === 'blocked-1') {
    return { data: null, error: null, count: 2 }
  }
  return { data: null, error: null, count: 0 }
}

const fake = () => makeFakeClient(respond, calls, ADMIN)

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => fake() }))
jest.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    ...fake(),
    auth: {
      admin: {
        deleteUser: async (id: string) => {
          events.push(`auth:${id}`)
          return { error: failAuthFor.includes(id) ? { message: 'Database error deleting user' } : null }
        },
      },
    },
  }),
}))
jest.mock('@/lib/vehicles/server-storage', () => ({
  getVehicleImageUrlsForUsers: async () => new Map(),
  removeVehicleImages: async () => undefined,
}))
jest.mock('@/lib/storage/avatar-cleanup', () => ({
  getOwnedAvatars: async (_client: unknown, ids: string[]) => {
    events.push(`collect:${ids.join(',')}`)
    return ids.map((userId) => ({ userId, url: `url-${userId}`, path: `avatars/${userId}-1.jpg` }))
  },
  removeOwnedAvatars: async (_client: unknown, avatars: Array<{ userId: string }>) => {
    events.push(`remove:${avatars.map((a) => a.userId).join(',')}`)
  },
}))
jest.mock('next/cache', () => ({ revalidatePath: () => undefined }))
jest.mock('@/app/admin/(shell)/users/actions/user-activity.actions', () => ({ logUserActivity: async () => undefined }))

import { deleteUser } from '@/app/admin/(shell)/users/actions/user-delete.actions'
import { bulkDeleteUsers } from '@/app/admin/(shell)/users/actions/user-bulk.actions'

beforeEach(() => {
  calls = []
  events = []
  failAuthFor = []
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => jest.restoreAllMocks())

describe('deleteUser', () => {
  it('reads the photo before the delete and removes it after', async () => {
    await expect(deleteUser('user-1')).resolves.toEqual({ success: true })
    expect(events).toEqual(['collect:user-1', 'auth:user-1', 'remove:user-1'])
  })

  it('keeps the photo when the delete fails', async () => {
    failAuthFor = ['user-1']
    expect(await deleteUser('user-1')).toHaveProperty('error')
    expect(events.filter((e) => e.startsWith('remove:'))).toEqual([])
  })

  it('touches no photo when the delete is refused', async () => {
    expect(await deleteUser('blocked-1')).toHaveProperty('error')
    expect(events).toEqual([])
  })

  it('touches no photo when an admin tries to delete themselves', async () => {
    await deleteUser(ADMIN)
    expect(events).toEqual([])
  })
})

describe('bulkDeleteUsers', () => {
  it('removes only the photos of users actually deleted', async () => {
    failAuthFor = ['user-2']
    const result = await bulkDeleteUsers(['user-1', 'user-2', 'blocked-1', 'user-3'])
    expect(result.deletedCount).toBe(2)
    expect(events[0]).toBe('collect:user-1,user-2,blocked-1,user-3')
    expect(events.at(-1)).toBe('remove:user-1,user-3')
  })

  it('never reads or removes the signed-in admin\'s photo', async () => {
    await bulkDeleteUsers([ADMIN, 'user-1'])
    expect(events[0]).toBe('collect:user-1')
    expect(events.at(-1)).toBe('remove:user-1')
  })

  it('removes no photo when nobody was deleted', async () => {
    failAuthFor = ['user-1']
    expect(await bulkDeleteUsers(['user-1'])).toHaveProperty('error')
    expect(events.filter((e) => e.startsWith('remove:') && e !== 'remove:')).toEqual([])
  })
})
