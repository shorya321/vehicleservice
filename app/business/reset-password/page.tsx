/**
 * Business Reset Password Page
 * Server component with metadata
 *
 * SCOPE: Business module ONLY
 */

import { Metadata } from 'next';
import { getRequestBrand } from '@/lib/business/custom-domain-brand';
import { ResetPasswordContent } from './components/reset-password-content';
import '@/app/business/globals.css';

export const metadata: Metadata = {
  title: 'Reset Password | Business Portal',
  description: 'Create a new password for your business account',
};

export default async function BusinessResetPasswordPage() {
  const brand = await getRequestBrand();

  return <ResetPasswordContent brand={brand && { name: brand.name, logoUrl: brand.logoUrl }} />;
}
