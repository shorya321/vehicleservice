/**
 * Round trip, multi-city and hourly bookings logged their pickup time in UTC, four hours early,
 * in the text the activity CSV export carries. One way bookings were already right.
 */

import fs from 'fs'
import path from 'path'

const DIR = path.join(process.cwd(), 'supabase/migrations')
const read = (pattern: RegExp): string => {
  const file = fs.readdirSync(DIR).find((f) => pattern.test(f))
  return file ? fs.readFileSync(path.join(DIR, file), 'utf8') : ''
}
const migration = (): string => read(/^\d{14}_trip_activity_pickup_timezone\.sql$/)
const undo = (): string => read(/^UNDO_\d{14}_trip_activity_pickup_timezone\.sql\.txt$/)

const UTC = "to_char(v_first_pickup, ''DD Mon YYYY at HH24:MI'')"
const LOCAL = "to_char(v_first_pickup AT TIME ZONE platform_timezone(), ''DD Mon YYYY at HH24:MI'')"

describe('trip bookings log the pickup in the operating timezone', () => {
  it('swaps only the pickup line of the trip function, and refuses if it is not there', () => {
    const sql = migration()
    expect(sql).toContain("'public.create_business_trip_with_wallet_deduction'::regproc")
    expect(sql).toContain(`replace(v_def, '${UTC}', '${LOCAL}')`)
    expect(sql).toMatch(/raise exception/i)
    // Nothing else in the function is rewritten.
    expect(sql.match(/replace\(v_def/g)).toHaveLength(1)
  })

  it('corrects only the entries that are wrong, from the pickup each one already holds', () => {
    const sql = migration()
    expect(sql).toMatch(/update business_activity_logs/i)
    expect(sql).toContain("(metadata ->> 'pickup_at')::timestamptz AT TIME ZONE platform_timezone()")
    expect(sql).toContain("metadata ? 'leg_count'")
    expect(sql).toMatch(/is distinct from/i)
  })

  it('can be undone', () => {
    expect(undo()).toContain(`replace(v_def, '${LOCAL}', '${UTC}')`)
  })
})
