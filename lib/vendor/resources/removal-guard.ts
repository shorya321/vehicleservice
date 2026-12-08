/**
 * Whether a vendor may remove a driver or vehicle (vendor audit 2026-12-04, #9).
 *
 * Deleting a vehicle cleared it off its trips without a word (booking_assignments.vehicle_id
 * was ON DELETE SET NULL; since migration 20261208045200 it is NO ACTION, so the database
 * also refuses a vehicle any trip uses, closing the gap between this check and the
 * delete), left its holds behind and lost the record of which car did a past
 * trip; a direct booking that ever used it made the delete fail with a raw foreign-key error.
 * Deleting or terminating a driver hid them while upcoming trips still named them.
 *
 * Rules:
 * - Driver: refused while they have upcoming work (an accepted trip not yet ended, or an
 *   open direct booking not yet returned). Past work is fine: the driver row is kept
 *   (soft delete), so history still names them.
 * - Vehicle: refused while it has upcoming work, and also once it has any trip history,
 *   because the delete is permanent. It is retired with the Available switch instead.
 *
 * Plain module, not 'use server': the actions import it.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/types'

type Client = SupabaseClient<Database>

export type ResourceKind = 'driver' | 'vehicle'
export type RemovalAction = 'delete' | 'terminate'
/** Who reads the message: a vendor moves the trip themselves; an admin asks the vendor to. */
export type RemovalAudience = 'vendor' | 'admin'

export interface ResourceWork {
  /** Trip number, or a direct booking's reference. */
  ref: string
  /** Not yet over: the resource is still needed for it. */
  upcoming: boolean
}

const HOUR_MS = 3_600_000
/** Hold length when an accepted trip has none recorded; auto_complete_finished_trips uses 3 too. */
const DEFAULT_TRIP_HOURS = 3
/** Direct booking states that still need their driver and vehicle. */
const OPEN_DIRECT_STATUSES = new Set(['pending', 'confirmed', 'in_progress'])
const MAX_REFS_SHOWN = 3

export const REMOVAL_CHECK_FAILED =
  'We could not check the trips that use this, so nothing was changed. Please try again.'

/** Prefix when a bulk action is refused, so the vendor knows none of the selection changed. */
export const BULK_REFUSED_PREFIX = 'Nothing was changed.'

export function refList(refs: readonly string[]): string {
  const shown = refs.slice(0, MAX_REFS_SHOWN)
  const extra = refs.length - shown.length
  if (extra <= 0) return shown.join(', ')
  return `${shown.join(', ')} and ${extra} more`
}

/**
 * Why `name` cannot be removed, or null when it can. Pure, so every rule is tested in
 * tests/vendor/resource-removal.test.ts.
 */
export function removalBlockMessage(
  kind: ResourceKind,
  action: RemovalAction,
  name: string,
  work: readonly ResourceWork[],
  audience: RemovalAudience = 'vendor'
): string | null {
  const upcoming = work.filter((w) => w.upcoming).map((w) => w.ref)

  if (upcoming.length > 0) {
    const count = `${upcoming.length} upcoming trip${upcoming.length === 1 ? '' : 's'}`
    const pronoun = upcoming.length === 1 ? 'it' : 'them'
    const consequence = action === 'terminate' ? ', so they cannot be marked terminated.' : '.'
    const who = audience === 'admin' ? `The vendor must change the ${kind}` : `Change the ${kind}`
    return `${name} has ${count} (${refList(upcoming)})${consequence} ${who} on ${pronoun} first, then try again.`
  }

  if (kind === 'vehicle' && work.length > 0) {
    return `${name} has trip history, so it cannot be deleted. Switch off Available to retire it instead.`
  }

  return null
}

/** True when `iso` + `hours` is still ahead of `now`. */
function endsAfter(iso: string | null | undefined, hours: number, now: number): boolean {
  if (!iso) return true // Unknown time: assume still needed, never let it slip through.
  const start = Date.parse(iso)
  if (Number.isNaN(start)) return true
  return start + hours * HOUR_MS > now
}

/**
 * The work that uses each of `ids`, scoped to `vendorId` (which the caller must take from
 * the login, never from the browser). `null` reads every vendor's work: platform admins
 * only, after their role is checked. For a driver only accepted trips and open direct
 * bookings are read; for a vehicle every trip, since any history keeps it.
 *
 * Reads with the service role: vendors cannot read bookings rows under RLS.
 * Any failed read returns `error`, and the caller refuses: never remove on a partial view.
 */
export async function loadResourceWork(
  admin: Client,
  vendorId: string | null,
  kind: ResourceKind,
  ids: readonly string[],
  now: number
): Promise<{ work: Map<string, ResourceWork[]>; error: string | null }> {
  const column = kind === 'driver' ? 'driver_id' : 'vehicle_id'
  const work = new Map<string, ResourceWork[]>(ids.map((id) => [id, []]))
  const add = (id: string | null, item: ResourceWork) => {
    if (id && work.has(id)) work.set(id, [...(work.get(id) ?? []), item])
  }

  let assignmentQuery = admin
    .from('booking_assignments')
    .select('status, driver_id, vehicle_id, booking_id, business_booking_id, estimated_duration_hours')
    .in(column, [...ids])
  if (vendorId !== null) assignmentQuery = assignmentQuery.eq('vendor_id', vendorId)
  if (kind === 'driver') assignmentQuery = assignmentQuery.eq('status', 'accepted')

  let directQuery = admin
    .from('vendor_direct_bookings')
    .select('reference_number, booking_status, return_datetime, driver_id, vehicle_id')
    .in(column, [...ids])
  if (vendorId !== null) directQuery = directQuery.eq('vendor_id', vendorId)

  const [assignmentResult, directResult] = await Promise.all([assignmentQuery, directQuery])

  if (assignmentResult.error || directResult.error) {
    console.error('Removal guard: work query failed', assignmentResult.error ?? directResult.error)
    return { work, error: REMOVAL_CHECK_FAILED }
  }

  const assignments = assignmentResult.data ?? []
  const customerIds = assignments.map((a) => a.booking_id).filter((v): v is string => Boolean(v))
  const businessIds = assignments.map((a) => a.business_booking_id).filter((v): v is string => Boolean(v))

  const [customerResult, businessResult] = await Promise.all([
    customerIds.length > 0
      ? admin.from('bookings').select('id, trip_number, booking_number, pickup_datetime').in('id', customerIds)
      : Promise.resolve({ data: [], error: null }),
    businessIds.length > 0
      ? admin.from('business_bookings').select('id, trip_number, booking_number, pickup_datetime').in('id', businessIds)
      : Promise.resolve({ data: [], error: null }),
  ])

  if (customerResult.error || businessResult.error) {
    console.error('Removal guard: booking query failed', customerResult.error ?? businessResult.error)
    return { work, error: REMOVAL_CHECK_FAILED }
  }

  const tripById = new Map<string, { ref: string; pickup: string | null }>()
  for (const b of [...(customerResult.data ?? []), ...(businessResult.data ?? [])]) {
    tripById.set(b.id, { ref: b.trip_number || b.booking_number, pickup: b.pickup_datetime })
  }

  for (const a of assignments) {
    const trip = tripById.get(a.booking_id ?? a.business_booking_id ?? '')
    add(kind === 'driver' ? a.driver_id : a.vehicle_id, {
      ref: trip?.ref ?? 'a trip',
      upcoming:
        a.status === 'accepted' &&
        endsAfter(trip?.pickup, a.estimated_duration_hours ?? DEFAULT_TRIP_HOURS, now),
    })
  }

  for (const d of directResult.data ?? []) {
    const upcoming =
      OPEN_DIRECT_STATUSES.has(d.booking_status ?? '') && endsAfter(d.return_datetime, 0, now)
    // A driver is only held back by upcoming direct work; a vehicle by any.
    if (kind === 'driver' && !upcoming) continue
    add(kind === 'driver' ? d.driver_id : d.vehicle_id, { ref: d.reference_number, upcoming })
  }

  return { work, error: null }
}

/**
 * One message for a whole selection, or null when every item may go. Bulk actions refuse
 * as a whole so a selection is never half removed.
 */
export function bulkRemovalBlockMessage(
  kind: ResourceKind,
  action: RemovalAction,
  items: ReadonlyArray<{ id: string; name: string }>,
  work: Map<string, ResourceWork[]>,
  audience: RemovalAudience = 'vendor'
): string | null {
  const reasons = items
    .map((item) => removalBlockMessage(kind, action, item.name, work.get(item.id) ?? [], audience))
    .filter((m): m is string => m !== null)
  if (reasons.length === 0) return null
  return items.length === 1 ? reasons[0] : `${BULK_REFUSED_PREFIX} ${reasons.join(' ')}`
}
