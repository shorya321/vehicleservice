/**
 * The bookings page cards. Revenue added up cancelled bookings too, under the words
 * "This period" although no period applied, and Completed counted each journey of a trip.
 */
import fs from 'fs';
import path from 'path';
import { bookingCardFigures } from '@/app/business/(portal)/bookings/booking-figures';

const booking = (booking_status: string, total_price: number, trip: { group?: string; leg?: number } = {}) => ({
  booking_status,
  total_price,
  booking_group_id: trip.group ?? null,
  leg_index: trip.leg ?? null,
});

describe('bookingCardFigures', () => {
  it('leaves cancelled and refunded bookings out of revenue', () => {
    const { revenue } = bookingCardFigures([
      booking('confirmed', 100),
      booking('completed', 50),
      booking('pending', 25),
      booking('cancelled', 800),
      booking('refunded', 170),
    ]);
    expect(revenue).toBe(175);
  });

  it('keeps the journeys of a trip that were not cancelled', () => {
    const { revenue } = bookingCardFigures([
      booking('confirmed', 248, { group: 'g1', leg: 0 }),
      booking('cancelled', 248, { group: 'g1', leg: 1 }),
    ]);
    expect(revenue).toBe(248);
  });

  it('counts a completed trip once, like Total and Pending', () => {
    const { completedCount } = bookingCardFigures([
      booking('completed', 10),
      booking('completed', 10, { group: 'g1', leg: 0 }),
      booking('completed', 10, { group: 'g1', leg: 1 }),
      booking('confirmed', 10),
    ]);
    expect(completedCount).toBe(2);
  });

  it('is zero without bookings', () => {
    expect(bookingCardFigures([])).toEqual({ revenue: 0, completedCount: 0 });
  });

  it('is what the page shows, labelled for what it counts', () => {
    const page = fs.readFileSync(
      path.join(process.cwd(), 'app/business/(portal)/bookings/components/bookings-page-content.tsx'),
      'utf8'
    );
    expect(page).toContain('bookingCardFigures(bookings)');
    expect(page).toContain('Excluding cancelled');
    expect(page).not.toContain('This period');
  });
});
