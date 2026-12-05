jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({}),
}));
jest.mock('react-native', () => ({ View: 'View' }));
jest.mock('../../../components/ui', () => ({
  Button: 'Button', Card: 'Card', EmptyState: 'EmptyState', ErrorState: 'ErrorState',
  Header: 'Header', InlineAlert: 'InlineAlert', Input: 'Input', Screen: 'Screen',
  Section: 'Section', Skeleton: 'Skeleton', Text: 'Text', TextArea: 'TextArea',
  useToast: () => jest.fn(),
}));
jest.mock('../../../lib/api', () => ({}));
jest.mock('../../../lib/auth', () => ({ useAuth: () => ({ userId: 'user-1' }) }));
jest.mock('../../../lib/featureFlags', () => ({
  useAppFeatureFlags: () => ({ isOn: () => true, archetypes: { proposal: true } }),
}));
jest.mock('../../../lib/locationContext', () => ({ useSelectedLocation: () => ({ location: {} }) }));
jest.mock('../../../components/schedule', () => ({ DateField: () => null, ScheduleSummary: () => null }));
jest.mock('../../../lib/money', () => ({ formatINR: (value: number) => `₹${value}`, rupeesToPaise: jest.fn() }));
jest.mock('../../../lib/payments', () => ({ usePayment: () => jest.fn() }));
jest.mock('../../../lib/proposalStatus', () => ({
  deliverableLabel: (value: string) => value,
  dueRuleLabel: (value: string) => value,
  proposalStatus: () => ({ label: 'Sent' }),
}));
jest.mock('../../../branding/FeatureFlagsProvider', () => ({
  useFeatureControlHydrationReady: () => true,
  useFeatureControlState: () => ({ freshness: 'live' }),
}));
jest.mock('../../catalogue/api', () => ({}));
jest.mock('../../catalogue/SchemaForm', () => ({ SchemaForm: 'SchemaForm' }));
jest.mock('../../proposals/api', () => ({
  getCreatorProposalConfig: jest.fn(),
  getProposalFeePreview: jest.fn(),
  getProposalViewState: jest.fn(),
  acceptProposalWithFeePreview: jest.fn(),
  sendProposalWithDeadline: jest.fn(),
}));
jest.mock('../../proposals/RequestQuestionThread', () => ({ RequestQuestionThread: 'RequestQuestionThread' }));
jest.mock('../../serviceLifecycle/useFocusedServiceRefresh', () => ({
  useFocusedServiceRefresh: () => ({ refresh: jest.fn(), refreshing: false }),
}), { virtual: true });
jest.mock('../../../components/market/QuoteCompareTable', () => ({ QuoteCompareTable: 'QuoteCompareTable' }));
jest.mock('../../merchantStaff/api', () => ({ getServiceBookingUiState: jest.fn() }));

import { getProposalLayoutOrder, getProposalFooterPlan } from '../../serviceScreens/ProposalDetailScreen';
import { getRequestDetailLayoutOrder, requestBriefPresentation } from '../../serviceScreens/RequestDetailScreen';
import { composeFieldErrors, composeRequestAnswers } from '../../serviceScreens/ProposalComposeDetailScreen';
import { proposalDeliveryReadOnlyContext } from '../../serviceScreens/ProposalDeliveryDetailScreen';
import { isFeatureOn } from '../../../lib/featureFlagModel';

describe('canonical service workflow layout', () => {
  it('featureOffAndParentOffRetainLegacyComposition', () => {
    const featureOff = isFeatureOn({ oorva_brand: true, oorva_creators_ux: false }, 'oorva_creators_ux');
    const parentOff = isFeatureOn({ oorva_brand: false, oorva_creators_ux: true }, 'oorva_creators_ux');

    expect(featureOff).toBe(false);
    expect(parentOff).toBe(false);
    expect(getProposalLayoutOrder(parentOff)).toEqual([
      'state', 'money', 'revisions', 'work', 'milestones', 'deliverables',
    ]);
    expect(getRequestDetailLayoutOrder(parentOff)).not.toContain('brief');
  });

  it('proposalFooterPlan', () => {
    const sent = { status: 'sent', canAccept: true, canSendNew: true };
    expect(getProposalFooterPlan(false, sent)).toBe('accept');
    expect(getProposalFooterPlan(true, sent)).toBe('accept');
    expect(getProposalFooterPlan(true, { status: 'declined', canSendNew: true })).toBe('send-new');
    expect(getProposalFooterPlan(false, { status: 'declined', canSendNew: true })).toBe('none');
    expect(getProposalFooterPlan(true, null)).toBe('none');
  });

  it('proposalTermsOrder', () => {
    const order = getProposalLayoutOrder(true);
    expect(order.indexOf('scope')).toBeLessThan(order.indexOf('revisions'));
    expect(order.indexOf('revisions')).toBeLessThan(order.indexOf('money'));
    expect(getProposalLayoutOrder(false)).toContain('money');
  });

  it('requestBriefAndSingleComparison', () => {
    const brief = requestBriefPresentation({
      brief: 'A two-hour family photography session.',
      package_id: 'package-private',
      deliver_by: '2027-01-10',
      address: 'Private street address',
      phone_number: '5550100',
      style: 'documentary',
      preferences: { lighting: 'natural', location: 'private nested location' },
    });

    expect(brief.brief).toBe('A two-hour family photography session.');
    expect(brief.answers).toEqual([
      { label: 'style', value: 'documentary' },
      { label: 'preferences', value: 'lighting: natural' },
    ]);
    expect(composeRequestAnswers({
      address: 'Private street address',
      contact_email: 'private@example.test',
      preferences: { style: 'documentary', location: 'private nested location' },
    })).toEqual([{ label: 'preferences', value: 'style: documentary' }]);
    expect(getRequestDetailLayoutOrder(true).filter((section) => section === 'comparison')).toHaveLength(1);
    expect(getRequestDetailLayoutOrder(false)).not.toContain('brief');
  });

  it('composeFieldErrors', () => {
    expect(composeFieldErrors({
      title: 'Add a line item title',
      total: undefined,
      advance: 'Advance exceeds the configured maximum',
      revisions: undefined,
      deliveryDate: undefined,
    })).toEqual(['Add a line item title', 'Advance exceeds the configured maximum']);
  });

  it('deliveryReadOnlyContext', () => {
    expect(proposalDeliveryReadOnlyContext('delivery_pending', '2027-02-01T12:00:00.000Z')).toMatchObject({
      status: 'delivery pending',
    });
    expect(proposalDeliveryReadOnlyContext('delivery_pending', '2027-02-01T12:00:00.000Z').reviewDeadline)
      .toContain('2027');
    expect(proposalDeliveryReadOnlyContext('delivery_pending', null).reviewDeadline)
      .toContain('unavailable');
  });
});
