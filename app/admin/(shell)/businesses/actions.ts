'use server';

/**
 * Server Actions for Business Account Management
 * Handles approve, reject, suspend, reactivate operations
 */

import { revalidatePath } from 'next/cache';
import { createClient } from '@supabase/supabase-js';
import { removeDomainFromVercel, isVercelConfigured } from '@/lib/vercel/api';
import { stripe } from '@/lib/stripe/server';
import {
  approveBusinessAccount,
  rejectBusinessAccount,
} from '@/lib/business/admin/account-status';
import { requireAdminAction } from '@/lib/auth/admin-action';
import { dbRefusalMessage } from '@/lib/admin/actions/db-refusal';
import { getOwnedAvatars, removeOwnedAvatars, type OwnedAvatar } from '@/lib/storage/avatar-cleanup';
import { removeDeletedBusinessFiles } from '@/lib/storage/business-files-cleanup';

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

/**
 * Every action here runs on the service-role client, which ignores RLS, so each
 * one checks the caller itself instead of relying only on the proxy's /admin
 * gate. Returns the message to show, or null for an admin. Not exported, so it
 * is not itself callable as a Server Action.
 */
async function adminDenial(): Promise<string | null> {
  const auth = await requireAdminAction();
  return 'error' in auth ? auth.error : null;
}

/**
 * Approve and reject delegate to lib/business/admin/account-status, which owns the
 * guarded status change *and* the notification to the owner. They used to do a bare
 * UPDATE here and email nobody, while the detail-page API route did email - so which
 * button an admin clicked decided whether the business ever heard back.
 */
export async function quickApproveBusinessAction(businessId: string) {
  const denied = await adminDenial();
  if (denied) return { success: false, error: denied };

  try {
    const result = await approveBusinessAccount(businessId);

    if (!result.success) {
      return { success: false, error: result.error };
    }

    revalidatePath('/admin/businesses');
    return { success: true, emailDelivered: result.emailDelivered };
  } catch (error) {
    return { success: false, error: 'Failed to approve business' };
  }
}

export async function quickRejectBusinessAction(businessId: string) {
  const denied = await adminDenial();
  if (denied) return { success: false, error: denied };

  try {
    const result = await rejectBusinessAccount(businessId);

    if (!result.success) {
      return { success: false, error: result.error };
    }

    revalidatePath('/admin/businesses');
    return { success: true, emailDelivered: result.emailDelivered };
  } catch (error) {
    return { success: false, error: 'Failed to reject business' };
  }
}

export async function quickSuspendBusinessAction(businessId: string) {
  const denied = await adminDenial();
  if (denied) return { success: false, error: denied };

  try {
    const { data: changed, error } = await supabaseAdmin
      .from('business_accounts')
      .update({ status: 'suspended', updated_at: new Date().toISOString() })
      .eq('id', businessId)
      .eq('status', 'active') // Only suspend if active
      .select('id');

    if (error) {
      return {
        success: false,
        error: dbRefusalMessage('quickSuspendBusiness', error, 'Could not suspend the business. Please try again.'),
      };
    }

    // No row changed: another admin moved it first. Saying "suspended" would be false.
    if (!changed?.length) {
      return {
        success: false,
        error: 'This business is no longer active, so it was not suspended. Refresh the page to see its current status.',
      };
    }

    revalidatePath('/admin/businesses');
    return { success: true };
  } catch (error) {
    return { success: false, error: 'Failed to suspend business' };
  }
}

export async function quickReactivateBusinessAction(businessId: string) {
  const denied = await adminDenial();
  if (denied) return { success: false, error: denied };

  try {
    const { data: changed, error } = await supabaseAdmin
      .from('business_accounts')
      .update({ status: 'active', updated_at: new Date().toISOString() })
      .eq('id', businessId)
      .eq('status', 'suspended') // Only reactivate if suspended
      .select('id');

    if (error) {
      return {
        success: false,
        error: dbRefusalMessage('quickReactivateBusiness', error, 'Could not reactivate the business. Please try again.'),
      };
    }

    if (!changed?.length) {
      return {
        success: false,
        error: 'This business is no longer suspended, so it was not reactivated. Refresh the page to see its current status.',
      };
    }

    revalidatePath('/admin/businesses');
    return { success: true };
  } catch (error) {
    return { success: false, error: 'Failed to reactivate business' };
  }
}

/**
 * One account at a time rather than a single `.in()` update, because each approval
 * owes its owner an individually addressed email. Sequential on purpose: the batch
 * is a handful of rows off one screen, and firing the sends concurrently would only
 * make a provider rate-limit harder to read.
 */
export async function bulkApproveBusinessesAction(businessIds: string[]) {
  const denied = await adminDenial();
  if (denied) return { success: false, error: denied };

  try {
    let approved = 0;
    let emailFailures = 0;

    for (const id of businessIds) {
      const result = await approveBusinessAccount(id);

      if (result.success) {
        approved++;
        if (result.emailDelivered === false) {
          emailFailures++;
        }
      }
    }

    revalidatePath('/admin/businesses');

    if (approved === 0) {
      return { success: false, error: 'No pending businesses were approved' };
    }

    return { success: true, count: approved, emailFailures };
  } catch (error) {
    return { success: false, error: 'Failed to bulk approve businesses' };
  }
}

export async function bulkSuspendBusinessesAction(businessIds: string[]) {
  const denied = await adminDenial();
  if (denied) return { success: false, error: denied };

  try {
    const { data: changed, error } = await supabaseAdmin
      .from('business_accounts')
      .update({ status: 'suspended', updated_at: new Date().toISOString() })
      .in('id', businessIds)
      .eq('status', 'active')
      .select('id');

    if (error) {
      return {
        success: false,
        error: dbRefusalMessage('bulkSuspendBusinesses', error, 'Could not suspend these businesses. Please try again.'),
      };
    }

    revalidatePath('/admin/businesses');

    // Count what changed, not what was selected: some may have been moved meanwhile.
    const count = changed?.length ?? 0;
    if (count === 0) {
      return {
        success: false,
        error: 'None of these businesses is still active, so none was suspended. Refresh the page to see their current status.',
      };
    }
    return { success: true, count };
  } catch (error) {
    return { success: false, error: 'Failed to bulk suspend businesses' };
  }
}

export async function bulkReactivateBusinessesAction(businessIds: string[]) {
  const denied = await adminDenial();
  if (denied) return { success: false, error: denied };

  try {
    const { data: changed, error } = await supabaseAdmin
      .from('business_accounts')
      .update({ status: 'active', updated_at: new Date().toISOString() })
      .in('id', businessIds)
      .eq('status', 'suspended')
      .select('id');

    if (error) {
      return {
        success: false,
        error: dbRefusalMessage('bulkReactivateBusinesses', error, 'Could not reactivate these businesses. Please try again.'),
      };
    }

    revalidatePath('/admin/businesses');

    const count = changed?.length ?? 0;
    if (count === 0) {
      return {
        success: false,
        error: 'None of these businesses is still suspended, so none was reactivated. Refresh the page to see their current status.',
      };
    }
    return { success: true, count };
  } catch (error) {
    return { success: false, error: 'Failed to bulk reactivate businesses' };
  }
}

export async function deleteBusinessAction(businessId: string) {
  const denied = await adminDenial();
  if (denied) return { success: false, error: denied };

  return deleteBusiness(businessId);
}

/** The delete itself, unguarded: callers check the admin first (once, for a bulk run). */
async function deleteBusiness(businessId: string) {
  try {
    const { data: business, error: fetchError } = await supabaseAdmin
      .from('business_accounts')
      .select('id, business_name, custom_domain, custom_domain_verified, stripe_customer_id')
      .eq('id', businessId)
      .single();

    if (fetchError || !business) {
      return { success: false, error: 'Business account not found' };
    }

    // Read the team before the delete cascades business_users away: their logins are
    // removed afterwards. A failed read must refuse, or those logins are left behind.
    const { data: businessUsers, error: membersError } = await supabaseAdmin
      .from('business_users')
      .select('auth_user_id')
      .eq('business_account_id', businessId);

    if (membersError) {
      console.error('[admin] deleteBusiness team lookup failed:', membersError);
      return {
        success: false,
        error: "Could not check this business's team. Nothing was deleted. Please try again.",
      };
    }

    const authUserIds = (businessUsers ?? []).map((u) => u.auth_user_id);
    // Their profile photos, read now: deleting a login cascades away the profile row
    // that names its photo.
    const avatars = await getOwnedAvatars(supabaseAdmin, authUserIds);

    // Database first, in one transaction: unlink converted quotation items and
    // delete the account. Anything outside the database is removed only once this
    // has succeeded, so a refused delete leaves the business exactly as it was.
    const { error: deleteError } = await supabaseAdmin.rpc('admin_delete_business', {
      p_business_id: businessId,
    });

    if (deleteError) {
      if (deleteError.code === 'P0002') {
        return { success: false, error: 'This business no longer exists. Refresh the page.' };
      }
      return {
        success: false,
        error: dbRefusalMessage('deleteBusiness', deleteError, 'Could not delete the business account. Please try again.', {
          foreignKey: 'This business still has records linked from elsewhere and cannot be deleted yet.',
        }),
      };
    }

    await removeOutsideRecords(business, authUserIds, avatars);

    revalidatePath('/admin/businesses');
    return { success: true };
  } catch (error) {
    console.error('[admin] deleteBusiness failed:', error);
    return { success: false, error: 'Failed to delete business account' };
  }
}

interface DeletedBusiness {
  id: string;
  custom_domain: string | null;
  custom_domain_verified: boolean | null;
  stripe_customer_id: string | null;
}

/**
 * Clean-up after the database delete has succeeded. The business is already gone, so
 * a failure here cannot be undone or retried from the screen: each one is logged with
 * the id needed to finish it by hand.
 */
async function removeOutsideRecords(
  business: DeletedBusiness,
  authUserIds: string[],
  avatars: OwnedAvatar[]
): Promise<void> {
  if (business.custom_domain && business.custom_domain_verified && isVercelConfigured()) {
    try {
      const result = await removeDomainFromVercel(business.custom_domain);
      if (!result.success) {
        console.error(`[admin] deleteBusiness ${business.id}: Vercel domain ${business.custom_domain} not removed:`, result.error);
      }
    } catch (error) {
      console.error(`[admin] deleteBusiness ${business.id}: Vercel domain ${business.custom_domain} not removed:`, error);
    }
  }

  if (business.stripe_customer_id && stripe) {
    try {
      await stripe.customers.del(business.stripe_customer_id);
    } catch (stripeError: unknown) {
      const isAlreadyDeleted =
        stripeError instanceof Error &&
        'code' in stripeError &&
        (stripeError as { code: string }).code === 'resource_missing';
      if (!isAlreadyDeleted) {
        console.error(`[admin] deleteBusiness ${business.id}: Stripe customer ${business.stripe_customer_id} not deleted:`, stripeError);
      }
    }
  }

  const deletedLogins: string[] = [];
  for (const authUserId of authUserIds) {
    // deleteUser returns its error rather than throwing it.
    const { error } = await supabaseAdmin.auth.admin.deleteUser(authUserId);
    if (error) {
      console.error(`[admin] deleteBusiness ${business.id}: login ${authUserId} not deleted:`, error);
    } else {
      deletedLogins.push(authUserId);
    }
  }

  // Only for logins actually deleted: a login left behind still shows its photo.
  await removeOwnedAvatars(supabaseAdmin, avatars.filter((avatar) => deletedLogins.includes(avatar.userId)));

  // Its uploaded logo and favicon, in the business's own folder.
  await removeDeletedBusinessFiles(supabaseAdmin, business.id);
}

export async function bulkDeleteBusinessesAction(businessIds: string[]) {
  const denied = await adminDenial();
  if (denied) return { success: false, error: denied };

  try {
    let successCount = 0;
    let failCount = 0;

    for (const id of businessIds) {
      const result = await deleteBusiness(id);
      if (result.success) {
        successCount++;
      } else {
        failCount++;
      }
    }

    revalidatePath('/admin/businesses');

    if (failCount > 0) {
      return {
        success: successCount > 0,
        error: `Deleted ${successCount} of ${businessIds.length} businesses. ${failCount} failed.`,
        count: successCount,
      };
    }

    return { success: true, count: successCount };
  } catch (error) {
    return { success: false, error: 'Failed to bulk delete businesses' };
  }
}
