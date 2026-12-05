import React from 'react';
import type { ProviderJob } from '../../../lib/types';

const mockFlags: Record<string, boolean> = {};
const mockIdentityContexts: string[] = [];
const mockRouter = { push: jest.fn(), navigate: jest.fn() };
const mockGetProviderJobs = jest.fn();
const mockListCategories = jest.fn();
const mockListMyBusinessMemberships = jest.fn();
const mockRefreshUnread = jest.fn(async () => undefined);
let mockRecurringActions = false;
let mockRecurringHistory = false;
let mockProposalActions = false;
let mockProposalHistory = false;

jest.doMock('expo-router', () => {
  const ReactModule = require('react') as typeof React;
  return {
    router: mockRouter,
    useFocusEffect(callback: () => void | (() => void)) {
      ReactModule.useEffect(() => {
        const cleanup = callback();
        return typeof cleanup === 'function' ? cleanup : undefined;
      }, [callback]);
    },
  };
});
jest.doMock('react-native', () => {
  const ReactModule = require('react') as typeof React;
  return {
    Linking: { openURL: jest.fn(async () => undefined) },
    Pressable: ({ children, onPress }: { children: React.ReactNode; onPress?: () => void }) =>
      ReactModule.createElement('button', { type: 'button', onClick: onPress }, children),
    StyleSheet: { hairlineWidth: 1 },
    View: ({ children }: { children: React.ReactNode }) => ReactModule.createElement('div', null, children),
  };
});
jest.doMock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
jest.doMock('react-native-reanimated', () => {
  const ReactModule = require('react') as typeof React;
  return {
    __esModule: true,
    default: { View: ({ children }: { children: React.ReactNode }) => ReactModule.createElement('div', null, children) },
    FadeInDown: { duration: () => undefined },
    LinearTransition: {},
  };
});
jest.doMock('@expo/vector-icons', () => ({ Ionicons: 'span' }));
jest.doMock('expo-image', () => ({ Image: 'span' }));
jest.doMock('../../../branding/BrandLogo', () => ({
  BrandLogo: () => React.createElement('span', null, 'Brand logo'),
}));
jest.doMock('../../../branding/useBrandIdentity', () => ({
  useBrandIdentity: (context: string) => {
    mockIdentityContexts.push(context);
    return { displayName: mockFlags.oorva_brand ? 'Oorva' : 'QuickServe' };
  },
}));
jest.doMock('../../../lib/featureFlags', () => {
  const actual = jest.requireActual('../../../lib/featureFlagModel') as {
    isFeatureOn: (features: Record<string, unknown>, key: string) => boolean;
  };
  return {
    useFeature: (key: string) => actual.isFeatureOn(mockFlags, key),
    useAppFeatureFlags: () => ({ isOn: (key: string) => actual.isFeatureOn(mockFlags, key) }),
  };
});
jest.doMock('../../../components/ui', () => {
  const ReactModule = require('react') as typeof React;
  return {
    Badge: ({ label }: { label: string }) => ReactModule.createElement('span', null, label),
    BottomSheet: 'div',
    Button: ({ title, onPress, accessibilityLabel, disabled }: {
      title: string;
      onPress?: () => void;
      accessibilityLabel?: string;
      disabled?: boolean;
    }) => ReactModule.createElement('button', {
      type: 'button',
      'aria-label': accessibilityLabel ?? title,
      disabled,
      onClick: onPress,
    }, title),
    Card: ({ children, onPress, accessibilityLabel }: {
      children: React.ReactNode;
      onPress?: () => void;
      accessibilityLabel?: string;
    }) => ReactModule.createElement('article', { 'aria-label': accessibilityLabel, onClick: onPress }, children),
    CountBadge: ({ count }: { count: number }) => ReactModule.createElement('span', null, String(count)),
    Divider: 'hr',
    EmptyState: ({ title, message }: { title: string; message?: string }) =>
      ReactModule.createElement('div', { 'data-testid': 'empty-state' }, title, message),
    ErrorState: ({ message }: { message: string }) => ReactModule.createElement('div', { role: 'alert' }, message),
    Header: ({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) =>
      ReactModule.createElement('header', null, title, subtitle, children),
    IconButton: ({ accessibilityLabel, onPress }: { accessibilityLabel: string; onPress?: () => void }) =>
      ReactModule.createElement('button', { type: 'button', 'aria-label': accessibilityLabel, onClick: onPress }),
    InlineAlert: ({ title, message }: { title?: string; message?: string }) =>
      ReactModule.createElement('div', { role: 'alert' }, title, message),
    LIST_INSET: 16,
    Screen: ({ header, children }: { header?: React.ReactNode; children: React.ReactNode }) =>
      ReactModule.createElement('main', null, header, children),
    Section: ({ title, subtitle, actionLabel, onAction, children }: {
      title: string;
      subtitle?: string;
      actionLabel?: string;
      onAction?: () => void;
      children?: React.ReactNode;
    }) => ReactModule.createElement('section', { 'data-section': title },
      ReactModule.createElement('h2', null, title),
      subtitle ? ReactModule.createElement('p', null, subtitle) : null,
      children,
      actionLabel ? ReactModule.createElement('button', { type: 'button', onClick: onAction }, actionLabel) : null,
    ),
    SegmentedControl: ({ options, onChange }: {
      options: { value: string; label: string }[];
      onChange: (value: string) => void;
    }) => ReactModule.createElement('nav', null, ...options.map((option) =>
      ReactModule.createElement('button', {
        key: option.value,
        type: 'button',
        onClick: () => onChange(option.value),
      }, option.label),
    )),
    SkeletonBookingCard: () => ReactModule.createElement('div', null, 'Loading'),
    SkeletonCard: () => ReactModule.createElement('div', null, 'Loading'),
    Text: ({ children }: { children: React.ReactNode }) => ReactModule.createElement('span', null, children),
    TextArea: 'textarea',
    useConfirm: () => jest.fn(async () => true),
    useToast: () => jest.fn(),
  };
});
jest.doMock('../../../components/CategoryIcon', () => ({
  CategoryIcon: () => React.createElement('span', null, 'Category'),
  iconForCategory: () => undefined,
}));
jest.doMock('../../../components/status', () => {
  const actual = jest.requireActual('../../../components/status') as Record<string, unknown>;
  return {
    ...actual,
    StatusPill: ({ status }: { status: string }) => React.createElement('span', null, status),
  };
});
jest.doMock('../../../components/UnreadChat', () => ({
  ChatButton: () => null,
  UnreadMessagesRow: ({ bookingId }: { bookingId: string }) => React.createElement('span', null, `unread:${bookingId}`),
}));
jest.doMock('../../../lib/api', () => ({
  acceptBooking: jest.fn(async () => undefined),
  declineBooking: jest.fn(async () => undefined),
  getProviderJobs: (...args: unknown[]) => mockGetProviderJobs(...args),
  listProviderServiceRequests: jest.fn(async () => []),
  listCategories: (...args: unknown[]) => mockListCategories(...args),
}));
jest.doMock('../../../lib/onboarding', () => ({
  onboardingApi: { getProviderSchedule: jest.fn(async () => null) },
}));
jest.doMock('../../../lib/money', () => ({
  formatINR: (amount: number) => `INR ${amount}`,
  settleVisitOnly: ({ visitFee, rateBp }: { visitFee: number; rateBp: number }) => ({
    payout: Math.round(visitFee * (1 - rateBp / 10000)),
  }),
}));
jest.doMock('../../../lib/schedule', () => ({
  bookingRef: (id: string) => id,
  relativeTimeLabel: () => 'soon',
  scheduleLabel: (value: string) => `SCHED ${value}`,
}));
jest.doMock('../../../lib/providerInsights', () => ({ pct: () => '—' }));
jest.doMock('../../../lib/unreadContext', () => ({
  useUnread: () => ({ refresh: mockRefreshUnread, countFor: () => 0 }),
}));
jest.doMock('../../../theme', () => ({
  useTheme: () => ({
    dark: false,
    spacing: { xs: 4, sm: 8, md: 12, lg: 20, xl: 28 },
    colors: { surfaceAlt: '#eee' },
    radii: { sm: 4, md: 8, lg: 12 },
  }),
}));
jest.doMock('../../merchantStaff/api', () => ({
  listMyBusinessMemberships: (...args: unknown[]) => mockListMyBusinessMemberships(...args),
  listMyBusinessProposals: jest.fn(async () => []),
}));
jest.doMock('../../proposals/api', () => ({
  getProposalViewState: jest.fn(async () => null),
}));
jest.doMock('../../proposals/RequestQuestionThread', () => ({ RequestQuestionThread: () => null }));
jest.doMock('../../recurring/providerApi', () => ({
  listProviderRecurringPlans: jest.fn(async () => []),
  reportProviderAbsence: jest.fn(async () => undefined),
  respondRecurringPlan: jest.fn(async () => undefined),
}));
jest.doMock('../../providerOnboarding/GoLiveStatusCard', () => ({ GoLiveStatusCard: () => null }));
jest.doMock('../AvailabilityCard', () => ({
  AvailabilityCard: () => React.createElement('div', { 'data-testid': 'availability' }, 'Availability'),
}));
jest.doMock('../../travel/TravelRequestInbox', () => ({
  TravelRequestInbox: () => React.createElement('div', { 'data-testid': 'travel-requests' }, 'Travel requests'),
}));
jest.doMock('../../recurring/ProviderRecurringOverview', () => ({
  ProviderRecurringOverview: ({ renderSections }: {
    renderSections: (sections: { actions: React.ReactNode; secondary: React.ReactNode }) => React.ReactNode;
  }) => renderSections({
    actions: mockRecurringActions ? React.createElement('div', { 'data-testid': 'recurring-actions' }, 'Repeat request') : null,
    secondary: mockRecurringHistory ? React.createElement('div', { 'data-testid': 'recurring-history' }, 'Existing recurring plans') : null,
  }),
}));
jest.doMock('../../proposals/ProviderProposalInbox', () => ({
  ProviderProposalInbox: ({ renderSections }: {
    renderSections: (sections: { actions: React.ReactNode; secondary: React.ReactNode }) => React.ReactNode;
  }) => renderSections({
    actions: mockProposalActions ? React.createElement('div', { 'data-testid': 'proposal-actions' }, 'Urgent proposal') : null,
    secondary: mockProposalHistory ? React.createElement('div', { 'data-testid': 'proposal-history' }, 'Proposals sent') : null,
  }),
}));
jest.doMock('../DashboardWidgets', () => {
  const actual = jest.requireActual('../../../lib/types') as {
    getNextStep: (job: ProviderJob) => { label: string } | undefined;
  };
  return {
    CountdownRing: () => null,
    getNextStep: actual.getNextStep,
    getPrimaryJobAction: () => 'booking_detail',
    getRequestActionState: () => ({ leftMs: null, canDecline: true, canAccept: true }),
    OnlineCard: () => null,
    StatsStrip: () => React.createElement('div', { 'data-testid': 'metrics' }, 'Metrics'),
  };
});
jest.doMock('../JobCards', () => {
  const { getNextStep } = jest.requireActual('../../../lib/types') as {
    getNextStep: (job: ProviderJob) => { label: string } | undefined;
  };
  return {
    DeclineSheet: () => null,
    NextJobCard: ({ job }: { job: ProviderJob }) => {
      const step = getNextStep(job);
      return React.createElement('button', {
        type: 'button',
        'data-testid': 'next-job-card',
        'data-archetype': job.archetype,
        'data-step': step?.label,
      }, step?.label);
    },
    RequestCard: ({ job, minEarning }: { job: ProviderJob; minEarning: number | null }) =>
      React.createElement('div', {
        'data-testid': `request-${job.booking_id}`,
        'data-min-earning': minEarning == null ? 'none' : String(minEarning),
      }, job.booking_id),
  };
});

const { createRoot } = require('react-dom/client') as { createRoot: (container: Element) => TestRoot };
const testAct = require('react').act as (callback: () => void | Promise<void>) => Promise<void>;
type TestRoot = { render: (node: React.ReactNode) => void; unmount: () => void };
const mockDom = new (require('jsdom').JSDOM)('<!doctype html><html><body></body></html>');
Object.defineProperty(globalThis, 'window', { configurable: true, value: mockDom.window });
Object.defineProperty(globalThis, 'document', { configurable: true, value: mockDom.window.document });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: mockDom.window.navigator });
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ProviderDashboardView = require('../ProviderDashboardView').ProviderDashboardView as React.ComponentType<any>;
const BusinessDashboardView = require('../BusinessDashboardView').BusinessDashboardView as React.ComponentType<any>;
const JobsScreen = require('../../identityScreens/JobsScreen').default as React.ComponentType;
const { getNextStep } = require('../../../lib/types') as {
  getNextStep: (job: ProviderJob) => { label: string } | undefined;
};
const { selectDashboardWork } = require('../model') as {
  selectDashboardWork: (jobs: ProviderJob[]) => { incoming: ProviderJob[]; next: ProviderJob | undefined; rest: ProviderJob[] };
};

let container: HTMLDivElement;
let root: TestRoot | undefined;

function job(
  booking_id: string,
  status: ProviderJob['status'],
  archetype: ProviderJob['archetype'] = 'fixed',
  scheduled_at: string | null = null,
): ProviderJob {
  return {
    booking_id,
    status,
    archetype,
    category_name: 'Repairs',
    customer_name: booking_id,
    description: 'Repair work',
    scheduled_at,
    created_at: '2026-11-27T10:00:00.000Z',
    request_expires_at: '2026-12-01T15:01:00.000Z',
    visit_fee: 0,
    area: 'Central',
    distance_km: null,
    address_line: null,
    lat: null,
    lng: null,
  };
}

function ownerProps(jobs: ProviderJob[]) {
  const work = selectDashboardWork(jobs);
  return {
    t: { dark: false, spacing: { xs: 4, sm: 8, md: 12, lg: 20, xl: 28 }, colors: { surfaceAlt: '#eee' }, radii: { sm: 4, md: 8, lg: 12 } },
    insets: { top: 0, bottom: 0 },
    gutter: { paddingHorizontal: 16 },
    refreshing: false,
    setRefreshing: jest.fn(),
    load: jest.fn(async () => undefined),
    provider: { id: 'provider-a', business_role: 'owner', rating_count: 0, rating_avg: 0, service_radius_km: 10, suspended: false },
    online: true,
    toggleOnline: jest.fn(async () => undefined),
    goLive: { status: { state: 'live', reasons: [], paused: false }, docTypes: [] },
    goLiveReadFailed: false,
    payoutReadFailed: false,
    error: null,
    bellCount: 0,
    stats: { acceptance: null, completion: null },
    today: null,
    me: 'Owner',
    incoming: work.incoming,
    jobs,
    photos: {},
    now: Date.parse('2026-12-01T15:00:00.000Z'),
    earningRates: Object.fromEntries(jobs.map((item) => [item.booking_id, 1000])),
    busyId: null,
    unread: { countFor: () => 0 },
    iconFor: () => undefined,
    act: jest.fn(async () => undefined),
    primaryAction: jest.fn(),
    next: work.next,
    rest: work.rest,
    declining: null,
    setDeclining: jest.fn(),
    toast: jest.fn(),
  };
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function mount(element: React.ReactNode) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await testAct(async () => {
    root?.render(element);
    await flush();
  });
}

async function render(element: React.ReactNode) {
  await testAct(async () => {
    root?.render(element);
    await flush();
  });
}

async function unmount() {
  if (root) await testAct(() => root?.unmount());
  container?.remove();
  root = undefined;
}

beforeEach(() => {
  jest.clearAllMocks();
  Object.keys(mockFlags).forEach((key) => delete mockFlags[key]);
  mockIdentityContexts.length = 0;
  mockRecurringActions = false;
  mockRecurringHistory = false;
  mockProposalActions = false;
  mockProposalHistory = false;
  mockGetProviderJobs.mockResolvedValue([]);
  mockListCategories.mockResolvedValue([]);
  mockListMyBusinessMemberships.mockResolvedValue([]);
});

afterEach(async () => {
  await unmount();
});

describe('O25-ID15 provider work composition', () => {
  it('ID-WORK-URGENT-FIRST places requests and pending actions before next work, metrics, and history', async () => {
    mockRecurringActions = true;
    mockProposalActions = true;
    mockRecurringHistory = true;
    mockProposalHistory = true;
    const props = ownerProps([
      job('expiring-request', 'requested', 'fixed'),
      job('next-job', 'accepted', 'fixed'),
    ]);
    await mount(React.createElement(ProviderDashboardView, props));

    const position = (selector: string) => {
      const element = container.querySelector(selector);
      if (!element) throw new Error(`Missing ${selector}: ${container.textContent}`);
      return [...container.querySelectorAll('*')].indexOf(element);
    };
    expect(position('[data-testid="request-expiring-request"]')).toBeLessThan(position('[data-testid="next-job-card"]'));
    expect(position('[data-testid="request-expiring-request"]')).toBeLessThan(position('[data-testid="metrics"]'));
    expect(position('[data-testid="request-expiring-request"]')).toBeLessThan(position('[data-testid="recurring-history"]'));
    expect(position('[data-testid="request-expiring-request"]')).toBeLessThan(position('[data-testid="proposal-history"]'));
    expect(position('[data-testid="recurring-actions"]')).toBeLessThan(position('[data-testid="next-job-card"]'));
    expect(position('[data-testid="proposal-actions"]')).toBeLessThan(position('[data-testid="next-job-card"]'));
  });

  it('ID-WORK-SECONDARY-EMPTY collapses empty recurring and proposal histories', async () => {
    await mount(React.createElement(ProviderDashboardView, ownerProps([])));

    expect(container.querySelector('[data-testid="recurring-history"]')).toBeNull();
    expect(container.querySelector('[data-testid="proposal-history"]')).toBeNull();
    expect(container.textContent).not.toContain('Existing recurring plans');
    expect(container.textContent).not.toContain('Proposals sent');
    await unmount();

    mockFlags.recurring_bookings = true;
    const { ProviderRecurringOverview } = jest.requireActual('../../recurring/ProviderRecurringOverview') as {
      ProviderRecurringOverview: React.ComponentType<any>;
    };
    const { ProviderProposalInbox } = jest.requireActual('../../proposals/ProviderProposalInbox') as {
      ProviderProposalInbox: React.ComponentType<any>;
    };
    await mount(React.createElement(ProviderRecurringOverview, {
      providerId: 'provider-a',
      role: 'owner',
      renderSections: (recurring: { actions: React.ReactNode; secondary: React.ReactNode }) =>
        React.createElement(ProviderProposalInbox, {
          providerId: 'provider-a',
          renderSections: (proposals: { actions: React.ReactNode; secondary: React.ReactNode }) =>
            React.createElement('div', null, recurring.actions, proposals.actions, recurring.secondary, proposals.secondary),
        }),
    }));

    expect(container.querySelectorAll('section')).toHaveLength(0);
    expect(container.textContent).toBe('');
  });

  it('ID-WORK-MEMBER-CONTEXT names the selected business and preserves manager controls', async () => {
    mockListMyBusinessMemberships.mockResolvedValue([{
      owner_id: 'provider-manager',
      role: 'manager',
      business_type: 'provider',
      business_name: 'Northside Repair',
    }]);
    await mount(React.createElement(BusinessDashboardView, {
      provider: { id: 'provider-manager', business_role: 'manager' },
      t: { spacing: { sm: 8, md: 12 } },
      refreshing: false,
      setRefreshing: jest.fn(),
      load: jest.fn(async () => undefined),
      error: null,
      jobs: [job('manager-inspection', 'inspecting', 'inspect_quote', '2026-12-03T10:00:00.000Z')],
    }));

    expect(container.textContent).toContain('Northside Repair');
    expect(container.textContent).toContain('Scheduled SCHED 2026-12-03T10:00:00.000Z');
    expect(container.textContent).toContain('Inspecting');
    expect([...container.querySelectorAll('button')].map((button) => button.textContent)).toEqual(expect.arrayContaining([
      'All assigned business work',
      'Open chat',
      'Send quote',
    ]));
    expect([...container.querySelectorAll('button')].some((button) => /payout|kyc|verify/i.test(button.textContent ?? ''))).toBe(false);
  });

  it('ID-WORK-SCHEDULE puts active schedule ahead and labels created dates', async () => {
    mockGetProviderJobs.mockResolvedValue([
      job('scheduled-home-job', 'accepted', 'fixed', '2026-12-03T10:00:00.000Z'),
      job('created-proposal-job', 'closed', 'proposal'),
    ]);
    await mount(React.createElement(JobsScreen));

    const rows = [...container.querySelectorAll('article')].map((row) => row.textContent ?? '');
    expect(rows[0]).toContain('Scheduled SCHED 2026-12-03T10:00:00.000Z');
    expect(rows[1]).toContain('Created ');
  });

  it('ID-WORK-NONVISIT hides zero visit fees and fabricated proposal earnings', async () => {
    mockGetProviderJobs.mockResolvedValue([job('proposal-history', 'closed', 'proposal')]);
    await mount(React.createElement(JobsScreen));
    expect(container.textContent).not.toContain('Visit fee');
    expect(container.textContent).not.toContain('INR 0');
    await unmount();

    await mount(React.createElement(ProviderDashboardView, ownerProps([
      job('proposal-request', 'requested', 'proposal'),
    ])));
    expect(container.querySelector('[data-testid="request-proposal-request"]')?.getAttribute('data-min-earning')).toBe('none');
    await unmount();

    const { RequestCard } = jest.requireActual('../JobCards') as { RequestCard: React.ComponentType<any> };
    await mount(React.createElement(RequestCard, {
      job: job('proposal-request', 'requested', 'proposal'),
      icon: undefined,
      photos: [],
      now: 0,
      minEarning: 0,
      busy: false,
      unread: 0,
      onAccept: jest.fn(),
      onDecline: jest.fn(),
      onViewDetails: jest.fn(),
    }));
    expect(container.textContent).not.toContain('Earning estimate unavailable');
    expect(container.textContent).not.toContain('You earn');
    expect(container.textContent).not.toContain('INR 0');
  });

  it('ID-WORK-FLAG-PARENTS uses the effective parent and keeps proposal CTAs in both layouts', async () => {
    const work = [
      job('proposal-confirmed', 'confirmed', 'proposal'),
      job('proposal-delivery', 'delivery_pending', 'proposal'),
    ];
    const props = ownerProps(work);
    await mount(React.createElement(ProviderDashboardView, props));

    for (const flags of [
      { oorva_brand: false, oorva_provider_ux: false, title: 'New requests', identity: 'QuickServe' },
      { oorva_brand: false, oorva_provider_ux: true, title: 'New requests', identity: 'QuickServe' },
      { oorva_brand: true, oorva_provider_ux: false, title: 'New requests', identity: 'Oorva' },
      { oorva_brand: true, oorva_provider_ux: true, title: 'Priority requests', identity: 'Oorva' },
    ]) {
      mockFlags.oorva_brand = flags.oorva_brand;
      mockFlags.oorva_provider_ux = flags.oorva_provider_ux;
      await render(React.createElement(ProviderDashboardView, props));
      expect(container.querySelector(`[data-section="${flags.title}"]`)).not.toBeNull();
      expect(container.textContent).toContain(flags.identity);
      expect(container.querySelector('[data-testid="next-job-card"]')?.getAttribute('data-step'))
        .toBe(getNextStep(work[0]!)?.label);
      expect(container.textContent).toContain(getNextStep(work[1]!)?.label);
    }

    expect(mockIdentityContexts.length).toBe(5);
    expect(mockIdentityContexts.every((context) => context === 'providerShare')).toBe(true);
  });

  it('UX-PERF-001 drops the header logo and leads with one availability card only in the composition', async () => {
    const props = ownerProps([job('new-request', 'requested', 'fixed')]);
    const textOrder = (selector: string) => {
      const element = container.querySelector(selector);
      return element ? [...container.querySelectorAll('*')].indexOf(element) : -1;
    };

    mockFlags.oorva_brand = true;
    mockFlags.oorva_provider_ux = false;
    await mount(React.createElement(ProviderDashboardView, props));
    expect(container.textContent).toContain('Brand logo');
    expect(container.querySelector('[data-testid="availability"]')).toBeNull();

    mockFlags.oorva_provider_ux = true;
    await render(React.createElement(ProviderDashboardView, props));
    expect(container.textContent).not.toContain('Brand logo');
    expect(textOrder('[data-testid="availability"]')).toBeGreaterThan(-1);
    expect(textOrder('[data-testid="availability"]')).toBeLessThan(textOrder('[data-testid="request-new-request"]'));
    expect(textOrder('[data-testid="request-new-request"]')).toBeLessThan(textOrder('[data-testid="metrics"]'));
  });

  it('UX-PRO-006 shows the Reviews entry only in the composition with review_replies on', async () => {
    const props = ownerProps([]);
    const buttons = () => [...container.querySelectorAll('button')].map((button) => button.textContent);
    mockFlags.oorva_brand = true;
    mockFlags.oorva_provider_ux = true;
    await mount(React.createElement(ProviderDashboardView, props));
    expect(buttons()).not.toContain('Reviews');

    mockFlags.review_replies = true;
    await render(React.createElement(ProviderDashboardView, props));
    expect(buttons()).toContain('Reviews');
    await testAct(async () => {
      [...container.querySelectorAll('button')].find((button) => button.textContent === 'Reviews')?.click();
    });
    expect(mockRouter.push).toHaveBeenCalledWith('/provider-reviews');

    mockFlags.oorva_provider_ux = false;
    await render(React.createElement(ProviderDashboardView, props));
    expect(buttons()).not.toContain('Reviews');
  });
});
