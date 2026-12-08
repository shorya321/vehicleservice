/**
 * Client-side companion to runAdminAction (admin audit #4). A server action returns a
 * refusal as `{ error }` because production hides thrown messages; in the browser this
 * turns it back into a thrown Error, so a screen's existing catch shows the message.
 * Throwing on the client is safe: only server-side throws are masked.
 *
 * Its own module with no imports, so client components can use it.
 */
export function unwrapAdminResult<T extends object>(result: T | { error: string }): T {
  if ('error' in result && typeof result.error === 'string') {
    throw new Error(result.error)
  }
  return result as T
}
