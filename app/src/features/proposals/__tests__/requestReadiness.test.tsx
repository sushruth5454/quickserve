import React from 'react';

jest.mock('expo-router', () => ({ router: { back: jest.fn(), replace: jest.fn() }, useLocalSearchParams: () => ({}) }));
jest.mock('react-native', () => ({ View: 'View', Switch: 'Switch', TextInput: 'TextInput' }));
jest.mock('../../../components/ui', () => ({
  Button: 'Button', Card: 'Card', Chip: 'Chip', Header: 'Header', InlineAlert: 'InlineAlert',
  Input: 'Input', Screen: 'Screen', Section: 'Section', SegmentedControl: 'SegmentedControl',
  Skeleton: 'Skeleton', Text: 'Text', TextArea: 'TextArea', useToast: () => jest.fn(),
}));
jest.mock('../../../branding/FeatureFlagsProvider', () => ({
  DEFAULT_FEATURES: { archetypes: { proposal: true } },
  useAppFeatureFlags: () => ({ archetypes: { proposal: true }, isOn: () => true }),
  useFeature: () => true,
  useFeatureControlHydrationReady: () => true,
  useFeatureControlState: () => ({ features: { archetypes: { proposal: true } }, freshness: 'live', appearanceCandidate: null, refresh: jest.fn() }),
}));
jest.mock('../../../lib/api', () => ({}));
jest.mock('../../../lib/locationContext', () => ({ useSelectedLocation: () => ({ location: {} }) }));
jest.mock('../../../lib/money', () => ({ formatINR: jest.fn(), rupeesToPaise: jest.fn() }));
jest.mock('../../../theme', () => ({ useTheme: () => ({}) }));
jest.mock('../../../lib/schedule', () => ({ relativeTimeLabel: jest.fn(), URGENT_MIN_HOURS: 2, urgentStartOptions: jest.fn(() => []), proposalDeliverByBounds: jest.fn(() => ({ minDate: '2026-01-01' })) }));
jest.mock('../../../components/schedule', () => ({ DateField: () => null }));
jest.mock('../../catalogue/api', () => ({ getCatalogueCategoryById: jest.fn(), getCataloguePackage: jest.fn() }));
jest.mock('../../catalogue/SchemaForm', () => ({ SchemaForm: 'SchemaForm' }));
jest.mock('../api', () => ({ getCreatorProposalConfig: jest.fn(), sendProposalWithDeadline: jest.fn(), getRequestRecipientCount: jest.fn() }));

import { isProposalComposeReady } from '../../serviceScreens/ProposalComposeDetailScreen';
import {
  isProposalRequestReady,
  maximumOnlyBudget,
  requestDateLabel,
  RequestNewView,
} from '../../serviceScreens/RequestNewScreen';

const composeBase = {
  controlsHydrated: true,
  freshness: 'live' as const,
  proposalEnabled: true,
  requestResolved: true,
  configResolved: true,
};

const requestBase = {
  controlsHydrated: true,
  freshness: 'live' as const,
  proposalEnabled: true,
  categoryResolved: true,
  categoryValid: true,
  packageResolved: true,
};

function assertReadiness(actual: boolean, expected: boolean, input: unknown): void {
  if (actual !== expected) {
    throw new Error(`expected readiness=${expected}; actual=${JSON.stringify({ actual, input })}`);
  }
}

function findElements(node: React.ReactNode, type: string, found: React.ReactElement[] = []): React.ReactElement[] {
  React.Children.forEach(node, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === type) found.push(child);
    findElements((child.props as { children?: React.ReactNode }).children, type, found);
  });
  return found;
}

describe('new proposal readiness', () => {
  it('briefFieldHasExplicitAccessibleName', () => {
    const controller = {
      name: 'service',
      providerName: undefined,
      category: { name: 'Photography', intake_schema: null },
      theme: {
        typography: { body: {} },
        radii: { md: 8 },
        spacing: { md: 16 },
        colors: { primary: 'primary', outline: 'outline', surface: 'surface', text: 'text', primarySoft: 'primarySoft' },
      },
      packageDetails: null,
      schemaValues: {},
      setSchemaValues: jest.fn(),
      location: { city: 'Pune' },
      remoteOnly: false,
      when: 'date',
      setWhen: jest.fn(),
      urgentOptions: [],
      urgentAt: null,
      setUrgentAt: jest.fn(),
      eventDate: '2027-01-01',
      setEventDate: jest.fn(),
      venue: '',
      setVenue: jest.fn(),
      budget: '',
      setBudget: jest.fn(),
      brief: '',
      setBrief: jest.fn(),
      briefFocused: false,
      setBriefFocused: jest.fn(),
      error: null,
      catalogueError: null,
      controlsReady: true,
      parentEnabled: true,
      catalogueResolved: true,
      proposalReady: true,
      busy: false,
      submit: jest.fn(),
    } as unknown as Parameters<typeof RequestNewView>[0]['controller'];
    for (const creatorLayoutEnabled of [false, true]) {
      const screen = RequestNewView({
        controller: {
          ...controller,
          flags: {
            archetypes: { proposal: true },
            isOn: (key: string) => key === 'urgent_requests' || (creatorLayoutEnabled && key === 'oorva_creators_ux'),
          },
        },
      });
      const briefInput = findElements(screen, 'TextInput')
        .find((element) => (element.props as { accessibilityLabel?: string }).accessibilityLabel === 'What do you need?');

      expect(briefInput?.props).toMatchObject({
        accessibilityLabel: 'What do you need?',
        'aria-label': 'What do you need?',
        accessible: true,
        multiline: true,
        value: '',
        placeholder: 'Tell providers about the event, style and deliverables…',
      });
    }
  });

  it('maximumBudgetOnly', () => {
    expect(maximumOnlyBudget(250000)).toEqual({ budgetMin: null, budgetMax: 250000 });
    expect(maximumOnlyBudget(null)).toEqual({ budgetMin: null, budgetMax: null });
  });

  it('eventVersusRemoteDeadline', () => {
    expect(requestDateLabel(false)).toBe('Event date');
    expect(requestDateLabel(true)).toBe('Deliver by');
  });

  it('resolvedConfigRequired', () => {
    const input = { ...composeBase, configResolved: false };
    assertReadiness(isProposalComposeReady(input), false, input);
    assertReadiness(isProposalComposeReady({ ...input, configResolved: true }), true, { ...input, configResolved: true });
  });

  it('parentOff', () => {
    const compose = { ...composeBase, proposalEnabled: false };
    const request = { ...requestBase, proposalEnabled: false };
    assertReadiness(isProposalComposeReady(compose), false, compose);
    assertReadiness(isProposalRequestReady(request), false, request);
  });

  it('unresolved or failed parent state fails closed before request controls render', () => {
    const composeFallback = { ...composeBase, freshness: 'fallback' as const };
    const requestFallback = { ...requestBase, freshness: 'fallback' as const };
    const composeError = { ...composeBase, freshness: 'error' as const };
    const requestError = { ...requestBase, freshness: 'error' as const };
    assertReadiness(isProposalComposeReady(composeFallback), false, composeFallback);
    assertReadiness(isProposalRequestReady(requestFallback), false, requestFallback);
    assertReadiness(isProposalComposeReady(composeError), false, composeError);
    assertReadiness(isProposalRequestReady(requestError), false, requestError);
  });

  it('request category schema must resolve before request controls render', () => {
    const input = { ...requestBase, categoryResolved: false };
    assertReadiness(isProposalRequestReady(input), false, input);
  });
});
