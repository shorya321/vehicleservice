/**
 * Deleting a user runs several checks before it destroys anything: what the user is
 * still linked to, whether they own a business, and what that business still holds.
 * Each check used to read a failed query as "nothing found", so one timeout was enough
 * to delete a business with its wallet history, or a customer's bookings ahead of a
 * user delete that then failed anyway. A failed check must refuse and delete nothing.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let failing: Array<(q: FakeQuery) => boolean>
let deleteAuthUser: jest.Mock

const ADMIN = 'admin-1'
const USER = 'user-1'
const ACCOUNT = 'acct-1'
const timeout = { code: '57014', message: 'canceling statement due to statement timeout' }

const filterValue = (q: FakeQuery, col: string): unknown => q.filters.find(([, c]) => c === col)?.[2]

function respond(q: FakeQuery): { data: unknown; error: unknown; count?: number } {
  if (failing.some((match) => match(q))) return { data: null, error: timeout }
  if (q.table === 'profiles' && q.columns === 'id') return { data: [{ id: 'other-admin' }], error: null }
  if (q.table === 'profiles') {
    const role = filterValue(q, 'id') === ADMIN ? 'admin' : 'business'
    return { data: { role, email: 'owner@example.invalid' }, error: null }
  }
  if (q.table === 'business_users' && q.columns === 'id, role, business_account_id') {
    return { data: { id: 'bu-1', role: 'owner', business_account_id: ACCOUNT }, error: null }
  }
  if (q.table === 'business_accounts' && q.op === 'select') return { data: { business_name: 'AUDIT' }, error: null }
  if (q.table === 'vendor_applications') return { data: null, error: null }
  // No other members, no blockers, and an empty tenant.
  return { data: null, error: null, count: 0 }
}

const fake = () => makeFakeClient(respond, calls, ADMIN)

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: jest.fn() }))
jest.mock('@/lib/vehicles/server-storage', () => ({
  getVehicleImageUrlsForUsers: jest.fn(async () => new Map()),
  removeVehicleImages: jest.fn(),
}))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

import { createClient } from '@/lib/supabase/server'
import { getVehicleImageUrlsForUsers } from '@/lib/vehicles/server-storage'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  cleanupBusinessData,
  deleteUser,
  findDeletionBlockers,
} from '@/app/admin/(shell)/users/actions/user-delete.actions'
import { bulkDeleteUsers } from '@/app/admin/(shell)/users/actions/user-bulk.actions'

const admin = () => fake() as unknown as SupabaseClient
const destroyed = () => calls.filter((c) => c.op === 'delete')

const BUSINESS_CHECK_FAILED =
  "Could not check this user's business account. Nothing was deleted. Please try again."
const BLOCKER_CHECK_FAILED =
  'Could not check what this user is still linked to. Nothing was deleted. Please try again.'

beforeEach(() => {
  calls = []
  failing = []
  deleteAuthUser = jest.fn(async () => ({ error: null }))
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  ;(getVehicleImageUrlsForUsers as jest.Mock).mockResolvedValue(new Map())
  ;(createClient as jest.Mock).mockResolvedValue(fake())
  ;(createAdminClient as jest.Mock).mockImplementation(() => ({
    ...fake(),
    auth: { admin: { deleteUser: deleteAuthUser } },
  }))
})

afterEach(() => jest.restoreAllMocks())

describe('cleanupBusinessData refuses when a check fails', () => {
  it.each(['wallet_transactions', 'business_bookings', 'business_quotations'])(
    'a failed %s count keeps the business',
    async (table) => {
      failing = [(q) => q.table === table]
      await expect(cleanupBusinessData(admin(), USER)).resolves.toEqual({ error: BUSINESS_CHECK_FAILED })
      expect(destroyed()).toHaveLength(0)
    }
  )

  it('a failed membership lookup keeps the business', async () => {
    failing = [(q) => q.table === 'business_users' && q.columns === 'id, role, business_account_id']
    await expect(cleanupBusinessData(admin(), USER)).resolves.toEqual({ error: BUSINESS_CHECK_FAILED })
    expect(destroyed()).toHaveLength(0)
  })

  it('a failed role lookup refuses', async () => {
    failing = [(q) => q.table === 'profiles' && q.columns === 'role']
    await expect(cleanupBusinessData(admin(), USER)).resolves.toEqual({ error: BUSINESS_CHECK_FAILED })
    expect(destroyed()).toHaveLength(0)
  })

  it('a failed email fallback lookup refuses', async () => {
    const realRespond = respond
    failing = [(q) => q.table === 'business_accounts' && q.columns === 'id']
    // No membership row, so the email fallback runs and its lookup fails.
    calls = []
    const client = makeFakeClient(
      (q) =>
        q.table === 'business_users' && q.columns === 'id, role, business_account_id'
          ? { data: null, error: null }
          : realRespond(q),
      calls,
      ADMIN
    ) as unknown as SupabaseClient
    await expect(cleanupBusinessData(client, USER)).resolves.toEqual({ error: BUSINESS_CHECK_FAILED })
    expect(destroyed()).toHaveLength(0)
  })

  it('still deletes an empty business when every check succeeds', async () => {
    await expect(cleanupBusinessData(admin(), USER)).resolves.toEqual({})
    expect(destroyed().map((c) => c.table)).toEqual(['business_accounts'])
  })
})

describe('findDeletionBlockers reports a failed check', () => {
  it.each([
    ['created direct bookings', (q: FakeQuery) => q.table === 'vendor_direct_bookings' && filterValue(q, 'created_by') !== undefined],
    ['vendor application', (q: FakeQuery) => q.table === 'vendor_applications'],
    ['site settings', (q: FakeQuery) => q.table === 'site_settings'],
  ])('returns null when the %s check fails', async (_label, match) => {
    failing = [match]
    await expect(findDeletionBlockers(admin(), USER)).resolves.toBeNull()
  })

  it('returns an empty list when nothing blocks', async () => {
    await expect(findDeletionBlockers(admin(), USER)).resolves.toEqual([])
  })
})

describe('deleteUser and bulkDeleteUsers delete nothing when a check fails', () => {
  const blockerFails = (q: FakeQuery) => q.table === 'site_settings'

  it('deleteUser refuses before deleting bookings', async () => {
    failing = [blockerFails]
    await expect(deleteUser(USER)).resolves.toEqual({ error: BLOCKER_CHECK_FAILED })
    expect(destroyed()).toHaveLength(0)
    expect(deleteAuthUser).not.toHaveBeenCalled()
  })

  it('deleteUser refuses when the business check fails', async () => {
    failing = [(q) => q.table === 'wallet_transactions']
    await expect(deleteUser(USER)).resolves.toEqual({ error: BUSINESS_CHECK_FAILED })
    expect(destroyed()).toHaveLength(0)
    expect(deleteAuthUser).not.toHaveBeenCalled()
  })

  it('bulkDeleteUsers skips the user and reports why', async () => {
    failing = [blockerFails]
    await expect(bulkDeleteUsers([USER])).resolves.toEqual({ error: BLOCKER_CHECK_FAILED })
    expect(destroyed()).toHaveLength(0)
    expect(deleteAuthUser).not.toHaveBeenCalled()
  })

  it('deleteUser still succeeds when every check passes', async () => {
    await expect(deleteUser(USER)).resolves.toEqual({ success: true })
    expect(deleteAuthUser).toHaveBeenCalledWith(USER)
  })
})
