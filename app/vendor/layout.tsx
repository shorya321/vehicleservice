/**
 * Vendor Layout
 * Shares theme with admin portal - not affected by business portal customizations
 * Uses admin-specific globals.css and AdminThemeContextProvider
 * Fetches vendor data at layout level so sidebar/header persist during page navigation
 */

import '@/app/admin/globals.css';
import { getAdminThemeSettings } from '@/lib/admin/theme-server';
import { AdminThemeContextProvider } from '@/lib/admin/theme-context';
import { VendorLayoutShell } from '@/components/layout/vendor-layout-shell';
import { VendorDataProvider } from '@/lib/vendor/vendor-data-context';
import { getCurrentUserProfile } from '@/lib/auth/user-actions';
import { createClient } from '@/lib/supabase/server';
import { getPortalLogo } from '@/lib/site-settings/portal-logo';
import { getActiveSuspension } from '@/lib/vendor/suspension';

export const dynamic = 'force-dynamic'

export default async function VendorRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [theme, logo] = await Promise.all([getAdminThemeSettings(), getPortalLogo()]);

  // Fetch vendor data at layout level so sidebar/header always have it
  let vendorData: { user?: any; vendorApplication?: any; suspension?: { reason: string; suspended_at: string } | null } = {};
  try {
    const user = await getCurrentUserProfile();
    if (user) {
      const supabase = await createClient();
      const { data: vendorApplication } = await supabase
        .from('vendor_applications')
        .select('id, business_name, status')
        .eq('user_id', user.id)
        .single();

      // Every vendor page shows the suspension banner and hides accept actions.
      const suspension =
        vendorApplication?.status === 'approved'
          ? await getActiveSuspension(vendorApplication.id)
          : null;

      vendorData = {
        user: {
          email: user.email,
          profile: user.profile,
        },
        vendorApplication,
        suspension: suspension
          ? { reason: suspension.reason, suspended_at: suspension.suspended_at }
          : null,
      };
    }
  } catch {
    // If user fetch fails (not logged in), vendorData stays empty
    // Individual pages will handle auth redirects via requireVendor()
  }

  return (
    <div className="portal-shell font-[family-name:var(--admin-font-body)]">
      <AdminThemeContextProvider theme={theme}>
        <VendorDataProvider data={vendorData}>
          <VendorLayoutShell logo={logo}>
            {children}
          </VendorLayoutShell>
        </VendorDataProvider>
      </AdminThemeContextProvider>
    </div>
  );
}
