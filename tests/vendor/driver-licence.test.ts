/**
 * Driver licence numbers (vendor audit 2026-12-04, follow-up #3).
 *
 * The licence number is unique across the whole platform, and deleting a driver only hides
 * the row. Adding a deleted driver again, or a driver another company already registered,
 * showed the vendor the raw database text `duplicate key value violates unique constraint
 * "vendor_drivers_license_number_key"`, and a deleted driver could never be added back.
 * Now: your own deleted driver is restored, every other clash gets a plain message, and no
 * database text reaches the screen.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

const VENDOR = '5b4d5b6f-c17e-493c-9bc6-f9d5470ccd39'
const OTHER_VENDOR = 'other-vendor'

type Holder = { id: string; vendor_id: string; is_active: boolean; first_name: string; last_name: string }

let userCalls: FakeQuery[]
let adminCalls: FakeQuery[]
let holder: Holder | null
let writeError: { code?: string; message: string } | null

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'vendor_applications') return { data: { id: VENDOR }, error: null }
  if (q.table === 'vendor_drivers') {
    if (q.op === 'select') return { data: holder, error: null }
    if (writeError) return { data: null, error: writeError }
    const payload = q.payload as Record<string, unknown>
    return { data: { id: q.op === 'insert' ? 'new-driver' : 'restored-or-updated', ...payload }, error: null }
  }
  return { data: null, error: null }
}

jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => makeFakeClient(respond, userCalls, 'user-anshul'),
}))
jest.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => makeFakeClient(respond, adminCalls),
}))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))
jest.mock('@/lib/vendor/resources/removal-guard', () => ({
  bulkRemovalBlockMessage: () => null,
  loadResourceWork: async () => ({ work: [], error: null }),
}))

import { createDriver, deleteDriver, updateDriver } from '@/app/vendor/drivers/actions'
import {
  LICENCE_TAKEN_ELSEWHERE_MESSAGE,
  licenceConflict,
  normaliseLicence,
} from '@/lib/vendor/drivers/licence'
import { driverErrorMessage } from '@/lib/vendor/drivers/errors'

function form(overrides: Record<string, string> = {}): FormData {
  const fd = new FormData()
  const values: Record<string, string> = {
    first_name: 'AUDIT',
    last_name: 'Driver',
    phone: '+971500000003',
    license_number: '  AUDIT-LIC-1  ',
    license_expiry: '2030-01-01',
    employment_status: 'active',
    is_available: 'true',
    ...overrides,
  }
  for (const [k, v] of Object.entries(values)) fd.set(k, v)
  return fd
}

const driverWrites = () => userCalls.filter((c) => c.table === 'vendor_drivers' && c.op !== 'select')
const own = (is_active: boolean): Holder => ({ id: 'old-driver', vendor_id: VENDOR, is_active, first_name: 'Vikas', last_name: 'Kaundal' })

beforeEach(() => {
  userCalls = []
  adminCalls = []
  holder = null
  writeError = null
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('normaliseLicence', () => {
  it('drops stray spaces only', () => {
    expect(normaliseLicence('  ab-12 3 ')).toBe('ab-12 3')
    expect(normaliseLicence(null)).toBe('')
  })
})

describe('licenceConflict', () => {
  it('is clear when nobody holds the licence, or the holder is the driver being edited', () => {
    expect(licenceConflict(null, VENDOR)).toBeNull()
    expect(licenceConflict(own(true), VENDOR, 'old-driver')).toBeNull()
  })

  it('restores your own deleted driver', () => {
    expect(licenceConflict(own(false), VENDOR)).toEqual({ kind: 'restore', driverId: 'old-driver' })
  })

  it('names your own current driver', () => {
    expect(licenceConflict(own(true), VENDOR)).toEqual({ kind: 'own-active', name: 'Vikas Kaundal' })
  })

  it('does not say which company holds it', () => {
    expect(licenceConflict({ ...own(true), vendor_id: OTHER_VENDOR }, VENDOR)).toEqual({ kind: 'elsewhere' })
    expect(licenceConflict({ ...own(false), vendor_id: OTHER_VENDOR }, VENDOR)).toEqual({ kind: 'elsewhere' })
  })
})

describe('driverErrorMessage', () => {
  it('turns a licence clash from the database into the plain message', () => {
    const dup = { code: '23505', message: 'duplicate key value violates unique constraint "vendor_drivers_license_number_key"' }
    expect(driverErrorMessage(dup, 'fallback')).toBe(LICENCE_TAKEN_ELSEWHERE_MESSAGE)
  })

  it('never passes other database text through', () => {
    expect(driverErrorMessage({ code: '23514', message: 'new row violates check constraint "x"' }, 'Could not save')).toBe('Could not save')
    expect(driverErrorMessage(new Error('relation "vendor_drivers" does not exist'), 'Could not save')).toBe('Could not save')
    expect(driverErrorMessage('boom', 'Could not save')).toBe('Could not save')
  })

  it('keeps the sign-in messages, which are written for people', () => {
    expect(driverErrorMessage(new Error('Not authenticated'), 'x')).toBe('Not authenticated')
    expect(driverErrorMessage(new Error('Vendor not found or not approved'), 'x')).toBe('Vendor not found or not approved')
  })
})

describe('createDriver', () => {
  it('adds a new driver with the licence trimmed', async () => {
    const result = await createDriver(form())
    expect(result.error).toBeNull()
    const [write] = driverWrites()
    expect(write.op).toBe('insert')
    expect(write.payload).toMatchObject({ license_number: 'AUDIT-LIC-1', vendor_id: VENDOR })
  })

  it('looks the licence up with the trimmed value, across the platform', async () => {
    await createDriver(form())
    const lookup = adminCalls.find((c) => c.table === 'vendor_drivers' && c.op === 'select')
    expect(lookup?.filters).toContainEqual(['eq', 'license_number', 'AUDIT-LIC-1'])
  })

  it('restores your own deleted driver instead of failing, scoped to your account', async () => {
    holder = own(false)
    const result = await createDriver(form({ first_name: 'Vikas', last_name: 'Kaundal' }))
    expect(result).toMatchObject({ error: null, restored: true })
    const [write] = driverWrites()
    expect(write.op).toBe('update')
    expect(write.filters).toEqual(expect.arrayContaining([['eq', 'id', 'old-driver'], ['eq', 'vendor_id', VENDOR]]))
    expect(write.payload).toMatchObject({ is_active: true, first_name: 'Vikas', license_number: 'AUDIT-LIC-1' })
  })

  it('names your own current driver and writes nothing', async () => {
    holder = own(true)
    const result = await createDriver(form())
    expect(result.error).toBe('Your driver Vikas Kaundal already has this licence number.')
    expect(driverWrites()).toHaveLength(0)
  })

  it('gives the plain message for another company\'s driver and writes nothing', async () => {
    holder = { ...own(true), vendor_id: OTHER_VENDOR }
    const result = await createDriver(form())
    expect(result.error).toBe(LICENCE_TAKEN_ELSEWHERE_MESSAGE)
    expect(result.error).not.toMatch(/Vikas|constraint|duplicate/)
    expect(driverWrites()).toHaveLength(0)
  })

  it('still gives the plain message if the licence was taken between the check and the save', async () => {
    writeError = { code: '23505', message: 'duplicate key value violates unique constraint "vendor_drivers_license_number_key"' }
    const result = await createDriver(form())
    expect(result.error).toBe(LICENCE_TAKEN_ELSEWHERE_MESSAGE)
  })

  it('refuses an empty licence number without a database round trip', async () => {
    const result = await createDriver(form({ license_number: '   ' }))
    expect(result.error).toBe('Enter the licence number.')
    expect(driverWrites()).toHaveLength(0)
  })
})

describe('updateDriver', () => {
  it('saves when the driver keeps their own licence', async () => {
    holder = { ...own(true), id: 'drv-1' }
    const result = await updateDriver('drv-1', form())
    expect(result.error).toBeNull()
    expect(driverWrites()[0].payload).toMatchObject({ license_number: 'AUDIT-LIC-1' })
  })

  it('refuses a licence held by another of your drivers', async () => {
    holder = own(true)
    const result = await updateDriver('drv-1', form())
    expect(result.error).toBe('Your driver Vikas Kaundal already has this licence number.')
    expect(driverWrites()).toHaveLength(0)
  })

  it('refuses a licence held by one of your deleted drivers, and says how to restore them', async () => {
    holder = own(false)
    const result = await updateDriver('drv-1', form())
    expect(result.error).toBe(
      'This licence number belongs to Vikas Kaundal, a driver you deleted. Use Add Driver with this licence number to restore them.'
    )
    expect(driverWrites()).toHaveLength(0)
  })

  it('refuses a licence held by another company with the plain message', async () => {
    holder = { ...own(true), vendor_id: OTHER_VENDOR }
    const result = await updateDriver('drv-1', form())
    expect(result.error).toBe(LICENCE_TAKEN_ELSEWHERE_MESSAGE)
  })
})

describe('other driver actions', () => {
  it('show a plain message instead of database text', async () => {
    writeError = { code: '42501', message: 'new row violates row-level security policy for table "vendor_drivers"' }
    const result = await deleteDriver('drv-1')
    expect(result.error).toBe('Could not delete this driver. Please try again.')
  })
})
