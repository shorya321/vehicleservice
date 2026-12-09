/**
 * Location type abbreviations feed trip service codes ('T' + from + to). The form
 * allowed exactly one letter, but 46 of the 57 live types use two, so any edit to them
 * (even just the label) was blocked. The server did not check the abbreviation at all,
 * so a request that skipped the form could save '9!X'. Both now accept one or two
 * letters, A to Z, and the server enforces it.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]

jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => makeFakeClient(() => ({ data: null, error: null }), calls),
}))
jest.mock('@/lib/auth/actions', () => ({ requireAdmin: async () => ({ id: 'admin-1' }) }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

import { createLocationType, updateLocationType } from '@/app/admin/(shell)/location-types/actions'
import {
  ABBREVIATION_MESSAGE,
  abbreviationSchema,
} from '@/app/admin/(shell)/location-types/abbreviation'

const input = (abbreviation: string) => ({
  name: 'Audit Type',
  label: 'Audit Type',
  icon_name: 'MapPin',
  color_config: {} as never,
  abbreviation,
  sort_order: 0,
  is_active: true,
})

const writes = () => calls.filter((c) => c.op !== 'select')

beforeEach(() => {
  calls = []
})

describe('abbreviationSchema (the form rule)', () => {
  it.each(['A', 'H', 'PO', 'TH'])('accepts %s', (value) => {
    expect(abbreviationSchema.safeParse(value).success).toBe(true)
  })

  it.each(['', 'ABC', '1', 'P1', 'p!', ' '])('refuses %j with the shared message', (value) => {
    const result = abbreviationSchema.safeParse(value)
    expect(result.success).toBe(false)
    if (!result.success) expect(result.error.issues[0].message).toBe(ABBREVIATION_MESSAGE)
  })
})

describe('the server enforces the same rule', () => {
  it('updates a two-letter type (was blocked by the form)', async () => {
    await expect(updateLocationType('t-1', input('PO'))).resolves.toEqual({ success: true })
    expect(writes()[0].payload).toMatchObject({ abbreviation: 'PO' })
  })

  it('uppercases and trims before checking', async () => {
    await expect(createLocationType(input(' po '))).resolves.toEqual({ success: true })
    expect(writes()[0].payload).toMatchObject({ abbreviation: 'PO' })
  })

  it.each(['9!x', 'ABC', ''])('refuses %j on update without writing', async (value) => {
    await expect(updateLocationType('t-1', input(value))).resolves.toEqual({
      success: false,
      error: ABBREVIATION_MESSAGE,
    })
    expect(writes()).toEqual([])
  })

  it.each(['9!x', 'ABC'])('refuses %j on create without writing', async (value) => {
    await expect(createLocationType(input(value))).resolves.toEqual({
      success: false,
      error: ABBREVIATION_MESSAGE,
    })
    expect(writes()).toEqual([])
  })
})
