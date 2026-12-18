/**
 * The Revenue and Completed cards on the bookings page.
 * SCOPE: Business module ONLY.
 */

interface CardBooking {
  booking_status: string;
  total_price: number;
  booking_group_id?: string | null;
  leg_index?: number | null;
}

/** Statuses whose price no longer counts as business done. */
const CALLED_OFF = ['cancelled', 'refunded'];

/**
 * Revenue adds every journey still on, so a trip with one journey cancelled keeps the rest.
 * Completed counts a trip once, by its first journey, as the Total and Pending cards do.
 */
export function bookingCardFigures(bookings: CardBooking[]): {
  revenue: number;
  completedCount: number;
} {
  return {
    revenue: bookings
      .filter((b) => !CALLED_OFF.includes(b.booking_status))
      .reduce((sum, b) => sum + b.total_price, 0),
    completedCount: bookings.filter(
      (b) => b.booking_status === 'completed' && (!b.booking_group_id || b.leg_index === 0)
    ).length,
  };
}
