/**
 * A deactivated member loses access to company data, not only to the portal pages.
 *
 * Deactivating someone leaves their login working, so the database policies have to check
 * is_active themselves. They used to check membership only.
 */

import fs from 'fs'
import path from 'path'

const ROOT = process.cwd()
const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8')

const POLICIES = [
  'Business users view own account',
  'Business users view own bookings',
  'Business users create bookings',
  'Business users view own booking groups',
  'Business users can view their booking addons',
  'Business users can view their booking modifications',
  'Business users can create booking modifications',
  'Business users view own transactions',
  'payment_methods_select',
  'payment_methods_insert',
  'payment_methods_update',
  'payment_methods_delete',
  'business_logos_insert',
  'business_logos_update',
  'business_logos_delete',
]

function migrationStatements(): string[] {
  const dir = path.join(ROOT, 'supabase/migrations')
  const file = fs.readdirSync(dir).find((f) => /^\d{14}_deactivated_members_lose_data_access\.sql$/.test(f))
  return file ? fs.readFileSync(path.join(dir, file), 'utf8').split(/;\s*\n/) : []
}

describe('database policies for business members', () => {
  it.each(POLICIES)('%s requires an active member', (policy) => {
    const statement = migrationStatements().find((s) => s.includes(`alter policy "${policy}"`))
    expect(statement).toMatch(/(business_users|bu)\.is_active/)
  })
})

/**
 * The database now hides the business account from a deactivated member, so its status
 * reads as missing for them. Each check must look at is_active first, or a deactivated
 * person gets a crash or the wrong message.
 */
describe('is_active is checked before the account status', () => {
  it.each([
    ['app/api/business/auth/login/route.ts', '!businessUser.is_active', 'businessUser.business_accounts.status'],
    ['proxy.ts', '!businessUser.is_active', "businessAccount?.status !== 'active'"],
    ['lib/business/api-utils.ts', '!businessUser.is_active', "businessAccount.status !== 'active'"],
    ['lib/business/member-scope.ts', '!data.is_active', "account.status !== 'active'"],
  ])('%s', (file, activeCheck, statusCheck) => {
    const source = read(file)
    expect(source.indexOf(activeCheck)).toBeGreaterThan(-1)
    expect(source.indexOf(statusCheck)).toBeGreaterThan(source.indexOf(activeCheck))
  })
})
