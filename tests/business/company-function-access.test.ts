/**
 * Five database functions ran with full rights for any signed-in user, whichever company they
 * named: wallet balance, notification records, quotation numbers and every booking count.
 */

import fs from 'fs'
import path from 'path'

const DIR = path.join(process.cwd(), 'supabase/migrations')

const migration = (): string => {
  const file = fs.readdirSync(DIR).find((f) => /^\d{14}_close_cross_company_functions\.sql$/.test(f))
  return file ? fs.readFileSync(path.join(DIR, file), 'utf8') : ''
}
const revoked = (): string => migration().match(/revoke execute on function([\s\S]*?);/)?.[1] ?? ''

describe('functions that took any company from any signed-in user', () => {
  it.each([
    'generate_quotation_number(uuid)',
    'check_low_balance_alert(uuid)',
    'record_wallet_notification(uuid, varchar, varchar, varchar, text, text, jsonb)',
    'update_notification_status(uuid, varchar, text)',
  ])('%s is closed to visitors and members', (signature) => {
    expect(revoked()).toContain(`public.${signature}`)
    expect(revoked()).toContain('from public, anon, authenticated')
  })

  it('saving a quotation still numbers it, for staff as well as owners', () => {
    expect(migration()).toContain('alter function public.set_quotation_number() security definer')
    const code = migration().replace(/--.*$/gm, '')
    expect(code).not.toContain('can_access_business_account')
  })

  it('booking counts answer only an admin or the server', () => {
    const body = migration().split('function public.get_business_booking_counts()')[1]
    expect(body).toContain('public.is_admin(auth.uid())')
    expect(body).toContain("= 'service_role'")
  })
})
