/**
 * Business wallets are prepaid: the only thing that stops a booking is the balance.
 *
 * Spending limits (per booking, daily, monthly) and the wallet freeze could only be set
 * from an admin wallet page that was deleted on 2026-08-22, and no account ever had one.
 * The code that read, enforced, emailed and logged them was dead, and the portal still
 * offered "Spending Limit Reached" and "Wallet Frozen" alert switches for events that
 * could never happen. All of it is removed; the balance check stays.
 */

import fs from 'fs'
import path from 'path'
import { walletRefusal, walletRefusalResponse, WALLET_REFUSAL_PUBLIC } from '@/lib/business/bookings/wallet-refusal'
import { isLowWallet } from '@/lib/dashboard/attention'

const ROOT = process.cwd()

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...sourceFiles(rel))
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(rel)
  }
  return out
}

const FILES = ['app', 'lib', 'components']
  .flatMap(sourceFiles)
  .filter((f) => f !== path.join('lib', 'supabase', 'types.ts'))

const GONE = [
  'spending_limits_enabled',
  'max_transaction_amount',
  'max_daily_spend',
  'max_monthly_spend',
  'wallet_frozen',
  'spending_limit_reached',
  'wallet.spending_limit_',
  "'wallet.frozen'",
  "'wallet.unfrozen'",
  'sendWalletFrozenEmail',
  'sendSpendingLimitReachedEmail',
  'noticeSpendingLimit',
  '/business/wallet/settings',
]

describe('no spending limit or wallet freeze code is left', () => {
  it.each(GONE)('nothing in app, lib or components mentions %s', (needle) => {
    const hits = FILES.filter((f) => fs.readFileSync(path.join(ROOT, f), 'utf8').includes(needle))
    expect(hits).toEqual([])
  })

  it.each(['lib/email/templates/wallet/wallet-frozen.tsx', 'lib/email/templates/wallet/spending-limit-reached.tsx'])(
    '%s is deleted',
    (file) => {
      expect(fs.existsSync(path.join(ROOT, file))).toBe(false)
    }
  )
})

describe('the balance is the only wallet refusal', () => {
  it('still reads insufficient balance and an inactive account', () => {
    expect(walletRefusal('Failed to deduct from wallet: Insufficient wallet balance. Current balance: 40.00, Required: 100')).toBe(
      'insufficient_balance'
    )
    expect(walletRefusal('Business account is not active')).toBe('account_not_active')
    expect(walletRefusalResponse('insufficient_balance', '')).toEqual({
      error: 'Insufficient wallet balance. Please add credits.',
      status: 402,
    })
  })

  it('knows no limit or freeze refusal', () => {
    expect(Object.keys(WALLET_REFUSAL_PUBLIC).sort()).toEqual(['account_not_active', 'insufficient_balance'])
    expect(walletRefusal('Daily spending limit exceeded. Daily spend: 1, Limit: 2, Attempted: 3')).toBeNull()
    expect(walletRefusal('Transaction amount (100) exceeds maximum allowed (50.00)')).toBeNull()
    expect(walletRefusal('Wallet is frozen. Please contact support.')).toBeNull()
  })
})

describe('admin dashboard low wallets', () => {
  it('flags a balance below the alert threshold, with no freeze field', () => {
    const prefs = { low_balance_alert: { threshold: 500 } }
    expect(isLowWallet({ wallet_balance: 499, notification_preferences: prefs })).toBe(true)
    expect(isLowWallet({ wallet_balance: 500, notification_preferences: prefs })).toBe(false)
  })
})

describe('the database columns are gone too (step 2)', () => {
  const types = fs.readFileSync(path.join(ROOT, 'lib/supabase/types.ts'), 'utf8')
  const start = types.indexOf('      business_accounts: {')
  const accounts = types.slice(start, types.indexOf('Relationships:', start))

  it('found the business_accounts table in the generated types', () => {
    expect(start).toBeGreaterThan(-1)
    expect(accounts).toContain('business_name: string')
  })

  it.each([
    'max_transaction_amount',
    'max_daily_spend',
    'max_monthly_spend',
    'spending_limits_enabled',
    'wallet_frozen',
    'wallet_frozen_at',
    'wallet_frozen_by',
    'wallet_frozen_reason',
  ])('business_accounts has no %s column', (column) => {
    expect(accounts).not.toMatch(new RegExp(`\\b${column}\\??:`))
  })

  it('keeps the columns that sit next to them', () => {
    for (const kept of ['wallet_balance', 'notification_preferences', 'last_monthly_statement_at']) {
      expect(accounts).toContain(kept)
    }
  })
})
