/**
 * An owner removing a team member deletes that member's login, and with it the profile
 * row naming their photo. The photo stayed in storage for good (vendor audit #6). It is
 * now read before the delete and removed only once the delete has succeeded.
 */
import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let events: string[]
let authError: { message: string } | null
let bookings: number

const ACCOUNT = '22222222-2222-4222-8222-222222222222'
const MEMBER = '33333333-3333-4333-8333-333333333333'
const MEMBER_AUTH = '44444444-4444-4444-8444-444444444444'

function respond(q: FakeQuery): { data: unknown; error: unknown; count?: number } {
  if (q.table === 'business_users') {
    return {
      data: {
        id: MEMBER,
        business_account_id: ACCOUNT,
        role: 'staff',
        auth_user_id: MEMBER_AUTH,
        email: 'staff@example.invalid',
        full_name: 'AUDIT Staff',
        created_at: '2026-12-01T00:00:00Z',
      },
      error: null,
    }
  }
  if (q.table === 'business_bookings') return { data: null, error: null, count: bookings }
  return { data: null, error: null }
}

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    ...makeFakeClient(respond, calls),
    auth: {
      admin: {
        deleteUser: async (id: string) => {
          events.push(`auth:${id}`)
          return { error: authError }
        },
      },
    },
  }),
}))
jest.mock('@/lib/business/api-utils', () => {
  const actual = jest.requireActual('@/lib/business/api-utils')
  return {
    ...actual,
    requireBusinessOwner:
      (handler: (request: Request, user: unknown) => Promise<Response>) => (request: Request) =>
        handler(request, {
          userId: 'owner-auth',
          businessId: 'owner-bu',
          businessAccountId: ACCOUNT,
          role: 'owner',
        }),
  }
})
jest.mock('@/lib/business/activity/log', () => ({ activityLogger: () => async () => undefined }))
jest.mock('@/lib/storage/avatar-cleanup', () => ({
  getOwnedAvatars: async (_client: unknown, ids: string[]) => {
    events.push(`collect:${ids.join(',')}`)
    return ids.map((userId) => ({ userId, url: `url-${userId}`, path: `avatars/${userId}-1.jpg` }))
  },
  removeOwnedAvatars: async (_client: unknown, avatars: Array<{ userId: string }>) => {
    events.push(`remove:${avatars.map((a) => a.userId).join(',')}`)
  },
}))

import { DELETE } from '@/app/api/business/team/route'

const remove = () =>
  (DELETE as unknown as (r: Request) => Promise<Response>)(
    new Request(`https://example.com/api/business/team?member_id=${MEMBER}`, { method: 'DELETE' })
  )

beforeEach(() => {
  calls = []
  events = []
  authError = null
  bookings = 0
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => jest.restoreAllMocks())

it('reads the member photo before the delete and removes it after', async () => {
  expect((await remove()).status).toBe(200)
  expect(events).toEqual([`collect:${MEMBER_AUTH}`, `auth:${MEMBER_AUTH}`, `remove:${MEMBER_AUTH}`])
})

it('keeps the photo when the delete fails', async () => {
  authError = { message: 'boom' }
  expect((await remove()).status).toBe(500)
  expect(events.some((e) => e.startsWith('remove:'))).toBe(false)
})

it('touches no photo when the member still has bookings', async () => {
  bookings = 3
  expect((await remove()).status).toBe(409)
  expect(events).toEqual([])
})
