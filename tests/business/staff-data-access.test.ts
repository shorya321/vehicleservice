/**
 * Staff reach through the database API only what the portal shows them: their own bookings,
 * and none of the wallet or saved cards.
 */

import fs from 'fs'
import path from 'path'

const ROOT = process.cwd()
const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8')

function migration(): string {
  const dir = 'supabase/migrations'
  const file = fs
    .readdirSync(path.join(ROOT, dir))
    .find((f) => /^\d{14}_owner_only_wallet_staff_own_bookings\.sql$/.test(f))
  return file ? read(path.join(dir, file)) : ''
}

const policy = (name: string): string =>
  migration().split(/;\s*\n/).find((s) => s.includes(`alter policy "${name}"`)) ?? ''

describe('wallet and saved card rules', () => {
  it.each([
    'Business users view own transactions',
    'payment_methods_select',
    'payment_methods_insert',
    'payment_methods_update',
    'payment_methods_delete',
  ])('%s is for an active owner only', (name) => {
    expect(policy(name)).toContain("bu.is_active and bu.role = 'owner'")
  })

  it('the wallet functions are for an active owner, an admin or the server', () => {
    const guard = migration().split('function public.can_access_business_account')[1]
    expect(guard).toMatch(/bu\.is_active = true\s+AND bu\.role = 'owner'/)
    expect(guard).toContain('public.is_admin(auth.uid())')
    expect(guard).toContain("= 'service_role'")
  })

  it('the default card lookup is closed to visitors and members', () => {
    expect(migration()).toContain(
      'revoke execute on function public.get_default_payment_method(uuid) from public, anon, authenticated'
    )
  })
})

describe('booking rules', () => {
  it.each([
    ['Business users view own bookings', 'business_bookings'],
    ['Business users view own booking groups', 'business_booking_groups'],
  ])('%s: the owner sees all, staff only what they created', (name, table) => {
    expect(policy(name)).toContain('bu.is_active')
    expect(policy(name)).toContain(`(bu.role = 'owner' or ${table}.created_by_user_id = bu.id)`)
  })
})

/** Opened to staff, these would now show an empty wallet instead of an error. */
describe('wallet routes that read through the member session stay owner only', () => {
  it.each([
    'transactions/route.ts',
    'transactions/stats/route.ts',
    'transactions/export/route.ts',
    'transactions/[id]/invoice/route.ts',
    'statements/[year]/[month]/route.ts',
    'payment-element/payment-methods/route.ts',
    'payment-element/charge-saved/route.ts',
  ])('%s', (route) => {
    const source = read(`app/api/business/wallet/${route}`)
    expect(source).toContain('requireBusinessOwner(')
    expect(source).not.toContain('requireBusinessAuth(')
  })
})
