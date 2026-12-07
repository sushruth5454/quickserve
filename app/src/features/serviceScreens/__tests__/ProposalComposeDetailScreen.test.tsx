import { isValidElement, type ReactElement, type ReactNode } from 'react';
import ProposalComposeDetailScreen from '../ProposalComposeDetailScreen';

const mockFlags: Record<string, boolean> = {};
const mockState = {
  hookIndex: 0,
  states: [] as unknown[],
};

jest.mock('react', () => {
  const actual = jest.requireActual<typeof import('react')>('react');
  return {
    ...actual,
    useEffect: () => undefined,
    useState: (initial: unknown) => {
      const index = mockState.hookIndex++;
      if (!(index in mockState.states)) mockState.states[index] = initial;
      return [
        mockState.states[index],
        (next: unknown) => {
          mockState.states[index] = typeof next === 'function'
            ? (next as (mockPrevious: unknown) => unknown)(mockState.states[index])
            : next;
        },
      ];
    },
  };
});

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn() },
  useLocalSearchParams: () => ({ requestId: 'req-1' }),
}));
jest.mock('../../../components/ui', () => ({
  Button: 'Button',
  Card: 'Card',
  Header: 'Header',
  InlineAlert: 'InlineAlert',
  Input: 'Input',
  Screen: 'Screen',
  Section: 'Section',
  Skeleton: 'Skeleton',
  Text: 'Text',
  TextArea: 'TextArea',
  useToast: () => jest.fn(),
}));
jest.mock('../../../components/schedule', () => ({ DateField: 'DateField' }));
jest.mock('../../../lib/api', () => ({ listProviderServiceRequests: jest.fn() }));
jest.mock('../../../lib/money', () => ({
  formatINR: (paise: number) => `INR ${paise}`,
  rupeesToPaise: (rupees: number) => Math.round(rupees * 100),
}));
jest.mock('../../../lib/schedule', () => ({ proposalDeliverByBounds: () => ({}) }));
jest.mock('../../../lib/featureFlags', () => ({
  useAppFeatureFlags: () => ({
    archetypes: { proposal: true },
    isOn: (key: string) => mockFlags[key] === true,
  }),
}));
jest.mock('../../../branding/FeatureFlagsProvider', () => ({
  useFeatureControlState: () => ({ freshness: 'live' }),
  useFeatureControlHydrationReady: () => true,
}));
jest.mock('../../catalogue/api', () => ({
  getCatalogueCategoryById: jest.fn(),
  getCataloguePackage: jest.fn(),
}));
jest.mock('../../proposals/api', () => ({
  getCreatorProposalConfig: jest.fn(),
  sendProposalWithDeadline: jest.fn(),
}));
jest.mock('../../proposals/model', () => ({
  buildProposalSchedule: () => [],
  isProposalRevisionCount: () => true,
  MAX_SAFE_PROPOSAL_REVISIONS: 10,
  MIN_SAFE_PROPOSAL_REVISIONS: 1,
  packageProposalPrefill: () => null,
  parseDeliveryDate: () => null,
  proposalAmountError: () => null,
}));
jest.mock('../creatorCx', () => ({
  useCreatorCx: () => mockFlags.oorva_brand === true && mockFlags.oorva_cx_creator === true,
}));

function setFlags(flags: Record<string, boolean>) {
  Object.keys(mockFlags).forEach((key) => delete mockFlags[key]);
  Object.assign(mockFlags, flags);
}

function seedLoadedRequest() {
  const request = {
    id: 'req-1',
    category_id: 'cat-1',
    city: 'Mumbai',
    event_start: '2030-01-10T00:00:00.000Z',
    budget_max: null,
    intake: { brief: 'Wedding photography' },
  };
  // Order matches the useState calls: request is index 10, error is index 16.
  mockState.states = [
    '', '', '25', '', '', '1', 1, 10, 2500, true,
    request, 'unknown', null, null, '', false, null,
    { title: undefined, total: undefined, advance: undefined, revisions: undefined, deliveryDate: undefined },
  ];
}

function renderScreen(): ReactElement<any> {
  mockState.hookIndex = 0;
  return ProposalComposeDetailScreen() as ReactElement<any>;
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

function termsLabel(): string | undefined {
  const terms = elements(renderScreen().props.children as ReactNode)
    .find((el) => el.type === 'TextArea');
  return (terms?.props as { label?: string } | undefined)?.label;
}

beforeEach(() => {
  mockState.hookIndex = 0;
  mockState.states = [];
  setFlags({});
});

describe('F-07 ProposalComposeDetailScreen Terms label', () => {
  it('F-07 ON: Terms field label reads "Terms (optional)"', () => {
    setFlags({ oorva_brand: true, oorva_cx_creator: true, oorva_creators_ux: true });
    seedLoadedRequest();

    expect(termsLabel()).toBe('Terms (optional)');
  });

  it('F-07 OFF (oorva_cx_creator off): Terms field label stays "Terms"', () => {
    setFlags({ oorva_brand: true, oorva_cx_creator: false, oorva_creators_ux: true });
    seedLoadedRequest();

    expect(termsLabel()).toBe('Terms');
  });

  it('F-07 brand OFF (cx flag on): Terms field label stays "Terms"', () => {
    setFlags({ oorva_brand: false, oorva_cx_creator: true, oorva_creators_ux: true });
    seedLoadedRequest();

    expect(termsLabel()).toBe('Terms');
  });
});
