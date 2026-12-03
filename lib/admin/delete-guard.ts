/**
 * Shared pieces for admin delete actions that must refuse rows still in use.
 * Server-only: imported by 'use server' action files, which may export async
 * functions only, so plain helpers live here.
 */

/** Canonical 8-4-4-4-12 hex, the shape of every id these tables hold. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** List pages show 10 rows a page; this only bounds a forged request. */
export const MAX_BULK_DELETE = 100

/** Usage checks run at once, so a large selection does not open hundreds of requests. */
export const CHECK_BATCH = 10

const MAX_NAMES_IN_MESSAGE = 5

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value)
}

/** Postgres foreign_key_violation. */
export function isForeignKeyViolation(error: { code?: string } | null): boolean {
  return error?.code === '23503'
}

/** Deduplicated ids, or an error for an empty, oversized or malformed list. */
export function parseIdList(
  ids: unknown,
  noun: { plural: string; singular: string }
): { ids: string[] } | { error: string } {
  if (!Array.isArray(ids) || ids.length === 0) return { error: `No ${noun.plural} selected` }
  const unique = [...new Set(ids)]
  if (unique.length > MAX_BULK_DELETE) return { error: `Select at most ${MAX_BULK_DELETE} ${noun.plural} at a time` }
  if (!unique.every(isUuid)) return { error: `Invalid ${noun.singular} selection` }
  return { ids: unique as string[] }
}

/** "2 bookings", "1 booking". */
export function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`
}

/** Runs `check` for every id, CHECK_BATCH at a time, keeping input order. */
export async function mapInBatches<T>(ids: string[], check: (id: string) => Promise<T>): Promise<T[]> {
  const results: T[] = []
  for (let start = 0; start < ids.length; start += CHECK_BATCH) {
    results.push(...(await Promise.all(ids.slice(start, start + CHECK_BATCH).map(check))))
  }
  return results
}

/**
 * "Can't delete 2 addons still in use: Infant Car Seat (2 bookings), Golf
 * Clubs (1 quote). Nothing was deleted. Deactivate them instead to hide
 * them from new bookings."
 */
export function inUseMessage(
  blocked: Array<{ name: string; reasons: string[] }>,
  noun: { plural: string; singular: string },
  advice: (pronoun: 'it' | 'them') => string
): string {
  const listed = blocked.slice(0, MAX_NAMES_IN_MESSAGE).map((row) => `${row.name} (${row.reasons.join(', ')})`)
  const more = blocked.length - listed.length
  return (
    `Can't delete ${blocked.length} ${blocked.length === 1 ? noun.singular : noun.plural} still in use: ` +
    `${listed.join(', ')}${more > 0 ? ` and ${more} more` : ''}. Nothing was deleted. ${advice(blocked.length === 1 ? 'it' : 'them')}`
  )
}
