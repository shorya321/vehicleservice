import { z } from 'zod'

export const SERVICE_CODE_MESSAGE = 'Use one to six letters, A to Z.'

/**
 * One to six capital letters. Transfer codes are T + from + to abbreviation (up to
 * five letters), and a route whose natural code already belongs to another route gets
 * one more letter (see derive_transfer_service_code), so six is the longest stored.
 */
export const serviceCodeSchema = z.string().regex(/^[A-Z]{1,6}$/, SERVICE_CODE_MESSAGE)

/** Trimmed and upper-cased, or null when it still breaks the rule. */
export function normaliseServiceCode(raw: string): string | null {
  const code = raw.trim().toUpperCase()
  return serviceCodeSchema.safeParse(code).success ? code : null
}
