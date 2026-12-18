/**
 * Tracks whether a tenant's own SMTP server is actually working.
 *
 * Feeds two things: the "your SMTP is failing" banner in business settings, and the
 * circuit breaker in resolve-config that stops attempting a broken tenant transport
 * after three consecutive failures.
 *
 * Best effort, like the delivery log. Never throws, never awaited by the sender.
 */

import { createAdminClient } from '@/lib/supabase/admin';
import { bustMailConfigCache } from '../transport/resolve-config';

/**
 * Records the outcome of a send that used a tenant's own credentials.
 *
 * @param businessAccountId the tenant whose transport was used
 * @param succeeded whether the message left on that transport
 * @param errorSummary owner-safe text, already redacted, stored for the settings banner
 */
export async function recordSendOutcome(
  businessAccountId: string,
  succeeded: boolean,
  errorSummary?: string
): Promise<void> {
  try {
    const admin = createAdminClient();

    if (succeeded) {
      // Only a server marked as failing is written to. The mark is cleared with the count:
      // left behind, the settings page kept saying "failing" and refused to save until the
      // owner sent a test. A null status (new password, not tested yet) is never promoted.
      // A healthy server is not written to, because every write bumps updated_at, which keys
      // the cached transporter; "last sent" comes from the delivery log instead.
      const { error } = await admin
        .from('business_email_settings')
        .update({
          consecutive_failures: 0,
          last_test_status: 'success',
          last_success_at: new Date().toISOString(),
          last_test_error: null,
        })
        .eq('business_account_id', businessAccountId)
        .eq('last_test_status', 'failure');

      if (error) console.error('[send-health] reset failed:', error.message);
      return;
    }

    // Read-then-write rather than an atomic increment: there is no RPC for this and the
    // exact count does not need to be precise, only monotonic enough to trip the
    // breaker. A lost update under concurrency delays the breaker by one send.
    const { data, error: readError } = await admin
      .from('business_email_settings')
      .select('consecutive_failures')
      .eq('business_account_id', businessAccountId)
      .maybeSingle();

    if (readError || !data) {
      if (readError) console.error('[send-health] read failed:', readError.message);
      return;
    }

    const { error } = await admin
      .from('business_email_settings')
      .update({
        consecutive_failures: data.consecutive_failures + 1,
        last_test_status: 'failure',
        last_test_error: errorSummary?.slice(0, 500) ?? null,
      })
      .eq('business_account_id', businessAccountId);

    if (error) {
      console.error('[send-health] increment failed:', error.message);
      return;
    }

    // The breaker reads consecutive_failures out of the cached config, so the new count
    // has to be visible to the next send rather than up to a TTL later.
    bustMailConfigCache(businessAccountId);
  } catch (error) {
    console.error('[send-health] unexpected failure:', error);
  }
}
