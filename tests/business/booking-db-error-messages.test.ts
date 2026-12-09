/**
 * Business booking create and cancel answered unexpected database errors with the raw
 * Postgres text ("duplicate key value violates unique constraint ...", "could not
 * serialize access ... (tuple 0,17)"), shown to the user in the toast.
 *
 * Both create routes now read refusals through one helper, and nothing they do not
 * recognise reaches the user. Wallets are prepaid, so the only refusals are the balance
 * and an inactive account (spending limits and the wallet freeze are gone).
 */

import fs from 'fs'
import path from 'path'
import {
  BOOKING_CREATE_FAILED,
  WALLET_REFUSAL_PUBLIC,
  walletRefusal,
  walletRefusalResponse,
} from '@/lib/business/bookings/wallet-refusal'

// The exact texts the routes receive (deduct_from_wallet re-raises inside
// "Failed to deduct from wallet: %").
const RAISED = {
  insufficient: 'Failed to deduct from wallet: Insufficient wallet balance. Current balance: 40.00, Required: 100',
  inactive: 'Business account is not active',
}

describe('walletRefusal', () => {
  it.each([
    [RAISED.insufficient, 'insufficient_balance'],
    [RAISED.inactive, 'account_not_active'],
  ])('reads %p as %s', (message, reason) => {
    expect(walletRefusal(message)).toBe(reason)
  })

  it.each([
    'duplicate key value violates unique constraint "business_bookings_booking_number_key"',
    'could not serialize access due to concurrent update',
    'canceling statement due to statement timeout',
    '',
  ])('does not mistake %p for a wallet refusal', (message) => {
    expect(walletRefusal(message)).toBeNull()
  })
})

describe('walletRefusalResponse', () => {
  it('keeps the messages people already see', () => {
    expect(walletRefusalResponse('insufficient_balance', RAISED.insufficient)).toEqual({
      error: 'Insufficient wallet balance. Please add credits.',
      status: 402,
    })
    expect(walletRefusalResponse('account_not_active', RAISED.inactive)).toEqual({
      error: 'Business account is not active. Contact support.',
      status: 403,
    })
  })

  it('has an activity sentence for every refusal, none carrying amounts', () => {
    for (const sentence of Object.values(WALLET_REFUSAL_PUBLIC) as string[]) {
      expect(sentence.length).toBeGreaterThan(0)
      expect(sentence).not.toMatch(/\d/)
    }
  })

  it('has a plain fallback for everything else', () => {
    expect(BOOKING_CREATE_FAILED).not.toMatch(/constraint|relation|tuple|duplicate/i)
  })
})

describe('business booking routes never send database text to the user', () => {
  const ROUTES = [
    'app/api/business/bookings/route.ts',
    'app/api/business/bookings/trips/route.ts',
    'app/api/business/bookings/[id]/cancel/route.ts',
  ]
  const read = (p: string): string => fs.readFileSync(path.join(process.cwd(), p), 'utf8')

  it.each(ROUTES)('%s has no apiError(error.message ...)', (file) => {
    expect(read(file)).not.toMatch(/apiError\(\s*error\.message/)
  })

  it.each(ROUTES.slice(0, 2))('%s reads refusals through the shared helper', (file) => {
    expect(read(file)).toContain("from '@/lib/business/bookings/wallet-refusal'")
  })
})
