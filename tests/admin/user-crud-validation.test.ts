/**
 * Admin > Users create/edit validation.
 *
 * - Email: required, valid, stored trimmed.
 * - Full name: required, 2-100 characters after trimming, stored trimmed.
 * - Phone: required for admin, customer and vendor. Business-role users stay
 *   optional (their company phone lives on the business account), but a value
 *   given must be valid.
 * - Vendor business phone/email: optional, valid when given.
 *
 * Validation runs before anything is written, so a refused create never leaves an
 * auth user behind. On edit the login email is changed first: if that fails
 * nothing else is saved, and if the profile save fails afterwards the old email is
 * put back.
 */

jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

const createClient = jest.fn()
const createAdminClient = jest.fn()
jest.mock('@/lib/supabase/server', () => ({ createClient: () => createClient() }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => createAdminClient() }))

import { createUser, updateUser } from '@/app/admin/(shell)/users/actions/user-crud.actions'
import type { CreateUserData, UserFormData, UserRole } from '@/lib/types/user'

const USER_ID = 'user-1'
const CURRENT_EMAIL = 'user@example.com'
const PHONE_ERROR = 'Enter a valid phone number'
const BUSINESS_PHONE_ERROR = 'Enter a valid business phone number'
const EMAIL_REQUIRED = 'Email is required'
const EMAIL_INVALID = 'Enter a valid email address'
const NAME_REQUIRED = 'Full name is required'
const NAME_SHORT = 'Full name must be at least 2 characters'
const NAME_LONG = 'Full name must be 100 characters or fewer'
const BUSINESS_EMAIL_INVALID = 'Enter a valid business email address'
const EMAIL_TAKEN = 'That email is already used by another account'

interface Mocks {
  emailLookup: jest.Mock
  authCreateUser: jest.Mock
  authUpdateUserById: jest.Mock
  profileUpsert: jest.Mock
  profileUpdate: jest.Mock
  appInsert: jest.Mock
  appUpdate: jest.Mock
}

interface MockOptions {
  existingApp?: boolean
  profileUpdateError?: boolean
  /** Another profile already uses the requested email. */
  emailTaken?: boolean
}

/** One chainable table stub covering every call shape the two actions make. */
function table(mocks: Mocks, name: string, existingApp: boolean): Record<string, jest.Mock> {
  const single = jest.fn().mockResolvedValue(
    name === 'profiles'
      ? { data: { email: CURRENT_EMAIL, role: 'customer' }, error: null }
      : { data: existingApp ? { id: 'app-1' } : null, error: null },
  )
  const selectChain = { eq: jest.fn(() => ({ single })), single, ilike: mocks.emailLookup }
  return {
    select: jest.fn(() => selectChain),
    upsert: mocks.profileUpsert,
    update: name === 'profiles' ? mocks.profileUpdate : mocks.appUpdate,
    insert: mocks.appInsert,
  }
}

function mockSupabase({ existingApp = false, profileUpdateError = false, emailTaken = false }: MockOptions = {}): Mocks {
  const okEq = () => ({ eq: jest.fn().mockResolvedValue({ error: null }) })
  const mocks: Mocks = {
    emailLookup: jest.fn(() => ({
      neq: () => ({
        limit: jest.fn().mockResolvedValue({ data: emailTaken ? [{ id: 'other-user' }] : [], error: null }),
      }),
    })),
    authCreateUser: jest.fn().mockResolvedValue({ data: { user: { id: USER_ID } }, error: null }),
    authUpdateUserById: jest.fn().mockResolvedValue({ data: {}, error: null }),
    profileUpsert: jest.fn().mockResolvedValue({ error: null }),
    profileUpdate: jest.fn(() => ({
      eq: jest.fn().mockResolvedValue({ error: profileUpdateError ? { message: 'boom' } : null }),
    })),
    appInsert: jest.fn(() => {
      const result = Promise.resolve({ error: null })
      return Object.assign(result, {
        select: () => ({ single: jest.fn().mockResolvedValue({ data: { id: 'app-1' }, error: null }) }),
      })
    }),
    appUpdate: jest.fn(okEq),
  }
  const client = {
    auth: {
      admin: {
        createUser: mocks.authCreateUser,
        deleteUser: jest.fn(),
        updateUserById: mocks.authUpdateUserById,
      },
    },
    from: jest.fn((name: string) => table(mocks, name, existingApp)),
  }
  createAdminClient.mockReturnValue(client)
  createClient.mockResolvedValue(client)
  return mocks
}

const form = (role: UserRole, overrides: Partial<UserFormData> = {}): UserFormData => ({
  email: CURRENT_EMAIL,
  full_name: 'Test User',
  phone: '+971 50 123 4567',
  role,
  status: 'active',
  ...(role === 'vendor'
    ? { business_profile: { business_name: 'Test Co', business_phone: '' } }
    : {}),
  ...overrides,
})

const create = (data: UserFormData): Promise<{ error?: string }> =>
  createUser({ ...data, password: 'Testpass123!', password_option: 'custom' } as CreateUserData)

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe.each<[string, unknown, string]>([
  ['blank email', '', EMAIL_REQUIRED],
  ['spaces-only email', '   ', EMAIL_REQUIRED],
  ['missing email', undefined, EMAIL_REQUIRED],
  ['malformed email', 'not-an-email', EMAIL_INVALID],
  ['blank name', { full_name: '' }, NAME_REQUIRED],
  ['spaces-only name', { full_name: '   ' }, NAME_REQUIRED],
  ['missing name', { full_name: undefined }, NAME_REQUIRED],
  ['one-character name', { full_name: ' A ' }, NAME_SHORT],
  ['101-character name', { full_name: 'a'.repeat(101) }, NAME_LONG],
])('%s', (_label, value, message) => {
  const overrides = (
    typeof value === 'object' && value !== null ? value : { email: value }
  ) as Partial<UserFormData>

  it('createUser refuses it and creates nothing', async () => {
    const mocks = mockSupabase()
    expect(await create(form('customer', overrides))).toEqual({ error: message })
    expect(mocks.authCreateUser).not.toHaveBeenCalled()
    expect(mocks.profileUpsert).not.toHaveBeenCalled()
  })

  it('updateUser refuses it and writes nothing', async () => {
    const mocks = mockSupabase()
    expect(await updateUser(USER_ID, form('customer', overrides))).toEqual({ error: message })
    expect(mocks.authUpdateUserById).not.toHaveBeenCalled()
    expect(mocks.profileUpdate).not.toHaveBeenCalled()
  })
})

describe('trimming', () => {
  it('createUser stores a trimmed email and name', async () => {
    const mocks = mockSupabase()
    const result = await create(form('customer', { email: '  new@example.com ', full_name: '  Jane Doe  ' }))
    expect(result.error).toBeUndefined()
    expect(mocks.authCreateUser).toHaveBeenCalledWith(expect.objectContaining({ email: 'new@example.com' }))
    expect(mocks.profileUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'new@example.com', full_name: 'Jane Doe' }),
    )
  })

  it('updateUser stores a trimmed name and does not treat padding as an email change', async () => {
    const mocks = mockSupabase()
    const result = await updateUser(USER_ID, form('customer', { email: ` ${CURRENT_EMAIL} `, full_name: ' Jane ' }))
    expect(result.error).toBeUndefined()
    expect(mocks.authUpdateUserById).not.toHaveBeenCalled()
    expect(mocks.profileUpdate).toHaveBeenCalledWith(expect.objectContaining({ full_name: 'Jane' }))
  })

  it('a case-only email difference is not an email change', async () => {
    const mocks = mockSupabase()
    expect((await updateUser(USER_ID, form('customer', { email: 'USER@example.com' }))).error).toBeUndefined()
    expect(mocks.authUpdateUserById).not.toHaveBeenCalled()
  })
})

describe('updateUser email change', () => {
  it('changes the login email before the profile and saves both', async () => {
    const mocks = mockSupabase()
    const result = await updateUser(USER_ID, form('customer', { email: 'new@example.com' }))
    expect(result.error).toBeUndefined()
    expect(mocks.authUpdateUserById).toHaveBeenCalledWith(USER_ID, { email: 'new@example.com' })
    expect(mocks.profileUpdate).toHaveBeenCalledWith(expect.objectContaining({ email: 'new@example.com' }))
    expect(mocks.authUpdateUserById.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.profileUpdate.mock.invocationCallOrder[0],
    )
  })

  it('a taken email saves nothing, touches no login, and says why', async () => {
    const mocks = mockSupabase({ emailTaken: true })
    const result = await updateUser(USER_ID, form('customer', { email: 'Taken@example.com', full_name: 'New Name' }))
    expect(result).toEqual({ error: EMAIL_TAKEN })
    expect(mocks.emailLookup).toHaveBeenCalledWith('email', 'taken@example.com')
    expect(mocks.authUpdateUserById).not.toHaveBeenCalled()
    expect(mocks.profileUpdate).not.toHaveBeenCalled()
  })

  it('escapes LIKE wildcards in the taken-email lookup', async () => {
    const mocks = mockSupabase()
    await updateUser(USER_ID, form('customer', { email: 'first_last@example.com' }))
    expect(mocks.emailLookup).toHaveBeenCalledWith('email', 'first\\_last@example.com')
  })

  it('an email_exists error from auth still reports the email as taken', async () => {
    const mocks = mockSupabase()
    mocks.authUpdateUserById.mockResolvedValue({ data: {}, error: { message: 'exists', code: 'email_exists' } })
    expect(await updateUser(USER_ID, form('customer', { email: 'new@example.com' }))).toEqual({ error: EMAIL_TAKEN })
    expect(mocks.profileUpdate).not.toHaveBeenCalled()
  })

  it('any other email failure saves nothing', async () => {
    const mocks = mockSupabase()
    mocks.authUpdateUserById.mockResolvedValue({ data: {}, error: { message: 'network' } })
    const result = await updateUser(USER_ID, form('customer', { email: 'new@example.com' }))
    expect(result).toEqual({ error: 'Failed to update email' })
    expect(mocks.profileUpdate).not.toHaveBeenCalled()
  })

  it('puts the old login email back when the profile save fails', async () => {
    const mocks = mockSupabase({ profileUpdateError: true })
    const result = await updateUser(USER_ID, form('customer', { email: 'new@example.com' }))
    expect(result).toEqual({ error: 'Failed to update user' })
    expect(mocks.authUpdateUserById).toHaveBeenNthCalledWith(1, USER_ID, { email: 'new@example.com' })
    expect(mocks.authUpdateUserById).toHaveBeenNthCalledWith(2, USER_ID, { email: CURRENT_EMAIL })
  })

  it('without an email change a failed profile save touches no login email', async () => {
    const mocks = mockSupabase({ profileUpdateError: true })
    expect(await updateUser(USER_ID, form('customer'))).toEqual({ error: 'Failed to update user' })
    expect(mocks.authUpdateUserById).not.toHaveBeenCalled()
  })
})

describe.each<UserRole>(['admin', 'customer', 'vendor'])('%s phone is required', (role) => {
  it.each(['', '   ', '123'])('createUser refuses phone %p and creates nothing', async (phone) => {
    const mocks = mockSupabase()
    expect(await create(form(role, { phone }))).toEqual({ error: PHONE_ERROR })
    expect(mocks.authCreateUser).not.toHaveBeenCalled()
    expect(mocks.profileUpsert).not.toHaveBeenCalled()
  })

  it('createUser refuses a missing phone', async () => {
    const mocks = mockSupabase()
    expect(await create(form(role, { phone: undefined }))).toEqual({ error: PHONE_ERROR })
    expect(mocks.authCreateUser).not.toHaveBeenCalled()
  })

  it.each(['', '123'])('updateUser refuses phone %p without writing', async (phone) => {
    const mocks = mockSupabase()
    expect(await updateUser(USER_ID, form(role, { phone }))).toEqual({ error: PHONE_ERROR })
    expect(mocks.profileUpdate).not.toHaveBeenCalled()
  })

  it('createUser stores a valid phone normalized', async () => {
    const mocks = mockSupabase()
    const result = await create(form(role))
    expect(result.error).toBeUndefined()
    expect(mocks.profileUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ phone: '+971501234567', role }),
    )
  })

  it('updateUser stores a valid phone normalized', async () => {
    const mocks = mockSupabase()
    const result = await updateUser(USER_ID, form(role))
    expect(result.error).toBeUndefined()
    expect(mocks.profileUpdate).toHaveBeenCalledWith(expect.objectContaining({ phone: '+971501234567' }))
  })
})

describe('business role phone stays optional', () => {
  it('createUser accepts a blank phone and stores null', async () => {
    const mocks = mockSupabase()
    const result = await create(form('business', { phone: '' }))
    expect(result.error).toBeUndefined()
    expect(mocks.profileUpsert).toHaveBeenCalledWith(expect.objectContaining({ phone: null }))
  })

  it('updateUser accepts a blank phone', async () => {
    const mocks = mockSupabase()
    expect((await updateUser(USER_ID, form('business', { phone: '' }))).error).toBeUndefined()
    expect(mocks.profileUpdate).toHaveBeenCalledWith(expect.objectContaining({ phone: null }))
  })

  it('still refuses a malformed phone', async () => {
    const mocks = mockSupabase()
    expect(await create(form('business', { phone: '123' }))).toEqual({ error: PHONE_ERROR })
    expect(mocks.authCreateUser).not.toHaveBeenCalled()
  })
})

describe('vendor business contact', () => {
  const vendor = (business_phone: string, business_email?: string): UserFormData =>
    form('vendor', { business_profile: { business_name: 'Test Co', business_phone, business_email } })

  it('createUser refuses a malformed business phone and creates nothing', async () => {
    const mocks = mockSupabase()
    expect(await create(vendor('abc'))).toEqual({ error: BUSINESS_PHONE_ERROR })
    expect(mocks.authCreateUser).not.toHaveBeenCalled()
  })

  it('updateUser refuses a malformed business phone without writing', async () => {
    const mocks = mockSupabase({ existingApp: true })
    expect(await updateUser(USER_ID, vendor('abc'))).toEqual({ error: BUSINESS_PHONE_ERROR })
    expect(mocks.profileUpdate).not.toHaveBeenCalled()
    expect(mocks.appUpdate).not.toHaveBeenCalled()
  })

  it('createUser refuses a malformed business email and creates nothing', async () => {
    const mocks = mockSupabase()
    expect(await create(vendor('', 'not-an-email'))).toEqual({ error: BUSINESS_EMAIL_INVALID })
    expect(mocks.authCreateUser).not.toHaveBeenCalled()
  })

  it('updateUser refuses a malformed business email without writing', async () => {
    const mocks = mockSupabase({ existingApp: true })
    expect(await updateUser(USER_ID, vendor('', 'nope'))).toEqual({ error: BUSINESS_EMAIL_INVALID })
    expect(mocks.profileUpdate).not.toHaveBeenCalled()
  })

  it('createUser stores a trimmed business email', async () => {
    const mocks = mockSupabase()
    await create(vendor('', '  sales@testco.com '))
    expect(mocks.appInsert).toHaveBeenCalledWith(expect.objectContaining({ business_email: 'sales@testco.com' }))
  })

  it('createUser falls back to the trimmed personal email', async () => {
    const mocks = mockSupabase()
    await create({ ...vendor(''), email: ' owner@testco.com ' })
    expect(mocks.appInsert).toHaveBeenCalledWith(expect.objectContaining({ business_email: 'owner@testco.com' }))
  })

  it('createUser stores a valid business phone normalized', async () => {
    const mocks = mockSupabase()
    await create(vendor('+971 4 123 4567'))
    expect(mocks.appInsert).toHaveBeenCalledWith(expect.objectContaining({ business_phone: '+97141234567' }))
  })

  it('createUser falls back to the normalized personal phone', async () => {
    const mocks = mockSupabase()
    await create(vendor(''))
    expect(mocks.appInsert).toHaveBeenCalledWith(expect.objectContaining({ business_phone: '+971501234567' }))
  })

  it('updateUser stores a valid business phone normalized on the existing application', async () => {
    const mocks = mockSupabase({ existingApp: true })
    expect((await updateUser(USER_ID, vendor('+971 4 123 4567'))).error).toBeUndefined()
    expect(mocks.appUpdate).toHaveBeenCalledWith(expect.objectContaining({ business_phone: '+97141234567' }))
  })

  it('updateUser converting to vendor stores the normalized fallback phone', async () => {
    const mocks = mockSupabase({ existingApp: false })
    expect((await updateUser(USER_ID, vendor(''))).error).toBeUndefined()
    expect(mocks.appInsert).toHaveBeenCalledWith(expect.objectContaining({ business_phone: '+971501234567' }))
  })
})
