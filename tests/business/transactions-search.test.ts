/**
 * Search on the wallet Transactions page.
 *
 * Any search with a match crashed the page: matches came from a database function whose rows
 * have transaction_id and transaction_date, while the list reads id and created_at. The search
 * also skipped every other filter, matched whole words only, and ran on each key press.
 */
import React, { act, createElement } from 'react';
import type { Root } from 'react-dom/client';

jest.mock('server-only', () => ({}), { virtual: true });

const ACCOUNT_ID = '51a59891-2256-412b-a0e8-a40db1786da1';
let calls: unknown[][] = [];
let dbError: object | null = null;

jest.mock('@/lib/business/api-utils', () => ({
  ...jest.requireActual('@/lib/business/api-utils'),
  requireBusinessOwner: (handler: (request: Request, user: object) => Promise<Response>) => (request: Request) =>
    handler(request, { businessAccountId: '51a59891-2256-412b-a0e8-a40db1786da1' }),
}));
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    const query: Record<string, unknown> = {
      then: (done: (value: unknown) => unknown) =>
        Promise.resolve(
          dbError ? { data: null, error: dbError, count: null } : { data: [{ id: 't1' }], error: null, count: 63 }
        ).then(done),
    };
    for (const step of ['select', 'eq', 'order', 'gte', 'lte', 'range', 'filter']) {
      query[step] = (...args: unknown[]) => {
        calls.push([step, ...args]);
        return query;
      };
    }
    return {
      from: () => query,
      rpc: async (...args: unknown[]) => {
        calls.push(['rpc', ...args]);
        return { data: [{ transaction_id: 't1', transaction_date: '2026-12-01' }], error: null };
      },
    };
  },
}));
jest.mock('sonner', () => ({ toast: { error: () => {}, info: () => {}, success: () => {} } }));
jest.mock('@/app/business/(portal)/wallet/transactions/components/transactions-list', () => ({
  TransactionsList: (p: { transactions: { id: string }[] }) => p.transactions.map((t) => t.id).join(','),
}));
jest.mock('@/components/ui/form-date-picker', () => ({ FormDatePicker: () => null }));
jest.mock('@/app/business/(portal)/components/ui/select', () => {
  const { jsx: j } = jest.requireActual('react/jsx-runtime');
  const none = () => null;
  return {
    // Stands in for the type box only: one press picks Refund, the next picks All Types.
    Select: (p: { value: string; onValueChange: (v: string) => void }) =>
      j('button', { className: 'select', onClick: () => p.onValueChange(p.value === 'all' ? 'refund' : 'all') }, 's'),
    SelectContent: none,
    SelectItem: none,
    SelectTrigger: none,
    SelectValue: none,
  };
});

import { GET } from '@/app/api/business/wallet/transactions/route';
import { TransactionsContent } from '@/app/business/(portal)/wallet/transactions/components/transactions-content';

const get = async (query: string): Promise<{ status: number; body: { data?: Record<string, unknown> } }> => {
  calls = [];
  const url = `https://app.test/api/business/wallet/transactions?${query}`;
  const response = await (GET as unknown as (r: Request) => Promise<Response>)(new Request(url));
  return { status: response.status, body: await response.json() };
};
const patterns = (): unknown[] => calls.filter(([step]) => step === 'filter').map((call) => call.slice(1));

describe('GET /api/business/wallet/transactions with a search', () => {
  beforeEach(() => {
    dbError = null;
  });

  it('returns the same rows and page count as the normal list, never the search function', async () => {
    const { body } = await get('search=refund&page=2&limit=50');
    expect(calls.some(([step]) => step === 'rpc')).toBe(false);
    expect(body.data).toMatchObject({
      transactions: [{ id: 't1' }],
      pagination: { page: 2, limit: 50, total: 63, totalPages: 2 },
    });
    expect(calls).toContainEqual(['eq', 'business_account_id', ACCOUNT_ID]);
    expect(calls).toContainEqual(['range', 50, 99]);
  });

  it('keeps the other filters', async () => {
    await get('search=B2B&transaction_type=refund&min_amount=100');
    expect(calls).toContainEqual(['eq', 'transaction_type', 'refund']);
    expect(calls).toContainEqual(['gte', 'amount', 100]);
    expect(patterns()).toEqual([['description', 'imatch', 'B2B']]);
  });

  it('needs every word, in any order', async () => {
    await get(`search=${encodeURIComponent('  checkout   stripe ')}`);
    expect(patterns()).toEqual([
      ['description', 'imatch', 'checkout'],
      ['description', 'imatch', 'stripe'],
    ]);
  });

  it('takes symbols literally', async () => {
    await get(`search=${encodeURIComponent('100% a*b (41.00) \\d [x] _')}`);
    expect(patterns().map((p) => (p as string[])[2])).toEqual([
      '100%', 'a\\*b', '\\(41\\.00\\)', '\\\\d', '\\[x\\]', '_',
    ]);
  });

  it('treats a blank search as no search', async () => {
    const { status } = await get(`search=${encodeURIComponent('   ')}`);
    expect(status).toBe(200);
    expect(patterns()).toEqual([]);
    expect(calls.some(([step]) => step === 'rpc')).toBe(false);
  });

  it('cuts an overlong search instead of failing', async () => {
    await get(`search=${'x'.repeat(5000)}`);
    expect((patterns()[0] as string[])[2]).toHaveLength(100);
  });

  it('answers 500 when the database fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    dbError = { message: 'down' };
    expect((await get('search=refund')).status).toBe(500);
  });
});

describe('the Transactions page', () => {
  // jsdom pulls in an ES module that Jest's own loader refuses, so Node loads it instead.
  const { JSDOM } = process
    .getBuiltinModule('module')
    .createRequire(`${process.cwd()}/package.json`)('jsdom') as {
    JSDOM: new (html: string, options: { url: string }) => { window: Window & typeof globalThis };
  };

  let root: Root;
  let host: HTMLElement;
  let requests: URL[] = [];
  let reply: (url: URL) => Promise<unknown>;

  const page = (id: string): unknown => ({
    data: { transactions: [{ id }], pagination: { page: 1, limit: 50, total: 1, totalPages: 1 } },
  });
  const lists = (): string[] => requests.filter((u) => u.pathname.endsWith('/transactions')).map((u) => u.search);
  const stats = (): URL[] => requests.filter((u) => u.pathname.endsWith('/stats'));
  const wait = (ms: number): Promise<void> => act(async () => new Promise((r) => setTimeout(r, ms)));
  const button = (text: string): HTMLButtonElement | undefined =>
    [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
  const press = (b: HTMLElement | undefined): Promise<void> => {
    if (!b) throw new Error('button is not on the page');
    return act(async () => b.click());
  };
  const box = (): HTMLInputElement => host.querySelector<HTMLInputElement>('#search')!;
  const type = (text: string): Promise<void> =>
    act(async () => {
      const proto = Object.getPrototypeOf(box()) as object;
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(box(), text);
      box().dispatchEvent(new window.Event('input', { bubbles: true }));
    });

  beforeEach(async () => {
    Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });
    const dom = new JSDOM('<!doctype html><div id="host"></div>', { url: 'https://app.test' });
    Object.assign(globalThis, {
      window: dom.window,
      document: dom.window.document,
      HTMLElement: dom.window.HTMLElement,
      Element: dom.window.Element,
      Node: dom.window.Node,
    });
    Object.assign(dom.window, { matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) });
    host = dom.window.document.getElementById('host')!;
    reply = async () => page('all');
    globalThis.fetch = (async (path: string) => {
      const url = new URL(path, 'https://app.test');
      requests.push(url);
      const body = url.pathname.endsWith('/stats') ? { data: {} } : await reply(url);
      return { ok: true, json: async () => body };
    }) as unknown as typeof fetch;
    const { createRoot } = await import('react-dom/client');
    root = createRoot(host);
    await act(async () =>
      root.render(
        createElement(TransactionsContent, {
          businessAccountId: ACCOUNT_ID,
          displayCurrency: 'AED',
          exchangeRates: {},
          businessName: 'Acme',
        })
      )
    );
    requests = [];
  });
  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('searches once typing pauses, and leaves the statistics alone', async () => {
    for (const text of ['r', 're', 'ref', 'refund ']) await type(text);
    expect(box().value).toBe('refund ');
    expect(requests).toHaveLength(0);
    await wait(500);
    expect(lists()).toEqual(['?page=1&limit=50&search=refund']);
    expect(stats()).toHaveLength(0);
  });

  it('ignores a late answer to an earlier search', async () => {
    let late = (_value: unknown): void => {};
    reply = (url) =>
      url.search.includes('slow') ? new Promise((r) => (late = r)) : Promise.resolve(page('newest'));
    await type('slow');
    await wait(500);
    await type('fast');
    await wait(500);
    await act(async () => late(page('outdated')));
    expect(host.textContent).toContain('newest');
    expect(host.textContent).not.toContain('outdated');
  });

  it('sends one request when Apply is pressed before the pause ends', async () => {
    await type('b2b');
    await press(host.querySelector<HTMLElement>('.select')!);
    await press(button('Apply Filters'));
    await wait(500);
    expect(lists()).toEqual(['?page=1&limit=50&transaction_type=refund&search=b2b']);
    expect(stats()).toHaveLength(1);
  });

  it('shows the full list again after Clear, search included', async () => {
    await type('b2b');
    await press(host.querySelector<HTMLElement>('.select')!);
    await press(button('Apply Filters'));
    await type('b2b-9');
    await press(button('Clear'));
    await wait(500);
    expect(lists().at(-1)).toBe('?page=1&limit=50');
    expect(box().value).toBe('');
    expect(button('Clear')).toBeUndefined();
    expect(button('Apply Filters')).toBeUndefined();
  });

  it('can clear a search on its own', async () => {
    await type('b2b');
    await press(button('Clear'));
    await wait(500);
    expect(box().value).toBe('');
    expect(lists().filter((q) => q.includes('search'))).toEqual([]);
  });

  it('can apply "All Types" after a type filter', async () => {
    const select = host.querySelector<HTMLElement>('.select')!;
    await press(select);
    await press(button('Apply Filters'));
    await press(select);
    await press(button('Apply Filters'));
    expect(lists()).toEqual(['?page=1&limit=50&transaction_type=refund', '?page=1&limit=50']);
  });
});
