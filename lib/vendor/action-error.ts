/**
 * A refusal written for the vendor to read. Server actions return its message as
 * `{ error }` through runVendorAction, because production replaces any thrown message
 * with a generic one (vendor audit #11).
 *
 * Kept apart from action-result.ts, which imports next/navigation, so plain helpers that
 * client components also import (lib/vendor/bookings/duration.ts) can throw it.
 */
export class VendorActionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VendorActionError'
    // Keeps instanceof working if the build target is ever lowered to ES5.
    Object.setPrototypeOf(this, VendorActionError.prototype)
  }
}
