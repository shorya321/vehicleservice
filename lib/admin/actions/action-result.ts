/**
 * Server action results the admin can actually read (admin audit #4).
 *
 * A message thrown from a server action never reaches the browser in production: React
 * replaces it with "An error occurred in the Server Components render. The specific
 * message is omitted in production builds...". Dev shows the real text, so this was
 * invisible locally. A returned value is passed through unchanged, so messages meant
 * for the admin travel as `{ error }`.
 *
 * Inside an action, throw `AdminActionError` for a message the admin should see;
 * `runAdminAction` turns it into `{ error }`. Anything else is unexpected: it is logged
 * on the server and the admin gets the action's plain fallback, never database text.
 *
 * Plain module, not 'use server': a 'use server' file may only export async functions.
 */

import { unstable_rethrow } from 'next/navigation'
import { AdminActionError } from './action-error'

export { AdminActionError }

export type AdminActionFailure = { error: string }
export type AdminActionResult<T extends object = { success: true }> = T | AdminActionFailure

export function isAdminActionFailure(result: unknown): result is AdminActionFailure {
  return (
    typeof result === 'object' &&
    result !== null &&
    typeof (result as { error?: unknown }).error === 'string'
  )
}

/**
 * Runs an action body and returns its result, or `{ error }` with a message the admin
 * can read. `fallback` is what the admin sees when something unexpected fails.
 */
export async function runAdminAction<T extends object>(
  label: string,
  fallback: string,
  body: () => Promise<T>
): Promise<AdminActionResult<T>> {
  try {
    return await body()
  } catch (error) {
    // redirect(), notFound() and other Next control flow must keep propagating.
    unstable_rethrow(error)
    if (error instanceof AdminActionError) return { error: error.message }
    console.error(`[admin] ${label} failed:`, error)
    return { error: fallback }
  }
}
