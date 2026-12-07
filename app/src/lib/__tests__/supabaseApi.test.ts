jest.mock('../supabase', () => ({
  supabase: { from: jest.fn(), rpc: jest.fn(), auth: { getSession: jest.fn() } },
}));

import {
  BOOKING_PAGE_SIZE,
  deleteAddress,
  getProviderJobs,
  getProviderService,
  listMyBookingsPage,
  requestAccountDeletion,
} from '../supabaseApi';
import { supabase } from '../supabase';
import { Linking } from 'react-native';
import { supportContact } from '../config';

const openURL = jest.spyOn(Linking, 'openURL');

beforeEach(() => {
  jest.clearAllMocks();
  openURL.mockResolvedValue(undefined);
  (supabase.auth.getSession as jest.Mock).mockResolvedValue({
    data: { session: { user: { id: 'user-1' } } },
  });
});

describe('getProviderService', () => {
  it('selects category recurrence eligibility from Supabase', async () => {
    const category = {
      name: 'Cleaning',
      slug: 'cleaning',
      archetype: 'time_based',
      recurrence_allowed: true,
      allowed_frequencies: ['weekly'],
    };
    const query = {
      select: jest.fn(),
      eq: jest.fn(),
      single: jest.fn().mockResolvedValue({ data: { categories: category }, error: null }),
    };
    query.select.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    (supabase.from as jest.Mock).mockReturnValue(query);

    const result = await getProviderService('service-1');

    expect(query.select).toHaveBeenCalledWith(
      expect.stringContaining('categories(name, slug, archetype, recurrence_allowed, allowed_frequencies)'),
    );
    expect(result.categories).toEqual(category);
  });
});

describe('listMyBookingsPage', () => {
  const booking = (n: number) => ({ id: `booking-${n}`, created_at: `2026-01-${String(n).padStart(2, '0')}T00:00:00.000Z` });

  it('requests one extra row, forwards the keyset cursor, and reports hasMore', async () => {
    const rows = Array.from({ length: BOOKING_PAGE_SIZE + 1 }, (_, i) => booking(i + 1));
    const select = jest.fn().mockResolvedValue({ data: rows, error: null });
    (supabase.rpc as jest.Mock).mockReturnValue({ select });

    const page = await listMyBookingsPage({
      activeOnly: true,
      before: { createdAt: '2026-02-01T00:00:00.000Z', id: 'booking-9' },
    });

    expect(supabase.rpc).toHaveBeenCalledWith('list_my_bookings_page', {
      p_active_only: true,
      p_before_created_at: '2026-02-01T00:00:00.000Z',
      p_before_id: 'booking-9',
      p_limit: BOOKING_PAGE_SIZE + 1,
    });
    expect(page.bookings).toHaveLength(BOOKING_PAGE_SIZE);
    expect(page.bookings[BOOKING_PAGE_SIZE - 1]).toEqual(rows[BOOKING_PAGE_SIZE - 1]);
    expect(page.hasMore).toBe(true);
  });

  it('reports no further page when the server returns fewer rows than the limit', async () => {
    const select = jest.fn().mockResolvedValue({ data: [booking(1), booking(2)], error: null });
    (supabase.rpc as jest.Mock).mockReturnValue({ select });

    const page = await listMyBookingsPage({ limit: 5 });

    expect(supabase.rpc).toHaveBeenCalledWith('list_my_bookings_page', {
      p_active_only: false,
      p_before_created_at: null,
      p_before_id: null,
      p_limit: 6,
    });
    expect(page).toEqual({ bookings: [booking(1), booking(2)], hasMore: false });
  });

  it('surfaces RPC errors instead of returning an empty page', async () => {
    const select = jest.fn().mockResolvedValue({ data: null, error: { message: 'permission denied' } });
    (supabase.rpc as jest.Mock).mockReturnValue({ select });

    await expect(listMyBookingsPage()).rejects.toThrow('permission denied');
  });
});

describe('getProviderJobs', () => {
  it('retains the booking key and stored archetype from the safe job projection', async () => {
    const job = {
      booking_id: 'booking-1',
      status: 'accepted',
      category_name: 'Repair',
      customer_name: 'Customer',
      description: 'Repair request',
      scheduled_at: '2026-12-20T10:00:00.000Z',
      created_at: '2026-11-20T10:00:00.000Z',
      visit_fee: 1200,
      area: 'Test city',
      distance_km: 2,
      address_line: null,
      lat: null,
      lng: null,
      archetype: 'proposal',
    };
    (supabase.rpc as jest.Mock).mockResolvedValue({ data: [job], error: null });

    const result = await getProviderJobs();

    expect(supabase.rpc).toHaveBeenCalledWith('get_provider_jobs');
    expect(result).toEqual([job]);
    expect(result[0]).toMatchObject({ booking_id: 'booking-1', archetype: 'proposal' });
  });
});

describe('deleteAddress', () => {
  it('scopes deletion to the signed-in owner and excludes booking snapshots', async () => {
    const query = {
      delete: jest.fn(),
      eq: jest.fn(),
      neq: jest.fn().mockResolvedValue({ error: null }),
    };
    query.delete.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    (supabase.from as jest.Mock).mockReturnValue(query);

    await deleteAddress('address-1');

    expect(supabase.from).toHaveBeenCalledWith('addresses');
    expect(query.eq).toHaveBeenNthCalledWith(1, 'id', 'address-1');
    expect(query.eq).toHaveBeenNthCalledWith(2, 'user_id', 'user-1');
    expect(query.neq).toHaveBeenCalledWith('label', 'Booking');
  });
});

describe('requestAccountDeletion', () => {
  it('returns recorded without opening email when the RPC succeeds', async () => {
    (supabase.rpc as jest.Mock).mockResolvedValue({ data: null, error: null });

    await expect(requestAccountDeletion({
      emailSubject: 'Delete my Oorva account — Your world, closer.',
    })).resolves.toBe('recorded');
    expect(supabase.rpc).toHaveBeenCalledWith('request_account_deletion');
    expect(openURL).not.toHaveBeenCalled();
  });

  it('uses the approved branded subject and preserves the encoded user ID, body, and support contact on fallback', async () => {
    (supabase.rpc as jest.Mock).mockResolvedValue({ data: null, error: { message: 'RPC unavailable' } });

    await expect(requestAccountDeletion({
      emailSubject: 'Delete my Oorva account — Your world, closer.',
    })).resolves.toBe('email');
    expect(openURL).toHaveBeenCalledWith(
      `mailto:${supportContact.email}?subject=Delete%20my%20Oorva%20account%20%E2%80%94%20Your%20world%2C%20closer.&body=Please%20delete%20my%20account%20and%20personal%20data.%0A%0AUser%20ID%3A%20user-1`,
    );
    expect(supabase.rpc).toHaveBeenCalledWith('request_account_deletion');
  });

  it('uses the exact QuickServe subject for default and unrelated callers on fallback', async () => {
    (supabase.rpc as jest.Mock).mockResolvedValue({ data: null, error: { message: 'RPC unavailable' } });
    await expect(requestAccountDeletion()).resolves.toBe('email');
    expect(openURL).toHaveBeenCalledWith(
      `mailto:${supportContact.email}?subject=Delete%20my%20QuickServe%20account&body=Please%20delete%20my%20account%20and%20personal%20data.%0A%0AUser%20ID%3A%20user-1`,
    );
  });

  it('surfaces email-launch errors when the request RPC fails', async () => {
    (supabase.rpc as jest.Mock).mockResolvedValue({ data: null, error: { message: 'RPC unavailable' } });
    openURL.mockRejectedValue(new Error('Email app unavailable'));

    await expect(requestAccountDeletion()).rejects.toThrow('Email app unavailable');
  });
});
