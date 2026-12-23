/**
 * Business Forgot Password Page
 * Server component with metadata
 *
 * SCOPE: Business module ONLY
 */

import { Metadata } from 'next';
import { getRequestBrand } from '@/lib/business/custom-domain-brand';
import { ForgotPasswordContent } from './components/forgot-password-content';
import '@/app/business/globals.css';

export const metadata: Metadata = {
  title: 'Forgot Password | Business Portal',
  description: 'Reset your business account password',
};

export default async function BusinessForgotPasswordPage() {
  const brand = await getRequestBrand();

  return <ForgotPasswordContent brand={brand && { name: brand.name, logoUrl: brand.logoUrl }} />;
}
