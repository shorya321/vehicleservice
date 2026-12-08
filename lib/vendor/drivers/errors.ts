/**
 * What the vendor driver actions show when something fails (vendor audit 2026-12-04,
 * follow-up #3). They used to return `error.message` as-is, so database text such as
 * `duplicate key value violates unique constraint "..."` reached the screen.
 */

import { LICENCE_TAKEN_ELSEWHERE_MESSAGE } from './licence'

/** Thrown by the actions' own sign-in check, and already written for people. */
const PLAIN_MESSAGES = new Set(['Not authenticated', 'Vendor not found or not approved'])

const LICENCE_CONSTRAINT = 'vendor_drivers_license_number_key'

/** The message to show for `error`; `fallback` covers anything not written for people. */
export function driverErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object') {
    const { code, message } = error as { code?: unknown; message?: unknown }
    const text = typeof message === 'string' ? message : ''

    // A licence taken between the lookup and the write still reads as a licence clash.
    if (code === '23505' && text.includes(LICENCE_CONSTRAINT)) return LICENCE_TAKEN_ELSEWHERE_MESSAGE
    if (code === undefined && PLAIN_MESSAGES.has(text)) return text
  }
  return fallback
}
