/**
 * Customer login messages. Kept out of actions.ts: a 'use server' file may
 * export async functions only.
 */

/** Shown when Supabase refuses a login because the email was never confirmed. */
export const EMAIL_NOT_CONFIRMED_MESSAGE =
  "Please confirm your email using the link we sent you. Can't find it? Use Forgot password."
