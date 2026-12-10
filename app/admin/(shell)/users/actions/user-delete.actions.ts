"use server"

import { createClient } from "@/lib/supabase/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { SupabaseClient } from "@supabase/supabase-js"
import {
  getVehicleImageUrlsForUsers,
  removeVehicleImages,
} from "@/lib/vehicles/server-storage"
import { getOwnedAvatars, removeOwnedAvatars } from "@/lib/storage/avatar-cleanup"
import { removeDeletedBusinessFiles } from "@/lib/storage/business-files-cleanup"
import { revalidatePath } from "next/cache"
import { BUSINESS_CHECK_FAILED, DELETION_CHECK_FAILED } from "./delete-messages"

/**
 * Clean up the business side of a user before deleting them.
 *
 * A business tenant can have several members (one owner plus staff), so what we
 * remove depends on which one this is:
 *   - staff  -> drop only their business_users row. The tenant, its wallet and
 *               its bookings belong to the business, not to them.
 *   - owner  -> deleting the owner tears down the whole business_accounts row
 *               and cascades every child record, so refuse while other members
 *               still exist rather than destroying their data by surprise.
 */
// Every check below guards a delete. A failed check must never read as "nothing
// found": one timeout used to be enough to delete a business with its wallet history.

/** The row count, or null when the count itself failed. */
async function countRows(
  adminClient: SupabaseClient,
  table: string,
  column: string,
  value: string
): Promise<number | null> {
  const { count, error } = await adminClient
    .from(table)
    .select('id', { count: 'exact', head: true })
    .eq(column, value)

  if (error) {
    console.error(`Failed to count ${table}:`, error)
    return null
  }

  return count ?? 0
}

/**
 * Describe what a business tenant still holds, so a refusal can name it.
 * Returns an empty array for a tenant with nothing worth preserving, and null when
 * any count failed, so the caller refuses instead of treating it as empty.
 */
async function describeBusinessData(
  adminClient: SupabaseClient,
  accountId: string
): Promise<string[] | null> {
  const [bookings, quotations, walletTx] = await Promise.all([
    countRows(adminClient, 'business_bookings', 'business_account_id', accountId),
    countRows(adminClient, 'business_quotations', 'business_account_id', accountId),
    countRows(adminClient, 'wallet_transactions', 'business_account_id', accountId),
  ])

  if (bookings === null || quotations === null || walletTx === null) return null

  return [
    bookings > 0 && `${bookings} booking(s)`,
    quotations > 0 && `${quotations} quotation(s)`,
    walletTx > 0 && `${walletTx} wallet transaction(s)`,
  ].filter(Boolean) as string[]
}

/**
 * Locate the business tenant a user belongs to.
 *
 * The membership row is the trusted link. It can go missing - a tenant created
 * without one, or a row already cascaded away - and when it does the account and
 * every booking under it were silently stranded by the delete. The email
 * fallback catches that case, but is marked `viaFallback` so it can only ever
 * produce a refusal, never the deletion of a tenant we are not certain about.
 */
interface BusinessMembership {
  id: string | null
  role: string
  business_account_id: string
  viaFallback: boolean
}

/** A membership, null for a user with no business, or 'check-failed' when a lookup failed. */
async function findBusinessAccountForUser(
  adminClient: SupabaseClient,
  userId: string
): Promise<BusinessMembership | null | 'check-failed'> {
  const { data: membership, error: membershipError } = await adminClient
    .from('business_users')
    .select('id, role, business_account_id')
    .eq('auth_user_id', userId)
    .maybeSingle()

  if (membershipError) {
    console.error('Failed to look up business membership:', membershipError)
    return 'check-failed'
  }

  if (membership?.business_account_id) {
    return { ...membership, viaFallback: false }
  }

  const { data: profile, error: profileError } = await adminClient
    .from('profiles')
    .select('email')
    .eq('id', userId)
    .maybeSingle()

  if (profileError) {
    console.error('Failed to look up profile email:', profileError)
    return 'check-failed'
  }

  if (!profile?.email) return null

  const { data: account, error: accountError } = await adminClient
    .from('business_accounts')
    .select('id')
    .eq('business_email', profile.email)
    .maybeSingle()

  if (accountError) {
    console.error('Failed to look up business account by email:', accountError)
    return 'check-failed'
  }

  if (!account) return null

  return { id: null, role: 'owner', business_account_id: account.id, viaFallback: true }
}

export async function cleanupBusinessData(
  adminClient: SupabaseClient,
  userId: string
): Promise<{ error?: string }> {
  const { data: profile, error: profileError } = await adminClient
    .from('profiles')
    .select('role')
    .eq('id', userId)
    .single()

  // PGRST116 is a missing profile row: nothing to read, not a failed read.
  if (profileError && profileError.code !== 'PGRST116') {
    console.error('Failed to look up user role:', profileError)
    return { error: BUSINESS_CHECK_FAILED }
  }

  const businessUser = await findBusinessAccountForUser(adminClient, userId)

  if (businessUser === 'check-failed') return { error: BUSINESS_CHECK_FAILED }
  if (!businessUser?.business_account_id) return {}

  // Found only by email, so the membership link is broken. Never delete a tenant
  // on that evidence - refuse if it holds anything, otherwise leave it alone.
  if (businessUser.viaFallback) {
    const held = await describeBusinessData(adminClient, businessUser.business_account_id)
    if (held === null) return { error: BUSINESS_CHECK_FAILED }
    if (held.length > 0) {
      return {
        error: `This user's business account still has ${held.join(', ')}. Delete the business from Businesses first, then delete this user.`,
      }
    }
    return {}
  }

  if (profile?.role !== 'business') return {}

  // Staff member: remove the membership only, leave the tenant intact.
  if (businessUser.role !== 'owner') {
    const { error } = await adminClient
      .from('business_users')
      .delete()
      .eq('id', businessUser.id)

    if (error) {
      console.error('Failed to remove business team member:', error)
      return { error: 'Failed to remove the user from their business account' }
    }

    return {}
  }

  // Owner: refuse if the business still has other members, otherwise deleting
  // one person silently wipes the whole business and everyone else's bookings.
  const { count, error: countError } = await adminClient
    .from('business_users')
    .select('id', { count: 'exact', head: true })
    .eq('business_account_id', businessUser.business_account_id)
    .neq('id', businessUser.id)

  if (countError) {
    console.error('Failed to count business team members:', countError)
    return { error: 'Failed to check the business account team members' }
  }

  if ((count ?? 0) > 0) {
    return {
      error: `This business has ${count} other team member(s). Remove them before deleting the owner.`,
    }
  }

  // Deleting the tenant cascades its bookings, quotations and wallet history.
  // Refuse while it still holds any of that - removing a person must never be a
  // silent way to destroy a business's records.
  const { data: account } = await adminClient
    .from('business_accounts')
    .select('business_name')
    .eq('id', businessUser.business_account_id)
    .maybeSingle()

  const held = await describeBusinessData(adminClient, businessUser.business_account_id)

  if (held === null) return { error: BUSINESS_CHECK_FAILED }

  if (held.length > 0) {
    const name = account?.business_name ?? 'their business'
    return {
      error: `This user is the last member of "${name}", which still has ${held.join(', ')}. Delete the business account from Businesses first, then delete this user.`,
    }
  }

  // Empty tenant: safe to remove along with the user.
  const { error } = await adminClient
    .from('business_accounts')
    .delete()
    .eq('id', businessUser.business_account_id)

  if (error) {
    console.error('Failed to delete business account:', error)
    if (error.code === '23503') {
      return {
        error: 'This business has records created from a quotation. Remove them from their quotation before deleting.',
      }
    }
    // The detail is in the log above; database text never reaches the admin.
    return { error: "Could not delete this user's business account. Please try again." }
  }

  // The business is gone, so its uploaded logo and favicon belong to nobody.
  await removeDeletedBusinessFiles(adminClient, businessUser.business_account_id)

  return {}
}

/**
 * Remove the transfer bookings a customer placed.
 *
 * This has to be explicit. Every other table hanging off a user is torn down by
 * the auth.users -> profiles cascade, but `bookings.customer_id -> profiles(id)`
 * is declared ON DELETE SET NULL, so deleting the customer used to leave the
 * booking behind with an empty customer - visible in Bookings and counted on the
 * dashboard, with no way left to tell whose trip it was.
 *
 * Deleting the booking is enough on its own: booking_passengers,
 * booking_amenities, booking_assignments (and resource_schedules through it) and
 * reviews all cascade from bookings.id, and nothing references a booking with
 * RESTRICT.
 */
export async function deleteCustomerBookings(
  adminClient: SupabaseClient,
  userId: string
): Promise<{ error?: string }> {
  const { error } = await adminClient
    .from('bookings')
    .delete()
    .eq('customer_id', userId)

  if (error) {
    console.error('Failed to delete customer bookings:', { userId, error })
    return { error: "Could not delete this user's bookings. Please try again." }
  }

  return {}
}

/**
 * Find records that will stop `auth.admin.deleteUser` from succeeding.
 *
 * Deleting a user removes only the auth.users row and leans on
 * auth.users -> profiles -> vendor_applications -> (vehicles | vendor_drivers)
 * cascading. Two foreign keys are declared without ON DELETE and therefore
 * abort the whole statement with SQLSTATE 23503 instead:
 *
 *   vendor_direct_bookings.created_by -> auth.users   (NO ACTION)
 *   site_settings.updated_by          -> auth.users   (NO ACTION)
 *
 * vendor_direct_bookings also pins the vendor's vehicles and drivers through
 * ON DELETE RESTRICT, so a vendor's own direct bookings block them twice over.
 * Report these up front rather than letting the admin see a bare failure.
 *
 * Returns null when any check failed. Callers must refuse then: going ahead deleted
 * the user's bookings and the auth delete failed afterwards anyway.
 */
export async function findDeletionBlockers(
  adminClient: SupabaseClient,
  userId: string
): Promise<string[] | null> {
  const blockers: string[] = []

  // Direct bookings this user created (the constraint that actually fires).
  const { count: createdBookings, error: createdError } = await adminClient
    .from('vendor_direct_bookings')
    .select('id', { count: 'exact', head: true })
    .eq('created_by', userId)

  if (createdError) {
    console.error('Failed to check vendor_direct_bookings.created_by:', createdError)
    return null
  } else if (createdBookings) {
    blockers.push(`${createdBookings} direct booking(s) they created`)
  }

  // Direct bookings belonging to this user's vendor account, which pin its
  // vehicles and drivers via RESTRICT.
  const { data: application, error: applicationError } = await adminClient
    .from('vendor_applications')
    .select('id')
    .eq('user_id', userId)
    .maybeSingle()

  if (applicationError) {
    console.error('Failed to look up vendor application:', applicationError)
    return null
  } else if (application) {
    const { count: vendorBookings, error: vendorError } = await adminClient
      .from('vendor_direct_bookings')
      .select('id', { count: 'exact', head: true })
      .eq('vendor_id', application.id)

    if (vendorError) {
      console.error('Failed to check vendor_direct_bookings.vendor_id:', vendorError)
      return null
    } else if (vendorBookings) {
      blockers.push(`${vendorBookings} direct booking(s) on their vendor account`)
    }
  }

  // Site settings rows stamped with this user as the last editor.
  const { count: settingsRows, error: settingsError } = await adminClient
    .from('site_settings')
    .select('id', { count: 'exact', head: true })
    .eq('updated_by', userId)

  if (settingsError) {
    console.error('Failed to check site_settings.updated_by:', settingsError)
    return null
  } else if (settingsRows) {
    blockers.push(`${settingsRows} site settings record(s)`)
  }

  return blockers
}

export async function deleteUser(id: string) {
  const adminClient = createAdminClient()

  try {
    // Check if user is trying to delete themselves
    const supabase = await createClient()
    const { data: { user: currentUser } } = await supabase.auth.getUser()

    if (!currentUser) {
      return { error: 'Unauthorized' }
    }

    if (currentUser.id === id) {
      return { error: 'You cannot delete your own account' }
    }

    // This action deletes with the service-role key, so it must verify the
    // caller is an admin itself rather than relying on route middleware.
    const { data: callerProfile, error: callerError } = await adminClient
      .from('profiles')
      .select('role')
      .eq('id', currentUser.id)
      .single()

    if (callerError || callerProfile?.role !== 'admin') {
      return { error: 'Only admins can delete users' }
    }

    // Check if this is the last admin. Use the admin client and surface query
    // failures - a failed lookup previously read as "no admins left".
    const { data: admins, error: adminsError } = await adminClient
      .from('profiles')
      .select('id')
      .eq('role', 'admin')
      .neq('id', id)

    if (adminsError) {
      console.error('Failed to count remaining admins:', adminsError)
      return { error: 'Could not verify remaining admin users. Please try again.' }
    }

    if (!admins || admins.length === 0) {
      return { error: 'Cannot delete the last admin user' }
    }

    // Report what is pinning this user before destroying anything.
    const blockers = await findDeletionBlockers(adminClient, id)
    if (blockers === null) return { error: DELETION_CHECK_FAILED }
    if (blockers.length > 0) {
      return {
        error: `This user cannot be deleted because they are still linked to: ${blockers.join(', ')}. Remove these records first, then try again.`,
      }
    }

    // If business user, delete their business account first (cascades all business data)
    const bizCleanup = await cleanupBusinessData(adminClient, id)
    if (bizCleanup.error) return { error: bizCleanup.error }

    // After the guards, so a refusal never destroys bookings first, and before
    // the auth delete, while customer_id still points at this user.
    const bookingCleanup = await deleteCustomerBookings(adminClient, id)
    if (bookingCleanup.error) return { error: bookingCleanup.error }

    // Collect the vehicle images before the delete: deleting the user cascades
    // auth.users -> profiles -> vendor_applications -> vehicles, destroying the
    // only record of the image URLs.
    const imageUrls = (await getVehicleImageUrlsForUsers([id])).get(id) ?? []
    // The profile photo, for the same reason: the cascade removes the profile row.
    const avatars = await getOwnedAvatars(adminClient, [id])

    // Delete from auth (cascade will delete profile)
    const { error } = await adminClient.auth.admin.deleteUser(id)

    if (error) {
      // Never swallow the cause - a bare "Failed to delete user" left admins
      // with no idea which records were blocking them.
      console.error('Failed to delete user:', { id, error })

      const code = (error as { code?: string }).code
      if (code === '23503' || /foreign key|still referenced|violates/i.test(error.message)) {
        return {
          error: 'This user still has linked records that must be removed before they can be deleted.',
        }
      }

      return { error: `Failed to delete user: ${error.message}` }
    }

    // Only after the user is gone, so a failed delete never destroys live images.
    await removeVehicleImages(imageUrls)
    await removeOwnedAvatars(adminClient, avatars)

    revalidatePath('/admin/users')

    return { success: true }
  } catch (error) {
    console.error('Delete user error:', error)
    return { error: 'An unexpected error occurred' }
  }
}