/**
 * The smallest and largest wallet top-up, in AED because Stripe is always charged in AED.
 * The Add Credits window and every payment route read these, so what the owner is shown is
 * what the server accepts.
 *
 * SCOPE: Business module ONLY
 */

export const WALLET_TOPUP_MIN_AED = 40;
export const WALLET_TOPUP_MAX_AED = 40000;

export const WALLET_TOPUP_RANGE_ERROR = `Enter an amount between AED ${WALLET_TOPUP_MIN_AED.toLocaleString('en-US')} and AED ${WALLET_TOPUP_MAX_AED.toLocaleString('en-US')}`;
