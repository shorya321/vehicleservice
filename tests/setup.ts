/**
 * Jest Test Setup
 *
 * This file runs before each test suite to set up the test environment
 */

import { config } from 'dotenv';
import path from 'path';

// Load environment variables from .env.local
config({ path: path.resolve(__dirname, '../.env.local') });

// Set test environment variables
Object.assign(process.env, { NODE_ENV: 'test' });

// Never reach a live service from a test. .env.local holds the production
// Supabase service key among others; with it, every run wrote fake delivery
// rows into the live business_email_log. Each live credential is replaced,
// not just defaulted, and 127.0.0.1:9 refuses connections at once.
// tests/security/test-env-isolation.test.ts fails if one slips back in.
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
  RESEND_API_KEY: 're_test_dummy_key',
  STRIPE_SECRET_KEY: 'sk_test_mock_secret_key_123',
  STRIPE_WEBHOOK_SECRET: 'whsec_test_mock_webhook_secret_123',
  STRIPE_WALLET_WEBHOOK_SECRET: 'whsec_test_mock_wallet_secret_123',
  VERCEL_TOKEN: 'test-vercel-token',
  CURRENCY_API_KEY: 'test-currency-key',
  NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: 'test-maps-key',
  GITHUB_PERSONAL_ACCESS_TOKEN: 'test-github-token',
});

// Mock environment variables if not present (for CI/CD)
if (!process.env.STRIPE_CONNECT_CLIENT_ID) {
  process.env.STRIPE_CONNECT_CLIENT_ID = 'ca_test_mock_client_id_123';
}

if (!process.env.ENCRYPTION_KEY) {
  // Generate mock 32-byte key for testing
  process.env.ENCRYPTION_KEY = Buffer.from('a'.repeat(32)).toString('base64');
}

if (!process.env.NEXT_PUBLIC_APP_URL) {
  process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3001';
}

if (!process.env.NEXT_PUBLIC_SITE_URL) {
  process.env.NEXT_PUBLIC_SITE_URL = 'http://localhost:3001';
}

// Increase test timeout for integration tests
jest.setTimeout(10000);

// Suppress console logs during tests (optional)
// global.console = {
//   ...console,
//   log: jest.fn(),
//   debug: jest.fn(),
//   info: jest.fn(),
//   warn: jest.fn(),
// };

// Mock fetch for Node environments
if (typeof global.fetch === 'undefined') {
  global.fetch = jest.fn();
}

// Setup and teardown
beforeAll(() => {
  // Global setup before all tests
});

afterAll(() => {
  // Global cleanup after all tests
});
