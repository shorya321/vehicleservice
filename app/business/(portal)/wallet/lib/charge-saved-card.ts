/**
 * Charges a saved card for a wallet top-up, without ever charging twice for one payment.
 *
 * A reply can get lost after Stripe has taken the money. Each payment attempt therefore has
 * an id, and repeating an attempt makes Stripe return the first result instead of charging
 * again. The id is kept until the result is known, in sessionStorage so it survives a reload.
 *
 * SCOPE: Business module ONLY
 */

export type ChargeResult =
  | { kind: 'paid'; paymentIntentId?: string }
  | { kind: 'needs_authentication' }
  | { kind: 'refused'; message: string }
  | { kind: 'unconfirmed' }

interface Attempt {
  id: string
  startedAt: number
}

interface ChargeResponse {
  data?: { payment_intent_id?: string; requires_action?: boolean }
  error?: string
}

// Stripe forgets an id after 24 hours, and from then on would charge again for it.
const ATTEMPT_LIFETIME_MS = 23 * 60 * 60 * 1000

// Used when the browser blocks sessionStorage: still covers a retry, though not a reload.
const attemptsInMemory = new Map<string, string>()

function readStored(key: string): string | null {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return attemptsInMemory.get(key) ?? null
  }
}

function store(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value)
  } catch {
    attemptsInMemory.set(key, value)
  }
}

function forget(key: string): void {
  attemptsInMemory.delete(key)
  try {
    sessionStorage.removeItem(key)
  } catch {
    // Storage is blocked, so the attempt was only ever in memory.
  }
}

function parseAttempt(stored: string | null): Attempt | null {
  if (!stored) return null
  try {
    const attempt: Partial<Attempt> = JSON.parse(stored)
    return typeof attempt.id === 'string' && typeof attempt.startedAt === 'number'
      ? { id: attempt.id, startedAt: attempt.startedAt }
      : null
  } catch {
    return null
  }
}

function currentAttemptId(key: string): string {
  const earlier = parseAttempt(readStored(key) ?? attemptsInMemory.get(key) ?? null)
  if (earlier && Date.now() - earlier.startedAt < ATTEMPT_LIFETIME_MS) {
    return earlier.id
  }

  const id = crypto.randomUUID()
  store(key, JSON.stringify({ id, startedAt: Date.now() }))
  return id
}

export async function chargeSavedCard(
  paymentMethodId: string,
  amount: number
): Promise<ChargeResult> {
  const key = `wallet-topup-attempt:${paymentMethodId}:${amount}`
  const attemptId = currentAttemptId(key)

  try {
    const response = await fetch('/api/business/wallet/payment-element/charge-saved', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payment_method_id: paymentMethodId, amount, attempt_id: attemptId }),
    })

    if (response.status >= 500) return { kind: 'unconfirmed' }

    const result: ChargeResponse = await response.json()

    if (!response.ok) {
      // Only 402 says this attempt was not charged. Anything else, such as an expired
      // session, says nothing about an earlier try, so the attempt is kept.
      if (response.status === 402) forget(key)
      return { kind: 'refused', message: result.error || 'Payment failed' }
    }

    forget(key)
    return result.data?.requires_action
      ? { kind: 'needs_authentication' }
      : { kind: 'paid', paymentIntentId: result.data?.payment_intent_id }
  } catch (error) {
    console.error('Saved card payment got no usable reply:', error)
    return { kind: 'unconfirmed' }
  }
}
