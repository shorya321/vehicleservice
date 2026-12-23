import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { getRequestBrand, isPlatformHost } from '@/lib/business/custom-domain-brand'
import { businessFaviconIcons } from '@/lib/business/favicon'

// Platform favicon set in public/brand/. Copied rather than imported, so the
// business module keeps no dependency on the main site's code.
const PLATFORM_ICONS: Metadata['icons'] = {
  icon: [
    { url: '/brand/favicon-32.png', sizes: '32x32', type: 'image/png' },
    { url: '/brand/icon-192.png', sizes: '192x192', type: 'image/png' },
  ],
  apple: '/brand/apple-touch-icon.png',
}

/**
 * The portal never belongs in search results, on the platform domain or on a
 * tenant's subdomain or custom domain. Tenant domains cannot serve robots.txt
 * (proxy.ts only lets /business/* through), so this tag is their only signal.
 * Inlined rather than imported from lib/seo/noindex.ts: the business module
 * keeps no dependency on the main site's code.
 */
const PORTAL_ROBOTS: Metadata['robots'] = { index: false, follow: false }

/**
 * Business portals are white-label, so tenant domains get no platform icon.
 * On the platform's own domain (its /business/login, signup and so on) the
 * platform icon is correct. Signed-in portal pages replace this with the
 * tenant's own icon in (portal)/layout.tsx.
 *
 * A verified custom domain also puts the tenant's name, not the platform's, at the
 * end of every tab title under /business.
 */
export async function generateMetadata(): Promise<Metadata> {
  try {
    const host = (await headers()).get('host')
    const brand = await getRequestBrand()
    if (brand) {
      return {
        title: { template: `%s | ${brand.name}`, default: brand.name },
        icons: businessFaviconIcons({
          faviconUrl: brand.faviconUrl,
          businessName: brand.name,
          primaryColor: brand.primaryColor,
        }),
        openGraph: { type: 'website', siteName: brand.name, title: brand.name },
        robots: PORTAL_ROBOTS,
      }
    }
    return { icons: isPlatformHost(host) ? PLATFORM_ICONS : null, robots: PORTAL_ROBOTS }
  } catch {
    return { icons: null, robots: PORTAL_ROBOTS }
  }
}

export default function BusinessLayout({ children }: { children: React.ReactNode }): React.ReactNode {
  return children
}
