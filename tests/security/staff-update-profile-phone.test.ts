/**
 * Phone is required on the admin profile and the vendor account, as it is for
 * customers. The admin and vendor dashboards keep separate actions, so each is
 * pinned on its own:
 * 1. A blank or malformed phone is refused and the profile row is never written.
 * 2. A valid phone is stored normalized.
 * 3. A user cannot update someone else's profile.
 */

jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

const createClient = jest.fn()
jest.mock('@/lib/supabase/server', () => ({ createClient: () => createClient() }))

import { updateProfile as adminUpdateProfile } from '@/app/admin/(shell)/profile/actions'
import { updateProfile as vendorUpdateProfile } from '@/app/vendor/account/actions'

interface ProfileValues {
  full_name: string
  email: string
  phone: string
}

type UpdateProfile = (userId: string, values: ProfileValues) => Promise<{ error?: string }>

const USER_ID = 'user-1'

const values = (overrides: Partial<ProfileValues> = {}): ProfileValues => ({
  full_name: 'Staff Member',
  email: 'staff@example.com',
  phone: '+971 50 123 4567',
  ...overrides,
})

function mockSupabase(): jest.Mock {
  const eq = jest.fn().mockResolvedValue({ error: null })
  const update = jest.fn(() => ({ eq }))
  createClient.mockResolvedValue({
    auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: USER_ID } } }) },
    from: jest.fn(() => ({ update })),
  })
  return update
}

const portals: Array<[string, UpdateProfile]> = [
  ['admin', adminUpdateProfile],
  ['vendor', vendorUpdateProfile],
]

describe.each(portals)('%s updateProfile phone', (_portal, updateProfile) => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  it('refuses a blank phone without writing', async () => {
    const update = mockSupabase()
    const result = await updateProfile(USER_ID, values({ phone: '' }))
    expect(result.error).toBe('Enter a valid phone number')
    expect(update).not.toHaveBeenCalled()
  })

  it('refuses a whitespace-only phone without writing', async () => {
    const update = mockSupabase()
    const result = await updateProfile(USER_ID, values({ phone: '   ' }))
    expect(result.error).toBe('Enter a valid phone number')
    expect(update).not.toHaveBeenCalled()
  })

  it('refuses a malformed phone without writing', async () => {
    const update = mockSupabase()
    const result = await updateProfile(USER_ID, values({ phone: '123' }))
    expect(result.error).toBe('Enter a valid phone number')
    expect(update).not.toHaveBeenCalled()
  })

  it('stores a valid phone normalized', async () => {
    const update = mockSupabase()
    const result = await updateProfile(USER_ID, values())
    expect(result.error).toBeUndefined()
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ full_name: 'Staff Member', phone: '+971501234567' }),
    )
  })

  it('refuses another user id', async () => {
    const update = mockSupabase()
    const result = await updateProfile('someone-else', values())
    expect(result.error).toBe('Unauthorized')
    expect(update).not.toHaveBeenCalled()
  })
})
