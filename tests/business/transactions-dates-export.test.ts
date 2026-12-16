/**
 * Dates and CSV export on the wallet Transactions page.
 *
 * A chosen date was read as midnight UTC, 04:00 in Dubai, so an end date left out nearly all of
 * its own day. The CSV ignored the search and the amounts, and asked for 10,000 rows in one go
 * from an API that returns at most 1000.
 */
jest.mock('server-only', () => ({}), { virtual: true });

interface Row {
  id: string;
  created_at: string;
  amount: number;
  [column: string]: unknown;
}
let rows: Row[] = [];
let calls: unknown[][] = [];
let failFrom: number | null = null;
const logged: { metadata: Record<string, unknown> }[] = [];

jest.mock('next/server', () => ({ ...jest.requireActual('next/server'), after: () => {} }));
jest.mock('@/lib/business/activity/log', () => ({
  activityLogger: () => (_action: string, entry: { metadata: Record<string, unknown> }) => logged.push(entry),
}));
jest.mock('@/lib/business/api-utils', () => ({
  ...jest.requireActual('@/lib/business/api-utils'),
  requireBusinessOwner: (handler: (request: Request, user: object) => Promise<Response>) => (request: Request) =>
    handler(request, { businessAccountId: 'account-1' }),
}));
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (...args: unknown[]) => {
      calls.push(['rpc', ...args]);
      return { data: [], error: null };
    },
    from: () => {
      let range = [0, 999];
      const query: Record<string, unknown> = {
        then: (done: (value: unknown) => unknown) =>
          Promise.resolve(
            failFrom !== null && range[0] >= failFrom
              ? { data: null, error: { message: 'down' }, count: null }
              : // Like the real API: never more than 1000 rows an answer.
                { data: rows.slice(range[0], Math.min(range[1] + 1, range[0] + 1000)), error: null, count: rows.length }
          ).then(done),
      };
      for (const step of ['select', 'eq', 'order', 'gte', 'lte', 'filter', 'range']) {
        query[step] = (...args: unknown[]) => {
          calls.push([step, ...args]);
          if (step === 'range') range = args as number[];
          return query;
        };
      }
      return query;
    },
  }),
}));

import { GET as list } from '@/app/api/business/wallet/transactions/route';
import { GET as stats } from '@/app/api/business/wallet/transactions/stats/route';
import { GET as csv } from '@/app/api/business/wallet/transactions/export/route';
import { setBookingTimezone } from '@/lib/business/utils/timezone';

const call = (route: unknown, query: string): Promise<Response> => {
  calls = [];
  return (route as (r: Request) => Promise<Response>)(new Request(`https://app.test/x?${query}`));
};
const row = (n: number, extra: Partial<Row> = {}): Row => ({
  id: `t${n}`, created_at: '2026-12-14T22:30:00+00:00', transaction_type: 'refund', description: `Row ${n}`,
  amount: 10, currency: 'AED', balance_after: 5, reference_id: null, stripe_payment_intent_id: null,
  created_by: 'system', original_amount: null, original_currency: null, exchange_rate: null, ...extra,
});
const filterCalls = (): unknown[][] => calls.filter(([step]) => ['eq', 'gte', 'lte', 'filter', 'order'].includes(step as string));

beforeEach(() => {
  rows = [row(1)];
  failFrom = null;
  logged.length = 0;
  setBookingTimezone('Asia/Dubai');
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => setBookingTimezone('Asia/Dubai'));

const FROM = '2026-12-14T20:00:00.000Z';
const TO = '2026-12-15T19:59:59.999999Z';

describe('one chosen day means all of that day, in the operating timezone', () => {
  it.each([['list', list], ['csv', csv]])('%s', async (_name, route) => {
    expect((await call(route, 'start_date=2026-12-15&end_date=2026-12-15')).status).toBe(200);
    expect(calls).toContainEqual(['gte', 'created_at', FROM]);
    expect(calls).toContainEqual(['lte', 'created_at', TO]);
  });

  it('statistics card', async () => {
    await call(stats, 'start_date=2026-12-15&end_date=2026-12-15');
    expect(calls[0][2]).toMatchObject({ p_start_date: FROM, p_end_date: TO });
  });

  it('at the end of a year, and across a clock change', async () => {
    await call(list, 'end_date=2026-12-31');
    expect(calls).toContainEqual(['lte', 'created_at', '2026-12-31T19:59:59.999999Z']);
    setBookingTimezone('Europe/London');
    await call(list, 'start_date=2026-03-29&end_date=2026-03-29');
    expect(calls).toContainEqual(['gte', 'created_at', '2026-03-29T00:00:00.000Z']);
    expect(calls).toContainEqual(['lte', 'created_at', '2026-03-29T22:59:59.999999Z']);
  });

  it.each([['list', list], ['csv', csv], ['card', stats]])('%s refuses a date that does not exist', async (_name, route) => {
    for (const bad of ['end_date=abc', 'start_date=2026-02-30', 'start_date=2026-13-45']) {
      expect((await call(route, bad)).status).toBe(400);
    }
    expect(calls).toEqual([]);
  });

  it('asks for no dates when none are chosen', async () => {
    await call(list, '');
    expect(calls.some(([step]) => step === 'gte' || step === 'lte')).toBe(false);
  });
});

describe('the CSV', () => {
  it('filters exactly like the list', async () => {
    const query = 'search=refund%20row&min_amount=-5&max_amount=600&transaction_type=refund&currency=AED&start_date=2026-12-01';
    await call(list, query);
    const onScreen = filterCalls();
    await call(csv, query);
    expect(filterCalls()).toEqual(onScreen);
    expect(onScreen).toContainEqual(['eq', 'business_account_id', 'account-1']);
    expect(onScreen).toContainEqual(['gte', 'amount', -5]);
    expect(logged.at(-1)?.metadata.filters_applied).toBe(true);
  });

  it('still takes the type from a page opened before this change', async () => {
    await call(csv, 'transaction_types=refund');
    expect(calls).toContainEqual(['eq', 'transaction_type', 'refund']);
  });

  it('keeps its columns and adds the local time last', async () => {
    rows = [row(1, { description: 'Said "hi", left' })];
    const [head, line] = (await (await call(csv, '')).text()).split('\n');
    expect(head).toBe(
      'Transaction ID,Date & Time,Type,Description,Amount,Currency,Balance After,Reference ID,Stripe Payment Intent ID,Created By,Original Amount,Original Currency,Exchange Rate,Local Time'
    );
    expect(line).toBe('t1,2026-12-14T22:30:00.000Z,refund,"Said ""hi"", left",10,AED,5,,,system,,,,2026-12-15 02:30:00');
  });

  it.each([[0], [999], [1000], [2500]])('has all %i rows', async (count) => {
    rows = Array.from({ length: count }, (_, n) => row(n));
    const lines = (await (await call(csv, '')).text()).split('\n').slice(1);
    expect(lines.map((line) => line.split(',')[0])).toEqual(rows.map((r) => r.id));
    expect(calls.filter(([step]) => step === 'range')).toHaveLength(Math.max(1, Math.ceil(count / 1000)));
    expect(logged.at(-1)?.metadata.count).toBe(count);
  });

  it('stops at 10,000 rows, or at a smaller limit', async () => {
    rows = Array.from({ length: 10500 }, (_, n) => row(n));
    expect((await (await call(csv, 'limit=99999')).text()).split('\n')).toHaveLength(10001);
    expect((await (await call(csv, 'limit=1200')).text()).split('\n')).toHaveLength(1201);
  });

  it('fails rather than sending half a file', async () => {
    rows = Array.from({ length: 2500 }, (_, n) => row(n));
    failFrom = 1000;
    expect((await call(csv, '')).status).toBe(500);
    expect(logged).toEqual([]);
  });
});
