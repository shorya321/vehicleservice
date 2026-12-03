/**
 * The test run must never reach a live service. tests/setup.ts loads
 * .env.local for the non-secret settings, which until 2026-12-03 also handed
 * every suite the live Supabase service key: each `npm test` wrote ~20 fake
 * delivery rows into the production business_email_log (3,492 by then).
 * The setup now replaces every live-service credential with a dummy; this
 * test fails if one slips back in.
 */
import fs from 'fs'
import path from 'path'
import { parse } from 'dotenv'

const LIVE_SERVICE_KEYS = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'RESEND_API_KEY',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_WALLET_WEBHOOK_SECRET',
  'VERCEL_TOKEN',
  'CURRENCY_API_KEY',
  'NEXT_PUBLIC_GOOGLE_MAPS_API_KEY',
  'GITHUB_PERSONAL_ACCESS_TOKEN',
]

const envFile = path.resolve(__dirname, '../../.env.local')
const liveValues: Record<string, string> = fs.existsSync(envFile) ? parse(fs.readFileSync(envFile)) : {}

describe('test environment isolation', () => {
  it('points Supabase at an address that cannot be the live project', () => {
    const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '')
    expect(url.hostname).toBe('127.0.0.1')
  })

  it.each(LIVE_SERVICE_KEYS)('%s is set, and is not the live value from .env.local', (key) => {
    const value = process.env[key]
    expect(value).toBeTruthy()
    if (liveValues[key]) expect(value).not.toBe(liveValues[key])
  })
})
