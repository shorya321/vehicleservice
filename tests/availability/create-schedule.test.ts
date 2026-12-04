/**
 * AvailabilityService.createSchedule sets the holds of one booking assignment (2026-12-04).
 *
 * Accept and Change Assignment both call it. It used to INSERT a driver row and a vehicle
 * row in one statement, against UNIQUE (booking_assignment_id, resource_type, resource_id):
 *   - same driver and vehicle again: both rows collide, nothing changes, the window stays old
 *   - one resource swapped: the unchanged row collides, so the whole insert fails; the new
 *     resource is never held and the old one stays held (the new one can be double booked)
 *   - both swapped: the insert succeeds but the old two rows are never removed (4 holds)
 * Reproduced in the browser before this fix. It now upserts the two holds, then releases
 * any other hold of the same assignment.
 */

interface Hold {
  id: string
  vendor_id: string
  resource_type: 'vehicle' | 'driver'
  resource_id: string
  booking_assignment_id: string
  start_datetime: string
  end_datetime: string
  status: string
}

let table: Hold[]
let failUpsert: boolean
let failDelete: boolean
let nextId: number

/** In-memory resource_schedules with the real unique key and the calls the service makes. */
function fakeAdmin() {
  return {
    from(name: string) {
      if (name !== 'resource_schedules') throw new Error(`unexpected table ${name}`)
      const filters: Array<(h: Hold) => boolean> = []
      let mode: 'select' | 'delete' = 'select'
      const run = () => {
        const rows = table.filter((h) => filters.every((f) => f(h)))
        if (mode === 'delete') {
          if (failDelete) return { data: null, error: { message: 'delete failed' } }
          table = table.filter((h) => !rows.includes(h))
        }
        return { data: rows.map((h) => ({ ...h })), error: null }
      }
      const builder = {
        // One statement: any row hitting the unique key fails all of them, as Postgres does.
        insert(rows: Array<Omit<Hold, 'id'>>) {
          const collides = rows.some((row) =>
            table.some(
              (h) =>
                h.booking_assignment_id === row.booking_assignment_id &&
                h.resource_type === row.resource_type &&
                h.resource_id === row.resource_id
            )
          )
          if (collides) {
            return Promise.resolve({ error: { code: '23505', message: 'duplicate key value violates unique constraint "unique_booking_schedule"' } })
          }
          rows.forEach((row) => table.push({ id: `h${nextId++}`, ...row }))
          return Promise.resolve({ error: null })
        },
        upsert(rows: Array<Omit<Hold, 'id'>>, opts: { onConflict: string }) {
          if (opts.onConflict !== 'booking_assignment_id,resource_type,resource_id') {
            return Promise.resolve({ error: { message: 'no unique constraint matching ON CONFLICT' } })
          }
          if (failUpsert) return Promise.resolve({ error: { message: 'upsert failed' } })
          for (const row of rows) {
            const existing = table.find(
              (h) =>
                h.booking_assignment_id === row.booking_assignment_id &&
                h.resource_type === row.resource_type &&
                h.resource_id === row.resource_id
            )
            if (existing) Object.assign(existing, row)
            else table.push({ id: `h${nextId++}`, ...row })
          }
          return Promise.resolve({ error: null })
        },
        select() {
          return builder
        },
        delete() {
          mode = 'delete'
          return builder
        },
        eq(col: keyof Hold, val: unknown) {
          filters.push((h) => h[col] === val)
          return builder
        },
        in(col: keyof Hold, vals: unknown[]) {
          filters.push((h) => vals.includes(h[col]))
          return builder
        },
        then(ok: (r: unknown) => unknown, fail?: (e: unknown) => unknown) {
          return Promise.resolve(run()).then(ok, fail)
        },
      }
      return builder
    },
  }
}

jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => fakeAdmin() }))
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => ({}) }))

import { AvailabilityService } from '@/lib/availability/service'

const VENDOR = 'vendor-1'
const ASSIGNMENT = 'assign-1'
const START = new Date('2027-01-20T06:00:00Z')
const END_3H = new Date('2027-01-20T09:00:00Z')
const END_5H = new Date('2027-01-20T11:00:00Z')

const holdsOf = (assignmentId: string) =>
  table
    .filter((h) => h.booking_assignment_id === assignmentId)
    .map((h) => `${h.resource_type}:${h.resource_id}:${h.end_datetime}`)
    .sort()

beforeEach(() => {
  table = []
  failUpsert = false
  failDelete = false
  nextId = 1
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('createSchedule', () => {
  it('first accept holds the driver and the vehicle', async () => {
    await expect(
      AvailabilityService.createSchedule(ASSIGNMENT, VENDOR, 'mercedes', 'vikas', START, END_3H)
    ).resolves.toBe(true)

    expect(holdsOf(ASSIGNMENT)).toEqual([
      `driver:vikas:${END_3H.toISOString()}`,
      `vehicle:mercedes:${END_3H.toISOString()}`,
    ])
  })

  it('same driver and vehicle again: moves the window instead of failing', async () => {
    await AvailabilityService.createSchedule(ASSIGNMENT, VENDOR, 'mercedes', 'vikas', START, END_3H)

    await expect(
      AvailabilityService.createSchedule(ASSIGNMENT, VENDOR, 'mercedes', 'vikas', START, END_5H)
    ).resolves.toBe(true)

    expect(holdsOf(ASSIGNMENT)).toEqual([
      `driver:vikas:${END_5H.toISOString()}`,
      `vehicle:mercedes:${END_5H.toISOString()}`,
    ])
  })

  it('vehicle swapped: holds the new vehicle and releases the old one', async () => {
    await AvailabilityService.createSchedule(ASSIGNMENT, VENDOR, 'mercedes', 'vikas', START, END_3H)

    await expect(
      AvailabilityService.createSchedule(ASSIGNMENT, VENDOR, 'audit-van', 'vikas', START, END_3H)
    ).resolves.toBe(true)

    expect(holdsOf(ASSIGNMENT)).toEqual([
      `driver:vikas:${END_3H.toISOString()}`,
      `vehicle:audit-van:${END_3H.toISOString()}`,
    ])
  })

  it('both swapped: exactly two holds remain, on the new resources', async () => {
    await AvailabilityService.createSchedule(ASSIGNMENT, VENDOR, 'mercedes', 'vikas', START, END_3H)

    await AvailabilityService.createSchedule(ASSIGNMENT, VENDOR, 'audit-van', 'audit-driver', START, END_3H)

    expect(holdsOf(ASSIGNMENT)).toEqual([
      `driver:audit-driver:${END_3H.toISOString()}`,
      `vehicle:audit-van:${END_3H.toISOString()}`,
    ])
  })

  it('never touches another assignment\'s holds', async () => {
    await AvailabilityService.createSchedule('other', VENDOR, 'mercedes', 'vikas', START, END_3H)
    await AvailabilityService.createSchedule(ASSIGNMENT, VENDOR, 'mercedes', 'vikas', START, END_3H)

    await AvailabilityService.createSchedule(ASSIGNMENT, VENDOR, 'audit-van', 'audit-driver', START, END_5H)

    expect(holdsOf('other')).toEqual([
      `driver:vikas:${END_3H.toISOString()}`,
      `vehicle:mercedes:${END_3H.toISOString()}`,
    ])
  })

  it('a failed upsert reports false and leaves the existing holds exactly as they were', async () => {
    await AvailabilityService.createSchedule(ASSIGNMENT, VENDOR, 'mercedes', 'vikas', START, END_3H)
    failUpsert = true

    await expect(
      AvailabilityService.createSchedule(ASSIGNMENT, VENDOR, 'audit-van', 'audit-driver', START, END_5H)
    ).resolves.toBe(false)

    expect(holdsOf(ASSIGNMENT)).toEqual([
      `driver:vikas:${END_3H.toISOString()}`,
      `vehicle:mercedes:${END_3H.toISOString()}`,
    ])
  })

  it('a failed release still reports true: the new resources are held, the old one only over-blocks', async () => {
    await AvailabilityService.createSchedule(ASSIGNMENT, VENDOR, 'mercedes', 'vikas', START, END_3H)
    failDelete = true

    await expect(
      AvailabilityService.createSchedule(ASSIGNMENT, VENDOR, 'audit-van', 'vikas', START, END_3H)
    ).resolves.toBe(true)

    expect(holdsOf(ASSIGNMENT)).toContain(`vehicle:audit-van:${END_3H.toISOString()}`)
    expect(console.error).toHaveBeenCalledWith(
      expect.stringMatching(/release/i),
      expect.anything()
    )
  })
})
