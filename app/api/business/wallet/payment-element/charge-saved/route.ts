/**
 * Payment Element - Charge Saved Payment Method
 * Charges a previously saved payment method for wallet recharge
 */

import { NextRequest } from 'next/server';
import Stripe from 'stripe';
import { STRIPE_API_VERSION } from '@/lib/stripe/api-version'
import {
  requireBusinessOwner,
  apiSuccess,
  apiError,
} from '@/lib/business/api-utils';
import { savedCardChargeSchema } from '@/lib/business/validators';
import { parseTopUpBody } from '../../_lib/parse-top-up-body';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: STRIPE_API_VERSION,
});

const UNCONFIRMED_ERROR =
  "We couldn't confirm this payment. Check your wallet transactions before paying again.";

/** True only when Stripe definitely did not take the money. */
function isRefusal(error: unknown): error is Stripe.errors.StripeError {
  return (
    error instanceof Stripe.errors.StripeCardError ||
    (error instanceof Stripe.errors.StripeInvalidRequestError &&
      error.code !== 'idempotency_key_in_use')
  );
}

/**
 * POST /api/business/wallet/payment-element/charge-saved
 * Charge a saved payment method for wallet recharge
 *
 * The wallet window relies on the status: 402 means not charged, 5xx means unknown.
 */
export const POST = requireBusinessOwner(async (request: NextRequest, user) => {
  // Parse and validate request body
  const { body, error: bodyError } = await parseTopUpBody(request, savedCardChargeSchema);

  if (!body) {
    return apiError(bodyError, 400);
  }

  const { payment_method_id, amount, attempt_id } = body;

  try {
    const { createClient } = await import('@/lib/supabase/server');
    const supabase = await createClient();

    // Get business account details
    const { data: businessAccount, error: accountError } = await supabase
      .from('business_accounts')
      .select(
        'id, business_name, business_email, stripe_customer_id'
      )
      .eq('id', user.businessAccountId)
      .single();

    if (accountError || !businessAccount) {
      console.error('Error fetching business account:', accountError);
      return apiError('Failed to fetch business account', 500);
    }

    // Verify customer ID exists
    if (!businessAccount.stripe_customer_id) {
      return apiError('No Stripe customer found for this business', 400);
    }

    // Verify payment method belongs to this business
    const { data: savedPM, error: pmError } = await supabase
      .from('payment_methods')
      .select('id, stripe_payment_method_id, is_active')
      .eq('id', payment_method_id)
      .eq('business_account_id', user.businessAccountId)
      .eq('is_active', true)
      .single();

    if (pmError || !savedPM) {
      return apiError('Payment method not found or inactive', 404);
    }

    // Wallet top-ups always settle in AED, matching the Stripe Checkout path.
    // preferred_currency is a display preference and must not pick the charge currency.
    const currency = 'aed';

    // Create and confirm PaymentIntent with saved payment method
    const paymentIntent = await stripe.paymentIntents.create(
      {
        amount: Math.round(amount * 100), // Convert to cents
        currency: currency.toLowerCase(),
        customer: businessAccount.stripe_customer_id,
        payment_method: savedPM.stripe_payment_method_id,
        confirm: true, // Confirm immediately
        off_session: true, // Allow off-session payments
        metadata: {
          business_account_id: user.businessAccountId,
          business_user_id: user.businessId,
          transaction_type: 'credit_added',
          payment_method_type: 'saved',
        },
        description: `Wallet recharge for ${businessAccount.business_name} (saved card)`,
      },
      attempt_id
        ? { idempotencyKey: `wallet-saved-card-${user.businessAccountId}-${attempt_id}` }
        : undefined
    );

    // Update last_used_at for this payment method
    await supabase
      .from('payment_methods')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', payment_method_id);

    // Check payment status
    if (paymentIntent.status === 'succeeded') {
      return apiSuccess({
        message: 'Payment successful',
        payment_intent_id: paymentIntent.id,
        status: paymentIntent.status,
        amount,
        currency: currency.toUpperCase(),
      });
    } else if (paymentIntent.status === 'requires_action') {
      // 3D Secure or similar action required
      return apiSuccess({
        message: 'Additional authentication required',
        payment_intent_id: paymentIntent.id,
        client_secret: paymentIntent.client_secret,
        status: paymentIntent.status,
        requires_action: true,
      });
    } else if (
      paymentIntent.status === 'requires_payment_method' ||
      paymentIntent.status === 'canceled'
    ) {
      return apiError(`Payment ${paymentIntent.status}`, 402);
    } else {
      return apiError(UNCONFIRMED_ERROR, 502);
    }
  } catch (error) {
    console.error('Saved card charge error:', error);

    return isRefusal(error) ? apiError(error.message, 402) : apiError(UNCONFIRMED_ERROR, 502);
  }
});
