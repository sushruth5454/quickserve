import { isValidElement, type ReactElement, type ReactNode } from 'react';
import ProposalDetailScreen, { getProposalFooterPlan, getProposalLayoutOrder } from '../ProposalDetailScreen';
import type { Proposal, ProposalViewState } from '../../../lib/types';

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
            ? (next as (mockPrevious: unknown) => unknown)(mockState.states[index])
            : next;
        },
      ];
    },
  };
});

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({ id: 'prop-1' }),
}));
jest.mock('../../../components/ui', () => ({
  Button: 'Button',
  Card: 'Card',
  ErrorState: 'ErrorState',
  FooterActions: 'FooterActions',
  Header: 'Header',
  InlineAlert: 'InlineAlert',
  Screen: 'Screen',
  Section: 'Section',
  Skeleton: 'Skeleton',
  Text: 'Text',
}));
jest.mock('../../../lib/api', () => ({
  getProposal: jest.fn(),
  withdrawProposal: jest.fn(),
}));
jest.mock('../../../lib/auth', () => ({ useAuth: () => ({ userId: 'user-1' }) }));
jest.mock('../../../lib/money', () => ({ formatINR: (paise: number) => `INR ${paise}` }));
jest.mock('../../../lib/locationContext', () => ({
  useSelectedLocation: () => ({ location: { addressId: null } }),
}));
jest.mock('../../../lib/payments', () => ({ usePayment: () => jest.fn() }));
jest.mock('../../../lib/proposalStatus', () => ({
  deliverableLabel: (type: string) => type,
  dueRuleLabel: (rule: string) => rule,
  proposalStatus: () => ({ label: 'Sent' }),
}));
jest.mock('../../proposals/api', () => ({
  acceptProposalWithFeePreview: jest.fn(),
  getCreatorProposalConfig: jest.fn(),
  getProposalFeePreview: jest.fn(),
  getProposalViewState: jest.fn(),
  proposalWithDeliveryDate: () => ({ delivery_due_at: null }),
}));
jest.mock('../../proposals/RequestQuestionThread', () => ({ RequestQuestionThread: 'RequestQuestionThread' }));
jest.mock('../../proposals/model', () => ({
  proposalFeeChanged: () => false,
  proposalFeeLabel: (preview: { platform_fee: number }) => `Platform fee INR ${preview.platform_fee}`,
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

function renderScreen(): ReactElement<any> {
  mockState.hookIndex = 0;
  return ProposalDetailScreen() as ReactElement<any>;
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

function textOf(node: ReactElement<any>): string {
  const children = node.props.children;
  return Array.isArray(children) ? children.join('') : String(children ?? '');
}

const PROPOSAL = {
  id: 'prop-1',
  request_id: 'req-1',
  provider_id: 'prov-1',
  status: 'sent',
  total: 50000,
  note: null,
  deliverables: [],
  proposal_items: [],
  proposal_schedule: [],
  providers: { profiles: { full_name: 'Asha Studio' } },
} as unknown as Proposal;

const CUSTOMER_CAN_ACCEPT = {
  viewer_role: 'customer',
  can_accept: true,
  can_withdraw: false,
  can_send_new: false,
  can_message: false,
  current_booking_id: null,
  current_booking_status: null,
} as unknown as ProposalViewState;

const FEE_PREVIEW = { platform_fee: 1500, total_today: 16500 };

function seedStates() {
  mockState.states = [PROPOSAL, CUSTOMER_CAN_ACCEPT, FEE_PREVIEW, null, 1, false, null, null];
}

beforeEach(() => {
  mockState.hookIndex = 0;
  mockState.states = [];
  setFlags({});
});

describe('F-05 ProposalDetailScreen breakdown before accept CTA', () => {
  it('F-05 ON: breakdown card precedes the accept CTA in the footer tree order', () => {
    setFlags({ oorva_brand: true, oorva_cx_creator: true, oorva_creators_ux: true });
    seedStates();

    const footerNodes = elements(renderScreen().props.footer as ReactNode);
    const breakdownIndex = footerNodes.findIndex((el) => el.type === 'Card');
    const ctaIndex = footerNodes.findIndex((el) => el.type === 'FooterActions');

    expect(breakdownIndex).toBeGreaterThan(-1);
    expect(ctaIndex).toBeGreaterThan(-1);
    expect(breakdownIndex).toBeLessThan(ctaIndex);
    const breakdownTexts = elements(footerNodes[breakdownIndex]).filter((el) => el.type === 'Text').map(textOf);
    expect(breakdownTexts).toEqual(expect.arrayContaining([
      'Service total INR 50000',
      'Platform fee INR 1500',
      'Total today INR 16500',
    ]));
  });

  it('F-05 OFF (oorva_cx_creator off): accept CTA has no breakdown card in the footer', () => {
    setFlags({ oorva_brand: true, oorva_cx_creator: false, oorva_creators_ux: true });
    seedStates();

    const footerNodes = elements(renderScreen().props.footer as ReactNode);

    expect(footerNodes.some((el) => el.type === 'Card')).toBe(false);
    expect(footerNodes.some((el) => el.type === 'FooterActions')).toBe(true);
  });

  it('F-05 brand OFF (cx flag on): gated by brand, no breakdown card in the footer', () => {
    setFlags({ oorva_brand: false, oorva_cx_creator: true, oorva_creators_ux: true });
    seedStates();

    const footerNodes = elements(renderScreen().props.footer as ReactNode);

    expect(footerNodes.some((el) => el.type === 'Card')).toBe(false);
    expect(footerNodes.some((el) => el.type === 'FooterActions')).toBe(true);
  });
});

describe('F-05 layout order helpers', () => {
  it('keeps the legacy order with money second when the layout flag is off', () => {
    expect(getProposalLayoutOrder(false)).toEqual(['state', 'money', 'revisions', 'work', 'milestones', 'deliverables']);
    expect(getProposalLayoutOrder(true)).toEqual(['state', 'scope', 'revisions', 'work', 'deliverables', 'milestones', 'money']);
  });

  it('plans the accept footer only for a sent proposal the customer can accept', () => {
    expect(getProposalFooterPlan(true, { status: 'sent', canAccept: true })).toBe('accept');
    expect(getProposalFooterPlan(true, { status: 'sent', canAccept: false })).toBe('none');
  });
});
