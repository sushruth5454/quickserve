import { isValidElement, type ReactElement, type ReactNode } from 'react';
import RequestDetailScreen from '../RequestDetailScreen';
import type { Proposal, ProposalViewState, ServiceRequest } from '../../../lib/types';

const mockFlags: Record<string, boolean> = {};
const mockState = {
  hookIndex: 0,
  states: [] as unknown[],
};

jest.mock('react', () => {
  const actual = jest.requireActual<typeof import('react')>('react');
  return {
    ...actual,
    useCallback: (callback: unknown) => callback,
    useState: (initial: unknown) => {
      const index = mockState.hookIndex++;
      if (!(index in mockState.states)) mockState.states[index] = initial;
      return [
        mockState.states[index],
        (next: unknown) => {
          mockState.states[index] = typeof next === 'function'
            ? (next as (previous: unknown) => unknown)(mockState.states[index])
            : next;
        },
      ];
    },
  };
});

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useLocalSearchParams: () => ({ id: 'req-1' }),
}));
jest.mock('../../../components/ui', () => ({
  Button: 'Button',
  Card: 'Card',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  Header: 'Header',
  InlineAlert: 'InlineAlert',
  Screen: 'Screen',
  Section: 'Section',
  Skeleton: 'Skeleton',
  Text: 'Text',
  useConfirm: () => jest.fn(),
  useToast: () => jest.fn(),
}));
jest.mock('../../../components/ui/Badge', () => ({ Badge: 'Badge' }));
jest.mock('../../../components/market/QuoteCompareTable', () => ({ QuoteCompareTable: 'QuoteCompareTable' }));
jest.mock('../../../lib/api', () => ({
  getServiceRequest: jest.fn(),
  listRequestProposals: jest.fn(),
  cancelServiceRequest: jest.fn(),
}));
jest.mock('../../../lib/auth', () => ({ useAuth: () => ({ userId: 'user-1' }) }));
jest.mock('../../../lib/money', () => ({ formatINR: (paise: number) => `INR ${paise}` }));
jest.mock('../../../lib/proposalStatus', () => ({ proposalStatus: () => ({ label: 'Sent' }) }));
jest.mock('../../../i18n', () => ({ useT: () => (key: string) => key }));
jest.mock('../../proposals/api', () => ({
  getProposalViewState: jest.fn(),
  isActiveProposalBookingStatus: () => false,
}));
jest.mock('../../serviceLifecycle/useFocusedServiceRefresh', () => ({
  useFocusedServiceRefresh: () => ({ refresh: jest.fn(), refreshing: false }),
}));
jest.mock('../../../lib/featureFlags', () => ({
  useAppFeatureFlags: () => ({ isOn: (key: string) => mockFlags[key] === true }),
}));
jest.mock('../creatorCx', () => ({
  useCreatorCx: () => mockFlags.oorva_brand === true && mockFlags.oorva_cx_creator === true,
}));

function setFlags(flags: Record<string, boolean>) {
  Object.keys(mockFlags).forEach((key) => delete mockFlags[key]);
  Object.assign(mockFlags, flags);
}

function renderScreen(): ReactElement {
  mockState.hookIndex = 0;
  return RequestDetailScreen() as ReactElement;
}

function elements(node: ReactNode, out: ReactElement<any>[] = []): ReactElement<any>[] {
  if (Array.isArray(node)) {
    node.forEach((child) => elements(child, out));
  } else if (isValidElement(node)) {
    out.push(node);
    Object.values(node.props as Record<string, unknown>).forEach((value) => {
      if (Array.isArray(value) || isValidElement(value)) elements(value as ReactNode, out);
    });
  }
  return out;
}

function textOf(node: ReactElement): string {
  const children = node.props.children;
  return Array.isArray(children) ? children.join('') : String(children ?? '');
}

function allTexts(tree: ReactElement): string[] {
  return elements(tree).filter((el) => el.type === 'Text').map(textOf);
}

function cardFor(tree: ReactElement, who: string) {
  return elements(tree).find((el) =>
    el.type === 'Card' && elements(el).some((child) => child.type === 'Text' && textOf(child) === who),
  );
}

const REQUEST = {
  id: 'req-1',
  category_id: 'cat-1',
  city: 'Mumbai',
  area: '',
  status: 'open',
  expires_at: '2099-01-01T00:00:00Z',
  event_start: '2030-02-01T00:00:00Z',
  budget_max: null,
  intake: {},
  categories: { name: 'Photography' },
} as unknown as ServiceRequest;

function proposal(id: string, providerId: string, name: string, total: number, payments: number): Proposal {
  return {
    id,
    provider_id: providerId,
    version: 1,
    created_at: '2025-01-01T00:00:00Z',
    total,
    valid_until: '2099-01-01T00:00:00Z',
    status: 'sent',
    proposal_schedule: Array.from({ length: payments }, (_, seq) => ({ seq })),
    providers: { profiles: { full_name: name }, rating_avg: null },
  } as unknown as Proposal;
}

const openState = {
  viewer_role: 'customer',
  can_message: true,
  can_accept: true,
  request_status: 'open',
  request_expires_at: '2099-01-01T00:00:00Z',
  current_booking_id: null,
  current_booking_status: null,
} as unknown as ProposalViewState;

const PROPOSALS = [
  proposal('p-asha', 'prov-1', 'Asha Studio', 50000, 2),
  proposal('p-ravi', 'prov-2', 'Ravi Films', 40000, 3),
  proposal('p-lowcost', 'prov-3', 'Low Cost Co', 30000, 1),
];

// p-lowcost has no view state, so buildProposalComparison excludes it from the lowest pick.
const VIEWS: Record<string, ProposalViewState> = {
  'p-asha': openState,
  'p-ravi': openState,
};

function seedStates() {
  mockState.states = [REQUEST, PROPOSALS, VIEWS, null, false, false, null, null, 'unknown'];
}

beforeEach(() => {
  mockState.hookIndex = 0;
  mockState.states = [];
  setFlags({});
});

describe('F-04 RequestDetailScreen comparison tab', () => {
  it('F-04 ON: each comparison card shows price, Payments and Valid until lines', () => {
    setFlags({ oorva_brand: true, oorva_cx_creator: true, oorva_creators_ux: true });
    seedStates();

    const tree = renderScreen();
    const asha = cardFor(tree, 'Asha Studio');
    const ravi = cardFor(tree, 'Ravi Films');

    expect(asha).toBeDefined();
    expect(ravi).toBeDefined();
    expect(allTexts(asha as ReactElement)).toEqual(expect.arrayContaining([
      'INR 50000',
      'Payments: 2 payments',
    ]));
    expect(allTexts(asha as ReactElement).some((text) => text.startsWith('Valid until: '))).toBe(true);
    expect(allTexts(ravi as ReactElement)).toEqual(expect.arrayContaining(['INR 40000', 'Payments: 3 payments']));
    expect(elements(tree).some((el) => el.type === 'QuoteCompareTable')).toBe(false);
  });

  it('F-04 ON: compare.lowest badge sits on the cheapest row that is not excluded from lowest', () => {
    setFlags({ oorva_brand: true, oorva_cx_creator: true, oorva_creators_ux: true });
    seedStates();

    const tree = renderScreen();
    const badgeIn = (who: string) => elements(cardFor(tree, who) as ReactElement)
      .some((el) => el.type === 'Badge' && el.props.label === 'compare.lowest');

    expect(badgeIn('Ravi Films')).toBe(true);
    expect(badgeIn('Asha Studio')).toBe(false);
    expect(badgeIn('Low Cost Co')).toBe(false);
    expect(elements(cardFor(tree, 'Low Cost Co') as ReactElement)
      .some((el) => el.type === 'InlineAlert' && el.props.message === 'Availability unavailable')).toBe(true);
  });

  it('F-04 OFF (oorva_cx_creator off): renders QuoteCompareTable and no cx comparison cards', () => {
    setFlags({ oorva_brand: true, oorva_cx_creator: false, oorva_creators_ux: true });
    seedStates();

    const tree = renderScreen();
    const table = elements(tree).find((el) => el.type === 'QuoteCompareTable');

    expect(table).toBeDefined();
    expect(table?.props.detailHeaders).toEqual(['Payment milestones', 'Valid until']);
    expect(table?.props.rows).toHaveLength(3);
    expect(table?.props.excludeFromLowest('p-lowcost')).toBe(true);
    expect(table?.props.excludeFromLowest('p-ravi')).toBe(false);
    expect(allTexts(tree).some((text) => text.startsWith('Payments:'))).toBe(false);
    expect(elements(tree).some((el) => el.type === 'Badge')).toBe(false);
  });

  it('F-04 brand OFF (cx flag on): gated by brand, renders legacy QuoteCompareTable', () => {
    setFlags({ oorva_brand: false, oorva_cx_creator: true, oorva_creators_ux: true });
    seedStates();

    const tree = renderScreen();

    expect(elements(tree).some((el) => el.type === 'QuoteCompareTable')).toBe(true);
    expect(allTexts(tree).some((text) => text.startsWith('Payments:'))).toBe(false);
  });
});
