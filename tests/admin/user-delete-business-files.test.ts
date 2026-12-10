/**
 * Deleting the owner of an empty business deletes the business too, and that left its
 * logo and favicon in storage for good (vendor audit #6). The business folder is now
 * removed right after the business row is deleted, and never when the delete was refused
 * or failed.
 */
import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let events: string[]
let tenantBookings: number
let accountDeleteError: { code?: string; message: string } | null

const ADMIN = 'admin-1'
const OWNER = 'owner-1'
const ACCOUNT = '11111111-1111-4111-8111-111111111111'
const filterValue = (q: FakeQuery, col: string): unknown => q.filters.find(([, c]) => c === col)?.[2]

function respond(q: FakeQuery): { data: unknown; error: unknown; count?: number } {
  if (q.table === 'profiles' && q.columns === 'id') return { data: [{ id: 'other-admin' }], error: null }
  if (q.table === 'profiles') {
    const role = filterValue(q, 'id') === ADMIN ? 'admin' : 'business'
    return { data: { role, email: 'owner@example.invalid' }, error: null }
  }
  if (q.table === 'business_users' && q.columns === 'id, role, business_account_id') {
    return { data: { id: 'bu-1', role: 'owner', business_account_id: ACCOUNT }, error: null }
  }
  if (q.table === 'business_accounts' && q.op === 'delete') {
    events.push(`delete:${filterValue(q, 'id')}`)
    return { data: null, error: accountDeleteError }
  }
  if (q.table === 'business_accounts') return { data: { business_name: 'AUDIT' }, error: null }
  if (q.table === 'business_bookings') return { data: null, error: null, count: tenantBookings }
  if (q.table === 'vendor_applications') return { data: null, error: null }
  return { data: null, error: null, count: 0 }
}

const fake = () => makeFakeClient(respond, calls, ADMIN)

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => fake() }))
jest.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    ...fake(),
    auth: { admin: { deleteUser: async (id: string) => (events.push(`auth:${id}`), { error: null }) } },
  }),
}))
jest.mock('@/lib/vehicles/server-storage', () => ({
  getVehicleImageUrlsForUsers: async () => new Map(),
  removeVehicleImages: async () => undefined,
}))
jest.mock('@/lib/storage/avatar-cleanup', () => ({
  getOwnedAvatars: async () => [],
  removeOwnedAvatars: async () => undefined,
}))
jest.mock('@/lib/storage/business-files-cleanup', () => ({
  removeDeletedBusinessFiles: async (_client: unknown, id: string) => {
    events.push(`files:${id}`)
  },
}))
jest.mock('next/cache', () => ({ revalidatePath: () => undefined }))
jest.mock('@/app/admin/(shell)/users/actions/user-activity.actions', () => ({ logUserActivity: async () => undefined }))

import { deleteUser } from '@/app/admin/(shell)/users/actions/user-delete.actions'
import { bulkDeleteUsers } from '@/app/admin/(shell)/users/actions/user-bulk.actions'

beforeEach(() => {
  calls = []
  events = []
  tenantBookings = 0
  accountDeleteError = null
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => jest.restoreAllMocks())

it('removes the business folder right after the empty business is deleted', async () => {
  await expect(deleteUser(OWNER)).resolves.toEqual({ success: true })
  expect(events).toEqual([`delete:${ACCOUNT}`, `files:${ACCOUNT}`, `auth:${OWNER}`])
})

it('bulk delete does the same', async () => {
  await bulkDeleteUsers([OWNER])
  expect(events).toEqual([`delete:${ACCOUNT}`, `files:${ACCOUNT}`, `auth:${OWNER}`])
})

it('touches no file when the business still holds bookings and the delete is refused', async () => {
  tenantBookings = 4
  expect(await deleteUser(OWNER)).toHaveProperty('error')
  expect(events).toEqual([])
})

it('touches no file when the business delete fails', async () => {
  accountDeleteError = { code: '57014', message: 'timeout' }
  expect(await deleteUser(OWNER)).toHaveProperty('error')
  expect(events).toEqual([`delete:${ACCOUNT}`])
})
