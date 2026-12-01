/**
 * Phone is required on the customer profile, as it is at signup and checkout.
 *
 * Two layers are pinned:
 * 1. The form schema rejects a blank or malformed phone, so the Profile tab shows
 *    an inline error instead of saving.
 * 2. The server action runs the same schema. Before this it trusted its input and
 *    `toStoredPhone` turned a bad value into null, silently erasing the number.
 *
 * The supabase client is mocked; what matters is whether the update is reached and
 * what it writes.
 */

jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: jest.fn() }))

const createClient = jest.fn()
jest.mock('@/lib/supabase/server', () => ({ createClient: () => createClient() }))

import { updateProfile } from '@/app/account/actions'
import { personalInfoSchema, type PersonalInfoFormData } from '@/app/account/schemas'

const USER_ID = 'user-1'

const values = (overrides: Partial<PersonalInfoFormData> = {}): PersonalInfoFormData => ({
  full_name: 'Test Customer',
  phone: '+971 50 123 4567',
  date_of_birth: '',
  address_street: '',
  address_city: '',
  address_country: '',
  ...overrides,
})

function mockSupabase(): { update: jest.Mock } {
  const eq = jest.fn().mockResolvedValue({ error: null })
  const update = jest.fn(() => ({ eq }))
  createClient.mockResolvedValue({
    auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: USER_ID } } }) },
    from: jest.fn(() => ({ update })),
  })
  return { update }
}

describe('personalInfoSchema phone', () => {
  it('rejects a blank phone', () => {
    expect(personalInfoSchema.safeParse(values({ phone: '' })).success).toBe(false)
  })

  it('rejects a malformed phone', () => {
    expect(personalInfoSchema.safeParse(values({ phone: '123' })).success).toBe(false)
  })

  it('accepts a formatted phone', () => {
    expect(personalInfoSchema.safeParse(values()).success).toBe(true)
  })
})

describe('updateProfile', () => {
  beforeEach(() => createClient.mockReset())

  it('refuses a blank phone without writing', async () => {
    const { update } = mockSupabase()
    const result = await updateProfile(USER_ID, values({ phone: '' }))
    expect(result.error).toBe('Enter a valid phone number')
    expect(update).not.toHaveBeenCalled()
  })

  it('refuses a malformed phone instead of storing null', async () => {
    const { update } = mockSupabase()
    const result = await updateProfile(USER_ID, values({ phone: 'not-a-phone' }))
    expect(result.error).toBeDefined()
    expect(update).not.toHaveBeenCalled()
  })

  it('refuses a name shorter than two characters', async () => {
    const { update } = mockSupabase()
    const result = await updateProfile(USER_ID, values({ full_name: 'A' }))
    expect(result.error).toBeDefined()
    expect(update).not.toHaveBeenCalled()
  })

  it('stores a valid phone normalized', async () => {
    const { update } = mockSupabase()
    const result = await updateProfile(USER_ID, values())
    expect(result.error).toBeUndefined()
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ phone: '+971501234567' }))
  })

  it('refuses another user id', async () => {
    const { update } = mockSupabase()
    const result = await updateProfile('someone-else', values())
    expect(result.error).toBe('Unauthorized')
    expect(update).not.toHaveBeenCalled()
  })
})
