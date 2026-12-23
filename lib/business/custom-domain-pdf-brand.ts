/**
 * The logo and name a wallet PDF carries when it is downloaded from the business's own
 * custom domain. Empty anywhere else, and empty if the domain belongs to another business,
 * so the document prints as it always has.
 */

import { findCustomDomainBrand } from '@/lib/business/custom-domain-brand';
import { resolveBrandLogo, type PdfImageSource } from '@/lib/business/quotations/brand-logo';

export async function customDomainPdfBrand(
  request: Request,
  businessAccountId: string
): Promise<{ brandName?: string; logo?: PdfImageSource | null }> {
  const brand = await findCustomDomainBrand(request.headers.get('host'));
  if (brand?.businessId !== businessAccountId) return {};
  return { brandName: brand.name, logo: await resolveBrandLogo(brand.logoUrl) };
}
