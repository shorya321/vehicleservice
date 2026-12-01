/**
 * Admin and vendor password change must verify the current password first.
 *
 * Before this, updatePassword ignored `currentPassword` and called updateUser
 * straight away, so anyone holding a logged-in admin or vendor session could set a
 * new password and lock the owner out. Same fix as the customer account action.
 *
 * Pinned for both portals:
 * 1. The form's rules are enforced server-side (blank current, short new).
 * 2. A wrong current password is refused and updateUser is never called.
 * 3. Verification runs on an isolated, non-persisting client, so it cannot
 *    overwrite the caller's session cookies.
 * 4. A correct current password reaches updateUser with the new password.
 */

jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

const createClient = jest.fn()
jest.mock('@/lib/supabase/server', () => ({ createClient: () => createClient() }))

const signInWithPassword = jest.fn()
const createIsolatedClient = jest.fn()
jest.mock('@supabase/supabase-js', () => ({
  createClient: (...args: unknown[]) => createIsolatedClient(...args),
}))

import { updatePassword as adminUpdatePassword } from '@/app/admin/(shell)/profile/actions'
import { updatePassword as vendorUpdatePassword } from '@/app/vendor/account/actions'

type UpdatePassword = (current: string, next: string) => Promise<{ error?: string }>

const EMAIL = 'staff@example.com'

function mockSession(user: { id: string; email?: string } | null = { id: 'user-1', email: EMAIL }): jest.Mock {
  const updateUser = jest.fn().mockResolvedValue({ error: null })
  createClient.mockResolvedValue({
    auth: { getUser: jest.fn().mockResolvedValue({ data: { user } }), updateUser },
  })
  return updateUser
}

const portals: Array<[string, UpdatePassword]> = [
  ['admin', adminUpdatePassword],
  ['vendor', vendorUpdatePassword],
]

describe.each(portals)('%s updatePassword', (_portal, updatePassword) => {
  // jest.config resets every mock between tests, so implementations are set here.
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined)
    createIsolatedClient.mockImplementation(() => ({ auth: { signInWithPassword } }))
  })

  it('refuses a blank current password without touching auth', async () => {
    const updateUser = mockSession()
    expect(await updatePassword('', 'newpass1')).toEqual({ error: 'Current password is required' })
    expect(signInWithPassword).not.toHaveBeenCalled()
    expect(updateUser).not.toHaveBeenCalled()
  })

  it('refuses a new password shorter than the form minimum', async () => {
    const updateUser = mockSession()
    expect(await updatePassword('oldpass1', '12345')).toEqual({
      error: 'Password must be at least 6 characters',
    })
    expect(updateUser).not.toHaveBeenCalled()
  })

  it('refuses when there is no signed-in user', async () => {
    const updateUser = mockSession(null)
    expect(await updatePassword('oldpass1', 'newpass1')).toEqual({ error: 'Unauthorized' })
    expect(updateUser).not.toHaveBeenCalled()
  })

  it('refuses a wrong current password and never calls updateUser', async () => {
    const updateUser = mockSession()
    signInWithPassword.mockResolvedValue({ error: { message: 'Invalid login credentials' } })
    expect(await updatePassword('wrongpass', 'newpass1')).toEqual({
      error: 'Current password is incorrect',
    })
    expect(signInWithPassword).toHaveBeenCalledWith({ email: EMAIL, password: 'wrongpass' })
    expect(updateUser).not.toHaveBeenCalled()
  })

  it('verifies on an isolated client that does not persist a session', async () => {
    mockSession()
    signInWithPassword.mockResolvedValue({ error: null })
    await updatePassword('oldpass1', 'newpass1')
    expect(createIsolatedClient).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { auth: { persistSession: false, autoRefreshToken: false } },
    )
  })

  it('changes the password when the current one is correct', async () => {
    const updateUser = mockSession()
    signInWithPassword.mockResolvedValue({ error: null })
    expect(await updatePassword('oldpass1', 'newpass1')).toEqual({})
    expect(updateUser).toHaveBeenCalledWith({ password: 'newpass1' })
  })

  it('reports a failed update', async () => {
    const updateUser = mockSession()
    updateUser.mockResolvedValue({ error: { message: 'weak password' } })
    signInWithPassword.mockResolvedValue({ error: null })
    expect(await updatePassword('oldpass1', 'newpass1')).toEqual({ error: 'Failed to update password' })
  })
})
