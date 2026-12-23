/**
 * Business Account Login Page
 * Public page for business authentication
 */

import { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getRequestBrand } from '@/lib/business/custom-domain-brand';
import { LoginPageContent } from './components/login-page-content';
import '@/app/business/globals.css';

export async function generateMetadata(): Promise<Metadata> {
  return {
    // On a tenant's custom domain the layout's title template adds the tenant's name.
    title: (await getRequestBrand()) ? 'Business Login' : 'Business Login | Vehicle Transfer Service',
    description: 'Sign in to your business account',
  };
}

export default async function BusinessLoginPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (user) {
    const { data: businessUser } = await supabase
      .from('business_users')
      .select('id')
      .eq('auth_user_id', user.id)
      .single();

    if (businessUser) {
      redirect('/business/dashboard');
    }
  }

  const brand = await getRequestBrand();

  return <LoginPageContent brand={brand && { name: brand.name, logoUrl: brand.logoUrl }} />;
}
