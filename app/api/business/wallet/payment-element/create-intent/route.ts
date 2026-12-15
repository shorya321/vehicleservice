/**
 * Payment Element - Create Payment Intent
 * Creates a Stripe PaymentIntent for wallet recharge with Payment Element
 */

import { NextRequest } from 'next/server';
import Stripe from 'stripe';
import { STRIPE_API_VERSION } from '@/lib/stripe/api-version'
import {
  requireBusinessOwner,
  apiSuccess,
  apiError,
} from '@/lib/business/api-utils';
import { walletRechargeSchema } from '@/lib/business/validators';
import {
  getOrCreateBusinessStripeCustomer,
  formatBusinessDetails,
} from '@/lib/stripe/business-customer';
import { parseTopUpBody } from '../../_lib/parse-top-up-body';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: STRIPE_API_VERSION,
});

/**
 * POST /api/business/wallet/payment-element/create-intent
 * Create PaymentIntent for wallet recharge using Payment Element
 */
export const POST = requireBusinessOwner(async (request: NextRequest, user) => {
  // Parse and validate request body
  const { body, error: bodyError } = await parseTopUpBody(request, walletRechargeSchema);

  if (!body) {
    return apiError(bodyError, 400);
  }

  const { amount } = body;

  try {
    const { createClient } = await import('@/lib/supabase/server');
    const supabase = await createClient();

    // Get business account details
    const { data: businessAccount, error: accountError } = await supabase
      .from('business_accounts')
      .select(
        'id, business_name, business_email, business_phone, address, city, country_code, payment_element_enabled'
      )
      .eq('id', user.businessAccountId)
      .single();

    if (accountError || !businessAccount) {
      console.error('Error fetching business account:', accountError);
      return apiError('Failed to fetch business account', 500);
    }

    // Check if Payment Element is enabled
    if (!businessAccount.payment_element_enabled) {
      return apiError('Payment Element is not enabled for this business', 403);
    }

    // Wallet top-ups always settle in AED, matching the Stripe Checkout path.
    // preferred_currency is a display preference and must not pick the charge currency.
    const currency = 'aed';

    // Get or create Stripe customer for this business
    // This ensures payment methods can be reused instead of creating duplicates
    const customerId = await getOrCreateBusinessStripeCustomer(
      user.businessAccountId,
      formatBusinessDetails(businessAccount)
    );

    // Create PaymentIntent
    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(amount * 100), // Convert to cents
      currency: currency.toLowerCase(),
      customer: customerId, // Attach to customer to enable payment method reuse
      automatic_payment_methods: {
        enabled: true,
        allow_redirects: 'never', // Embedded flow only
      },
      metadata: {
        business_account_id: user.businessAccountId,
        business_user_id: user.businessId,
        transaction_type: 'credit_added',
      },
      description: `Wallet recharge for ${businessAccount.business_name}`,
      setup_future_usage: 'off_session', // Allow saving payment method
    });

    return apiSuccess({
      client_secret: paymentIntent.client_secret,
      payment_intent_id: paymentIntent.id,
      amount,
      currency: currency.toUpperCase(),
    });
  } catch (error) {
    console.error('PaymentIntent creation error:', error);
    if (error instanceof Stripe.errors.StripeError) {
      return apiError(error.message, 400);
    }
    return apiError('Failed to create payment intent', 500);
  }
});
