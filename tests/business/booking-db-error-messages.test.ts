/**
 * Business booking create and cancel answered unexpected database errors with the raw
 * Postgres text ("duplicate key value violates unique constraint ...", "could not
 * serialize access ... (tuple 0,17)"), shown to the user in the toast. The one-way route
 * also leaked the per-booking limit refusal with its amounts, and answered a frozen wallet
 * with a 500 carrying "Failed to deduct from wallet: ...". The round-trip route answered
 * the per-booking limit with a bare "Failed to create booking".
 *
 * Both create routes now read refusals through one helper, and nothing they do not
 * recognise reaches the user.
 */

import fs from 'fs'
import path from 'path'
import {
  BOOKING_CREATE_FAILED,
  WALLET_REFUSAL_PUBLIC,
  walletRefusal,
  walletRefusalResponse,
} from '@/lib/business/bookings/wallet-refusal'

// The exact texts deduct_from_wallet raises, as the routes receive them (it re-raises
// inside "Failed to deduct from wallet: %").
const RAISED = {
  insufficient: 'Failed to deduct from wallet: Insufficient wallet balance. Current balance: 40.00, Required: 100',
  daily: 'Failed to deduct from wallet: Daily spending limit exceeded. Daily spend: 900, Limit: 1000, Attempted: 200',
  monthly: 'Failed to deduct from wallet: Monthly spending limit exceeded. Monthly spend: 9900, Limit: 10000, Attempted: 200',
  perBooking: 'Failed to deduct from wallet: Transaction amount (100) exceeds maximum allowed (50.00)',
  frozen: 'Failed to deduct from wallet: Wallet is frozen. Please contact support.',
  inactive: 'Business account is not active',
}

describe('walletRefusal', () => {
  it.each([
    [RAISED.insufficient, 'insufficient_balance'],
    [RAISED.daily, 'spending_limit_exceeded'],
    [RAISED.monthly, 'spending_limit_exceeded'],
    [RAISED.perBooking, 'transaction_limit_exceeded'],
    [RAISED.frozen, 'wallet_frozen'],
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
    expect(walletRefusalResponse('wallet_frozen', RAISED.frozen)).toEqual({
      error: 'Your wallet is frozen. Contact support.',
      status: 403,
    })
    expect(walletRefusalResponse('spending_limit_exceeded', RAISED.daily)).toEqual({
      error: 'Daily spending limit exceeded. Contact administrator.',
      status: 402,
    })
    expect(walletRefusalResponse('spending_limit_exceeded', RAISED.monthly)).toEqual({
      error: 'Monthly spending limit exceeded. Contact administrator.',
      status: 402,
    })
  })

  it('names the per-booking limit without its amounts', () => {
    const r = walletRefusalResponse('transaction_limit_exceeded', RAISED.perBooking)
    expect(r.status).toBe(402)
    expect(r.error).toMatch(/per-booking limit/)
    expect(r.error).not.toMatch(/\d/)
  })

  it('has an activity sentence for every refusal, none carrying amounts', () => {
    for (const sentence of Object.values(WALLET_REFUSAL_PUBLIC) as string[]) {
      expect(sentence.length).toBeGreaterThan(0)
      expect(sentence).not.toMatch(/\d/)
    }
    expect(Object.keys(WALLET_REFUSAL_PUBLIC).sort()).toEqual(
      ['account_not_active', 'insufficient_balance', 'spending_limit_exceeded', 'transaction_limit_exceeded', 'wallet_frozen']
    )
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
