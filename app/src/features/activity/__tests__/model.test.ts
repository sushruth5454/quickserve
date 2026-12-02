import { visibleActivitySegments, visibleActivityUnreadCounts, type ActivitySegment } from '../model';

// Load the route resolver without evaluating its native screen dependency graph.
jest.doMock('expo-router', () => ({
  useFocusEffect: jest.fn(),
  useLocalSearchParams: jest.fn(),
}));
jest.doMock('react-native', () => ({ View: 'div' }));
jest.doMock('../../../components/ui', () => ({ Header: () => null, Screen: () => null }));
jest.doMock('../../sports/api', () => ({}));
jest.doMock('../../shops/api', () => ({}));
jest.doMock('../../rfq/api', () => ({}));
jest.doMock('../api', () => ({}));
jest.doMock('../../../lib/featureFlags', () => ({}));
jest.doMock('../../../lib/auth', () => ({}));
jest.doMock('../../../lib/unread', () => ({}));
jest.doMock('../../../lib/unreadContext', () => ({}));
jest.doMock('../../../theme', () => ({}));
jest.doMock('../ActivitySegmentControl', () => ({ ActivitySegmentControl: () => null }));
jest.doMock('../ActivityUnreadProvider', () => ({}));
jest.doMock('../segments/ServicesSegment', () => ({ ServicesSegment: () => null }));
jest.doMock('../segments/RequestsSegment', () => ({ RequestsSegment: () => null }));
jest.doMock('../segments/ShopSegment', () => ({ ShopSegment: () => null }));
jest.doMock('../segments/SportsSegment', () => ({ SportsSegment: () => null }));

const { resolveActivitySegmentParam } = require('../UnifiedActivityScreen') as {
  resolveActivitySegmentParam: (value: unknown, visibleSegments: ActivitySegment[]) => ActivitySegment | null;
};

describe('MK-OFF-read-history-keeps-shop-segment', () => {
  it('keeps authorized shop history visible after the product capability is turned off', () => {
    const features = { products: false, sports: false, hasShopHistory: true };
    const segments = visibleActivitySegments(features);
    const unread = visibleActivityUnreadCounts(
      { services: 0, requests: 0, shop: 3, sports: 0 },
      features,
    );

    expect(JSON.stringify(segments)).toBe(JSON.stringify(['services', 'requests', 'shop']));
    expect(JSON.stringify(unread)).toBe(JSON.stringify({ services: 0, requests: 0, shop: 3, sports: 0 }));
  });
});

describe('MK-SHOPS-validated-segment-parameter', () => {
  it('accepts only visible segments and defers Shop until authorized history makes it visible', () => {
    const withoutShopHistory = visibleActivitySegments({
      products: false,
      sports: false,
      hasShopHistory: false,
    });
    const withShopHistory = visibleActivitySegments({
      products: false,
      sports: false,
      hasShopHistory: true,
    });

    expect(resolveActivitySegmentParam('shop', withoutShopHistory)).toBeNull();
    expect(resolveActivitySegmentParam('shop', withShopHistory)).toBe('shop');
    expect(resolveActivitySegmentParam('requests', withoutShopHistory)).toBe('requests');
    expect(resolveActivitySegmentParam('unknown', withShopHistory)).toBe('services');
    expect(resolveActivitySegmentParam(['shop'], withShopHistory)).toBe('services');
  });
});
