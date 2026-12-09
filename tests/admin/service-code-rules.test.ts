/**
 * Service codes: the form capped codes at four letters, but trip codes are built as
 * T + from + to abbreviation (up to five letters, 485 live rows) and a route whose
 * natural code belongs to another route gets one more letter (up to six). Editing the
 * description of any five-letter code was blocked by the disabled code field. The
 * server took any text as a code ("9!Q" was stored). Editing a code deleted meanwhile
 * reported "updated".
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let updated: { code: string }[]

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'service_codes' && q.op === 'update') return { data: updated, error: null }
  return { data: null, error: null }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => makeFakeClient(respond, calls) }))
jest.mock('@/lib/auth/actions', () => ({ requireAdmin: async () => ({ id: 'admin-1' }) }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

import { createServiceCode, updateServiceCode } from '@/app/admin/(shell)/service-codes/actions'
import {
  SERVICE_CODE_MESSAGE,
  normaliseServiceCode,
  serviceCodeSchema,
} from '@/app/admin/(shell)/service-codes/code-rule'

const input = { description: 'Audit', service_type: 'transfer', is_active: true }

beforeEach(() => {
  calls = []
  updated = [{ code: 'TAGCH' }]
})

describe('service code rule', () => {
  it.each(['H', 'TAH', 'TAGC', 'TAGCH', 'THPOAB'])('accepts %s', (code) => {
    expect(serviceCodeSchema.safeParse(code).success).toBe(true)
  })

  it.each(['', 'THPOABC', '9!Q', 'tah', 'T H'])('refuses %p', (code) => {
    expect(serviceCodeSchema.safeParse(code).success).toBe(false)
  })

  it('normalises case and spaces, and refuses what still breaks the rule', () => {
    expect(normaliseServiceCode(' tagch ')).toBe('TAGCH')
    expect(normaliseServiceCode('9!q')).toBeNull()
  })
})

describe('createServiceCode', () => {
  it('refuses a code that is not one to six letters, and writes nothing', async () => {
    await expect(createServiceCode({ ...input, code: '9!q' })).resolves.toEqual({
      success: false,
      error: SERVICE_CODE_MESSAGE,
    })
    expect(calls.filter((c) => c.op === 'insert')).toHaveLength(0)
  })

  it('stores a valid code in capitals', async () => {
    await expect(createServiceCode({ ...input, code: 'tqqzz' })).resolves.toEqual({ success: true })
    const insert = calls.find((c) => c.op === 'insert')
    expect(JSON.stringify(insert)).toContain('"TQQZZ"')
  })
})

describe('updateServiceCode', () => {
  it('succeeds when the code still exists', async () => {
    await expect(updateServiceCode('TAGCH', input)).resolves.toEqual({ success: true })
  })

  it('refuses when the code no longer exists', async () => {
    updated = []
    await expect(updateServiceCode('TAGCH', input)).resolves.toEqual({
      success: false,
      error: 'This service code no longer exists. Refresh the page.',
    })
  })
})
