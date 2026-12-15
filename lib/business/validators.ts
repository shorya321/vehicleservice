/**
 * Validation Schemas for B2B Business Accounts
 * Uses Zod for runtime type validation
 */

import { z } from 'zod';
import { WALLET_TOPUP_MAX_AED, WALLET_TOPUP_MIN_AED } from '@/lib/business/wallet/topup-limits';

/**
 * Business Registration Schema
 */
export const businessRegistrationSchema = z.object({
  business_name: z.string().min(2, 'Business name must be at least 2 characters').max(100),
  business_email: z.string().email('Invalid email address'),
  business_phone: z.string().regex(/^\+?[1-9]\d{1,14}$/, 'Invalid phone number format'),
  contact_person_name: z.string().min(2).max(100),
  address: z.string().optional(),
  city: z.string().optional(),
  country_code: z.string().length(2).optional(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

export type BusinessRegistrationInput = z.infer<typeof businessRegistrationSchema>;

/**
 * Selected Addon Schema
 */
export const selectedAddonSchema = z.object({
  addon_id: z.string().uuid('Invalid addon ID'),
  quantity: z.number().int().min(1).max(10),
  unit_price: z.number().min(0, 'Unit price cannot be negative').optional(),
  total_price: z.number().min(0, 'Total price cannot be negative').optional(),
  /**
   * One age per seat (years, 0 = under 1) for addons whose `requires_child_age` is set. The
   * requirement itself is re-read from the DB in calculateBusinessBookingPrice, which also asserts
   * the length matches `quantity` and caps the total against children + infants.
   */
  child_ages: z.array(z.number().int().min(0).max(12)).max(20).optional(),
});

export type SelectedAddonInput = z.infer<typeof selectedAddonSchema>;

/**
 * Booking Creation Schema
 */
export const bookingCreationSchema = z.object({
  customer_name: z.string().min(2, 'Customer name required').max(100),
  customer_email: z.string().email('Invalid customer email'),
  customer_phone: z.string().regex(/^\+?[1-9]\d{1,14}$/, 'Invalid phone number'),
  from_location_id: z.string().uuid('Invalid location ID'),
  to_location_id: z.string().uuid('Invalid location ID'),
  pickup_address: z.string().min(5, 'Pickup address required'),
  dropoff_address: z.string().min(5, 'Dropoff address required'),
  pickup_datetime: z.string().datetime('Invalid datetime format'),
  vehicle_type_id: z.string().uuid('Invalid vehicle type ID'),
  /** Every guest (adults + children + infants). A child seat occupies a seat position. */
  passenger_count: z.number().int().min(1).max(20),
  adults: z.number().int().min(1).max(20),
  children: z.number().int().min(0).max(20),
  infants: z.number().int().min(0).max(20),
  base_price: z.number().positive('Base price must be positive'),
  total_price: z.number().positive('Total price must be positive'),
  customer_notes: z.string().max(500).optional(),
  reference_number: z.string().max(50).optional(),
  selected_addons: z.array(selectedAddonSchema).optional(),

  // Price signature (HMAC verification)
  price_signature: z.string().min(1, 'Price signature required'),
  price_signature_timestamp: z.number().positive(),
  price_signature_nonce: z.string().min(1, 'Signature nonce required'),
})
  // Every guest occupies a seat, infants included. UAE law requires a child safety seat for
  // under-4s, and that seat takes up a seat position.
  .refine((d) => d.passenger_count === d.adults + d.children + d.infants, {
    message: 'passenger_count must equal adults + children + infants',
    path: ['passenger_count'],
  })
  .refine((d) => d.adults + d.children + d.infants <= 20, {
    message: 'Maximum 20 guests',
    path: ['children'],
  });

export type BookingCreationInput = z.infer<typeof bookingCreationSchema>;

/**
 * Custom Domain Schema
 */
export const customDomainSchema = z.object({
  custom_domain: z
    .string()
    .min(4, 'Domain too short')
    .max(253, 'Domain too long')
    .regex(
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/i,
      'Invalid domain format'
    ),
});

export type CustomDomainInput = z.infer<typeof customDomainSchema>;

/** One range for every way to top up: new card, saved card and checkout page. */
const walletTopUpAmount = z.number().min(WALLET_TOPUP_MIN_AED).max(WALLET_TOPUP_MAX_AED);

/**
 * Wallet Recharge Schema
 */
export const walletRechargeSchema = z.object({
  amount: walletTopUpAmount,
  currency: z.string().optional().default('aed'),
  /**
   * window.location.origin from the caller, so the payment gateway can return the payer
   * to the host that actually holds their session cookie. Never used as given: the route
   * matches it against this tenant's own domains (lib/business/tenant-origin.ts) and
   * ignores anything else. Optional and unconstrained on purpose - a stricter rule here
   * would 400 the whole recharge for a browser still running an older client bundle.
   */
  origin: z.string().optional(),
});

export type WalletRechargeInput = z.infer<typeof walletRechargeSchema>;

/**
 * Saved card top-up
 */
export const savedCardChargeSchema = z.object({
  payment_method_id: z.string().min(1, 'Payment method ID is required'),
  amount: walletTopUpAmount,
  /** Identifies one payment attempt, so a retry is not a second charge. Absent in tabs opened before this existed. */
  attempt_id: z.string().uuid().optional(),
});

/**
 * Wallet PaymentIntent verification (the webhook's backup path)
 */
export const walletIntentVerifySchema = z.object({
  payment_intent_id: z.string().regex(/^pi_[A-Za-z0-9]+$/, 'Invalid payment intent id'),
});

/**
 * Admin Credit Adjustment Schema
 */
export const adminCreditAdjustmentSchema = z.object({
  amount: z.number().refine((val) => val !== 0, 'Amount cannot be zero'),
  reason: z.string().min(10, 'Reason must be at least 10 characters').max(200),
});

export type AdminCreditAdjustmentInput = z.infer<typeof adminCreditAdjustmentSchema>;

/**
 * Booking Cancellation Schema
 */
export const bookingCancellationSchema = z.object({
  cancellation_reason: z.string().min(10, 'Please provide a reason (minimum 10 characters)').max(500),
});

export type BookingCancellationInput = z.infer<typeof bookingCancellationSchema>;

/**
 * Business Profile Update Schema
 */
export const businessProfileUpdateSchema = z.object({
  business_name: z.string().min(2).max(100).optional(),
  business_phone: z.string().regex(/^\+?[1-9]\d{1,14}$/).optional(),
  contact_person_name: z.string().min(2).max(100).optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  country_code: z.string().length(2).optional(),
});

export type BusinessProfileUpdateInput = z.infer<typeof businessProfileUpdateSchema>;

/**
 * Quotation Numbering Settings Schema
 *
 * Mirrors the ba_quotation_prefix_format CHECK constraint on business_accounts
 * (20260731_business_quotation_number_prefix.sql). Deliberately has no
 * .transform() so the resolver's input and output types stay identical for
 * react-hook-form; callers uppercase the value before validating.
 */
export const QUOTATION_PREFIX_REGEX = /^[A-Z0-9]{2,6}$/;

export const businessQuotationSettingsSchema = z.object({
  quotation_number_prefix: z
    .string()
    .trim()
    .regex(QUOTATION_PREFIX_REGEX, 'Use 2-6 letters or digits, e.g. ACME'),
});

export type BusinessQuotationSettingsInput = z.infer<typeof businessQuotationSettingsSchema>;

/**
 * Pagination Schema
 */
export const paginationSchema = z.object({
  page: z.number().int().positive().default(1),
  limit: z.number().int().positive().max(100).default(20),
});

export type PaginationInput = z.infer<typeof paginationSchema>;

/**
 * Booking Filter Schema
 */
export const bookingFilterSchema = z.object({
  status: z.enum(['pending', 'confirmed', 'assigned', 'in_progress', 'completed', 'cancelled', 'refunded']).optional(),
  from_date: z.string().datetime().optional(),
  to_date: z.string().datetime().optional(),
  search: z.string().optional(), // Search in booking number or customer name
});

export type BookingFilterInput = z.infer<typeof bookingFilterSchema>;

/**
 * Transaction Filter Schema
 */
export const transactionFilterSchema = z.object({
  transaction_type: z.enum(['credit_added', 'booking_deduction', 'refund', 'admin_adjustment']).optional(),
  from_date: z.string().datetime().optional(),
  to_date: z.string().datetime().optional(),
});

export type TransactionFilterInput = z.infer<typeof transactionFilterSchema>;

/**
 * Business Status Update Schema (Admin)
 */
export const businessStatusSchema = z.object({
  status: z.enum(['pending', 'active', 'suspended', 'inactive', 'rejected']),
});

export type BusinessStatusInput = z.infer<typeof businessStatusSchema>;

/**
 * Hex Color Schema - reusable validation for hex colors
 */
export const hexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'Invalid hex color format (e.g., #3b82f6)');

/**
 * Theme Mode Colors Schema (for dark or light mode)
 */
export const themeModeColorsSchema = z.object({
  background: hexColorSchema.optional(),
  surface: hexColorSchema.optional(),
  card: hexColorSchema.optional(),
  sidebar: hexColorSchema.optional(),
  muted: hexColorSchema.optional(),
  text_primary: hexColorSchema.optional(),
  text_secondary: hexColorSchema.optional(),
  border: hexColorSchema.optional(),
});

/**
 * Theme Accent Colors Schema
 */
export const themeAccentColorsSchema = z.object({
  primary: hexColorSchema.optional(),
  secondary: hexColorSchema.optional(),
  tertiary: hexColorSchema.optional(),
});

/**
 * ThemeConfig Schema - matches database JSONB structure
 */
export const themeConfigSchema = z.object({
  accent: themeAccentColorsSchema.optional(),
  dark: themeModeColorsSchema.optional(),
  light: themeModeColorsSchema.optional(),
  _version: z.number().optional(),
});

export type ThemeConfigInput = z.infer<typeof themeConfigSchema>;

/**
 * Branding Settings Schema
 * Uses theme_config JSONB structure for all colors
 */
export const brandingSettingsSchema = z.object({
  // Brand Identity (separate columns)
  brand_name: z.string().min(2, 'Brand name must be at least 2 characters').max(100).optional(),

  // Theme Configuration (JSONB column)
  theme_config: themeConfigSchema.optional(),
});

export type BrandingSettingsInput = z.infer<typeof brandingSettingsSchema>;

/**
 * Logo Upload Schema
 */
export const logoUploadSchema = z.object({
  file_name: z.string().min(1, 'File name required'),
  file_size: z.number().positive().max(2097152, 'File size must not exceed 2MB'),
  mime_type: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'], {
    errorMap: () => ({ message: 'Only JPEG, PNG, WebP, and SVG images are allowed' }),
  }),
});

export type LogoUploadInput = z.infer<typeof logoUploadSchema>;

/**
 * Booking Datetime Modification Schema
 * For modifying pickup_datetime of existing bookings
 */
export const bookingDatetimeModificationSchema = z.object({
  pickup_datetime: z.string().datetime('Invalid datetime format'),
  reason: z.string().max(500, 'Reason must be 500 characters or less').optional(),
});

export type BookingDatetimeModificationInput = z.infer<typeof bookingDatetimeModificationSchema>;

/**
 * Team Member Creation Schema
 * Owners add staff members who can create bookings for customers.
 * 'role' is deliberately absent - staff is the only role this endpoint creates.
 */
export const teamMemberCreateSchema = z
  .object({
    email: z.string().email('Invalid email address'),
    full_name: z
      .string()
      .min(2, 'Full name must be at least 2 characters')
      .max(100, 'Full name must be 100 characters or less'),
    password_option: z.enum(['generate', 'custom']),
    password: z.string().min(8, 'Password must be at least 8 characters').optional(),
  })
  .refine((data) => data.password_option !== 'custom' || !!data.password, {
    message: 'Password is required when setting one manually',
    path: ['password'],
  });

export type TeamMemberCreateInput = z.infer<typeof teamMemberCreateSchema>;

/**
 * Team Member Update Schema
 * Only activation state is mutable - roles are fixed at creation.
 */
export const teamMemberUpdateSchema = z.object({
  member_id: z.string().uuid('Invalid member id'),
  is_active: z.boolean(),
});

export type TeamMemberUpdateInput = z.infer<typeof teamMemberUpdateSchema>;

/**
 * Team Member Delete Schema
 * Permanent removal of a staff member. Only offered for members who have not
 * created any bookings - anyone with booking history must be deactivated
 * instead, so their bookings keep their attribution.
 */
export const teamMemberDeleteSchema = z.object({
  member_id: z.string().uuid('Invalid member id'),
});

export type TeamMemberDeleteInput = z.infer<typeof teamMemberDeleteSchema>;

/**
 * Member Profile Schema
 * A member editing their OWN display name. Business-level details live in
 * businessProfileUpdateSchema / PUT /api/business/profile (owner only).
 */
export const memberProfileUpdateSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(100, 'Name must be 100 characters or less'),
});

export type MemberProfileUpdateInput = z.infer<typeof memberProfileUpdateSchema>;

/**
 * Change Password Schema
 * The target is always the session user - there is deliberately no user id
 * field, so this can never be pointed at somebody else's account.
 */
export const changePasswordSchema = z
  .object({
    current_password: z.string().min(1, 'Current password is required'),
    new_password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      // bcrypt silently truncates beyond 72 bytes - without this cap a user
      // could set a password whose tail is ignored.
      .max(72, 'Password must be 72 characters or less'),
  })
  .refine((data) => data.new_password !== data.current_password, {
    message: 'New password must be different from your current password',
    path: ['new_password'],
  });

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/**
 * Business Email (SMTP) Settings
 *
 * Generic SMTP only. Resend is smtp.resend.com:587 with the username literally 'resend'
 * and the API key as the password; every other provider is the same shape.
 */

/**
 * No carriage return or newline in any field that ends up in a mail header.
 * Without this, a crafted from_name could inject extra headers into every message the
 * tenant sends.
 */
const NO_CRLF = /^[^\r\n]*$/;

export const EMAIL_ADDRESS_REGEX = /^[^@\s<>,;]+@[^@\s<>,;]+\.[A-Za-z]{2,}$/;

/**
 * Hosts unreachable from the public internet, and therefore never a real mail provider.
 * Rejected in production only, so a developer can still point at a local catcher.
 * Without this the test-send button is a port scanner pointed at internal infrastructure.
 */
export const PRIVATE_HOST_PATTERN =
  /^(localhost$|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$|0\.0\.0\.0$)/i;

export const businessEmailSettingsSchema = z
  .object({
    enabled: z.boolean().default(false),
    provider_preset: z
      .enum(['custom', 'resend', 'gmail', 'ses', 'mailgun', 'postmark', 'sendgrid'])
      .default('custom'),
    smtp_host: z
      .string()
      .trim()
      .min(3, 'Enter the SMTP server hostname')
      .max(255)
      .regex(NO_CRLF)
      .regex(/^[A-Za-z0-9.\-_]+$/, 'Enter a hostname such as smtp.resend.com, not a URL'),
    smtp_port: z.coerce
      .number()
      .int('Port must be a whole number')
      .min(1)
      .max(65535)
      .default(587),
    smtp_secure: z.boolean().default(false),
    smtp_username: z.string().trim().min(1, 'Enter the SMTP username').max(320).regex(NO_CRLF),
    /**
     * Optional on update: blank means "keep the password already saved".
     * Deliberately not trimmed, because an API key may legitimately end in a character
     * that trim() would eat.
     */
    smtp_password: z.string().min(1).max(512).regex(NO_CRLF).optional(),
    from_name: z.string().trim().min(2, 'Enter a sender name').max(100).regex(NO_CRLF),
    from_email: z
      .string()
      .trim()
      .toLowerCase()
      .max(320)
      .regex(EMAIL_ADDRESS_REGEX, 'Enter a valid sender address'),
    reply_to: z
      .string()
      .trim()
      .toLowerCase()
      .max(320)
      .regex(EMAIL_ADDRESS_REGEX, 'Enter a valid reply-to address')
      .optional()
      .or(z.literal(''))
      .transform((value) => value || null),
    allow_platform_fallback: z.boolean().default(true),
  })
  .refine((value) => !(value.smtp_port === 465 && !value.smtp_secure), {
    message: 'Port 465 uses TLS from the moment it connects. Turn on "Use TLS on connect".',
    path: ['smtp_secure'],
  })
  .refine((value) => !(value.smtp_port === 587 && value.smtp_secure), {
    message: 'Port 587 starts in the clear and upgrades with STARTTLS. Turn off "Use TLS on connect".',
    path: ['smtp_secure'],
  });

export type BusinessEmailSettingsInput = z.infer<typeof businessEmailSettingsSchema>;

export const businessEmailTestSchema = z.object({
  to_email: z
    .string()
    .trim()
    .toLowerCase()
    .max(320)
    .regex(EMAIL_ADDRESS_REGEX, 'Enter a valid email address'),
});

export type BusinessEmailTestInput = z.infer<typeof businessEmailTestSchema>;
