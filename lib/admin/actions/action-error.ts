/**
 * A refusal written for the admin to read. Server actions return its message as
 * `{ error }` through runAdminAction, because production replaces any thrown message
 * with a generic one (admin audit #4).
 *
 * Kept apart from action-result.ts, which imports next/navigation, so plain helpers
 * can throw it without pulling that in.
 */
export class AdminActionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AdminActionError'
    // Keeps instanceof working if the build target is ever lowered to ES5.
    Object.setPrototypeOf(this, AdminActionError.prototype)
  }
}
