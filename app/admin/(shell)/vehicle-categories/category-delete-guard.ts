/**
 * Helpers for deleting vehicle categories. Server-only: imported by actions.ts,
 * which is a 'use server' file and so may export async functions only.
 *
 * What a category delete does in the database: vehicles keep their row with
 * category_id set NULL, and vehicle types keep their row with category_id set
 * NULL ("No category"), so nothing but the category itself is deleted. The app
 * still refuses a category that vehicles use, as it always has.
 */

/** Canonical 8-4-4-4-12 hex, the shape of every id the table holds. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The list page shows 10 rows a page; this only bounds a forged request. */
export const MAX_BULK_CATEGORY_DELETE = 100

const MAX_NAMES_IN_MESSAGE = 5

export const CATEGORY_CHECK_FAILED =
  'Could not check whether the category is in use. Nothing was deleted. Please try again.'

export const CATEGORY_IN_USE_FALLBACK =
  'Cannot delete: a selected category is still in use. Nothing was deleted.'

/** Postgres foreign_key_violation. */
export function isForeignKeyViolation(error: { code?: string } | null): boolean {
  return error?.code === '23503'
}

/** Deduplicated ids, or an error message for an empty, oversized or malformed list. */
export function parseCategoryIds(ids: unknown): { ids: string[] } | { error: string } {
  if (!Array.isArray(ids) || ids.length === 0) return { error: 'No categories selected' }
  const unique = [...new Set(ids)]
  if (unique.length > MAX_BULK_CATEGORY_DELETE) {
    return { error: `Select at most ${MAX_BULK_CATEGORY_DELETE} categories at a time` }
  }
  if (!unique.every((id) => typeof id === 'string' && UUID_PATTERN.test(id))) {
    return { error: 'Invalid category selection' }
  }
  return { ids: unique as string[] }
}

/** Vehicle count per category id, from rows of `vehicles.category_id`. */
export function countVehiclesByCategory(rows: Array<{ category_id: string | null }>): Map<string, number> {
  const counts = new Map<string, number>()
  for (const row of rows) {
    if (row.category_id) counts.set(row.category_id, (counts.get(row.category_id) ?? 0) + 1)
  }
  return counts
}

/** "Can't delete 2 categories that vehicles use: Executive (1 vehicle), Vans (2 vehicles). ..." */
export function categoriesInUseMessage(blocked: Array<{ name: string; vehicles: number }>): string {
  const listed = blocked
    .slice(0, MAX_NAMES_IN_MESSAGE)
    .map((c) => `${c.name} (${c.vehicles} ${c.vehicles === 1 ? 'vehicle' : 'vehicles'})`)
  const more = blocked.length - listed.length
  const noun = blocked.length === 1 ? 'category' : 'categories'
  return (
    `Can't delete ${blocked.length} ${noun} that vehicles use: ${listed.join(', ')}` +
    `${more > 0 ? ` and ${more} more` : ''}. Nothing was deleted. ` +
    'Reassign those vehicles to other categories first.'
  )
}
