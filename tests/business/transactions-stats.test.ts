/**
 * The statistics card on the wallet Transactions page.
 *
 * It never appeared. The route also asked for monthly and daily summaries that nothing shows,
 * which took about 14 seconds, and the card then read the totals from the wrong place.
 */
import React, { act, createElement, type ReactNode } from 'react';
import type { Root } from 'react-dom/client';

jest.mock('server-only', () => ({}), { virtual: true });

const ACCOUNT_ID = '51a59891-2256-412b-a0e8-a40db1786da1';
const TOTALS = {
  total_transactions: 4,
  total_credits: 1000,
  total_debits: 400,
  net_amount: 600,
  average_transaction: 150,
  largest_credit: 800,
  largest_debit: 300,
  by_type: { refund: { count: 1, total_amount: 200 }, booking_deduction: { count: 2, total_amount: -400 } },
  by_currency: { AED: { count: 4, total_amount: 600 } },
};

const asked: unknown[][] = [];
let dbError: object | null = null;
jest.mock('@/lib/business/api-utils', () => ({
  ...jest.requireActual('@/lib/business/api-utils'),
  requireBusinessOwner: (handler: (request: Request, user: object) => Promise<Response>) => (request: Request) =>
    handler(request, { businessAccountId: '51a59891-2256-412b-a0e8-a40db1786da1' }),
}));
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (...args: unknown[]) => {
      asked.push(['rpc', ...args]);
      return { data: dbError ? null : TOTALS, error: dbError };
    },
    from: (table: string) => {
      asked.push(['from', table]);
      const query: Record<string, unknown> = {
        then: (done: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(done),
      };
      for (const step of ['select', 'eq', 'gte', 'order', 'limit']) query[step] = () => query;
      return query;
    },
  }),
}));
const toasts: string[] = [];
jest.mock('sonner', () => ({ toast: { error: (text: string) => toasts.push(text) } }));
jest.mock('motion/react', () => {
  const { jsx: j } = jest.requireActual('react/jsx-runtime');
  return { motion: { div: (p: { children?: ReactNode }) => j('div', { children: p.children }) } };
});
jest.mock('@/lib/business/animation/hooks', () => ({ useReducedMotion: () => true }));

import { GET } from '@/app/api/business/wallet/transactions/stats/route';
import { TransactionsStats } from '@/app/business/(portal)/wallet/transactions/components/transactions-stats';

const call = (query = ''): Promise<Response> =>
  (GET as unknown as (r: Request) => Promise<Response>)(
    new Request(`https://app.test/api/business/wallet/transactions/stats?${query}`)
  );

beforeEach(() => {
  asked.length = 0;
  toasts.length = 0;
  dbError = null;
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

describe('GET /api/business/wallet/transactions/stats', () => {
  it('asks only for the totals, with the filters', async () => {
    const response = await call('transaction_types=refund&min_amount=100&start_date=2026-09-01');
    expect(response.status).toBe(200);
    expect((await response.json()).data.statistics).toEqual(TOTALS);
    expect(asked).toEqual([
      [
        'rpc',
        'get_transaction_statistics',
        {
          p_business_account_id: ACCOUNT_ID,
          p_start_date: '2026-08-31T20:00:00.000Z',
          p_end_date: undefined,
          p_transaction_types: ['refund'],
          p_min_amount: 100,
          p_max_amount: undefined,
          p_currency: undefined,
        },
      ],
    ]);
  });

  it('answers 500 when the totals fail', async () => {
    dbError = { message: 'down' };
    expect((await call()).status).toBe(500);
  });
});

describe('the statistics card', () => {
  // jsdom pulls in an ES module that Jest's own loader refuses, so Node loads it instead.
  const { JSDOM } = process
    .getBuiltinModule('module')
    .createRequire(`${process.cwd()}/package.json`)('jsdom') as {
    JSDOM: new (html: string, options: { url: string }) => { window: Window & typeof globalThis };
  };
  let root: Root;
  let host: HTMLElement;
  let reply: (url: string) => Promise<Response>;

  const show = (filters: object = {}, displayCurrency = 'AED'): Promise<void> =>
    act(async () => {
      root.render(
        createElement(TransactionsStats, {
          businessAccountId: ACCOUNT_ID,
          filters,
          displayCurrency,
          exchangeRates: { AED: 1, USD: 0.25 },
          onClose: () => {},
        })
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  const text = (): string => (host.textContent ?? '').replace(/\u00a0/g, ' ');
  const totals = (count: number): Response => Response.json({ data: { statistics: { ...TOTALS, total_transactions: count } } });

  beforeEach(async () => {
    Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });
    const dom = new JSDOM('<!doctype html><div id="host"></div>', { url: 'https://app.test' });
    Object.assign(globalThis, { window: dom.window, document: dom.window.document });
    host = dom.window.document.getElementById('host')!;
    // The card against the real route, so the two cannot disagree about the shape again.
    reply = (url) => call(url.split('?')[1]);
    globalThis.fetch = ((url: string) => reply(url)) as unknown as typeof fetch;
    const { createRoot } = await import('react-dom/client');
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('shows the totals the route sends', async () => {
    await show();
    expect(text()).toContain('Total Transactions4');
    expect(text()).toContain('AED 1,000.00');
    expect(text()).toContain('-AED 400.00');
  });

  it('converts every amount, the breakdown included', async () => {
    await show({}, 'USD');
    expect(text()).toMatch(/Total Credits\D*250\.00/);
    expect(text()).toMatch(/refund1\D*50\.00/);
    expect(text()).toMatch(/booking deduction2\D*100\.00/);
  });

  it('ignores a late answer to earlier filters', async () => {
    let late = (_value: Response): void => {};
    reply = (url) =>
      url.includes('refund') ? new Promise((resolve) => (late = resolve)) : Promise.resolve(totals(77));
    await show({ transaction_type: 'refund' });
    await show({ transaction_type: 'credit_added' });
    await act(async () => {
      late(totals(11));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(text()).toContain('Total Transactions77');
  });

  it('stays in place, marked busy, while new filters load', async () => {
    await show();
    reply = () => new Promise(() => {});
    await show({ transaction_type: 'refund' });
    expect(text()).toContain('Total Transactions4');
    expect(host.querySelector('[aria-busy=true]')).not.toBeNull();
  });

  it('hides the old totals when loading fails, and recovers', async () => {
    await show();
    reply = async () => Response.json({ error: 'down' }, { status: 500 });
    await show({ transaction_type: 'refund' });
    expect(toasts).toEqual(['Failed to load statistics']);
    expect(text()).toBe('');
    reply = async () => totals(5);
    await show({ transaction_type: 'credit_added' });
    expect(text()).toContain('Total Transactions5');
  });
});
