/**
 * updateUserStatus had no admin check: any signed-in caller could invoke the
 * server action. RLS stopped writes to other rows, but a user could reset
 * their own status. The bulk version always checked; the single one now does.
 */
let isAdmin = true
const updates: Array<{ id: string; status: string }> = []

jest.mock('next/cache', () => ({ revalidatePath: () => {} }))
jest.mock('@/lib/auth/admin-action', () => ({
  requireAdminAction: async () => (isAdmin ? { userId: 'admin-1' } : { error: 'Only admins can do that.' }),
}))
jest.mock('@/app/admin/(shell)/users/actions/user-activity.actions', () => ({ logUserActivity: async () => {} }))
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => ({
      update: (values: { status: string }) => ({
        eq: async (_col: string, id: string) => {
          updates.push({ id, status: values.status })
          return { error: null }
        },
      }),
    }),
  }),
}))

import { updateUserStatus } from '@/app/admin/(shell)/users/actions/user-status.actions'

const USER = '00000000-0000-0000-0000-0000000000c1'

beforeEach(() => {
  isAdmin = true
  updates.length = 0
})

describe('updateUserStatus', () => {
  it('refuses a non-admin and writes nothing', async () => {
    isAdmin = false
    expect(await updateUserStatus(USER, 'active')).toEqual({ error: 'Only admins can do that.' })
    expect(updates).toHaveLength(0)
  })

  it('rejects an unknown status', async () => {
    const result = await updateUserStatus(USER, 'superuser' as never)
    expect(result).toEqual({ error: 'Invalid status' })
    expect(updates).toHaveLength(0)
  })

  it('updates the status for an admin', async () => {
    expect(await updateUserStatus(USER, 'suspended')).toEqual({ success: true })
    expect(updates).toEqual([{ id: USER, status: 'suspended' }])
  })
})
