/**
 * Vendor business profile save (vendor audit 2026-12-04, #10).
 *
 * The page told approved vendors their profile was locked, but the save action still
 * accepted their changes (bank details included) with no log and no admin review. It
 * trusted a user id from the browser, never checked the fields on the server, and said
 * "success" when no row was saved. Now:
 * - the vendor comes from the login;
 * - an approved profile is refused (the lock is real);
 * - pending or rejected applications still save as before, with the form's rules;
 * - no application, or no row saved, is reported plainly, never as success.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

const USER = 'c042b79b-bfab-4dc4-a531-337e73971b7e'
const OTHER_USER = '11111111-1111-4111-8111-111111111111'

type Row = Record<string, unknown>

let calls: FakeQuery[]
let signedIn: boolean
let application: Row | null
let readError: unknown
let updateRows: Row[]
let updateError: unknown

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table !== 'vendor_applications') return { data: null, error: null }
  if (q.op === 'select') return { data: application, error: readError }
  if (q.op === 'update') return { data: updateError ? null : updateRows, error: updateError }
  return { data: null, error: null }
}

function client() {
  const fake = makeFakeClient(respond, calls, USER)
  return signedIn ? fake : { ...fake, auth: { getUser: async () => ({ data: { user: null } }) } }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => client() }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

import { saveBusinessProfile } from '@/app/vendor/profile/actions'

const VALID = {
  business_name: 'AUDIT Rentals',
  business_email: 'audit-test@example.invalid',
  business_phone: '+971500000000',
  business_country_code: 'AE',
  registration_number: 'AUDIT-REG',
  iban: 'AE000000000000000000000',
}

const updates = () => calls.filter((c) => c.table === 'vendor_applications' && c.op === 'update')

beforeEach(() => {
  calls = []
  signedIn = true
  application = { id: 'app-1', status: 'pending' }
  readError = null
  updateRows = [{ id: 'app-1' }]
  updateError = null
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('saveBusinessProfile', () => {
  it('refuses an approved profile and writes nothing', async () => {
    application = { id: 'app-1', status: 'approved' }
    const result = await saveBusinessProfile(USER, VALID, true)
    expect(result).toEqual({
      error: 'Your business profile is locked after approval. To change it, contact the admin team.',
    })
    expect(updates()).toEqual([])
  })

  it.each(['pending', 'rejected'])('saves a %s application, scoped to its own row', async (status) => {
    application = { id: 'app-1', status }
    const result = await saveBusinessProfile(USER, VALID, true)
    expect(result).toEqual({ success: true })
    const [update] = updates()
    expect(update.filters).toEqual(expect.arrayContaining([['eq', 'id', 'app-1']]))
    // An approval landing between the read and the write still refuses the write.
    expect(update.filters).toEqual(expect.arrayContaining([['neq', 'status', 'approved']]))
    expect((update.payload as Row).banking_details).toEqual(expect.objectContaining({ iban: VALID.iban }))
  })

  it('reads the application of the signed-in vendor, not the id the browser sent', async () => {
    await saveBusinessProfile(OTHER_USER, VALID, true)
    const read = calls.find((c) => c.table === 'vendor_applications' && c.op === 'select')
    expect(read?.filters).toEqual([['eq', 'user_id', USER]])
  })

  it('reports a missing application instead of success', async () => {
    application = null
    expect(await saveBusinessProfile(USER, VALID, false)).toEqual({
      error: 'No business profile was found for your account. Please contact the admin team.',
    })
    expect(updates()).toEqual([])
  })

  it('never reports success when no row was saved', async () => {
    updateRows = []
    expect(await saveBusinessProfile(USER, VALID, true)).toEqual({
      error: 'Your business profile could not be saved. Please try again.',
    })
  })

  it('hides raw database errors', async () => {
    updateError = { code: '42501', message: 'new row violates row-level security policy' }
    expect(await saveBusinessProfile(USER, VALID, true)).toEqual({
      error: 'Your business profile could not be saved. Please try again.',
    })
  })

  it('refuses when the application cannot be read', async () => {
    readError = { message: 'boom' }
    expect((await saveBusinessProfile(USER, VALID, true)).error).toBe(
      'Your business profile could not be saved. Please try again.'
    )
    expect(updates()).toEqual([])
  })

  it.each([
    ['a short business name', { business_name: 'A' }, 'Business name must be at least 2 characters'],
    ['a bad email', { business_email: 'nope' }, 'Invalid email address'],
    ['a short phone', { business_phone: '12' }, 'Please enter a valid phone number'],
    ['no registration number', { registration_number: '' }, 'Registration number is required'],
  ])('applies the form rules on the server: %s', async (_label, patch, message) => {
    expect(await saveBusinessProfile(USER, { ...VALID, ...patch }, true)).toEqual({ error: message })
    expect(updates()).toEqual([])
  })

  it('refuses a request that is not an object', async () => {
    expect((await saveBusinessProfile(USER, null as never, true)).error).toBeTruthy()
    expect(updates()).toEqual([])
  })

  it('refuses when signed out', async () => {
    signedIn = false
    expect(await saveBusinessProfile(USER, VALID, true)).toEqual({ error: 'You need to sign in again.' })
    expect(calls).toEqual([])
  })
})
