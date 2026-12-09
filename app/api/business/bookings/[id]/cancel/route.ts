/**
 * Cancel Booking API
 *
 * Cancels a business booking. Deliberately moves no money: the wallet deduction
 * stays where it is and a refund, if one is due, is issued by the platform team
 * from the business account. Cancelling used to return the full amount whenever
 * pickup was more than 24h out, with nobody reviewing it.
 */

import { NextRequest, after } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  requireBusinessAuth,
  apiSuccess,
  apiError,
  parseRequestBody,
} from '@/lib/business/api-utils';
import { bookingCancellationSchema } from '@/lib/business/validators';
import { getCancellationEligibility } from '@/lib/business/booking-utils';
import { loadCancellationWindowMinutes } from '@/lib/business/utils/cancellation-settings';
import { hasActiveVendorAssignment } from '@/lib/business/bookings/active-assignments';
import { closeActiveAssignments } from '@/lib/bookings/unified-service';
import {
  BUSINESS_BASE_CURRENCY,
  convertFromAed,
  formatCurrency,
} from '@/lib/business/wallet-operations';
import { getExchangeRates } from '@/lib/currency/server';
import { getAppUrl } from '@/lib/email/config';
import { sendBusinessCustomerBookingCancelledEmail } from '@/lib/business/email/services/business-emails';
import { notifyBusinessBookingCancelled } from '@/lib/business/email/notify';
import {
  buildBusinessSideRecipients,
  loadBookingCreatorById,
} from '@/lib/business/email/recipients';
import { getBookingTimezone } from '@/lib/business/utils/timezone';
import { loadBusinessTripContext } from '@/lib/business/trips/context-server';

/**
 * Mail goes out inside after(), which runs on the platform's clock, not the response's.
 * A tenant's own SMTP server is a multi round-trip conversation bounded by
 * SEND_DEADLINE_MS (25s, lib/email/transport/deliver.ts), so the invocation needs room
 * past that or it is cut off mid-send with nothing written to the delivery log.
 *
 * 60 is the Vercel Hobby ceiling. Raising it needs a plan that allows it.
 */
export const maxDuration = 60;

/**
 * POST /api/business/bookings/[id]/cancel
 * Cancel booking. The wallet is not touched.
 */
export const POST = requireBusinessAuth(
  async (request: NextRequest, user, context: { params: Promise<{ id: string }> }) => {
    const { id } = await context.params;
    const bookingId = id;

    // Parse and validate request body
    const body = await parseRequestBody(request, bookingCancellationSchema);

    if (!body) {
      return apiError('Invalid request body', 400);
    }

    // Use admin client to call database function
    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );

    try {
      // Verify booking belongs to this business
      const { data: booking, error: fetchError } = await supabaseAdmin
        .from('business_bookings')
        .select(
          'business_account_id, booking_status, created_by_user_id, created_at, pickup_datetime, wallet_deduction_amount'
        )
        .eq('id', bookingId)
        .single();

      if (fetchError || !booking) {
        return apiError('Booking not found', 404);
      }

      if (booking.business_account_id !== user.businessAccountId) {
        return apiError('Unauthorized', 403);
      }

      // Staff may only cancel bookings they created themselves.
      if (user.role !== 'owner' && booking.created_by_user_id !== user.businessId) {
        return apiError('Forbidden: you can only cancel bookings you created', 403);
      }

      // Whether a vendor is on this booking. Asked of booking_assignments, never
      // of booking_status - see the helper for why the status cannot answer it.
      const { assigned, error: assignmentError } = await hasActiveVendorAssignment(
        supabaseAdmin,
        bookingId
      );

      // Fail closed. An unreadable assignments table must not be the reason a
      // booking a vendor is already driving to gets cancelled.
      if (assignmentError) {
        return apiError('Unable to verify this booking right now. Please try again.', 503);
      }

      // The same rule the booking detail page renders, evaluated again here. The
      // page decides what to show; this decides what is allowed.
      const eligibility = getCancellationEligibility(booking, {
        windowMinutes: await loadCancellationWindowMinutes(),
        hasActiveAssignment: assigned,
      });

      if (!eligibility.canCancel) {
        return apiError(eligibility.reason, 403);
      }

      // Call atomic cancellation function
      const { data: result, error } = await supabaseAdmin.rpc(
        'cancel_business_booking_with_refund',
        {
          p_booking_id: bookingId,
          p_cancellation_reason: body.cancellation_reason,
          // Always zero. The RPC still owns the row lock, the settled-status
          // guard, the cancelled_at write and the activity row; it simply skips
          // the add_to_wallet branch. Refunds are a decision, not a side effect.
          p_refund_amount: 0,
          // The function writes its own booking.cancelled activity row inside
          // the same transaction. Passing the actor is what makes that row name
          // a person instead of falling back to the system.
          p_actor_business_user_id: user.businessId,
          p_actor_name: user.memberName ?? user.memberEmail ?? undefined,
        }
      );

      if (error) {
        console.error('Booking cancellation error:', error);

        // The function refuses a booking already settled ("Cannot cancel booking with
        // status: completed"): say so plainly. Anything else is a database failure whose
        // text (relations, row ids) is not for the user; nothing changed either way.
        if (error.message.includes('Cannot cancel booking')) {
          return apiError(
            'This booking can no longer be cancelled. Refresh the page to see its current status.',
            400
          );
        }

        return apiError(
          'We could not cancel this booking. Please try again, and contact support if it keeps happening.',
          500
        );
      }

      // The RPC returns what it actually did, which is nothing: refund_amount is
      // the zero passed in, and new_balance is the balance re-read unchanged. Read
      // back rather than assumed, so the emails below state a fact.
      const refundAmount = result?.[0]?.refund_amount || 0;
      const newBalance = result?.[0]?.new_balance || 0;

      // The RPC owns the booking row, but knows nothing about vendor assignments, so
      // close them here and release the vehicle and driver.
      // Deliberately after the RPC: a cleanup failure must not undo a cancellation.
      const { error: closeError } = await closeActiveAssignments({
        businessBookingId: bookingId,
        outcome: 'cancelled',
        reason: body.cancellation_reason || 'Cancelled by business',
      });

      if (closeError) {
        console.error('Failed to close assignment after business cancellation:', closeError);
      }

      // Get booking details for email
      const { data: cancelledBooking } = await supabaseAdmin
        .from('business_bookings')
        .select(`
          booking_number,
          trip_number,
          customer_name,
          customer_email,
          pickup_address,
          dropoff_address,
          pickup_datetime,
          from_location:from_location_id(name),
          to_location:to_location_id(name)
        `)
        .eq('id', bookingId)
        .single();

      // Get business account details for email
      const { data: businessAccount } = await supabaseAdmin
        .from('business_accounts')
        .select('business_name, business_email, currency, preferred_currency')
        .eq('id', user.businessAccountId)
        .single();

      // One journey of a trip, or an hourly hire: say so in the emails. Undefined for one way.
      const tripContext = await loadBusinessTripContext(supabaseAdmin, bookingId);

      // Send cancellation emails and notification
      if (cancelledBooking && businessAccount) {
        const pickupLocation = (cancelledBooking as any).from_location?.name
          ? `${(cancelledBooking as any).from_location.name}${cancelledBooking.pickup_address ? ` - ${cancelledBooking.pickup_address}` : ''}`
          : cancelledBooking.pickup_address || 'N/A';

        const dropoffLocation = (cancelledBooking as any).to_location?.name
          ? `${(cancelledBooking as any).to_location.name}${cancelledBooking.dropoff_address ? ` - ${cancelledBooking.dropoff_address}` : ''}`
          : cancelledBooking.dropoff_address || 'N/A';

        const pickupDateTime = new Date(cancelledBooking.pickup_datetime).toLocaleString('en-US', {
          timeZone: getBookingTimezone(),
          dateStyle: 'full',
          timeStyle: 'short',
        });

        // The balance is AED. Render it in the business's preferred currency.
        const displayCurrency = businessAccount.preferred_currency || BUSINESS_BASE_CURRENCY;
        const rates = await getExchangeRates();
        const toDisplay = (aed: number) => convertFromAed(aed, displayCurrency, rates);

        // The caller does not wait on mail: this runs inside after(), once the response
        // has been flushed. The sends are awaited in there because after() keeps the
        // invocation alive only while the promise its callback returns is pending, and a
        // callback that merely starts them returns on the first tick. On a serverless host
        // that lets the instance freeze on top of the send and its delivery-log row.
        after(async () => {
          const sends: Promise<unknown>[] = [];

          // To the owner, and to the staff member who created the booking - unless that is
          // the person who just cancelled it, who watched it succeed on screen.
          const recipients = buildBusinessSideRecipients({
            ownerEmail: businessAccount.business_email,
            ownerName: businessAccount.business_name,
            creator: await loadBookingCreatorById(booking.created_by_user_id),
            actorMemberId: user.businessId,
          });

          sends.push(notifyBusinessBookingCancelled(recipients, {
            businessAccountId: user.businessAccountId,
            businessName: businessAccount.business_name,
            bookingNumber: cancelledBooking.booking_number,
            tripNumber: cancelledBooking.trip_number,
            customerName: cancelledBooking.customer_name,
            pickupLocation,
            dropoffLocation,
            pickupDateTime,
            cancellationReason: body.cancellation_reason,
            tripContext,
            // Zero, always. The template has an arm for it that says refunds are
            // reviewed by the team, so the owner is not left waiting on money that
            // is not coming by itself.
            refundAmount: 0,
            newBalance: toDisplay(newBalance),
            currency: displayCurrency,
            walletUrl: `${getAppUrl()}/business/wallet`,
          }).catch((err: unknown) => {
            console.error('Failed to send business cancellation email:', err);
          }));

          // Send cancellation email to customer
          if (cancelledBooking.customer_email) {
            sends.push(sendBusinessCustomerBookingCancelledEmail({
              businessAccountId: user.businessAccountId,
              customerName: cancelledBooking.customer_name,
              customerEmail: cancelledBooking.customer_email,
              businessName: businessAccount.business_name,
              bookingNumber: cancelledBooking.booking_number,
              tripNumber: cancelledBooking.trip_number,
              pickupLocation,
              dropoffLocation,
              pickupDateTime,
              cancellationReason: body.cancellation_reason,
              tripContext,
            }).catch((err: unknown) => {
              console.error('Failed to send customer cancellation email:', err);
            }));
          }

          await Promise.allSettled(sends);
        });

        // Create in-app notification. The type string is left as it is: it is
        // matched elsewhere to pick an icon, and renaming it buys nothing.
        //
        // Read the creator's auth id in the same round trip as the owner's,
        // because `trigger_notify_business_booking_status_changed` has ALREADY
        // written a "Booking Cancelled" row for `created_by_user_id` by the time
        // this runs. When the owner is the creator - the normal case for a
        // single-user tenant - sending this one too puts two bells in the tray
        // for one cancellation.
        const memberIds = [
          booking.created_by_user_id,
        ].filter((id): id is string => Boolean(id));

        const { data: members } = await supabaseAdmin
          .from('business_users')
          .select('id, auth_user_id, role')
          .eq('business_account_id', user.businessAccountId)
          .or(
            memberIds.length > 0
              ? `role.eq.owner,id.in.(${memberIds.join(',')})`
              : 'role.eq.owner'
          );

        const ownerUser = members?.find((m) => m.role === 'owner') ?? null;
        const creatorAuthUserId =
          members?.find((m) => m.id === booking.created_by_user_id)?.auth_user_id ?? null;

        if (ownerUser?.auth_user_id && ownerUser.auth_user_id !== creatorAuthUserId) {
          supabaseAdmin.rpc('create_business_notification', {
            p_business_user_auth_id: ownerUser.auth_user_id,
            p_category: 'booking',
            p_type: 'booking_cancelled_refund',
            p_title: `Booking Cancelled - #${cancelledBooking.trip_number || cancelledBooking.booking_number}`,
            p_message: `Booking for ${cancelledBooking.customer_name} cancelled. No refund is issued automatically; contact support if one is due.`,
            p_data: {
              booking_number: cancelledBooking.booking_number,
              trip_number: cancelledBooking.trip_number,
              refund_amount: 0,
              new_balance: newBalance,
              currency: businessAccount.currency || 'AED',
            },
            p_link: `/business/bookings/${bookingId}`,
          }).then(({ error: notifError }) => {
            if (notifError) console.error('Failed to create cancellation notification:', notifError);
          });
        }
      }

      return apiSuccess({
        message: 'Booking cancelled successfully',
        new_balance: formatCurrency(newBalance),
        refunded: false,
        refund_reason:
          'The amount held for this booking has not been returned to your wallet. Refunds are reviewed by our team.',
      });
    } catch (error) {
      console.error('Cancel booking API error:', error);
      return apiError('Failed to cancel booking', 500);
    }
  }
);
