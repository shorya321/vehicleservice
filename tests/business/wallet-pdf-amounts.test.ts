/**
 * The monthly statement and the transaction invoice show money in as plus, money out as minus.
 *
 * Both looked for types named 'credit' and 'debit', which wallet_transactions has never had, so
 * every statement totalled AED 0.00 and every top-up was printed as a deduction.
 */

jest.mock('server-only', () => ({}), { virtual: true })

interface Row {
  id: string
  business_account_id: string
  transaction_type: string
  amount: number
  balance_after: number
  created_at: string
  currency: string
  description: string | null
  stripe_payment_intent_id: string | null
  reference_id: string | null
}

const ACCOUNT_ID = '51a59891-2256-412b-a0e8-a40db1786da1'
const ROW_CAP = 1000

let rows: Row[] = []
let failOn: 'list' | 'balance' | null = null
const mockGenerate = jest.fn(async (_element: { props: Record<string, unknown> }) => Buffer.from('pdf'))

jest.mock('@/lib/pdf/generators/monthly-statement', () => ({ MonthlyStatementPDF: () => null }))
jest.mock('@/lib/pdf/generators/transaction-invoice', () => ({ TransactionInvoicePDF: () => null }))
jest.mock('@/lib/pdf/utils/pdf-generator', () => ({
  generatePDFBuffer: (element: { props: Record<string, unknown> }) => mockGenerate(element),
  getPDFDownloadHeaders: () => ({ 'Content-Type': 'application/pdf' }),
}))
jest.mock('@/lib/business/activity/log', () => ({ activityLogger: () => async () => undefined }))
jest.mock('next/server', () => ({ ...jest.requireActual('next/server'), after: () => undefined }))
jest.mock('@/lib/business/api-utils', () => ({
  ...jest.requireActual('@/lib/business/api-utils'),
  requireBusinessOwner:
    (handler: (request: Request, user: object, context: object) => Promise<Response>) =>
    (request: Request, context: object) =>
      handler(request, { businessAccountId: ACCOUNT_ID }, context),
}))

/** Filters, sorts and caps like the real database API. */
function mockWalletQuery() {
  let found = [...rows]
  let columns = ''
  const sorts: { column: keyof Row; ascending: boolean }[] = []
  let window: [number, number] = [0, Infinity]
  const run = () => {
    if (failOn === (columns === 'balance_after' ? 'balance' : 'list')) {
      return { data: null, error: { message: 'down' } }
    }
    const sorted = [...found].sort((a, b) => {
      for (const { column, ascending } of sorts) {
        if (a[column] !== b[column]) return (a[column]! < b[column]! ? -1 : 1) * (ascending ? 1 : -1)
      }
      return 0
    })
    return { data: sorted.slice(window[0], Math.min(window[1], window[0] + ROW_CAP)), error: null }
  }
  const query = {
    select: (c: string) => ((columns = c), query),
    eq: (c: keyof Row, v: string) => ((found = found.filter((r) => r[c] === v)), query),
    gte: (c: keyof Row, v: string) => ((found = found.filter((r) => r[c]! >= v)), query),
    lt: (c: keyof Row, v: string) => ((found = found.filter((r) => r[c]! < v)), query),
    order: (column: keyof Row, o: { ascending: boolean }) => (sorts.push({ column, ...o }), query),
    range: (from: number, to: number) => ((window = [from, to + 1]), query),
    limit: (n: number) => ((window = [0, n]), query),
    single: async () => ({ data: found[0] ?? null, error: null }),
    then: (done: (v: unknown) => unknown, fail: (e: unknown) => unknown) => Promise.resolve(run()).then(done, fail),
  }
  return query
}

jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      if (table === 'wallet_transactions') return mockWalletQuery()
      const account = { id: ACCOUNT_ID, business_name: 'Acme', currency: 'AED', theme_config: null }
      const query: Record<string, unknown> = {}
      for (const step of ['select', 'eq']) query[step] = () => query
      query.single = async () => ({ data: account, error: null })
      return query
    },
  }),
}))

import { GET as statement } from '@/app/api/business/wallet/statements/[year]/[month]/route'
import { GET as invoice } from '@/app/api/business/wallet/transactions/[id]/invoice/route'

type Handler = (request: Request, context: object) => Promise<Response>

async function printed(handler: unknown, params: object): Promise<{ status: number; pdf: Record<string, any> }> {
  mockGenerate.mockClear()
  const response = await (handler as Handler)(new Request('https://acme.test'), { params: Promise.resolve(params) })
  return { status: response.status, pdf: mockGenerate.mock.calls[0]?.[0].props ?? {} }
}

const statementFor = (year: number, month: number) =>
  printed(statement, { year: String(year), month: String(month) })

/** Builds a ledger whose running balance is right, so the totals can be checked against it. */
function ledger(entries: [type: string, amount: number, at: string][], opening = 0): Row[] {
  let balance = opening
  return entries.map(([transaction_type, amount, created_at], i) => {
    balance = Math.round((balance + amount) * 100) / 100
    return {
      id: `${String(i).padStart(8, '0')}-0000`,
      business_account_id: ACCOUNT_ID,
      transaction_type,
      amount,
      balance_after: balance,
      created_at,
      currency: 'AED',
      description: null,
      stripe_payment_intent_id: null,
      reference_id: null,
    }
  })
}

const EVERY_KIND: [string, number, string, 'credit' | 'debit'][] = [
  ['credit_added', 500, '2026-10-02T08:00:00.000Z', 'credit'],
  ['booking_deduction', -120.5, '2026-10-03T08:00:00.000Z', 'debit'],
  ['refund', 60.25, '2026-10-04T08:00:00.000Z', 'credit'],
  ['admin_adjustment', 10, '2026-10-05T08:00:00.000Z', 'credit'],
  ['admin_adjustment', -10, '2026-10-06T08:00:00.000Z', 'debit'],
]
const everyKind = () => ledger(EVERY_KIND.map(([type, amount, at]) => [type, amount, at]))

beforeEach(() => {
  rows = []
  failOn = null
  jest.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => jest.restoreAllMocks())

describe('monthly statement', () => {
  it('adds up money in and money out for every kind of transaction', async () => {
    rows = everyKind()
    const { pdf } = await statementFor(2026, 10)
    expect(pdf.totalCredits).toBeCloseTo(570.25)
    expect(pdf.totalDebits).toBeCloseTo(130.5)
    expect(pdf.openingBalance + pdf.totalCredits - pdf.totalDebits).toBeCloseTo(pdf.closingBalance)
  })

  it('marks each line as money in or out', async () => {
    rows = everyKind()
    const { pdf } = await statementFor(2026, 10)
    expect(pdf.transactions.map((t: { type: string }) => t.type)).toEqual(EVERY_KIND.map(([, , , way]) => way))
  })

  it('keeps to its own month, in Dubai time', async () => {
    rows = ledger([
      ['credit_added', 100, '2026-09-30T19:59:59.999Z'],
      ['credit_added', 200, '2026-09-30T20:00:00.000Z'],
      ['booking_deduction', -50, '2026-10-31T19:59:59.999Z'],
      ['credit_added', 400, '2026-10-31T20:00:00.000Z'],
    ])
    const { pdf } = await statementFor(2026, 10)
    expect([pdf.openingBalance, pdf.totalCredits, pdf.totalDebits, pdf.closingBalance]).toEqual([100, 200, 50, 250])
  })

  it('carries the balance through a month with no activity', async () => {
    rows = ledger([['credit_added', 100, '2026-09-10T08:00:00.000Z']])
    const { pdf } = await statementFor(2026, 10)
    expect([pdf.openingBalance, pdf.totalCredits, pdf.totalDebits, pdf.closingBalance]).toEqual([100, 0, 0, 100])
  })

  it('counts every transaction in a month with more than one page of them', async () => {
    const start = Date.parse('2026-10-01T00:00:00.000Z')
    rows = ledger(
      Array.from({ length: 2300 }, (_, i) => [
        i % 2 ? 'booking_deduction' : 'credit_added',
        i % 2 ? -1 : 2,
        // Pairs share a timestamp, so a page edge can fall between two equal ones.
        new Date(start + Math.floor(i / 2) * 1000).toISOString(),
      ])
    )
    const { pdf } = await statementFor(2026, 10)
    expect([pdf.transactionCount, pdf.totalCredits, pdf.totalDebits]).toEqual([2300, 2300, 1150])
    expect(new Set(pdf.transactions.map((t: { id: string }) => t.id)).size).toBe(2300)
    expect(pdf.closingBalance).toBe(1150)
  })

  it.each([999, 1000, 1001])('is complete when the month has %d transactions', async (count) => {
    const start = Date.parse('2026-10-01T00:00:00.000Z')
    rows = ledger(
      Array.from({ length: count }, (_, i) => ['credit_added', 1, new Date(start + i * 1000).toISOString()])
    )
    const { pdf } = await statementFor(2026, 10)
    expect([pdf.transactionCount, pdf.totalCredits, pdf.closingBalance]).toEqual([count, count, count])
  })

  it('has a different id for each month, and for each year', async () => {
    const ids = [
      (await statementFor(2026, 9)).pdf.statementId,
      (await statementFor(2026, 10)).pdf.statementId,
      (await statementFor(2027, 10)).pdf.statementId,
    ]
    expect(ids).toEqual(['51A59891-2026-09', '51A59891-2026-10', '51A59891-2027-10'])
  })

  it.each(['list', 'balance'] as const)('reports an error instead of wrong figures when the %s fails', async (query) => {
    rows = everyKind()
    failOn = query
    expect((await statementFor(2026, 10)).status).toBe(500)
    expect(mockGenerate).not.toHaveBeenCalled()
  })
})

describe('transaction invoice', () => {
  it.each(EVERY_KIND)('%s of %d on %s is a %s', async (_type, amount, at, way) => {
    rows = everyKind()
    const row = rows.find((r) => r.created_at === at)!
    const { pdf } = await printed(invoice, { id: row.id })
    expect(pdf.transactionType).toBe(way)
    const change = way === 'credit' ? pdf.amount : -pdf.amount
    expect(change).toBe(amount)
    expect(pdf.previousBalance + change).toBeCloseTo(pdf.newBalance)
  })

  it('reports an error instead of a wrong previous balance', async () => {
    rows = everyKind()
    failOn = 'balance'
    expect((await printed(invoice, { id: rows[2].id })).status).toBe(500)
  })
})
