/**
 * Server action results the vendor can actually read (vendor audit 2026-12-04, #11).
 *
 * A message thrown from a server action never reaches the browser in production: React
 * replaces it with "An error occurred in the Server Components render. The specific
 * message is omitted in production builds...". Dev shows the real text, so this was
 * invisible locally. A returned value is passed through unchanged, so messages meant
 * for the vendor travel as `{ error }`.
 *
 * Inside an action, throw `VendorActionError` for a message the vendor should see;
 * `runVendorAction` turns it into `{ error }`. Anything else is unexpected: it is logged
 * on the server and the vendor gets the action's plain fallback, never internal detail.
 *
 * Plain module, not 'use server': a 'use server' file may only export async functions.
 */

import { unstable_rethrow } from 'next/navigation'

export type ActionFailure = { error: string }
export type ActionResult<T extends object = { success: true }> = T | ActionFailure

/** A refusal whose message is written for the vendor and safe to show as is. */
export class VendorActionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VendorActionError'
    Object.setPrototypeOf(this, VendorActionError.prototype)
  }
}

export function isActionFailure(result: unknown): result is ActionFailure {
  return (
    typeof result === 'object' &&
    result !== null &&
    typeof (result as { error?: unknown }).error === 'string'
  )
}

/**
 * Runs an action body and returns its result, or `{ error }` with a message the vendor
 * can read. `fallback` is what the vendor sees when something unexpected fails.
 */
export async function runVendorAction<T extends object>(
  label: string,
  fallback: string,
  body: () => Promise<T>
): Promise<ActionResult<T>> {
  try {
    return await body()
  } catch (error) {
    // redirect(), notFound() and other Next control flow must keep propagating.
    unstable_rethrow(error)
    if (error instanceof VendorActionError) return { error: error.message }
    console.error(`[vendor] ${label} failed:`, error)
    return { error: fallback }
  }
}
