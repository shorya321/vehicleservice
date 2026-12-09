/**
 * A refused database write, in words the admin can act on (admin audit #4 batch 2).
 *
 * Actions that return `{ error }` used to pass Postgres text straight to the screen,
 * e.g. 'duplicate key value violates unique constraint "zones_name_key"'. Each action
 * now lists the refusals its screen expects; anything else becomes its plain fallback.
 * The original error is always logged on the server, so nothing is lost for debugging.
 *
 * Plain module, not 'use server': a 'use server' file may only export async functions.
 */

export interface KnownRefusals {
  /** Unique constraint or unique index name -> message (Postgres 23505). */
  unique?: Readonly<Record<string, string>>
  /** Check constraint name -> message (Postgres 23514). */
  check?: Readonly<Record<string, string>>
  /** Message for any foreign key refusal (Postgres 23503). */
  foreignKey?: string
}

const UNIQUE_VIOLATION = '23505'
const FOREIGN_KEY_VIOLATION = '23503'
const CHECK_VIOLATION = '23514'

/** Postgres quotes the constraint name: '... constraint "zones_name_key"'. */
function constraintName(message: string): string | null {
  const match = /constraint "([^"]+)"/.exec(message)
  return match ? match[1] : null
}

function readError(error: unknown): { code?: string; message: string } {
  if (typeof error !== 'object' || error === null) return { message: '' }
  const { code, message } = error as { code?: unknown; message?: unknown }
  return {
    code: typeof code === 'string' ? code : undefined,
    message: typeof message === 'string' ? message : '',
  }
}

/**
 * The message to return as `{ error }` for a failed write. Logs the original error
 * under `[admin] <label> failed:`.
 */
export function dbRefusalMessage(
  label: string,
  error: unknown,
  fallback: string,
  known: KnownRefusals = {}
): string {
  console.error(`[admin] ${label} failed:`, error)

  const { code, message } = readError(error)
  if (code === FOREIGN_KEY_VIOLATION) return known.foreignKey ?? fallback

  const name = constraintName(message)
  if (!name) return fallback
  if (code === UNIQUE_VIOLATION) return known.unique?.[name] ?? fallback
  if (code === CHECK_VIOLATION) return known.check?.[name] ?? fallback
  return fallback
}
