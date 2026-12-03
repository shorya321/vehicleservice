/**
 * Admin > Users > Add User with "Send password reset link via email".
 *
 * createUser asked Supabase for its own recovery email, redirecting to
 * /reset-password. That page only accepts our ?token= links, so the new user
 * landed on "link expired" and never got a way to set a password (the same
 * fault faac86cd fixed for "Send Password Reset"). The form still said "A
 * password reset link has been sent".
 *
 * Now it sends our own reset email (deliverPasswordReset). Creating the user
 * never fails because of the email, but the result says whether it went out.
 */

jest.mock('next/cache', () => ({ revalidatePath: () => {} }))

const resetPasswordForEmail = jest.fn()
const deliverPasswordReset = jest.fn()
const authCreateUser = jest.fn()

const client = {
  auth: {
    resetPasswordForEmail: (...args: unknown[]) => resetPasswordForEmail(...args),
    admin: {
      createUser: (...args: unknown[]) => authCreateUser(...args),
      deleteUser: async () => ({ error: null }),
    },
  },
  from: () => ({ upsert: async () => ({ error: null }) }),
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => client }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => client }))
jest.mock('@/app/admin/(shell)/users/password-reset-delivery', () => ({
  deliverPasswordReset: (...args: unknown[]) => deliverPasswordReset(...args),
}))

import { createUser } from '@/app/admin/(shell)/users/actions/user-crud.actions'
import type { CreateUserData, PasswordOption } from '@/lib/types/user'

const NEW_ID = 'new-user-1'

function input(password_option: PasswordOption, overrides: Partial<CreateUserData> = {}): CreateUserData {
  return {
    email: 'New.Person@Test.dev',
    full_name: 'New Person',
    phone: '+971 50 123 4567',
    role: 'customer',
    status: 'active',
    password_option,
    password: password_option === 'custom' ? 'Testpass123!' : undefined,
    ...overrides,
  } as CreateUserData
}

beforeEach(() => {
  resetPasswordForEmail.mockReset()
  deliverPasswordReset.mockReset().mockResolvedValue({})
  // Supabase stores the login email in lower case.
  authCreateUser.mockReset().mockImplementation(async ({ email }: { email: string }) => ({
    data: { user: { id: NEW_ID, email: email.toLowerCase() } },
    error: null,
  }))
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

describe('createUser with a reset link', () => {
  it('sends our own reset email, not Supabase recovery', async () => {
    const result = await createUser(input('reset_link'))
    expect(result).toMatchObject({ success: true, userId: NEW_ID, passwordOption: 'reset_link', resetLinkSent: true })
    expect(resetPasswordForEmail).not.toHaveBeenCalled()
    expect(deliverPasswordReset).toHaveBeenCalledTimes(1)
    expect(deliverPasswordReset.mock.calls[0][1]).toEqual({ email: 'new.person@test.dev', full_name: 'New Person' })
  })

  it('keeps the account unconfirmed until the link is used', async () => {
    await createUser(input('reset_link'))
    expect(authCreateUser.mock.calls[0][0]).toMatchObject({ email_confirm: false })
  })

  it('still creates the user when the email fails, and says it was not sent', async () => {
    deliverPasswordReset.mockResolvedValue({ error: 'Could not send the password reset email. Please try again.' })
    const result = await createUser(input('reset_link'))
    expect(result).toMatchObject({ success: true, userId: NEW_ID, resetLinkSent: false })
    expect(result.error).toBeUndefined()
  })
})

describe.each<PasswordOption>(['generate', 'custom'])('createUser with %s password', (option) => {
  it('sends no reset email and stays confirmed', async () => {
    const result = await createUser(input(option))
    expect(result).toMatchObject({ success: true })
    expect(deliverPasswordReset).not.toHaveBeenCalled()
    expect(resetPasswordForEmail).not.toHaveBeenCalled()
    expect(authCreateUser.mock.calls[0][0]).toMatchObject({ email_confirm: true })
  })
})
