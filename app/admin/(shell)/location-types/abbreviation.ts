import { z } from 'zod'

/**
 * Location type abbreviation rule, shared by the form and the server actions.
 *
 * The abbreviation feeds trip service codes ('T' + from + to, built by
 * derive_transfer_service_code). Most live types already use two letters, so one or
 * two letters A to Z are allowed. Kept out of the 'use server' actions file, which
 * may only export async functions.
 */
export const ABBREVIATION_MESSAGE = 'Use one or two letters, A to Z.'

const ABBREVIATION_PATTERN = /^[A-Z]{1,2}$/

export const abbreviationSchema = z.string().regex(ABBREVIATION_PATTERN, ABBREVIATION_MESSAGE)

/** Uppercased and trimmed, or null when it breaks the rule. */
export function normaliseAbbreviation(raw: string): string | null {
  const value = raw.trim().toUpperCase()
  return ABBREVIATION_PATTERN.test(value) ? value : null
}
