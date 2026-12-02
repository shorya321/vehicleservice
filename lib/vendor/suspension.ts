import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Vendor suspension: an approved vendor keeps login, role and data, but is not
 * offered new work, cannot accept work and cannot create new direct bookings.
 *
 * The rows live in `vendor_suspensions` (one active row per vendor, lifted rows
 * kept as history). Only admins and the vendor themselves can read them, so these
 * helpers read with the service-role client and are server-only by import.
 * The database guards on booking_assignments / vendor_direct_bookings are the
 * real enforcement; these helpers let the app refuse early and say why.
 */

export const SUSPENDED_VENDOR_MESSAGE =
  'Your vendor account is suspended. You cannot accept or take new bookings until it is reinstated. Contact support for help.'

export const SUSPENDED_VENDOR_ADMIN_MESSAGE =
  'This vendor is suspended and cannot take bookings. Reinstate them first or choose another vendor.'

export interface ActiveSuspension {
  id: string
  reason: string
  suspended_at: string
}

export interface SuspendBlockedCounts {
  pending: number
  accepted: number
  refs: string[]
}

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many)

/** The toast an admin sees when suspend is refused because the vendor still has open work. */
export function suspendBlockedMessage(businessName: string, counts: SuspendBlockedCounts): string {
  const refs = counts.refs.length > 0 ? ` (${counts.refs.join(', ')})` : ''
  const parts: string[] = []
  if (counts.pending > 0) {
    parts.push(`${counts.pending} ${plural(counts.pending, 'trip is', 'trips are')} waiting for them to accept`)
  }
  if (counts.accepted > 0) {
    parts.push(
      `${counts.accepted} accepted ${plural(counts.accepted, 'trip is', 'trips are')} still upcoming`,
    )
  }
  const action =
    counts.accepted > 0 && counts.pending === 0
      ? `Reassign ${plural(counts.accepted, 'it', 'them')} or let them complete ${plural(counts.accepted, 'it', 'them')} first.`
      : 'Reassign them first.'
  return `Can't suspend ${businessName}: ${parts.join(' and ')}${refs}. ${action}`
}

/** The active suspension of one vendor, or null. */
export async function getActiveSuspension(vendorId: string): Promise<ActiveSuspension | null> {
  const { data, error } = await createAdminClient()
    .from('vendor_suspensions')
    .select('id, reason, suspended_at')
    .eq('vendor_id', vendorId)
    .is('lifted_at', null)
    .order('suspended_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    // Fail open here: the database guards still refuse the write itself.
    console.error('[vendor-suspension] lookup failed:', error)
    return null
  }
  return data
}

export async function isVendorSuspended(vendorId: string): Promise<boolean> {
  return (await getActiveSuspension(vendorId)) !== null
}

/** Ids of the given vendors that are currently suspended. */
export async function getSuspendedVendorIds(vendorIds: string[]): Promise<Set<string>> {
  const ids = Array.from(new Set(vendorIds.filter(Boolean)))
  if (ids.length === 0) return new Set()

  const { data, error } = await createAdminClient()
    .from('vendor_suspensions')
    .select('vendor_id')
    .is('lifted_at', null)
    .in('vendor_id', ids)

  if (error) {
    console.error('[vendor-suspension] list lookup failed:', error)
    return new Set()
  }
  return new Set((data ?? []).map((row) => row.vendor_id))
}

/** Drops vehicles (or any row keyed by business_id) of suspended vendors. */
export async function withoutSuspendedVendors<T extends { business_id: string | null }>(
  rows: T[] | null | undefined,
): Promise<T[]> {
  const list = rows ?? []
  if (list.length === 0) return []
  const suspended = await getSuspendedVendorIds(
    list.map((row) => row.business_id).filter((id): id is string => !!id),
  )
  if (suspended.size === 0) return list
  return list.filter((row) => !row.business_id || !suspended.has(row.business_id))
}
