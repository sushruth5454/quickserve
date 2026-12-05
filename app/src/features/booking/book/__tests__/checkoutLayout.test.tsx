import React from 'react';

jest.mock('../../../../branding/useBrandIdentity', () => ({
  useBrandIdentity: () => ({ displayName: mockFlags.oorva_brand ? 'Oorva' : 'QuickServe', tagline: null, source: 'legacy' }),
}));

const mockRouter = { push: jest.fn(), replace: jest.fn() };
const mockFlags = { oorva_brand: true, oorva_booking_ux: true, booking_steps: true };
const mockSetPriceAttempt = jest.fn();
const mockPreview = {
  visit_fee: 500,
  platform_fee: 75,
  package_total: 575,
  total: 575,
  pay_now: 500,
};
const mockSavedAddress = {
  id: 'address-saved',
  line1: 'Flat 12, Lake Road',
  city: 'Hyderabad',
  lat: 17.4,
  lng: 78.48,
  label: 'Home',
};

const mockDom = new (require('jsdom').JSDOM)('<!doctype html><html><body></body></html>');
Object.defineProperty(globalThis, 'window', { configurable: true, value: mockDom.window });
Object.defineProperty(globalThis, 'document', { configurable: true, value: mockDom.window.document });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: mockDom.window.navigator });
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.doMock('expo-router', () => ({ router: mockRouter }));
jest.doMock('react-native', () => {
  const ReactModule = require('react') as typeof React;
  return {
    StyleSheet: { hairlineWidth: 1 },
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
jest.doMock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.doMock('../../../../components/ui', () => {
  const ReactModule = require('react') as typeof React;
  return {
    Avatar: ({ name }: { name: string }) => ReactModule.createElement('span', null, name),
    Button: ({ title, onPress, disabled, accessibilityLabel }: {
      title: string;
      onPress?: () => void;
      disabled?: boolean;
      accessibilityLabel?: string;
    }) => ReactModule.createElement('button', {
      type: 'button',
      'aria-label': accessibilityLabel ?? title,
      disabled: !!disabled,
      onClick: onPress,
    }, title),
    Card: ({ children }: { children: React.ReactNode }) => ReactModule.createElement('section', null, children),
    Divider: () => ReactModule.createElement('hr'),
    ErrorState: ({ message, onRetry }: { message?: string; onRetry?: () => void }) =>
      ReactModule.createElement('section', null, message,
        onRetry ? ReactModule.createElement('button', { type: 'button', 'aria-label': 'Retry price', onClick: onRetry }, 'Retry') : null),
    FooterActions: ({ primary, notice }: {
      primary: { title: string; onPress: () => void; disabled?: boolean; accessibilityLabel?: string };
      notice?: React.ReactNode;
    }) => ReactModule.createElement('div', { 'data-testid': 'footer-actions' }, notice,
      ReactModule.createElement('button', {
        type: 'button',
        'aria-label': primary.accessibilityLabel ?? primary.title,
        disabled: !!primary.disabled,
        onClick: primary.onPress,
      }, primary.title)),
    Header: ({ title }: { title: string }) => ReactModule.createElement('header', null, title),
    InlineAlert: ({ title, message }: { title?: string; message?: string | null }) =>
      title || message ? ReactModule.createElement('div', { role: 'alert' }, title, message) : null,
    PriceBreakdown: ({ lines, total }: { lines: { label: string; amount: number }[]; total?: { label: string; amount: number } }) =>
      ReactModule.createElement('div', null,
        ...lines.map((line) => ReactModule.createElement('div', { key: line.label }, `${line.label}: ${line.amount}`)),
        total ? ReactModule.createElement('div', null, `${total.label}: ${total.amount}`) : null),
    PriceRow: ({ label, amount }: { label: string; amount: number }) =>
      ReactModule.createElement('div', null, `${label}: ${amount}`),
    Screen: ({ children, header, footer }: {
      children: React.ReactNode;
      header?: React.ReactNode;
      footer?: React.ReactNode;
    }) => ReactModule.createElement('main', null, header, children,
      footer ? ReactModule.createElement('footer', { 'data-testid': 'sticky-footer' }, footer) : null),
    SegmentedControl: () => null,
    Skeleton: () => ReactModule.createElement('div', null, 'Loading'),
    Text: ({ children }: { children: React.ReactNode }) => ReactModule.createElement('span', null, children),
    useToast: () => jest.fn(),
  };
});
jest.doMock('../../../../components/ProviderCard', () => ({ skillLabel: { intermediate: 'Intermediate' } }));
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
    PriceFooter: ({ caption, amountLabel, cta, note }: {
      caption: string;
      amountLabel: string;
      cta: { title: string; onPress: () => void; disabled?: boolean; accessibilityHint?: string };
      note?: { text: string } | null;
    }) => ReactModule.createElement('div', { 'data-testid': 'price-footer' },
      ReactModule.createElement('span', null, `${caption}: ${amountLabel}`),
      ReactModule.createElement('button', {
        type: 'button',
        'aria-label': cta.title,
        title: cta.accessibilityHint,
        disabled: !!cta.disabled,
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
          onClick: () => onSaved(mockSavedAddress),
        }, 'Save address')
      : null,
    addressIcon: () => 'home',
  };
});
jest.doMock('../../../../i18n', () => ({ useT: () => (key: string) => key }));
jest.doMock('../../../../lib/assistant/prefill', () => ({
  isServiceBookingEnabled: () => true,
}));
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
jest.doMock('../../../../lib/money', () => ({
  formatINR: (amount: number) => `₹${amount}`,
}));
jest.doMock('../../../../lib/pricing', () => ({ typicalRange: () => null }));
jest.doMock('../../../recurring/customerPresentation', () => ({ getBookingModeOptions: () => [] }));
jest.doMock('../BookControls', () => {
  const ReactModule = require('react') as typeof React;
  return {
    Block: ({ title, children }: { title: string; children: React.ReactNode }) =>
      ReactModule.createElement('section', null, ReactModule.createElement('h2', null, title), children),
  };
});
jest.doMock('../BookIssueSection', () => ({
  BookIssueSection: ({ controller }: { controller: { description: string } }) =>
    React.createElement('div', { 'data-testid': 'issue-section' }, controller.description),
}));
jest.doMock('../BookScheduleSection', () => ({
  BookScheduleSection: () => React.createElement('div', { 'data-testid': 'schedule-section' }, 'Schedule'),
}));
jest.doMock('../../packages/PackageBookingScreen', () => ({ PackageBookingScreen: () => null }));
jest.doMock('../../../../theme', () => ({
  useTheme: () => ({
    spacing: { xs: 4, sm: 8, md: 12, lg: 20, section: 24 },
    radii: { sm: 4, md: 8, lg: 12 },
    colors: { primarySoft: '#eee', primary: '#111', surfaceAlt: '#eee', border: '#ddd', textSecondary: '#444', muted: '#777' },
  }),
}));

const { BookScreenContent } = require('../BookScreenContent') as {
  BookScreenContent: React.ComponentType<{ controller: Record<string, unknown> }>;
};
const { createRoot } = require('react-dom/client') as { createRoot: (container: Element) => TestRoot };
const testAct = require('react').act as (callback: () => void | Promise<void>) => Promise<void>;

type TestRoot = { render: (element: React.ReactElement) => void; unmount: () => void };
let root: TestRoot | undefined;
let container: HTMLDivElement;

function TestCheckout({ initialAddress = false, initialPriceError = false }: {
  initialAddress?: boolean;
  initialPriceError?: boolean;
}) {
  const [location, setLocation] = React.useState({
    addressId: initialAddress ? 'address-1' : null,
    area: 'Madhapur',
    city: 'Hyderabad',
    label: initialAddress ? 'Home' : null,
    lat: 17.385,
    line1: initialAddress ? 'Flat 7, 12 Main Road' : '',
    lng: 78.4867,
    source: initialAddress ? 'saved' : 'default',
  });
  const [editorOpen, setEditorOpen] = React.useState(false);
  const [pricePreview, setPricePreview] = React.useState(initialPriceError ? null : mockPreview);
  const [priceError, setPriceError] = React.useState(initialPriceError ? 'Price preview unavailable' : null);
  const setPriceAttempt = (update: number | ((attempt: number) => number)) => {
    mockSetPriceAttempt(update);
    setPriceError(null);
    setPricePreview(mockPreview);
  };
  const featureFlags = {
    archetypes: { inspect_quote: true, fixed: true, time_based: true, proposal: true },
    isOn: (key: string) => (mockFlags as Record<string, unknown>)[key] === true
      && (key === 'oorva_brand' || mockFlags.oorva_brand),
  };
  const controller = {
    t: { spacing: { xs: 4, sm: 8, md: 12, lg: 20, section: 24 }, radii: { md: 8 }, colors: { primarySoft: '#eee' } },
    toast: jest.fn(),
    location,
    setLocation,
    service: {
      id: 'service-1',
      skill_level: 'intermediate',
      categories: { name: 'Plumbing', slug: 'plumbing', archetype: 'inspect_quote', recurrence_allowed: false, allowed_frequencies: [] },
      providers: { profiles: { full_name: 'Asha Rao' }, rating_avg: 4.8, rating_count: 7, is_online: true, paused: false },
    },
    loadError: null,
    load: jest.fn(),
    pricePreview,
    priceError,
    setPriceAttempt,
    packageId: undefined,
    recurringEnabled: false,
    featureFlags,
    description: 'Leaking kitchen tap',
    setDescription: jest.fn(),
    editorOpen,
    setEditorOpen,
    travel: null,
    travelChecking: false,
    travelPending: false,
    travelApproved: false,
    mode: 'schedule',
    asapOk: false,
    hour: 10,
    scheduledAt: new Date('2026-12-02T04:30:00.000Z'),
    day: { date: new Date('2026-12-02T00:00:00.000Z') },
    slotOk: () => true,
    busy: false,
    blocker: location.addressId && location.line1 ? null : 'Add your full address to continue',
    submit: jest.fn(),
    error: null,
    bookingEntry: { kind: 'inspect' },
    prefill: { fromAssistant: false },
    hasAddress: !!location.addressId && !!location.line1,
    setLocationMock: setLocation,
  };
  return <BookScreenContent controller={controller} />;
}

async function mount(props: { initialAddress?: boolean; initialPriceError?: boolean } = {}) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await testAct(async () => {
    root?.render(React.createElement(TestCheckout, props));
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function press(label: string) {
  const button = [...container.querySelectorAll('button')].find((item) => item.getAttribute('aria-label') === label);
  if (!button) throw new Error(`Missing button ${label}; DOM=${container.textContent}`);
  await testAct(async () => {
    button.click();
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFlags.oorva_brand = true;
  mockFlags.oorva_booking_ux = true;
  mockFlags.booking_steps = true;
});

afterEach(async () => {
  if (root) await testAct(() => root?.unmount());
  container?.remove();
  root = undefined;
});

describe('S36 booking checkout layout', () => {
  it('SV-UI-CHECKOUT-01 shows the missing-address blocker beside the sticky action and resumes the saved draft after address save', async () => {
    await mount();

    expect(container.textContent).toContain('Add your full address to continue');
    expect(container.textContent).toContain('Leaking kitchen tap');
    const payButton = [...container.querySelectorAll('button')].find((button) => button.getAttribute('aria-label')?.includes('book'));
    expect(payButton?.disabled).toBe(true);

    await press('Add house / flat number');
    await press('Save sample address');

    expect(container.textContent).toContain('Flat 12, Lake Road');
    expect(container.textContent).toContain('Leaking kitchen tap');
    expect(container.textContent).toContain('To pay now: 500');
    expect(container.textContent).toContain('Visit / inspection fee: 500');
    expect(container.textContent).toContain('Platform fee: 75');
    expect(container.textContent).toContain('Minimum total including platform fee: 575');
    const resumedPayButton = [...container.querySelectorAll('button')].find((button) => button.getAttribute('aria-label')?.includes('book'));
    expect(resumedPayButton?.disabled).toBe(false);
  });

  it('SV-UI-CHECKOUT-02 retries the server price preview without presenting the one-page checkout as step one', async () => {
    await mount({ initialAddress: true, initialPriceError: true });

    expect(container.textContent).toContain('Price preview unavailable');
    await press('Retry price');

    expect(mockSetPriceAttempt).toHaveBeenCalled();
    expect(container.textContent).not.toContain('Price preview unavailable');
    expect(container.querySelector('[data-testid="legacy-step-layout"]')).toBeNull();
    expect(container.textContent).not.toContain('Step 1');
    expect(container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('3');
    expect(container.textContent).toContain('Schedule');
    expect(container.textContent).toContain('To pay now: 500');
  });
});
