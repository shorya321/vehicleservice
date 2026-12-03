import type { createClient } from '@/lib/supabase/server'

/**
 * What stops a zone being deleted. Deleting a zone CASCADEs its zone_pricing
 * rows and sets locations.zone_id NULL (so quotes from those locations stop),
 * and bookings.from_zone_id / to_zone_id refuse it outright. Single and bulk
 * delete both ask this before deleting. Server-only: imported by actions.ts.
 */
export type ZoneUse = 'locations' | 'pricing' | 'bookings'

type Supabase = Awaited<ReturnType<typeof createClient>>

/** Canonical 8-4-4-4-12 hex. Not zod's uuid(): it rejects ids outside RFC versions. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The zones page selects one page of rows; this only bounds a forged request. */
export const MAX_BULK_ZONE_DELETE = 100

/** Zones checked at once, so a large selection does not open hundreds of requests. */
const CHECK_BATCH = 10

export const ZONE_CHECK_FAILED = 'Could not check whether the zone is in use. Nothing was deleted. Please try again.'

export const ZONE_IN_USE_FALLBACK =
  'Cannot delete: a selected zone is still in use (it has locations, pricing or bookings). Nothing was deleted.'

const MAX_NAMES_IN_MESSAGE = 5

/** Postgres foreign_key_violation. */
export function isForeignKeyViolation(error: { code?: string } | null): boolean {
  return error?.code === '23503'
}

/** Deduplicated ids, or an error message for an empty, oversized or malformed list. */
export function parseZoneIds(ids: unknown): { ids: string[] } | { error: string } {
  if (!Array.isArray(ids) || ids.length === 0) return { error: 'No zones selected' }
  const unique = [...new Set(ids)]
  if (unique.length > MAX_BULK_ZONE_DELETE) {
    return { error: `Select at most ${MAX_BULK_ZONE_DELETE} zones at a time` }
  }
  if (!unique.every((id) => typeof id === 'string' && UUID_PATTERN.test(id))) {
    return { error: 'Invalid zone selection' }
  }
  return { ids: unique as string[] }
}

/** True if the query finds at least one row; throws if it cannot run. */
async function hasAny(
  request: PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>
): Promise<boolean> {
  const { data, error } = await request
  if (error) throw new Error(error.message)
  return (data?.length ?? 0) > 0
}

/** Which of locations, pricing and bookings still reference the zone. Throws if a check fails. */
export async function zoneUses(supabase: Supabase, id: string): Promise<ZoneUse[]> {
  const either = `from_zone_id.eq.${id},to_zone_id.eq.${id}`
  const [locations, pricing, bookings] = await Promise.all([
    hasAny(supabase.from('locations').select('id').eq('zone_id', id).limit(1)),
    hasAny(supabase.from('zone_pricing').select('id').or(either).limit(1)),
    hasAny(supabase.from('bookings').select('id').or(either).limit(1)),
  ])
  const uses: ZoneUse[] = []
  if (locations) uses.push('locations')
  if (pricing) uses.push('pricing')
  if (bookings) uses.push('bookings')
  return uses
}

/** Zones (with names) that are still in use, in the order given. Throws if a check fails. */
export async function findZonesInUse(
  supabase: Supabase,
  ids: string[]
): Promise<Array<{ id: string; name: string; uses: ZoneUse[] }>> {
  const usesById = new Map<string, ZoneUse[]>()
  for (let start = 0; start < ids.length; start += CHECK_BATCH) {
    const batch = ids.slice(start, start + CHECK_BATCH)
    const results = await Promise.all(batch.map((id) => zoneUses(supabase, id)))
    batch.forEach((id, index) => usesById.set(id, results[index]))
  }

  const blockedIds = ids.filter((id) => (usesById.get(id) ?? []).length > 0)
  if (blockedIds.length === 0) return []

  const { data: rows, error } = await supabase.from('zones').select('id, name').in('id', blockedIds)
  if (error) throw new Error(error.message)
  const names = new Map((rows ?? []).map((row) => [row.id, row.name]))

  return blockedIds.map((id) => ({ id, name: names.get(id) ?? 'Unnamed zone', uses: usesById.get(id) ?? [] }))
}

/** "Can't delete 2 zones still in use: Marina (locations, pricing), Airport (bookings). ..." */
export function zonesInUseMessage(blocked: Array<{ name: string; uses: ZoneUse[] }>): string {
  const listed = blocked.slice(0, MAX_NAMES_IN_MESSAGE).map((zone) => `${zone.name} (${zone.uses.join(', ')})`)
  const more = blocked.length - listed.length
  const noun = blocked.length === 1 ? 'zone' : 'zones'
  return (
    `Can't delete ${blocked.length} ${noun} still in use: ${listed.join(', ')}` +
    `${more > 0 ? ` and ${more} more` : ''}. Nothing was deleted. ` +
    'Move their locations and remove their pricing first; zones with bookings cannot be deleted.'
  )
}
