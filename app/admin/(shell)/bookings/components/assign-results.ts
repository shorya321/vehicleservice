/**
 * How many of the other journeys of a trip could not be assigned (admin audit #4).
 * assignBookingToVendor returns a refusal as `{ error }` rather than throwing, so a
 * fulfilled call can still be a failure; a rejected call is one too (network, crash).
 */
export function countFailedJourneys(results: PromiseSettledResult<unknown>[]): number {
  return results.filter(
    (r) =>
      r.status === 'rejected' ||
      (typeof r.value === 'object' && r.value !== null && 'error' in r.value)
  ).length
}
