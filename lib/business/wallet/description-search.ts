/**
 * Search words for the wallet Transactions page.
 * SCOPE: Business module ONLY.
 */

/** Longer text is cut here, so it cannot outgrow the request to the database. */
export const MAX_SEARCH_LENGTH = 100;

/**
 * One case-insensitive pattern per word; a description has to match all of them.
 *
 * For the `imatch` operator, not `ilike`: the database API reads `*` as a wildcard in an `ilike`
 * value and offers no way to escape it.
 */
export function descriptionSearchPatterns(search: string | null): string[] {
  return (search ?? '')
    .slice(0, MAX_SEARCH_LENGTH)
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.replace(/[\\^$.|?*+()[\]{}]/g, '\\$&'));
}
