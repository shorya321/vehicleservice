/**
 * Admin audit #4 batch 2 (business portal): the add-on loaders for the booking wizard and
 * the quotation editor returned Postgres text in their action results, which reach the
 * browser. Neither screen prints it, but the result must still carry a plain message.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let addonsError: { code?: string; message: string } | null

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'addons' && addonsError) return { data: null, error: addonsError }
  return { data: [], error: null }
}

/** The fake has no .order(); the loaders only chain it before awaiting. */
function client() {
  const base = makeFakeClient(respond, calls)
  return {
    ...base,
    from: (table: string) => {
      const builder = base.from(table) as Record<string, unknown>
      builder.order = () => builder
      return builder
    },
  }
}

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => client() }))
jest.mock('@/lib/security/booking-hmac', () => ({ signBusinessQuote: jest.fn() }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), unstable_cache: (fn: unknown) => fn }))

import { getActiveAddons } from '@/app/business/(portal)/bookings/new/actions'
import { getQuotationAddonOptions } from '@/app/business/(portal)/quotations/actions'

const timeout = { code: '57014', message: 'canceling statement due to statement timeout' }

beforeEach(() => {
  calls = []
  addonsError = null
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => jest.restoreAllMocks())

it('load as before', async () => {
  await expect(getActiveAddons()).resolves.toEqual({ addons: [], addonsByCategory: [] })
  await expect(getQuotationAddonOptions()).resolves.toEqual({ addons: [] })
})

it('never return database text', async () => {
  addonsError = timeout
  const error = 'Could not load the extras. Please try again.'
  await expect(getActiveAddons()).resolves.toEqual({ addons: [], addonsByCategory: [], error })
  await expect(getQuotationAddonOptions()).resolves.toEqual({ addons: [], error })
})
