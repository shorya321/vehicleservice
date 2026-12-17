/**
 * Who hears about a quotation that became bookings, and that they hear even when the person who
 * pressed Convert has already left the page.
 *
 * after(callback) waits for the response's close event. When the browser left during the run that
 * event is already past, so the callback never starts. after(promise) does not wait for it. The
 * after() below behaves like Next does for a browser that left.
 */
const background: Promise<unknown>[] = [];
jest.mock('server-only', () => ({}), { virtual: true });
jest.mock('next/server', () => ({
  ...jest.requireActual('next/server'),
  after: (task: unknown) => {
    if (typeof task !== 'function') background.push(task as Promise<unknown>);
  },
}));

const USER = {
  businessId: 'member-1', businessAccountId: 'acc-1', role: 'owner', memberEmail: 'owner@acme.test', memberName: 'Owner',
};
jest.mock('@/lib/business/api-utils', () => ({
  ...jest.requireActual('@/lib/business/api-utils'),
  requireBusinessAuth: (handler: (...args: unknown[]) => unknown) => (request: Request, context: unknown) =>
    handler(request, USER, context),
}));

let tables: Record<string, unknown[]> = {};
const fakeDb = {
  rpc: async () => ({ data: null, error: null }),
  from: (table: string) => {
    const rows = (): unknown[] => tables[table] ?? [];
    const query: Record<string, unknown> = {
      then: (done: (value: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(done),
      single: async () => ({ data: rows()[0] ?? null, error: null }),
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    };
    for (const step of ['select', 'update', 'insert', 'eq', 'lt', 'order', 'limit']) query[step] = () => query;
    // Email details load one booking by id.
    query.eq = (column: string, value: string) => {
      if (table === 'business_bookings' && column === 'id') {
        const row = rows().find((r) => (r as { id: string }).id === value) ?? null;
        return { ...query, maybeSingle: async () => ({ data: row, error: null }) };
      }
      return query;
    };
    query.in = () => query;
    return query;
  },
};
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => fakeDb }));

jest.mock('@/lib/business/quotations/convert', () => ({
  effectiveSelections: () => ({}),
  preflightConversion: async () => ({ ok: true, lines: [], blockingErrors: [] }),
  repriceToken: () => 'a'.repeat(64),
}));
const convertItem = jest.fn();
const convertTrip = jest.fn();
jest.mock('@/lib/business/quotations/convert-item', () => ({ convertQuotationItem: (a: unknown) => convertItem(a) }));
jest.mock('@/lib/business/quotations/convert-trip', () => ({
  isTripConversion: (item: { trip_type: string }) => item.trip_type !== 'one_way',
  convertQuotationTrip: (a: unknown) => convertTrip(a),
}));
jest.mock('@/lib/business/trips/settings-server', () => ({ getBusinessTripSettings: async () => ({}) }));
jest.mock('@/lib/business/activity/log', () => ({ activityLogger: () => async () => undefined }));
jest.mock('@/lib/currency/server', () => ({ getExchangeRates: async () => ({}) }));

const owner = jest.fn();
const passenger = jest.fn();
const platform = jest.fn();
let platformAddress: string | null = 'platform@infinia.test';
jest.mock('@/lib/business/email/notify', () => ({ notifyBusinessBookingCreated: (...a: unknown[]) => owner(...a) }));
jest.mock('@/lib/business/email/services/business-emails', () => ({
  sendBusinessCustomerBookingConfirmationEmail: (...a: unknown[]) => passenger(...a),
}));
jest.mock('@/lib/email/services/admin-emails', () => ({
  sendNewBookingNotificationEmail: (...a: unknown[]) => platform(...a),
}));
jest.mock('@/lib/email/config', () => ({
  getAppUrl: () => 'https://app.test',
  getAdminEmail: () => {
    if (!platformAddress) throw new Error('not configured');
    return platformAddress;
  },
}));

import { POST } from '@/app/api/business/quotations/[id]/convert/route';
import { sendTripCreatedEmails } from '@/app/api/business/bookings/trips/trip-emails';

const booking = (id: string) => ({
  id, booking_number: `B2B-${id}`, trip_number: `TRIP-${id}`, customer_name: 'Guest', customer_email: 'guest@mail.test',
  customer_phone: '+971500000000', pickup_address: 'Gate 1', dropoff_address: 'Lobby',
  pickup_datetime: '2027-01-10T21:30:00Z', business_account_id: 'acc-1', passenger_count: 2,
  total_price: 120, wallet_deduction_amount: 120,
  from_location: { name: 'DXB' }, to_location: { name: 'Marina' }, vehicle_type: { name: 'Sedan', category: { name: 'Economy' } },
});
const account = (extra: object = {}) => ({
  business_name: 'Acme', business_email: 'owner@acme.test', wallet_balance: 500, currency: 'AED', preferred_currency: 'AED',
  notification_preferences: {}, ...extra,
});
const item = (id: string, tripType = 'one_way') => ({ id, trip_type: tripType, net_total_aed: 1, sell_total_aed: 1 });
const tripEmail = {
  body: { trip_type: 'hourly', customer_name: 'Guest', customer_email: 'guest@mail.test', passenger_count: 2 },
  trip: {
    quote: { subtotal: 300, discount: 0, total: 300 }, addons: [], vehicle: { name: 'Sedan', categoryName: 'Economy' },
    legs: [{ from_name: 'DXB', to_name: null, pickup_address: 'Gate 1', dropoff_address: '', pickup_datetime: '2027-01-10T21:30:00Z' }],
  },
  bookingIds: ['h1'], groupNumber: null,
};

async function convert(): Promise<Response> {
  const response = await (POST as unknown as (r: Request, c: unknown) => Promise<Response>)(
    new Request('https://app.test/api/business/quotations/q1/convert', {
      method: 'POST', body: JSON.stringify({ repriceToken: 'a'.repeat(64), acceptRepricing: true }),
    }),
    { params: Promise.resolve({ id: 'q1' }) }
  );
  await Promise.all(background);
  return response;
}
const alerts = (): number => (global.fetch as jest.Mock).mock.calls.length;

beforeEach(() => {
  jest.clearAllMocks();
  background.length = 0;
  platformAddress = 'platform@infinia.test';
  global.fetch = jest.fn().mockImplementation(async () => new Response('{}')) as unknown as typeof fetch;
  jest.spyOn(console, 'error').mockImplementation(() => {});
  // The project resets mocks before each test, implementations included.
  for (const send of [owner, passenger, platform]) send.mockImplementation(async () => ({ success: true }));
  convertItem.mockImplementation(async ({ item: i }: { item: { id: string } }) => ({
    itemId: i.id, status: 'converted', bookingId: i.id, bookingNumber: `B2B-${i.id}`,
  }));
  convertTrip.mockImplementation(async ({ item: i }: { item: { id: string } }) => ({
    itemId: i.id, status: 'converted', bookingId: 'h1', bookingNumber: 'B2B-h1', email: tripEmail,
  }));
  tables = {
    business_quotations: [{ id: 'q1', quotation_number: 'Q1', status: 'accepted', discount_aed: 0, default_markup_pct: 0 }],
    business_quotation_items: [item('b1'), item('b2')],
    business_bookings: [booking('b1'), booking('b2'), booking('h1')],
    business_accounts: [account()],
    business_users: [{ id: 'member-1', auth_user_id: 'auth-1', role: 'owner', is_active: true, business_account_id: 'acc-1' }],
    profiles: [{ email: 'owner@acme.test', full_name: 'Owner' }],
  };
});

describe('converting a quotation after the browser left', () => {
  it('still emails the owner once per one way booking', async () => {
    expect((await convert()).status).toBe(200);
    expect(owner.mock.calls.map((c) => (c[1] as { tripNumber: string }).tripNumber)).toEqual(['TRIP-b1', 'TRIP-b2']);
    expect((owner.mock.calls[0][0] as { owner: { email: string } }).owner.email).toBe('owner@acme.test');
  });

  it('emails the platform admin once per one way booking, in operating time', async () => {
    await convert();
    expect(platform).toHaveBeenCalledTimes(2);
    expect(platform.mock.calls[0][0]).toMatchObject({
      adminEmail: 'platform@infinia.test', bookingReference: 'B2B-b1', tripNumber: 'TRIP-b1', customerPhone: '+971500000000',
      vehicleCategory: 'Economy', vehicleType: 'Sedan', pickupDate: 'Monday, January 11, 2027', pickupTime: '01:30 AM',
      totalAmount: 120, currency: 'AED', bookingDetailsUrl: 'https://app.test/admin/bookings/b1',
    });
  });

  it('emails owner and admin once for an hourly trip', async () => {
    tables.business_quotation_items = [item('i1', 'hourly')];
    tables.business_bookings = [booking('h1')];
    await convert();
    expect(owner).toHaveBeenCalledTimes(1);
    expect(platform).toHaveBeenCalledTimes(1);
  });
});

describe('the passenger', () => {
  it('is not emailed when a one way quotation is converted', async () => {
    await convert();
    expect(owner).toHaveBeenCalledTimes(2);
    expect(passenger).not.toHaveBeenCalled();
  });

  it('is not emailed when an hourly quotation is converted', async () => {
    tables.business_quotation_items = [item('i1', 'hourly')];
    await convert();
    expect(owner).toHaveBeenCalledTimes(1);
    expect(passenger).not.toHaveBeenCalled();
  });

  it('is still emailed for a trip booked directly', async () => {
    await sendTripCreatedEmails({ supabase: fakeDb, user: USER, ...tripEmail } as unknown as Parameters<typeof sendTripCreatedEmails>[0]);
    expect(passenger).toHaveBeenCalledTimes(1);
    expect(owner).toHaveBeenCalledTimes(1);
    expect(platform).toHaveBeenCalledTimes(1);
  });
});

describe('one failure does not silence the rest', () => {
  it('keeps the owner email when no admin address is configured', async () => {
    platformAddress = null;
    expect((await convert()).status).toBe(200);
    expect(owner).toHaveBeenCalledTimes(2);
  });

  it('keeps going when sending fails', async () => {
    owner.mockRejectedValueOnce(new Error('mail server down'));
    platform.mockRejectedValueOnce(new Error('mail server down'));
    expect((await convert()).status).toBe(200);
    expect(owner).toHaveBeenCalledTimes(2);
    expect(platform).toHaveBeenCalledTimes(2);
  });

  it('emails only about the trip that was booked when a later one fails', async () => {
    convertItem.mockResolvedValueOnce({ itemId: 'b1', status: 'converted', bookingId: 'b1' });
    convertItem.mockResolvedValueOnce({ itemId: 'b2', status: 'failed', error: 'Insufficient wallet balance' });
    await convert();
    expect(owner).toHaveBeenCalledTimes(1);
    expect(platform).toHaveBeenCalledTimes(1);
  });

  it('sends nothing again for a trip that was already converted', async () => {
    convertItem.mockImplementation(async ({ item: i }: { item: { id: string } }) => ({ itemId: i.id, status: 'already_converted', bookingId: i.id }));
    tables.business_accounts = [account({ wallet_balance: 50 })];
    await convert();
    expect(owner).not.toHaveBeenCalled();
    expect(platform).not.toHaveBeenCalled();
    expect(alerts()).toBe(0);
  });
});

describe('low balance alert', () => {
  it('is sent once for the whole conversion', async () => {
    tables.business_accounts = [account({ wallet_balance: 50 })];
    await convert();
    expect(alerts()).toBe(1);
  });

  it('stays silent above the threshold or when switched off', async () => {
    await convert();
    tables.business_accounts = [account({ wallet_balance: 50, notification_preferences: { low_balance_alert: { enabled: false } } })];
    await convert();
    expect(alerts()).toBe(0);
  });
});
