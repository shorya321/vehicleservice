/**
 * Customer login for an account whose email was never confirmed. Supabase
 * answers "Email not confirmed", which left the customer with no next step.
 * Since b9b05cfd a used reset link also confirms the email, so the message
 * now points at both ways out. Every other error passes through unchanged.
 */

let authResult: { data: { user: null }; error: { message: string; code?: string } | null }

jest.mock('next/navigation', () => ({ redirect: () => {} }))
jest.mock('@/lib/supabase/server-actions', () => ({
  createServerActionClient: async () => ({
    auth: { signInWithPassword: async () => authResult, signOut: async () => ({}) },
  }),
}))

import { userLogin } from '@/app/(auth)/login/actions'
import { EMAIL_NOT_CONFIRMED_MESSAGE } from '@/app/(auth)/login/login-messages'

describe('userLogin with an unconfirmed email', () => {
  it('explains how to confirm, matched by the error code', async () => {
    authResult = { data: { user: null }, error: { message: 'Email not confirmed', code: 'email_not_confirmed' } }
    expect(await userLogin('a@test.dev', 'pw')).toEqual({ error: EMAIL_NOT_CONFIRMED_MESSAGE })
  })

  it('is short, plain and names both ways to confirm', () => {
    expect(EMAIL_NOT_CONFIRMED_MESSAGE.length).toBeLessThanOrEqual(110)
    expect(EMAIL_NOT_CONFIRMED_MESSAGE).toMatch(/confirm/i)
    expect(EMAIL_NOT_CONFIRMED_MESSAGE).toMatch(/Forgot password/)
    // House copy rule: no em/en dashes, ellipses or curly quotes.
    expect(EMAIL_NOT_CONFIRMED_MESSAGE).not.toMatch(/[–—…‘’“”]/)
  })

  it('passes every other sign-in error through unchanged', async () => {
    authResult = { data: { user: null }, error: { message: 'Invalid login credentials', code: 'invalid_credentials' } }
    expect(await userLogin('a@test.dev', 'pw')).toEqual({ error: 'Invalid login credentials' })
  })
})
