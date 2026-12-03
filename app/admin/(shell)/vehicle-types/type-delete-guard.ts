/**
 * What stops a vehicle type being deleted. Every table below references
 * vehicle_types with NO ACTION, so Postgres refuses the delete anyway; these
 * checks only turn that refusal into a message that names the reason.
 * Hourly packages are not listed: they CASCADE and go with the type.
 *
 * Reads go through the admin client because RLS hides business quotation
 * rows from a signed-in admin, so a user-client count would read 0.
 */
import { createAdminClient } from '@/lib/supabase/admin'
import { countLabel, inUseMessage, mapInBatches } from '@/lib/admin/delete-guard'

export const TYPE_NOUN = { singular: 'vehicle type', plural: 'vehicle types' }
export const TYPE_CHECK_FAILED =
  'Could not check whether this vehicle type is in use. Nothing was deleted. Please try again.'
export const TYPE_IN_USE_FALLBACK =
  'This vehicle type is still in use and was not deleted. Deactivate it instead to hide it from new bookings.'
const TYPE_ADVICE = (pronoun: 'it' | 'them'): string =>
  `Deactivate ${pronoun} instead to hide ${pronoun} from new bookings.`

export interface TypeUse {
  vehicles: number
  bookings: number
  businessBookings: number
  quotes: number
}

type AdminClient = ReturnType<typeof createAdminClient>

async function countRows(supabase: AdminClient, table: string, id: string): Promise<number> {
  const { count, error } = await supabase
    // Table names come from the fixed list in typeUses, never from input.
    .from(table as 'vehicles')
    .select('id', { count: 'exact', head: true })
    .eq('vehicle_type_id', id)
  if (error) throw new Error(`${table}: ${error.message}`)
  return count ?? 0
}

/** Throws if any count cannot be read: the caller must refuse, not delete blind. */
export async function typeUses(supabase: AdminClient, id: string): Promise<TypeUse> {
  const [vehicles, bookings, groups, businessBookings, businessGroups, quoteItems, quoteOptions] =
    await Promise.all(
      [
        'vehicles',
        'bookings',
        'booking_groups',
        'business_bookings',
        'business_booking_groups',
        'business_quotation_items',
        'business_quotation_item_vehicle_options',
      ].map((table) => countRows(supabase, table, id))
    )
  // A group row sits beside its trip rows, so the larger count is the trip count.
  return {
    vehicles,
    bookings: Math.max(bookings, groups),
    businessBookings: Math.max(businessBookings, businessGroups),
    quotes: Math.max(quoteItems, quoteOptions),
  }
}

export function typeUseReasons(use: TypeUse): string[] {
  return [
    use.vehicles > 0 ? countLabel(use.vehicles, 'vehicle') : null,
    use.bookings > 0 ? countLabel(use.bookings, 'booking') : null,
    use.businessBookings > 0 ? countLabel(use.businessBookings, 'business booking') : null,
    use.quotes > 0 ? countLabel(use.quotes, 'quote') : null,
  ].filter((reason): reason is string => reason !== null)
}

/** Message for a single delete, or null when the type is free to delete. */
export function singleTypeBlockMessage(use: TypeUse): string | null {
  // Kept word for word from the original check, which admins already know.
  if (use.vehicles > 0) return `Cannot delete vehicle type. ${use.vehicles} vehicles are using this type.`
  const reasons = typeUseReasons(use)
  if (reasons.length === 0) return null
  return `Cannot delete vehicle type. It is used by ${reasons.join(', ')}. Deactivate it instead to hide it from new bookings.`
}

/** Null when every type is free to delete, otherwise the refusal naming each blocked type. */
export async function bulkTypeBlockMessage(
  supabase: AdminClient,
  types: Array<{ id: string; name: string }>
): Promise<string | null> {
  const uses = await mapInBatches(types.map((t) => t.id), (id) => typeUses(supabase, id))
  const blocked = types
    .map((type, i) => ({ name: type.name, reasons: typeUseReasons(uses[i]) }))
    .filter((row) => row.reasons.length > 0)
  return blocked.length === 0 ? null : inUseMessage(blocked, TYPE_NOUN, TYPE_ADVICE)
}
