/**
 * Driver licence numbers (vendor audit 2026-12-04, follow-up #3).
 *
 * `vendor_drivers.license_number` is unique across the whole platform, and deleting a
 * driver only sets `is_active` false, so the number stays taken. Before a write, the
 * vendor driver actions look the number up and decide what the clash means:
 *  - one of this vendor's deleted drivers: Add Driver restores that row
 *  - one of this vendor's current drivers: say which one
 *  - another company's driver: say only that it is registered, never whose it is
 */

import type { SupabaseClient } from '@supabase/supabase-js'

export const LICENCE_TAKEN_ELSEWHERE_MESSAGE =
  'This licence number is already registered on the platform. Contact support if this driver has moved to you.'

export const LICENCE_REQUIRED_MESSAGE = 'Enter the licence number.'

export interface LicenceHolder {
  id: string
  vendor_id: string
  is_active: boolean | null
  first_name: string
  last_name: string
}

export type LicenceConflict =
  | { kind: 'restore'; driverId: string }
  | { kind: 'own-active'; name: string }
  | { kind: 'own-deleted'; name: string }
  | { kind: 'elsewhere' }

/** Stray spaces only. Case and inner characters are kept as the vendor typed them. */
export function normaliseLicence(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : ''
}

/**
 * What a licence clash means for this vendor. `editingDriverId` is the driver being
 * edited, whose own licence is no clash. A deleted driver of this vendor is restored on
 * create; on edit it is reported instead, since merging two drivers is not an edit.
 */
export function licenceConflict(
  holder: LicenceHolder | null,
  vendorId: string,
  editingDriverId?: string
): Exclude<LicenceConflict, { kind: 'own-deleted' }> | null {
  if (!holder || holder.id === editingDriverId) return null
  if (holder.vendor_id !== vendorId) return { kind: 'elsewhere' }
  if (holder.is_active === false) return { kind: 'restore', driverId: holder.id }
  return { kind: 'own-active', name: `${holder.first_name} ${holder.last_name}`.trim() }
}

export function licenceConflictMessage(conflict: LicenceConflict): string {
  switch (conflict.kind) {
    case 'own-active':
      return `Your driver ${conflict.name} already has this licence number.`
    case 'own-deleted':
      return `This licence number belongs to ${conflict.name}, a driver you deleted. Use Add Driver with this licence number to restore them.`
    case 'elsewhere':
    case 'restore':
      return LICENCE_TAKEN_ELSEWHERE_MESSAGE
  }
}

/**
 * Who holds a licence number, across every vendor. Needs the service-role client: a
 * vendor can read only its own drivers. Callers reveal another vendor's holder only as
 * "registered elsewhere".
 */
export async function findLicenceHolder(
  admin: SupabaseClient,
  licence: string
): Promise<LicenceHolder | null> {
  const { data, error } = await admin
    .from('vendor_drivers')
    .select('id, vendor_id, is_active, first_name, last_name')
    .eq('license_number', licence)
    .maybeSingle()

  // A failed lookup is not a clash: the unique index still refuses a real duplicate and
  // that refusal is mapped to the plain message.
  if (error) {
    console.error('Driver licence lookup failed:', error)
    return null
  }
  return (data as LicenceHolder | null) ?? null
}
