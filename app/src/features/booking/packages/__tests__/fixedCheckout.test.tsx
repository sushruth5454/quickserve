import React from 'react';

const mockRouter = { push: jest.fn(), replace: jest.fn() };
const mockCreateFixedBooking = jest.fn();
const mockListFixedPackages = jest.fn();
const mockGetProviderService = jest.fn();
const mockGetProviderSchedule = jest.fn();
const mockPay = jest.fn();
const mockFlags = {
  oorva_brand: true,
  oorva_booking_ux: true,
  oorva_cx_booking: false,
  booking_steps: true,
  recurring_bookings: false,
  archetypes: { fixed: true, inspect_quote: true, time_based: true, proposal: true },
};
let mockLocation: Record<string, unknown> = {
  addressId: 'address-1',
  area: 'Madhapur',
  city: 'Hyderabad',
  label: 'Home',
  lat: 17.385,
  line1: 'Flat 7, 12 Main Road',
  lng: 78.4867,
  source: 'saved',
};

const mockPackages = [
  {
    id: 'package-basic',
    provider_service_id: 'service-1',
    title: 'Basic clean',
    description: 'One home cleaning visit',
    price_type: 'fixed',
    price: 1000,
    price_min: null,
    price_max: null,
    unit: 'job',
    qty_min: 1,
    qty_max: 4,
    duration_min: 60,
    inclusions: ['Kitchen cleaning'],
    exclusions: ['Mold removal'],
    deliverables: [],
    turnaround_days: null,
    revisions_included: 0,
    raw_files_included: false,
    usage_rights: {},
    travel_included_km: 0,
    active: true,
    sort_order: 0,
    created_at: '',
    updated_at: '',
  },
  {
    id: 'package-premium',
    provider_service_id: 'service-1',
    title: 'Deep clean',
    description: 'A deeper home cleaning visit',
    price_type: 'fixed',
    price: 2000,
    price_min: null,
    price_max: null,
    unit: 'job',
    qty_min: 2,
    qty_max: 5,
    duration_min: 90,
    inclusions: ['Kitchen cleaning', 'Bathroom cleaning'],
    exclusions: ['Mold removal'],
    deliverables: [],
    turnaround_days: null,
    revisions_included: 0,
    raw_files_included: false,
    usage_rights: {},
    travel_included_km: 0,
    active: true,
    sort_order: 1,
    created_at: '',
    updated_at: '',
  },
];

const mockSchedule = {
  timezone: 'Asia/Kolkata',
  paused: false,
  max_jobs_per_day: null,
  slots: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    weekday,
    start: '08:00',
    end: '20:00',
  })),
  time_off: [],
  full_days: [],
};

const mockDom = new (require('jsdom').JSDOM)('<!doctype html><html><body></body></html>');
Object.defineProperty(globalThis, 'window', { configurable: true, value: mockDom.window });
Object.defineProperty(globalThis, 'document', { configurable: true, value: mockDom.window.document });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: mockDom.window.navigator });
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.doMock('expo-router', () => ({
  router: mockRouter,
  useLocalSearchParams: () => ({ providerServiceId: 'service-1' }),
}));
jest.doMock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.doMock('react-native', () => {
  const ReactModule = require('react') as typeof React;
  return {
    Pressable: ({ children, onPress, accessibilityLabel, accessibilityState, disabled }: {
      children: React.ReactNode;
      onPress?: () => void;
      accessibilityLabel?: string;
      accessibilityState?: { selected?: boolean; disabled?: boolean };
      disabled?: boolean;
    }) => ReactModule.createElement('button', {
      type: 'button',
      'aria-label': accessibilityLabel,
      'aria-pressed': accessibilityState?.selected,
      disabled: !!disabled || !!accessibilityState?.disabled,
      onClick: onPress,
    }, children),
    ScrollView: ({ children }: { children: React.ReactNode }) => ReactModule.createElement('div', null, children),
    View: ({ children, accessibilityRole, accessibilityLabel, accessibilityValue, testID }: {
      children?: React.ReactNode;
      accessibilityRole?: string;
      accessibilityLabel?: string;
      accessibilityValue?: { min?: number; max?: number; now?: number };
      testID?: string;
    }) => ReactModule.createElement('div', {
      role: accessibilityRole,
      'aria-label': accessibilityLabel,
      'aria-valuemin': accessibilityValue?.min,
      'aria-valuemax': accessibilityValue?.max,
      'aria-valuenow': accessibilityValue?.now,
      'data-testid': testID,
    }, children),
  };
});

jest.doMock('../../../../components/ui', () => {
  const ReactModule = require('react') as typeof React;
  return {
    Button: ({ title, onPress, disabled, loading, accessibilityLabel, accessibilityHint }: {
      title: string;
      onPress?: () => void;
      disabled?: boolean;
      loading?: boolean;
      accessibilityLabel?: string;
      accessibilityHint?: string;
    }) => ReactModule.createElement('button', {
      type: 'button',
      'aria-label': accessibilityLabel ?? title,
      title: accessibilityHint,
      disabled: !!disabled || !!loading,
      onClick: onPress,
    }, title),
    Card: ({ children }: { children: React.ReactNode }) => ReactModule.createElement('section', null, children),
    ErrorState: ({ message, onRetry }: { message?: string; onRetry?: () => void }) =>
      ReactModule.createElement('section', null, message,
        onRetry ? ReactModule.createElement('button', { type: 'button', onClick: onRetry }, 'Retry') : null),
    Header: ({ title, right }: { title: string; right?: React.ReactNode }) =>
      ReactModule.createElement('header', null, title, right),
    IconButton: ({ accessibilityLabel, onPress }: { accessibilityLabel: string; onPress?: () => void }) =>
      ReactModule.createElement('button', { type: 'button', 'aria-label': accessibilityLabel, onClick: onPress }, accessibilityLabel),
    InlineAlert: ({ title, message }: { title?: string; message?: string | null }) =>
      title || message ? ReactModule.createElement('div', { role: 'alert' }, title, message) : null,
    Input: ({ value, onChangeText, accessibilityLabel }: {
      value: string;
      onChangeText: (value: string) => void;
      accessibilityLabel?: string;
    }) => ReactModule.createElement('input', {
      value,
      'aria-label': accessibilityLabel,
      onChange: (event: { currentTarget: { value: string } }) => onChangeText(event.currentTarget.value),
    }),
    PriceRow: ({ label, amount }: { label: string; amount: number }) =>
      ReactModule.createElement('div', null, `${label}: ${amount}`),
    Screen: ({ children, header, footer }: {
      children: React.ReactNode;
      header?: React.ReactNode;
      footer?: React.ReactNode;
    }) => ReactModule.createElement('main', null, header, children,
      footer ? ReactModule.createElement('footer', { 'data-testid': 'sticky-footer' }, footer) : null),
    Skeleton: () => ReactModule.createElement('div', null, 'Loading'),
    Text: ({ children }: { children: React.ReactNode }) => ReactModule.createElement('span', null, children),
    useToast: () => jest.fn(),
  };
});
jest.doMock('../../../../components/market/BookingStepLayout', () => {
  const ReactModule = require('react') as typeof React;
  return {
    BookingStepLayout: ({ children, footer }: { children: React.ReactNode; footer?: React.ReactNode }) =>
      ReactModule.createElement('main', { 'data-testid': 'legacy-step-layout' }, children,
        footer ? ReactModule.createElement('footer', { 'data-testid': 'sticky-footer' }, footer) : null),
  };
});
jest.doMock('../../../../components/market/PriceFooter', () => {
  const ReactModule = require('react') as typeof React;
  return {
    PriceFooter: ({ caption, amountLabel, cta, note, above }: {
      caption: string;
      amountLabel: string;
      above?: React.ReactNode;
      cta: { title: string; onPress: () => void; disabled?: boolean; loading?: boolean; accessibilityHint?: string };
      note?: { text: string } | null;
    }) => ReactModule.createElement('div', { 'data-testid': 'price-footer' },
      above,
      ReactModule.createElement('span', null, `${caption}: ${amountLabel}`),
      ReactModule.createElement('button', {
        type: 'button',
        'aria-label': cta.title,
        title: cta.accessibilityHint,
        disabled: !!cta.disabled || !!cta.loading,
        onClick: cta.onPress,
      }, cta.title),
      note ? ReactModule.createElement('span', { role: 'status' }, note.text) : null),
  };
});
jest.doMock('../../../../components/AddressEditor', () => {
  const ReactModule = require('react') as typeof React;
  return {
    AddressEditorSheet: ({ visible, onSaved }: {
      visible: boolean;
      onSaved: (address: unknown) => void;
    }) => visible
      ? ReactModule.createElement('button', {
          type: 'button',
          'aria-label': 'Save sample address',
          onClick: () => onSaved({
            id: 'address-saved',
            line1: 'Flat 12, Lake Road',
            city: 'Hyderabad',
            lat: 17.4,
            lng: 78.48,
            label: 'Home',
          }),
        }, 'Save address')
      : null,
    addressIcon: () => 'home',
  };
});
jest.doMock('../../../../lib/api', () => ({
  getProviderService: (...args: unknown[]) => mockGetProviderService(...args),
}));
jest.doMock('../../../../lib/fixedBooking', () => ({
  createFixedBooking: (...args: unknown[]) => mockCreateFixedBooking(...args),
  listFixedPackages: (...args: unknown[]) => mockListFixedPackages(...args),
}));
jest.doMock('../../../../lib/supabase', () => ({
  supabase: { rpc: jest.fn(async () => ({ data: 125, error: null })) },
}));
jest.doMock('../../../../lib/featureFlags', () => ({
  useAppFeatureFlags: () => ({
    ...mockFlags,
    archetypes: { ...mockFlags.archetypes },
    isOn: (key: string) => {
      const on = (mockFlags as Record<string, unknown>)[key] === true;
      return on && (key === 'oorva_brand' || mockFlags.oorva_brand);
    },
  }),
  useFeature: (key: string) => (mockFlags as Record<string, unknown>)[key] === true,
}));
jest.doMock('../../../../lib/locationContext', () => {
  const ReactModule = require('react') as typeof React;
  return {
    useSelectedLocation: () => {
      const [location, setLocation] = ReactModule.useState(mockLocation);
      return { location, setLocation };
    },
  };
});
jest.doMock('../../../../lib/locationModel', () => ({
  fromSavedAddress: (address: Record<string, unknown>) => ({
    addressId: address.id,
    area: 'Madhapur',
    city: address.city,
    label: address.label,
    lat: address.lat,
    line1: address.line1,
    lng: address.lng,
    source: 'saved',
  }),
}));
jest.doMock('../../../../lib/payments', () => ({
  usePayment: () => mockPay,
}));
jest.doMock('../../../../lib/onboarding', () => ({
  onboardingApi: { getProviderSchedule: (...args: unknown[]) => mockGetProviderSchedule(...args) },
}));
jest.doMock('../../../../i18n', () => ({ useT: () => (key: string) => key }));
jest.doMock('../../../../theme', () => ({
  useTheme: () => ({
    spacing: { xs: 4, sm: 8, md: 12, lg: 20 },
    radii: { sm: 4, md: 8, lg: 12 },
    colors: {
      surface: '#fff',
      surfaceAlt: '#eee',
      primary: '#111',
      primarySoft: '#eee',
      primaryText: '#111',
      border: '#ddd',
      borderStrong: '#aaa',
      text: '#111',
      textSecondary: '#444',
      muted: '#777',
    },
  }),
}));

const BookFixedDetailScreen = require('../../../serviceScreens/BookFixedDetailScreen').BookFixedDetailScreen as React.ComponentType;
const { createRoot } = require('react-dom/client') as { createRoot: (container: Element) => TestRoot };
const testAct = require('react').act as (callback: () => void | Promise<void>) => Promise<void>;

type TestRoot = { render: (element: React.ReactElement) => void; unmount: () => void };
let root: TestRoot | undefined;
let container: HTMLDivElement;

async function flush() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

async function mount() {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await testAct(async () => {
    root?.render(React.createElement(BookFixedDetailScreen));
    await flush();
  });
}

async function rerender() {
  await testAct(async () => {
    root?.render(React.createElement(BookFixedDetailScreen));
    await flush();
  });
}

async function press(label: string) {
  const button = [...container.querySelectorAll('button')].find((item) => item.getAttribute('aria-label') === label);
  if (!button) throw new Error(`Missing button ${label}; DOM=${container.textContent}`);
  await testAct(async () => {
    button.click();
    await flush();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers().setSystemTime(new Date('2026-12-01T04:00:00.000Z'));
  Object.assign(mockFlags, {
    oorva_brand: true,
    oorva_booking_ux: true,
    oorva_cx_booking: false,
    booking_steps: true,
    recurring_bookings: false,
    archetypes: { fixed: true, inspect_quote: true, time_based: true, proposal: true },
  });
  mockLocation = {
    addressId: 'address-1',
    area: 'Madhapur',
    city: 'Hyderabad',
    label: 'Home',
    lat: 17.385,
    line1: 'Flat 7, 12 Main Road',
    lng: 78.4867,
    source: 'saved',
  };
  mockListFixedPackages.mockResolvedValue(mockPackages);
  mockGetProviderService.mockResolvedValue({
    id: 'service-1',
    provider_id: 'provider-1',
    categories: { recurrence_allowed: false, allowed_frequencies: [], archetype: 'fixed' },
    providers: { profiles: { full_name: 'Asha' } },
  });
  mockGetProviderSchedule.mockResolvedValue(mockSchedule);
  mockCreateFixedBooking.mockResolvedValue('booking-1');
  mockPay.mockResolvedValue('paid');
});

afterEach(async () => {
  if (root) await testAct(() => root?.unmount());
  container?.remove();
  root = undefined;
  jest.useRealTimers();
});

describe('fixed package checkout layout', () => {
  it('SV-UI-FIXED-CX5-01 adds the pay-now summary and an open-requirements checklist only when oorva_cx_booking is on', async () => {
    await mount();
    expect(container.querySelector('[data-testid="booking-pay-now-summary"]')).toBeNull();
    expect(container.querySelector('[data-testid="booking-checklist"]')).toBeNull();

    mockFlags.oorva_cx_booking = true;
    await rerender();
    expect(container.querySelector('[data-testid="booking-pay-now-summary"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="booking-checklist"]')).not.toBeNull();
    expect(container.querySelector('button[aria-label="Pick a day and time slot"]')).not.toBeNull();
    const payButton = [...container.querySelectorAll('button')].find((button) => button.getAttribute('aria-label') === 'Pay & book');
    expect(payButton?.disabled).toBe(true);

    mockFlags.oorva_brand = false;
    await rerender();
    expect(container.querySelector('[data-testid="booking-checklist"]')).toBeNull();
  });

  it('SV-UI-FIXED-01 submits the selected working-hours interval and visible saved address exactly', async () => {
    await mount();

    await press('Select Tomorrow, Wed, 2 Dec');
    await press('12–2 pm');
    await press('Increase quantity');
    await press('Increase quantity');
    await press('Select Deep clean');

    expect(container.textContent).toContain('Quantity: 3');
    expect(container.textContent).toContain('Mold removal');
    expect(container.textContent).toContain('Flat 7, 12 Main Road');
    expect(container.textContent).toContain('4:30');
    const stickyFooter = container.querySelector('[data-testid="sticky-footer"]');
    expect(stickyFooter?.textContent).toContain('To pay now');
    expect(stickyFooter?.textContent).toContain('₹61.25');
    expect(stickyFooter?.querySelector('button')?.textContent).toBe('Pay & book');
    expect(stickyFooter?.textContent).not.toMatch(/Package:|Platform fee:|Total:/);

    await press('Pay & book');

    expect(mockCreateFixedBooking).toHaveBeenCalledWith({
      packageId: 'package-premium',
      quantity: 3,
      windowStart: new Date('2026-12-02T06:30:00.000Z'),
      windowEnd: new Date('2026-12-02T11:00:00.000Z'),
      location: {
        mode: 'at_customer',
        addressId: 'address-1',
        addressLine: 'Flat 7, 12 Main Road',
        city: 'Hyderabad',
        lat: 17.385,
        lng: 78.4867,
      },
    });
    expect(mockPay).toHaveBeenCalledWith('booking-1');
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: '/booking/[id]',
      params: { id: 'booking-1' },
    });
  });

  it('SV-UI-FIXED-STEPS-01 reports real section completion when booking_steps is on, not a fake current step', async () => {
    await mount();

    const progress = container.querySelector('[role="progressbar"]');
    expect(progress?.getAttribute('aria-valuemin')).toBe('0');
    expect(progress?.getAttribute('aria-valuemax')).toBe('3');
    expect(progress?.getAttribute('aria-valuenow')).toBe('2');
    expect(progress?.getAttribute('aria-label')).toBe('2 of 3 checkout sections ready');
    expect(container.textContent).not.toContain('Step 1');

    mockFlags.booking_steps = false;
    await rerender();
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
  });

  it('SV-UI-FIXED-02 exposes address repair, preserves valid quantity, and blocks a slot after it becomes stale', async () => {
    mockLocation = {
      addressId: null,
      area: 'Madhapur',
      city: 'Hyderabad',
      label: null,
      lat: 17.385,
      line1: '',
      lng: 78.4867,
      source: 'default',
    };
    await mount();

    await press('Select Tomorrow, Wed, 2 Dec');
    await press('12–2 pm');
    await press('Increase quantity');
    await press('Increase quantity');
    await press('Select Deep clean');

    expect(container.textContent).toContain('Quantity: 3');
    expect(container.textContent).toContain('No saved service address');
    let payButton = [...container.querySelectorAll('button')].find((button) => button.getAttribute('aria-label') === 'Pay & book');
    expect(payButton?.disabled).toBe(true);

    await press('Add house / flat number');
    await press('Save sample address');
    expect(container.textContent).toContain('Flat 12, Lake Road');

    jest.setSystemTime(new Date('2026-12-02T06:31:00.000Z'));
    await press('Select Basic clean');
    payButton = [...container.querySelectorAll('button')].find((button) => button.getAttribute('aria-label') === 'Pay & book');
    expect(payButton?.disabled).toBe(true);
    expect(container.textContent).toContain('Choose an available future time');
    expect(mockCreateFixedBooking).not.toHaveBeenCalled();
  });

  it('SV-UI-FIXED-OFF-03 keeps the legacy composition and fee while the family flag still blocks creation', async () => {
    mockFlags.oorva_booking_ux = false;
    await mount();

    expect(container.querySelector('[data-testid="legacy-step-layout"]')).toBeNull();
    const text = container.textContent ?? '';
    expect(text.indexOf('Payment summary')).toBeLessThan(text.indexOf('When'));
    expect(text).toContain('Platform fee: 125');

    await press('Select Tomorrow, Wed, 2 Dec');
    await press('12–2 pm');
    await press('Pay & book');
    expect(mockCreateFixedBooking).toHaveBeenCalledWith(expect.objectContaining({
      packageId: 'package-basic',
      quantity: 1,
      windowStart: new Date('2026-12-02T06:30:00.000Z'),
      windowEnd: new Date('2026-12-02T07:30:00.000Z'),
    }));
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: '/booking/[id]',
      params: { id: 'booking-1' },
    });

    mockCreateFixedBooking.mockClear();
    mockRouter.replace.mockClear();
    mockFlags.archetypes.fixed = false;
    await rerender();
    const payButton = [...container.querySelectorAll('button')].find((button) => button.getAttribute('aria-label') === 'Pay & book');
    expect(payButton?.disabled).toBe(true);
    expect(container.textContent).toContain('Fixed-price bookings are not currently available');
    expect(mockCreateFixedBooking).not.toHaveBeenCalled();
  });
});
