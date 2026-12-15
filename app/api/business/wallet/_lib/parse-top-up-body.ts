/**
 * Reads a top-up request. A wrong amount gets a message the owner can act on, since the
 * wallet window shows the route's error as is.
 */

import type { z } from 'zod';
import { WALLET_TOPUP_RANGE_ERROR } from '@/lib/business/wallet/topup-limits';

export async function parseTopUpBody<Schema extends z.ZodTypeAny>(
  request: Request,
  schema: Schema
): Promise<{ body: z.output<Schema>; error?: undefined } | { body?: undefined; error: string }> {
  const json: unknown = await request.json().catch(() => null);
  const parsed = schema.safeParse(json);

  if (parsed.success) {
    return { body: parsed.data };
  }

  const amountIsWrong = parsed.error.issues.some((issue) => issue.path[0] === 'amount');
  return { error: amountIsWrong ? WALLET_TOPUP_RANGE_ERROR : 'Invalid request body' };
}
