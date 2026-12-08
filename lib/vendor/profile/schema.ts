/**
 * Vendor business profile rules, shared by the form and the save action so the server
 * enforces exactly what the page shows (vendor audit 2026-12-04, #10).
 *
 * Plain module, not 'use server': both sides import it.
 */

import * as z from "zod"

export const businessProfileSchema = z.object({
  business_name: z.string().min(2, "Business name must be at least 2 characters"),
  // Required here too, so an approved vendor cannot blank the address the platform
  // reaches them on after clearing the same requirement at application time.
  business_email: z.string().email("Invalid email address"),
  business_phone: z.string().min(6, "Please enter a valid phone number"),
  business_address: z.string().optional(),
  business_city: z.string().optional(),
  business_country_code: z.string().default("AE"),
  business_description: z.string().optional(),
  registration_number: z.string().min(1, "Registration number is required"),
  // Documents
  trade_license_number: z.string().optional(),
  trade_license_expiry: z.string().optional(),
  insurance_policy_number: z.string().optional(),
  insurance_expiry: z.string().optional(),
  // Banking details
  bank_name: z.string().optional(),
  account_holder_name: z.string().optional(),
  account_number: z.string().optional(),
  iban: z.string().optional(),
  swift_code: z.string().optional(),
})

export const PROFILE_LOCKED =
  "Your business profile is locked after approval. To change it, contact the admin team."
export const PROFILE_NOT_FOUND =
  "No business profile was found for your account. Please contact the admin team."
export const PROFILE_SAVE_FAILED = "Your business profile could not be saved. Please try again."
