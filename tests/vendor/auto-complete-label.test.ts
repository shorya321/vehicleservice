/**
 * Trips nobody marked completed are closed by the database job
 * `auto_complete_finished_trips` 24 hours after they end, and stamped
 * `booking_assignments.auto_completed_at`. Vendor and admin screens say so, so a
 * completion nobody clicked is never mistaken for one the vendor confirmed.
 */

import { completedLabel } from '@/lib/vendor/bookings/completion'

describe('completedLabel', () => {
  it('says "Completed" for a trip the vendor or admin closed', () => {
    expect(completedLabel(null)).toBe('Completed')
    expect(completedLabel(undefined)).toBe('Completed')
  })

  it('says "Completed automatically" for a trip the job closed', () => {
    expect(completedLabel('2026-12-08T12:00:00Z')).toBe('Completed automatically')
  })
})
