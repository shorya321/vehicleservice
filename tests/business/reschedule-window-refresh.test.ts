/**
 * Edit Date/Time window (booking page and bookings list).
 *
 * - The booking page kept showing the old pickup time after a reschedule, because nothing asked
 *   it to reload.
 * - The form outlives the window, so a reopened window still held the last reason and any
 *   abandoned change. The stale reason then went out in the next round of emails.
 */
import React, { act, createElement, type ReactNode } from 'react';
import type { Root } from 'react-dom/client';

// jsdom pulls in an ES module that Jest's own loader refuses, so Node loads it instead.
const { JSDOM } = process
  .getBuiltinModule('module')
  .createRequire(`${process.cwd()}/package.json`)('jsdom') as {
  JSDOM: new (html: string, options: { url: string }) => { window: Window & typeof globalThis };
};

Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });

const refresh = { run: (): void => {} };
let refreshCount = 0;
jest.mock('next/navigation', () => ({
  useRouter: () => ({
    refresh: () => {
      refreshCount += 1;
      refresh.run();
    },
  }),
}));

const toasts: string[] = [];
jest.mock('sonner', () => ({
  toast: {
    success: (title: string) => toasts.push(title),
    error: (_title: string, o: { description: string }) => toasts.push(o.description),
  },
}));
jest.mock('@/app/business/(portal)/bookings/components/reschedule-lead-action', () => ({
  getRescheduleLeadMinutes: async () => 180,
}));
jest.mock('@/components/ui/dialog', () => {
  const { jsx: j } = jest.requireActual('react/jsx-runtime');
  const pass = ({ children }: { children?: ReactNode }) => j('div', { children });
  const names = ['DialogContent', 'DialogDescription', 'DialogFooter', 'DialogHeader', 'DialogTitle'];
  return {
    ...Object.fromEntries(names.map((name) => [name, pass])),
    Dialog: (p: { open: boolean; onOpenChange: (o: boolean) => void; children?: ReactNode }) =>
      p.open
        ? j('div', {
            id: 'window',
            children: [
              j('button', { id: 'escape', onClick: () => p.onOpenChange(false) }, 'escape'),
              j('div', { children: p.children }, 'content'),
            ],
          })
        : null,
  };
});
jest.mock('@/components/ui/tooltip', () => {
  const { jsx: j, Fragment } = jest.requireActual('react/jsx-runtime');
  const pass = ({ children }: { children?: ReactNode }) => j(Fragment, { children });
  const none = () => null;
  return { Tooltip: pass, TooltipProvider: pass, TooltipTrigger: pass, TooltipContent: none };
});
jest.mock('@/components/ui/form-date-picker', () => ({ FormDatePicker: () => null }));
jest.mock('@/components/ui/form-time-picker', () => {
  const { jsx: j } = jest.requireActual('react/jsx-runtime');
  return {
    FormTimePicker: (p: { value: string; onChange: (time: string) => void }) =>
      j('button', { type: 'button', id: 'time', onClick: () => p.onChange('18:30'), children: p.value }),
  };
});

import { EditDateTimeButton } from '@/app/business/(portal)/bookings/components/edit-datetime-button';

const DAY = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
// 10:00 and 18:30 in Dubai.
const OLD_PICKUP = `${DAY}T06:00:00.000Z`;
const NEW_PICKUP = `${DAY}T14:30:00.000Z`;

let root: Root;
let host: HTMLElement;
let response: () => Promise<{ ok: boolean; json: () => Promise<unknown> }>;
const sent: Array<{ pickup_datetime: string; reason?: string }> = [];

const el = <T extends HTMLElement>(selector: string): T => {
  const found = host.querySelector<T>(selector);
  if (!found) throw new Error(`${selector} is not on the page`);
  return found;
};
const isOpen = (): boolean => host.querySelector('#window') !== null;
const click = (selector: string): Promise<void> => act(async () => el(selector).click());
const openWindow = (): Promise<void> => click('button:not(#window *)');
const typeReason = (text: string): Promise<void> =>
  act(async () => {
    const area = el<HTMLTextAreaElement>('textarea');
    const proto = Object.getPrototypeOf(area) as object;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(area, text);
    area.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
const submit = async (): Promise<void> => {
  await click('button[type=submit]');
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
};
const show = (pickupDatetime: string): Promise<void> =>
  act(async () =>
    root.render(
      createElement(EditDateTimeButton, {
        bookingId: 'b1',
        bookingNumber: 'B2B-1',
        bookingStatus: 'confirmed',
        pickupDatetime,
      })
    )
  );

beforeEach(async () => {
  const dom = new JSDOM('<!doctype html><div id="host"></div>', { url: 'https://app.test' });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
  });
  host = dom.window.document.getElementById('host')!;
  refreshCount = 0;
  refresh.run = () => {};
  toasts.length = 0;
  sent.length = 0;
  response = async () => ({ ok: true, json: async () => ({}) });
  globalThis.fetch = (async (_url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body));
    return response();
  }) as unknown as typeof fetch;
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const { createRoot } = await import('react-dom/client');
  root = createRoot(host);
  await show(OLD_PICKUP);
});

afterEach(async () => {
  await act(async () => root.unmount());
});

describe('after a reschedule', () => {
  it('reloads the booking page once and closes the window', async () => {
    await openWindow();
    await click('#time');
    await submit();
    expect(sent).toEqual([{ pickup_datetime: NEW_PICKUP }]);
    expect(refreshCount).toBe(1);
    expect(isOpen()).toBe(false);
    expect(toasts).toEqual(['Booking Updated']);
  });

  it('keeps the window shut to changes until the new time is on the page', async () => {
    // The real refresh suspends its transition until the server answers.
    let arrive = (): void => {};
    const page = new Promise<void>((resolve) => (arrive = resolve));
    refresh.run = () => React.startTransition(async () => page);

    await openWindow();
    await click('#time');
    await submit();
    expect(isOpen()).toBe(true);
    expect(el<HTMLButtonElement>('button[type=submit]').disabled).toBe(true);
    await click('#escape');
    expect(isOpen()).toBe(true);

    await act(async () => {
      arrive();
      await page;
    });
    expect(isOpen()).toBe(false);
  });

  it('opens on the new time with an empty reason next time', async () => {
    await openWindow();
    await click('#time');
    await typeReason('Flight delayed');
    await submit();
    expect(sent[0].reason).toBe('Flight delayed');
    await show(NEW_PICKUP);
    await openWindow();
    expect(el('#time').textContent).toBe('18:30');
    expect(el<HTMLTextAreaElement>('textarea').value).toBe('');
  });
});

describe('when nothing was saved', () => {
  it('does not reload, and keeps what was typed, if the server refuses', async () => {
    response = async () => ({ ok: false, json: async () => ({ error: 'Too soon' }) });
    await openWindow();
    await click('#time');
    await typeReason('Flight delayed');
    await submit();
    expect(toasts).toEqual(['Too soon']);
    expect(refreshCount).toBe(0);
    expect(isOpen()).toBe(true);
    expect(el('#time').textContent).toBe('18:30');
    expect(el<HTMLTextAreaElement>('textarea').value).toBe('Flight delayed');
    expect(el<HTMLButtonElement>('button[type=submit]').disabled).toBe(false);
  });

  it('forgets an abandoned change', async () => {
    await openWindow();
    await click('#time');
    await typeReason('Never mind');
    await click('#escape');
    await openWindow();
    expect(el('#time').textContent).toBe('10:00');
    expect(el<HTMLTextAreaElement>('textarea').value).toBe('');
  });

  it('does not wipe typing when the page refreshes behind the open window', async () => {
    await openWindow();
    await click('#time');
    await typeReason('Still typing');
    await show(`${DAY}T08:00:00.000Z`);
    expect(el('#time').textContent).toBe('18:30');
    expect(el<HTMLTextAreaElement>('textarea').value).toBe('Still typing');
  });
});
