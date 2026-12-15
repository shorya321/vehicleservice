/**
 * business_accounts and business_bookings are not writable with a signed-in user's
 * own login, apart from four harmless account columns.
 *
 * Before this, the owner UPDATE policy had no column limit, so an owner could set their
 * own wallet_balance or approve their own account straight through the database API.
 * The database now grants UPDATE on the columns below only. Everything else must use the
 * server's admin client, or it fails at runtime with "permission denied".
 */

import fs from 'fs'
import path from 'path'

const ROOT = process.cwd()

/** Must match the column grant in the migration. */
const USER_WRITABLE = ['brand_name', 'theme_config', 'notification_preferences', 'updated_at']

/** The only files that write business_accounts with the signed-in user's login. */
const SESSION_WRITERS = [
  'app/api/business/branding/settings/route.ts',
  'app/api/business/wallet/notifications/preferences/route.ts',
]

const WRITE = /([\w$]+)(?:\(\))?\s*\.from\(\s*['"`](business_accounts|business_bookings)['"`]\s*\)\s*\.(?:update|insert|upsert|delete)\(/g

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) return sourceFiles(rel)
    return /\.(ts|tsx)$/.test(entry.name) ? [rel] : []
  })
}

function read(file: string): string {
  return fs.readFileSync(path.join(ROOT, file), 'utf8')
}

/** True when the client is the cookie or browser client, not an admin one. */
function usesSessionClient(source: string, client: string): boolean {
  const name = client.replace(/\$/g, '\\$')
  return new RegExp(`(?:const|let)\\s+${name}\\s*=\\s*(?:await\\s+)?createClient\\(\\s*\\)`).test(source)
}

const writes = ['app', 'lib', 'components'].flatMap(sourceFiles).flatMap((file) => {
  const source = read(file)
  return Array.from(source.matchAll(WRITE)).map((match) => ({
    file,
    table: match[2],
    session: usesSessionClient(source, match[1]),
  }))
})

describe('writes to business accounts and bookings', () => {
  it('finds the write calls it is meant to check', () => {
    expect(writes.length).toBeGreaterThan(10)
  })

  it('uses the signed-in login only in the two settings routes', () => {
    const files = Array.from(new Set(writes.filter((w) => w.session).map((w) => w.file))).sort()
    expect(files).toEqual(SESSION_WRITERS)
  })

  it('never writes bookings with the signed-in login', () => {
    expect(writes.filter((w) => w.session && w.table === 'business_bookings')).toEqual([])
  })

  it('grants exactly the columns those routes need', () => {
    const dir = path.join(ROOT, 'supabase/migrations')
    const file = fs.readdirSync(dir).find((f) => /^\d{14}_lock_business_account_and_booking_writes\.sql$/.test(f))
    expect(file).toBeDefined()

    const sql = fs.readFileSync(path.join(dir, file as string), 'utf8')
    const columns = sql.match(/grant update \(([^)]+)\)\s+on public\.business_accounts/)?.[1]
    expect(columns?.split(',').map((c) => c.trim())).toEqual(USER_WRITABLE)
  })
})
