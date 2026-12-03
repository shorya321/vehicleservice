/**
 * What stops an addon being deleted. All three tables reference addons with
 * RESTRICT, so Postgres refuses the delete anyway; these checks only turn
 * that refusal into a message that names the reason.
 *
 * Reads go through the admin client: RLS hides booking_amenities and the
 * business quotation tables from a signed-in admin, so a user-client count
 * reads 0 and the old check never fired.
 */
import { createAdminClient } from '@/lib/supabase/admin'
import { countLabel, inUseMessage, mapInBatches } from '@/lib/admin/delete-guard'

export const ADDON_NOUN = { singular: 'addon', plural: 'addons' }
export const ADDON_CHECK_FAILED =
  'Could not check whether this addon is in use. Nothing was deleted. Please try again.'
export const ADDON_IN_USE_FALLBACK =
  'This addon is still in use and was not deleted. Deactivate it instead to hide it from new bookings.'
const ADDON_ADVICE = (pronoun: 'it' | 'them'): string =>
  `Deactivate ${pronoun} instead to hide ${pronoun} from new bookings.`

export interface AddonUse {
  businessBookings: number
  customerBookings: number
  quotes: number
}

type AdminClient = ReturnType<typeof createAdminClient>

async function countRows(supabase: AdminClient, table: string, id: string): Promise<number> {
  const { count, error } = await supabase
    // Table names come from the fixed list in addonUses, never from input.
    .from(table as 'booking_amenities')
    .select('id', { count: 'exact', head: true })
    .eq('addon_id', id)
  if (error) throw new Error(`${table}: ${error.message}`)
  return count ?? 0
}

/** Throws if any count cannot be read: the caller must refuse, not delete blind. */
export async function addonUses(supabase: AdminClient, id: string): Promise<AddonUse> {
  const [businessBookings, customerBookings, quotes] = await Promise.all(
    ['business_booking_addons', 'booking_amenities', 'business_quotation_item_addons'].map((table) =>
      countRows(supabase, table, id)
    )
  )
  return { businessBookings, customerBookings, quotes }
}

/** Message for a single delete, or null when the addon is free to delete. */
export function singleAddonBlockMessage(use: AddonUse): string | null {
  // The first two are kept word for word from the original checks.
  if (use.businessBookings > 0) {
    return `Cannot delete addon. ${use.businessBookings} business bookings are using this addon.`
  }
  if (use.customerBookings > 0) {
    return `Cannot delete addon. ${use.customerBookings} customer bookings are using this addon.`
  }
  if (use.quotes > 0) return `Cannot delete addon. ${use.quotes} business quotes are using this addon.`
  return null
}

function addonUseReasons(use: AddonUse): string[] {
  return [
    use.customerBookings > 0 ? countLabel(use.customerBookings, 'booking') : null,
    use.businessBookings > 0 ? countLabel(use.businessBookings, 'business booking') : null,
    use.quotes > 0 ? countLabel(use.quotes, 'quote') : null,
  ].filter((reason): reason is string => reason !== null)
}

/** Null when every addon is free to delete, otherwise the refusal naming each blocked addon. */
export async function bulkAddonBlockMessage(
  supabase: AdminClient,
  addons: Array<{ id: string; name: string }>
): Promise<string | null> {
  const uses = await mapInBatches(addons.map((a) => a.id), (id) => addonUses(supabase, id))
  const blocked = addons
    .map((addon, i) => ({ name: addon.name, reasons: addonUseReasons(uses[i]) }))
    .filter((row) => row.reasons.length > 0)
  return blocked.length === 0 ? null : inUseMessage(blocked, ADDON_NOUN, ADDON_ADVICE)
}
