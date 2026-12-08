/**
 * Admin vehicle delete and vendor move (vendor audit 2026-12-04, #9 follow-up).
 *
 * The same rules as the vendor portal (lib/vendor/resources/removal-guard.ts): a vehicle
 * with upcoming work, or with any trip history, is not deleted; a selection is refused as
 * a whole; database refusals never reach the admin as raw text. The admin sees every
 * vendor, so the trip check is not scoped to one.
 *
 * Plain module, not 'use server': the actions file imports it. Callers check the admin
 * role first, because the trip check reads with the service role.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/types'
import { isForeignKeyViolation, parseIdList } from '@/lib/admin/delete-guard'
import {
  BULK_REFUSED_PREFIX,
  REMOVAL_CHECK_FAILED,
  bulkRemovalBlockMessage,
  loadResourceWork,
  refList,
  removalBlockMessage,
} from '@/lib/vendor/resources/removal-guard'

type Client = SupabaseClient<Database>

export const VEHICLE_NOT_FOUND = 'Vehicle not found. Refresh the page and try again.'
const VEHICLE_IN_USE =
  'One of these vehicles has trip history, so it cannot be deleted. Switch off Available to retire it instead.'
const DELETE_FAILED = 'The vehicle could not be deleted. Please try again.'
const NOUN = { plural: 'vehicles', singular: 'vehicle' }

export interface DeletedVehicle {
  url: string | null
  businessId: string
}

function vehicleName(v: { make: string; model: string; registration_number: string }): string {
  return `${v.make} ${v.model} (${v.registration_number})`
}

/**
 * Deletes the given vehicles if none has any trip, else nothing. `user` is the admin's
 * own client (RLS applies to the read and the delete); `service` reads trips across
 * vendors and clears calendar blocks. Returns the deleted rows so the caller removes
 * their images only after they are gone.
 */
export async function deleteUnusedVehicles(
  user: Client,
  service: Client,
  rawIds: unknown,
  mode: 'single' | 'bulk'
): Promise<{ deleted: DeletedVehicle[] } | { error: string }> {
  const parsed = parseIdList(rawIds, NOUN)
  if ('error' in parsed) return { error: mode === 'single' ? VEHICLE_NOT_FOUND : parsed.error }

  const { data: rows, error: readError } = await user
    .from('vehicles')
    .select('id, make, model, registration_number')
    .in('id', parsed.ids)

  if (readError) {
    console.error('Error reading vehicles to delete:', readError)
    return { error: REMOVAL_CHECK_FAILED }
  }
  if (!rows || rows.length === 0) return { error: VEHICLE_NOT_FOUND }

  const items = rows.map((v) => ({ id: v.id, name: vehicleName(v) }))
  const ids = items.map((i) => i.id)
  const { work, error: workError } = await loadResourceWork(service, null, 'vehicle', ids, Date.now())
  if (workError) return { error: workError }

  const blocked = bulkRemovalBlockMessage('vehicle', 'delete', items, work, 'admin')
  if (blocked) return { error: blocked }

  const { data: deleted, error: deleteError } = await user
    .from('vehicles')
    .delete()
    .in('id', ids)
    .select('id, primary_image_url, business_id')

  if (deleteError) {
    console.error('Error deleting vehicles:', deleteError)
    // Trip history added between the check and the delete. Never show the raw text.
    if (isForeignKeyViolation(deleteError)) {
      return {
        error: items.length === 1
          ? removalBlockMessage('vehicle', 'delete', items[0].name, [{ ref: '', upcoming: false }]) ?? VEHICLE_IN_USE
          : `${BULK_REFUSED_PREFIX} ${VEHICLE_IN_USE}`,
      }
    }
    return { error: DELETE_FAILED }
  }

  const gone = deleted ?? []
  if (gone.length > 0) {
    // Calendar blocks point at the vehicle by id with no foreign key, so they would outlive
    // it. Not fatal: the vehicle is already gone and the blocks reference nothing usable.
    const { error: blockError } = await service
      .from('resource_unavailability')
      .delete()
      .eq('resource_type', 'vehicle')
      .in('resource_id', gone.map((v) => v.id))
    if (blockError) console.error('Deleted vehicles but not their calendar blocks:', blockError)
  }

  return { deleted: gone.map((v) => ({ url: v.primary_image_url, businessId: v.business_id })) }
}

/**
 * Why the vehicle cannot move to another vendor, or null when it can. Upcoming trips
 * belong to the current vendor, who must change the vehicle on them first; past trips
 * are fine, as before.
 */
export async function vehicleMoveBlockMessage(
  service: Client,
  vehicleId: string,
  name: string
): Promise<string | null> {
  const { work, error } = await loadResourceWork(service, null, 'vehicle', [vehicleId], Date.now())
  if (error) return error

  const upcoming = (work.get(vehicleId) ?? []).filter((w) => w.upcoming).map((w) => w.ref)
  if (upcoming.length === 0) return null

  const count = `${upcoming.length} upcoming trip${upcoming.length === 1 ? '' : 's'}`
  const pronoun = upcoming.length === 1 ? 'it' : 'them'
  return `${name} has ${count} (${refList(upcoming)}), so it cannot be moved to another vendor. The vendor must change the vehicle on ${pronoun} first, then try again.`
}
