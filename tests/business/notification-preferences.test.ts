/**
 * Settings > Notifications offers only emails that are really sent.
 *
 * "Monthly Statement" promised an email on the 1st of each month that nothing
 * sends, so the option was removed. Accounts still have the old key saved, and
 * the page sends the whole saved object back, so saving must keep working.
 */

import { describe, it, expect, jest, beforeEach } from '@jest/globals'
import { readFileSync } from 'fs'
import { join } from 'path'

let saved: Record<string, unknown> = {}
let written: Record<string, unknown> | null = null

jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        update: (values: { notification_preferences: Record<string, unknown> }) => {
          written = values.notification_preferences
          saved = values.notification_preferences
          return query
        },
        single: async () => ({
          data: { id: 'biz-1', business_name: 'Acme', notification_preferences: saved },
          error: null,
        }),
      }
      return query
    },
  }),
}))

jest.mock('@/lib/business/api-utils', () => ({
  requireBusinessOwner:
    (handler: (request: unknown, user: unknown) => unknown) => (request: unknown) =>
      handler(request, { businessAccountId: 'biz-1' }),
  apiSuccess: (data: unknown) => ({ status: 200, data }),
  apiError: (error: string, status: number) => ({ status, error }),
}))

import { PUT } from '@/app/api/business/wallet/notifications/preferences/route'

const put = (body: unknown): Promise<{ status: number }> =>
  (PUT as unknown as (request: unknown) => Promise<{ status: number }>)({ json: async () => body })

const lowBalance = { enabled: true, channels: ['email'], threshold: 500 }
const transaction = { enabled: true, channels: ['email'] }
const oldStatement = { enabled: true, channels: ['email'], frequency: 'monthly' }

beforeEach(() => {
  saved = {
    low_balance_alert: lowBalance,
    transaction_completed: transaction,
    monthly_statement: oldStatement,
  }
  written = null
})

describe('notification settings page', () => {
  const read = (path: string): string => readFileSync(join(process.cwd(), path), 'utf8')
  const dir = 'app/business/(portal)/settings/notifications'
  const content = read(`${dir}/components/notification-preferences-content.tsx`)

  it('does not offer a monthly statement email', () => {
    expect(content).not.toMatch(/monthly|statement/i)
    expect(read(`${dir}/page.tsx`)).not.toMatch(/statement/i)
  })

  it('still offers the two emails that are sent', () => {
    expect(content).toContain("updatePreference('low_balance_alert'")
    expect(content).toContain("updatePreference('transaction_completed'")
  })
})

describe('saving notification settings', () => {
  it('saves when the page sends back the old monthly statement key', async () => {
    const result = await put({ ...saved, transaction_completed: { ...transaction, enabled: false } })

    expect(result.status).toBe(200)
    expect(written).toMatchObject({
      low_balance_alert: lowBalance,
      transaction_completed: { enabled: false, channels: ['email'] },
    })
  })

  it('no longer lets the removed option be changed', async () => {
    const result = await put({ monthly_statement: { ...oldStatement, enabled: false } })

    expect(result.status).toBe(200)
    expect(written?.monthly_statement).toEqual(oldStatement)
  })

  it('is not blocked by a damaged old monthly statement value', async () => {
    const result = await put({ low_balance_alert: lowBalance, monthly_statement: { enabled: true } })

    expect(result.status).toBe(200)
  })

  it('still refuses invalid values for the options that remain', async () => {
    const result = await put({ low_balance_alert: { ...lowBalance, threshold: -5 } })

    expect(result.status).toBe(400)
    expect(written).toBeNull()
  })
})
