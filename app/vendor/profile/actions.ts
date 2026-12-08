"use server"

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"
import {
  PROFILE_LOCKED,
  PROFILE_NOT_FOUND,
  PROFILE_SAVE_FAILED,
  businessProfileSchema,
} from "@/lib/vendor/profile/schema"

/**
 * Saves the signed-in vendor's business profile (vendor audit 2026-12-04, #10).
 *
 * An approved profile is locked: the page shows it read-only and changes go through the
 * admin team, so the action refuses it too rather than trusting the page. Pending and
 * rejected applications (reachable when an admin gives the vendor role first) save as
 * before. `_vendorId` comes from the browser and is ignored: the login decides whose row.
 */
export async function saveBusinessProfile(
  _vendorId: string,
  data: unknown,
  _isUpdate: boolean
): Promise<{ success?: boolean; error?: string }> {
  try {
    const supabase = await createClient()

    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: "You need to sign in again." }

    const parsed = businessProfileSchema.safeParse(data)
    if (!parsed.success) {
      return { error: parsed.error.errors[0]?.message || "Please check the profile details." }
    }
    const values = parsed.data

    const { data: application, error: readError } = await supabase
      .from('vendor_applications')
      .select('id, status')
      .eq('user_id', user.id)
      .maybeSingle()

    if (readError) {
      console.error('Error reading vendor business profile:', readError)
      return { error: PROFILE_SAVE_FAILED }
    }
    if (!application) return { error: PROFILE_NOT_FOUND }
    if (application.status === 'approved') return { error: PROFILE_LOCKED }

    const { data: saved, error } = await supabase
      .from('vendor_applications')
      .update({
        business_name: values.business_name,
        business_email: values.business_email || null,
        business_phone: values.business_phone || null,
        business_address: values.business_address || null,
        business_city: values.business_city || null,
        business_country_code: values.business_country_code,
        business_description: values.business_description || null,
        registration_number: values.registration_number,
        documents: {
          trade_license_number: values.trade_license_number || null,
          trade_license_expiry: values.trade_license_expiry || null,
          insurance_policy_number: values.insurance_policy_number || null,
          insurance_expiry: values.insurance_expiry || null,
        },
        banking_details: {
          bank_name: values.bank_name || null,
          account_holder_name: values.account_holder_name || null,
          account_number: values.account_number || null,
          iban: values.iban || null,
          swift_code: values.swift_code || null,
        },
        updated_at: new Date().toISOString(),
      })
      .eq('id', application.id)
      // An approval landing between the read above and this write still refuses it.
      .neq('status', 'approved')
      .select('id')

    if (error) {
      console.error('Error updating vendor business profile:', error)
      return { error: PROFILE_SAVE_FAILED }
    }
    // Zero rows: RLS or the approval guard filtered it out. Never report that as saved.
    if (!saved || saved.length === 0) return { error: PROFILE_SAVE_FAILED }

    revalidatePath('/vendor/profile')
    revalidatePath('/vendor/dashboard')
    return { success: true }
  } catch (error) {
    console.error('Unexpected error saving vendor business profile:', error)
    return { error: 'An unexpected error occurred' }
  }
}
