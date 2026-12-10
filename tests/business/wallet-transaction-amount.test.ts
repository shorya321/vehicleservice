/**
 * The wallet transaction list showed "++AED 500.00" for every top-up: the row added a
 * "+" and formatTransactionAmount added another. A zero amount also read "+AED 0.00"
 * in the debit colour.
 */
import { jsx } from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { formatTransactionAmount } from '@/lib/business/wallet-operations'
import { TransactionHistory } from '@/app/business/(portal)/wallet/components/transaction-history'

type Tx = Parameters<typeof TransactionHistory>[0]['transactions'][number]

const tx = (amount: number, transaction_type: Tx['transaction_type'] = 'credit_added'): Tx => ({
  id: `tx-${amount}`,
  amount,
  transaction_type,
  description: null,
  balance_after: 1000,
  created_at: '2026-12-09T10:00:00Z',
})

// Intl puts a non-breaking space between the currency code and the number.
const plain = (text: string): string => text.replace(/\u00a0/g, ' ')
const fmt = (amount: number): string => plain(formatTransactionAmount(amount))

const amountCells = (transactions: Tx[]): string[] => {
  const html = renderToStaticMarkup(jsx(TransactionHistory, { transactions }))
  return [...html.matchAll(/<p class="[^"]*font-semibold tabular-nums[^"]*">([^<]*)<\/p>/g)].map((m) => plain(m[1]))
}

describe('formatTransactionAmount', () => {
  it('puts one plus sign on a credit', () => {
    expect(fmt(500)).toBe('+AED 500.00')
  })

  it('puts one minus sign on a debit', () => {
    expect(fmt(-115)).toBe('-AED 115.00')
  })

  it('gives zero no sign', () => {
    expect(fmt(0)).toBe('AED 0.00')
  })
})

describe('TransactionHistory amounts', () => {
  it('shows a top-up, a refund and an adjustment with a single plus sign', () => {
    expect(amountCells([tx(500), tx(1000, 'refund'), tx(215, 'admin_adjustment')])).toEqual([
      '+AED 500.00',
      '+AED 1,000.00',
      '+AED 215.00',
    ])
  })

  it('shows a booking deduction with a single minus sign', () => {
    expect(amountCells([tx(-1635, 'booking_deduction')])).toEqual(['-AED 1,635.00'])
  })

  it('never shows a doubled sign', () => {
    const cells = amountCells([tx(500), tx(-823, 'booking_deduction'), tx(0, 'admin_adjustment')])
    cells.forEach((cell) => expect(cell).not.toMatch(/\+\+|--|\+-|-\+/))
  })

  it('shows zero without a sign', () => {
    expect(amountCells([tx(0, 'admin_adjustment')])).toEqual(['AED 0.00'])
  })
})
