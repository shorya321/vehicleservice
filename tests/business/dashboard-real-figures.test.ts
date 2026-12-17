/**
 * The dashboard and bookings page showed figures nobody measured: a fixed "+12% from last month"
 * and a wallet graph drawn from Math.random, different on every load and between server and
 * browser. The greeting followed the server's clock, which is UTC on Vercel.
 */
import React, { act, createElement, type ReactNode } from 'react';
import fs from 'fs';
import path from 'path';
import type { Root } from 'react-dom/client';

jest.mock('motion/react', () => {
  const { jsx } = jest.requireActual('react/jsx-runtime');
  const strip = ({ children, initial: _i, animate: _a, transition: _t, variants: _v, whileHover: _w, ...rest }: Record<string, unknown> & { children?: ReactNode }) => ({ rest, children });
  const tag = (name: string) => (props: Record<string, unknown>) => {
    const { rest, children } = strip(props);
    return jsx(name, { ...rest, children });
  };
  return { motion: new Proxy({}, { get: (_t, name: string) => tag(name) }) };
});
jest.mock('@/lib/business/animation/hooks', () => ({ useReducedMotion: () => true }));
jest.mock('@/components/business/motion', () => ({
  CurrencyCountUp: ({ value, currency }: { value: number; currency: string }) => `${currency}${value.toFixed(2)}`,
}));
jest.mock('next/link', () => ({ __esModule: true, default: ({ children }: { children: ReactNode }) => children }));

import { dashboardGreeting, walletBalanceTrend } from '@/app/business/(portal)/dashboard/dashboard-figures';
import { WalletHeroCard } from '@/app/business/(portal)/dashboard/components/wallet-hero-card';
import { StatsGrid } from '@/app/business/(portal)/dashboard/components/stats-grid';

const source = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

describe('greeting', () => {
  it('follows Dubai time, not the server clock', () => {
    // 08:30 UTC is 12:30 in Dubai: the server said "Good morning".
    expect(dashboardGreeting(new Date('2026-12-17T08:30:00Z'))).toBe('Good afternoon');
    expect(dashboardGreeting(new Date('2026-12-17T07:59:00Z'))).toBe('Good morning');
    expect(dashboardGreeting(new Date('2026-12-17T13:00:00Z'))).toBe('Good evening');
    expect(dashboardGreeting(new Date('2026-12-16T20:30:00Z'))).toBe('Good morning');
  });

  it('is decided on the server, so the browser cannot disagree', () => {
    const content = source('app/business/(portal)/dashboard/components/dashboard-content.tsx');
    expect(content).not.toContain('getHours');
    expect(source('app/business/(portal)/dashboard/page.tsx')).toContain('dashboardGreeting(');
  });
});

describe('wallet balance line', () => {
  it('is the real balances, oldest first, ending at the current balance', () => {
    expect(walletBalanceTrend([679, 636, 595, 555], 679)).toEqual([555, 595, 636, 679]);
    expect(walletBalanceTrend([636, 595], 679)).toEqual([595, 636, 679]);
  });

  it('keeps at most seven points', () => {
    expect(walletBalanceTrend([9, 8, 7, 6, 5, 4, 3, 2, 1], 9)).toEqual([3, 4, 5, 6, 7, 8, 9]);
  });

  it('is empty when there is no history to draw', () => {
    expect(walletBalanceTrend([], 0)).toEqual([]);
    expect(walletBalanceTrend([50], 50)).toEqual([]);
  });

  it('drops values that are not numbers', () => {
    expect(walletBalanceTrend([Number.NaN, 20, 10], 30)).toEqual([10, 20, 30]);
  });
});

describe('cards', () => {
  const { JSDOM } = process
    .getBuiltinModule('module')
    .createRequire(`${process.cwd()}/package.json`)('jsdom') as {
    JSDOM: new (html: string, options: { url: string }) => { window: Window & typeof globalThis };
  };
  let root: Root;
  let host: HTMLElement;
  const show = (element: React.ReactElement): Promise<void> => act(async () => root.render(element));
  const line = (): string | null =>
    host.querySelector('svg path[stroke]')?.getAttribute('d') ?? null;

  beforeEach(async () => {
    Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });
    const dom = new JSDOM('<!doctype html><div id="host"></div>', { url: 'https://app.test' });
    Object.assign(globalThis, { window: dom.window, document: dom.window.document });
    host = dom.window.document.getElementById('host')!;
    const { createRoot } = await import('react-dom/client');
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
  });

  const wallet = (balanceHistory: number[]) =>
    createElement(WalletHeroCard, { walletBalance: 679, displayBalance: 679, displayCurrency: 'AED', balanceHistory } as never);

  it('draws the same wallet line every time, from the balances given', async () => {
    await show(wallet([555, 595, 636, 679]));
    const first = line();
    await act(async () => root.unmount());
    root = (await import('react-dom/client')).createRoot(host);
    await show(wallet([555, 595, 636, 679]));
    expect(first).toBeTruthy();
    expect(line()).toBe(first);
    expect(source('app/business/(portal)/dashboard/components/wallet-hero-card.tsx')).not.toContain('Math.random');
  });

  it('draws no line without history, and still shows the balance', async () => {
    await show(wallet([]));
    expect(line()).toBeNull();
    expect(host.textContent).toContain('AED 679.00');
  });

  it('claims no monthly change on the dashboard', async () => {
    await show(createElement(StatsGrid, { monthlyBookings: 4, completedBookings: 1, pendingBookings: 0, totalBookings: 22 }));
    expect(host.textContent).toContain('Monthly Bookings');
    expect(host.textContent).not.toMatch(/%/);
  });

  it('claims no monthly change on the bookings page', () => {
    const page = source('app/business/(portal)/bookings/components/bookings-page-content.tsx');
    expect(page).not.toMatch(/from last month/);
  });
});
