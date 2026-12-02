'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { requireAdminAction } from '@/lib/auth/admin-action';
import { getAppUrl } from '@/lib/email/config';
import {
  sendVendorSuspendedEmail,
  sendVendorReinstatedEmail,
} from '@/lib/email/services/vendor-suspension-emails';
import { suspendBlockedMessage } from '@/lib/vendor/suspension';

// No type exports from this file: a 'use server' module may only export async functions.

const suspendSchema = z.object({
  vendorId: z.string().uuid(),
  reason: z.string().trim().min(1, 'A reason is required').max(2000, 'Reason is too long (2000 characters max)'),
});

const reinstateSchema = z.object({
  vendorId: z.string().uuid(),
  note: z.string().trim().max(2000, 'Note is too long (2000 characters max)').optional(),
});

type SupabaseServer = Awaited<ReturnType<typeof createClient>>;

/** Same order as the approval mail: business_email, then the account email. */
async function loadVendorContact(
  supabase: SupabaseServer,
  vendorId: string
): Promise<{ businessName: string; email: string } | null> {
  const { data: application } = await supabase
    .from('vendor_applications')
    .select('business_name, business_email, user_id')
    .eq('id', vendorId)
    .single();
  if (!application) return null;

  let email = application.business_email || '';
  if (!email && application.user_id) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('email')
      .eq('id', application.user_id)
      .single();
    email = profile?.email || '';
  }
  return { businessName: application.business_name, email };
}

function revalidateVendorPages(vendorId: string): void {
  revalidatePath(`/admin/vendor-applications/${vendorId}`);
  revalidatePath('/admin/vendor-applications');
}

export async function suspendVendor(input: { vendorId: string; reason: string }) {
  const auth = await requireAdminAction();
  if ('error' in auth) return { error: auth.error };

  const parsed = suspendSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Invalid input' };

  try {
    const supabase = await createClient();
    const contact = await loadVendorContact(supabase, parsed.data.vendorId);
    if (!contact) return { error: 'Vendor not found' };

    const { data, error } = await supabase.rpc('suspend_vendor', {
      p_vendor_id: parsed.data.vendorId,
      p_reason: parsed.data.reason,
    });
    if (error) {
      console.error('[suspendVendor] RPC error:', error);
      return { error: 'Failed to suspend vendor' };
    }

    const result = (data ?? {}) as Record<string, unknown>;
    if (result.error) return { error: String(result.error) };
    if (result.blocked) {
      return {
        blocked: true as const,
        error: suspendBlockedMessage(contact.businessName, {
          pending: Number(result.pending ?? 0),
          accepted: Number(result.accepted ?? 0),
          refs: Array.isArray(result.refs) ? result.refs.map(String) : [],
        }),
      };
    }

    revalidateVendorPages(parsed.data.vendorId);

    if (!contact.email) {
      console.error('[suspendVendor] no address on file for vendor', parsed.data.vendorId);
      return { success: true as const, emailDelivered: false };
    }
    const emailResult = await sendVendorSuspendedEmail({
      email: contact.email,
      name: contact.businessName,
      reason: parsed.data.reason,
      profileUrl: `${getAppUrl()}/vendor/profile`,
    });
    if (!emailResult.success) console.error('[suspendVendor] email failed:', emailResult.error);
    return { success: true as const, emailDelivered: emailResult.success };
  } catch (error) {
    console.error('[suspendVendor] unexpected error:', error);
    return { error: 'An unexpected error occurred' };
  }
}

export async function reinstateVendor(input: { vendorId: string; note?: string }) {
  const auth = await requireAdminAction();
  if ('error' in auth) return { error: auth.error };

  const parsed = reinstateSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Invalid input' };

  try {
    const supabase = await createClient();
    const contact = await loadVendorContact(supabase, parsed.data.vendorId);
    if (!contact) return { error: 'Vendor not found' };

    const note = parsed.data.note || undefined;
    const { data, error } = await supabase.rpc('reinstate_vendor', {
      p_vendor_id: parsed.data.vendorId,
      p_note: note,
    });
    if (error) {
      console.error('[reinstateVendor] RPC error:', error);
      return { error: 'Failed to reinstate vendor' };
    }
    const result = (data ?? {}) as Record<string, unknown>;
    if (result.error) return { error: String(result.error) };

    revalidateVendorPages(parsed.data.vendorId);

    if (!contact.email) return { success: true as const, emailDelivered: false };
    const emailResult = await sendVendorReinstatedEmail({
      email: contact.email,
      name: contact.businessName,
      note: note ?? null,
      dashboardUrl: `${getAppUrl()}/vendor/dashboard`,
    });
    if (!emailResult.success) console.error('[reinstateVendor] email failed:', emailResult.error);
    return { success: true as const, emailDelivered: emailResult.success };
  } catch (error) {
    console.error('[reinstateVendor] unexpected error:', error);
    return { error: 'An unexpected error occurred' };
  }
}
