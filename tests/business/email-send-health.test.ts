/**
 * Settings > Email. "Last sent" moved only after a test or a recovery, never on an ordinary
 * send, and one failed email left "Your mail server is failing" up after later emails worked.
 */
import fs from 'fs';
import path from 'path';

type Row = Record<string, unknown>;
let row: Row;
let writes: number;

/** One business_email_settings row, honouring the filters the code under test sends. */
function table() {
  let patch: Row | null = null;
  const tests: Array<(r: Row) => boolean> = [];
  const one = (column: string, op: string, value: string) => (r: Row) =>
    op === 'gt' ? Number(r[column]) > Number(value) : String(r[column]) === value && r[column] !== null;
  const query = {
    select: () => query,
    update: (values: Row) => { patch = values; return query; },
    eq: (column: string, value: string) => { tests.push(one(column, 'eq', value)); return query; },
    gt: (column: string, value: number) => { tests.push(one(column, 'gt', String(value))); return query; },
    or: (filter: string) => {
      const parts = filter.split(',').map((part) => part.split('.')).map(([c, op, v]) => one(c, op, v));
      tests.push((r) => parts.some((match) => match(r)));
      return query;
    },
    maybeSingle: async () => ({ data: { ...row }, error: null }),
    then: (resolve: (result: { error: null }) => unknown) => {
      if (patch && tests.every((match) => match(row))) { row = { ...row, ...patch }; writes += 1; }
      return Promise.resolve({ error: null }).then(resolve);
    },
  };
  return query;
}

jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: () => table() }) }));
jest.mock('@/lib/email/transport/resolve-config', () => ({ bustMailConfigCache: () => {} }));

import { recordSendOutcome } from '@/lib/email/utils/send-health';
import { connectionState, latestSentAt, type EmailSettings } from '@/app/business/(portal)/settings/email/components/types';

const state = () => connectionState(row as unknown as EmailSettings);

beforeEach(() => {
  writes = 0;
  row = {
    business_account_id: 'b1', enabled: true, consecutive_failures: 0,
    last_test_status: 'success', last_test_error: null, last_success_at: '2026-08-25T04:58:27.290Z',
  };
});

describe('recordSendOutcome', () => {
  it('clears the failing warning once an email works again', async () => {
    await recordSendOutcome('b1', false, 'refused');
    expect(state()).toBe('failing');
    await recordSendOutcome('b1', true);
    expect(state()).toBe('connected');
    expect(row).toMatchObject({ consecutive_failures: 0, last_test_error: null });
  });

  it('clears it after a failed test too, which never raises the failure count', async () => {
    row.last_test_status = 'failure';
    await recordSendOutcome('b1', true);
    expect(state()).toBe('connected');
  });

  it('never approves a new password that has not been tested', async () => {
    row.last_test_status = null;
    await recordSendOutcome('b1', true);
    expect(row.last_test_status).toBeNull();
    expect(state()).toBe('untested');
  });

  it('writes nothing while the server is healthy', async () => {
    await recordSendOutcome('b1', true);
    expect(writes).toBe(0);
  });

  it('still stops after three failures in a row', async () => {
    for (let i = 0; i < 3; i++) await recordSendOutcome('b1', false, 'refused');
    expect(row.consecutive_failures).toBe(3);
    expect(state()).toBe('failing');
  });
});

describe('latestSentAt', () => {
  const august = '2026-08-25T04:58:27.290+00:00';
  const november = '2026-11-16T12:32:17.282262+00:00';

  it('is the newer of the saved date and the delivery log', () => {
    expect(latestSentAt(august, november)).toBe(november);
    expect(latestSentAt(november, august)).toBe(november);
  });

  it('uses whichever exists, since old log rows are pruned', () => {
    expect(latestSentAt(august, null)).toBe(august);
    expect(latestSentAt(null, november)).toBe(november);
    expect(latestSentAt(null, undefined)).toBeNull();
  });

  it('reads only emails that left through the business server', () => {
    const page = fs.readFileSync(path.join(process.cwd(), 'app/business/(portal)/settings/email/page.tsx'), 'utf8');
    expect(page).toContain("latestSentAt(");
    expect(page).toContain(".eq('provider', 'business_smtp')");
    expect(page).toContain(".eq('status', 'sent')");
  });
});
