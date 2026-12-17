/**
 * Who hears about a quotation that became bookings.
 * SCOPE: Business module ONLY.
 *
 * The business side (owner, and the staff member who converted) and the platform admin. NOT the
 * passenger: the business has been dealing with them over the quotation, and tells them itself.
 * Later updates, such as a driver being assigned, still reach the passenger as for any booking.
 *
 * Never throws: the money has already moved, and an unreachable mail server must not turn a
 * completed conversion into a failed one.
 */
import type { createAdminClient } from '@/lib/supabase/admin';
import type { BusinessUserContext } from '@/lib/business/api-utils';
import { loadBusinessBookingEmailDetails } from '@/lib/business/email/booking-details';
import { notifyBusinessBookingCreated } from '@/lib/business/email/notify';
import {
  buildBusinessSideRecipients,
  loadBookingCreatorById,
  type BookingCreator,
} from '@/lib/business/email/recipients';
import type { ConvertedTripLine } from '@/lib/business/quotations/convert-trip';
import { BUSINESS_BASE_CURRENCY } from '@/lib/business/wallet-operations';
import { getAdminEmail, getAppUrl } from '@/lib/email/config';
import { sendNewBookingNotificationEmail } from '@/lib/email/services/admin-emails';
import { sendTripCreatedEmails } from '../../../bookings/trips/trip-emails';
import { noticeLowBalance } from '../../../bookings/trips/wallet-notices';

interface ConversionNotices {
  admin: ReturnType<typeof createAdminClient>;
  user: BusinessUserContext;
  /** Round trip, multi-city and hourly trips: one set of emails per trip, not per journey. */
  trips: NonNullable<ConvertedTripLine['email']>[];
  /** One way bookings: one set of emails each. */
  bookingIds: string[];
}

export async function sendConversionNotices({ admin, user, trips, bookingIds }: ConversionNotices): Promise<void> {
  if (trips.length === 0 && bookingIds.length === 0) return;

  try {
    for (const trip of trips) {
      await sendTripCreatedEmails({ supabase: admin, user, ...trip, emailPassenger: false });
    }

    if (bookingIds.length > 0) {
      // The whole batch was converted by one person, so one lookup covers the loop.
      const creator = await loadBookingCreatorById(user.businessId);
      for (const bookingId of bookingIds) await sendOneWayEmails(bookingId, creator);
    }
  } catch (error) {
    console.error('[quotation-convert] confirmation emails failed:', error);
  }

  // Once per conversion, after every trip has been charged. Handles its own errors.
  await noticeLowBalance(admin, user.businessAccountId);
}

async function sendOneWayEmails(bookingId: string, creator: BookingCreator | null): Promise<void> {
  try {
    const details = await loadBusinessBookingEmailDetails(bookingId);
    if (!details) return;

    const shared = {
      bookingNumber: details.bookingNumber,
      tripNumber: details.tripNumber,
      customerName: details.customerName,
      pickupLocation: details.pickupLocation,
      dropoffLocation: details.dropoffLocation,
      vehicleType: details.vehicleType,
    };

    const results = await Promise.allSettled([
      notifyBusinessBookingCreated(
        buildBusinessSideRecipients({
          ownerEmail: details.businessEmail,
          ownerName: details.businessName,
          creator,
        }),
        {
          ...shared,
          businessAccountId: details.businessAccountId,
          businessName: details.businessName,
          pickupDateTime: details.pickupDateTime,
          passengerCount: details.passengerCount,
          adults: details.adults,
          children: details.children,
          infants: details.infants,
          totalPrice: details.totalPrice,
          currency: details.currency,
          walletDeducted: details.walletDeducted,
          newBalance: details.newBalance,
          bookingUrl: `${getAppUrl()}/business/bookings/${details.bookingId}`,
        }
      ),
      // async, so a missing admin address (getAdminEmail throws) rejects here and nowhere else.
      (async () =>
        sendNewBookingNotificationEmail({
          ...shared,
          adminEmail: getAdminEmail(),
          bookingId: details.bookingId,
          bookingReference: details.bookingNumber,
          customerEmail: details.customerEmail ?? '',
          customerPhone: details.customerPhone ?? 'Not provided',
          vehicleCategory: details.vehicleCategory,
          pickupDate: details.pickupDate,
          pickupTime: details.pickupTime,
          totalAmount: details.totalPrice,
          currency: BUSINESS_BASE_CURRENCY,
          bookingDetailsUrl: `${getAppUrl()}/admin/bookings/${details.bookingId}`,
        }))(),
    ]);

    for (const result of results) {
      if (result.status === 'rejected') {
        console.error(`[quotation-convert] email failed for booking ${bookingId}:`, result.reason);
      }
    }
  } catch (error) {
    console.error(`[quotation-convert] email failed for booking ${bookingId}:`, error);
  }
}
