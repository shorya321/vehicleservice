/**
 * The tenant whose verified custom domain a request arrived on.
 *
 * Every piece of custom-domain branding (tab title, sign-in pages, wallet PDFs, reset
 * email) goes through here, so the rule is stated once: the platform's own domain is
 * never branded and is not even looked up, and any doubt (unknown or unverified domain,
 * failed lookup) means null, which every caller renders as the generic portal.
 *
 * Server only: it reads with the service role.
 */

import { cache } from 'react';
import { headers } from 'next/headers';
import { createAdminClient } from '@/lib/supabase/admin';
import { DEFAULT_THEME_CONFIG, parseThemeConfig } from '@/lib/business/branding-utils';
import { safeHexColor } from '@/lib/business/quotations/brand-logo';

export interface CustomDomainBrand {
  businessId: string;
  name: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  primaryColor: string;
}

/** Host without its port, lower case. */
function bareHost(host: string): string {
  return host.split(':')[0].toLowerCase();
}

/** Same test proxy.ts uses to tell the platform from a tenant: the NEXT_PUBLIC_SITE_URL host. */
export function isPlatformHost(host: string | null): boolean {
  if (!host) return false;
  const platformHost = new URL(process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3001').hostname;
  return bareHost(host) === platformHost.toLowerCase();
}

type AdminClient = ReturnType<typeof createAdminClient>;

/** The domain lookup does not return the tab icon. Losing it only costs the icon. */
async function readFavicon(supabase: AdminClient, businessId: string): Promise<string | null> {
  try {
    const { data, error } = await supabase
      .from('business_accounts')
      .select('favicon_url')
      .eq('id', businessId)
      .maybeSingle();
    if (error) console.error('[custom-domain-brand] Tab icon lookup failed:', error.message);
    return data?.favicon_url ?? null;
  } catch (error) {
    console.error('[custom-domain-brand] Tab icon lookup failed:', error);
    return null;
  }
}

/** Never throws. */
export async function findCustomDomainBrand(host: string | null): Promise<CustomDomainBrand | null> {
  if (!host || isPlatformHost(host)) return null;

  try {
    const supabase = createAdminClient();
    const { data, error } = await supabase.rpc('get_business_by_custom_domain', { p_domain: bareHost(host) });
    if (error) {
      console.error('[custom-domain-brand] Domain lookup failed:', error.message);
      return null;
    }

    const business = data?.[0];
    const name = business?.brand_name?.trim() || business?.business_name?.trim();
    if (!business || !name) return null;

    return {
      businessId: business.id,
      name,
      logoUrl: business.logo_url || null,
      faviconUrl: await readFavicon(supabase, business.id),
      primaryColor: safeHexColor(
        parseThemeConfig(business.theme_config)?.accent?.primary,
        DEFAULT_THEME_CONFIG.accent.primary
      ),
    };
  } catch (error) {
    console.error('[custom-domain-brand] Domain lookup failed:', error);
    return null;
  }
}

/** For pages and layouts. One lookup per request, however many of them ask. */
export const getRequestBrand = cache(async (): Promise<CustomDomainBrand | null> =>
  findCustomDomainBrand((await headers()).get('host'))
);
