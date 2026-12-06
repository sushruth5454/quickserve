import type React from 'react';

const mockRuntime: {
  hookIndex: number;
  states: unknown[];
  flagsOn: string[];
} = { hookIndex: 0, states: [], flagsOn: [] };

jest.mock('react', () => {
  const actual = jest.requireActual<typeof import('react')>('react');
  return {
    ...actual,
    useCallback: (callback: unknown) => {
      mockRuntime.hookIndex++;
      return callback;
    },
    useState: (initial: unknown) => {
      const index = mockRuntime.hookIndex++;
      if (!(index in mockRuntime.states)) mockRuntime.states[index] = initial;
      return [mockRuntime.states[index], () => undefined];
    },
  };
});

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('../../../components/TopRatedCard', () => ({ TopRatedRow: 'TopRatedRow' }));
jest.mock('../../../components/ui', () => ({
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  Header: 'Header',
  InlineAlert: 'InlineAlert',
  Screen: 'Screen',
  SkeletonProviderCard: 'SkeletonProviderCard',
}));
jest.mock('../../../components/providerCardModel', () => ({
  topRatedHeaderModel: () => ({ title: 'Top rated pros', subtitle: 'Ranked by rating, then reviews' }),
}));
jest.mock('../../../lib/api', () => ({ listTopRated: jest.fn() }));
jest.mock('../../../lib/featureFlags', () => ({
  useAppFeatureFlags: () => ({ isOn: (key: string) => mockRuntime.flagsOn.includes(key) }),
}));
jest.mock('../../../lib/locationContext', () => ({
  useSelectedLocation: () => ({ location: { city: 'City A', area: 'Area A' } }),
}));
jest.mock('../../../lib/useEntityRefresh', () => ({
  useEntityRefresh: () => ({ refreshing: false, refresh: jest.fn() }),
}));
jest.mock('../../../theme', () => ({
  useTheme: () => ({ spacing: { md: 8 }, colors: {} }),
}));

const { default: TopRatedScreen } = require('../TopRatedScreen') as {
  default: () => React.ReactElement<{ header: React.ReactElement<Record<string, unknown>> }>;
};

function headerFor(flagsOn: string[]) {
  mockRuntime.flagsOn = flagsOn;
  mockRuntime.states = [];
  mockRuntime.hookIndex = 0;
  return TopRatedScreen().props.header;
}

beforeEach(() => {
  mockRuntime.flagsOn = [];
  mockRuntime.states = [];
  mockRuntime.hookIndex = 0;
});

describe('TopRatedScreen header subtitle (oorva_cx_discovery)', () => {
  it('lets the subtitle wrap to two lines by default', () => {
    const header = headerFor(['oorva_brand', 'oorva_cx_discovery']);

    expect(header.props.cx).toBe(true);
    expect(header.props.subtitleLines).toBe(2);
    expect(header.props.subtitle).toBe('Ranked by rating, then reviews');
  });

  it('keeps today’s single-line header when oorva_cx_discovery is OFF', () => {
    const header = headerFor(['oorva_brand']);

    expect(header.props).not.toHaveProperty('cx');
    expect(header.props).not.toHaveProperty('subtitleLines');
  });

  it('keeps today’s single-line header when oorva_brand is OFF', () => {
    const header = headerFor(['oorva_cx_discovery']);

    expect(header.props).not.toHaveProperty('cx');
    expect(header.props).not.toHaveProperty('subtitleLines');
  });
});
