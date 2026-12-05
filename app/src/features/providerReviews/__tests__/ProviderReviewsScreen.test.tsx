import { ReviewCard } from '../ProviderReviewsScreen';
import type { ProviderReview } from '../model';

jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, replace: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('react-native', () => ({ View: 'View' }));
jest.mock('../../../components/ui', () => ({
  Badge: 'Badge',
  Button: 'Button',
  Card: 'Card',
  Chip: 'Chip',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  Header: 'Header',
  InlineAlert: 'InlineAlert',
  RatingStars: 'RatingStars',
  Screen: 'Screen',
  SkeletonCard: 'SkeletonCard',
  Text: 'Text',
  useToast: () => jest.fn(),
}));
jest.mock('../../../lib/auth', () => ({ useAuth: () => ({ userId: 'u1' }) }));
jest.mock('../../../lib/featureFlags', () => ({ useFeature: () => false }));
jest.mock('../api', () => ({ listProviderReviews: jest.fn(), replyToReview: jest.fn() }));
jest.mock('../ReplySheet', () => ({ ReplySheet: 'ReplySheet' }));
jest.mock('../../../theme', () => ({
  useTheme: () => ({ spacing: { xs: 4, sm: 8, md: 12 }, radii: { md: 8 }, colors: { surfaceAlt: '#eee' } }),
}));

type El = { props: Record<string, unknown> };
function find(node: unknown, type: string): El[] {
  if (Array.isArray(node)) return node.flatMap((n) => find(n, type));
  if (!node || typeof node !== 'object') return [];
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  return [...(el.type === type ? [el as El] : []), ...find(el.props?.children, type)];
}

const NOW = Date.parse('2026-05-10T12:00:00Z');
const base: ProviderReview = { id: 'r1', rating: 4, comment: 'Good', tags: [], provider_reply: null, provider_reply_at: null, created_at: '2026-05-01T00:00:00Z' };
const titles = (tree: unknown) => find(tree, 'Button').map((b) => b.props.title);

describe('ReviewCard reply controls (UX-PRO-006)', () => {
  it('hides Reply while review_replies is off', () => {
    expect(titles(ReviewCard({ review: base, repliesOn: false, now: NOW, onReply: jest.fn() }))).toEqual([]);
  });

  it('offers Reply, then Edit reply inside the window, and nothing once locked', () => {
    expect(titles(ReviewCard({ review: base, repliesOn: true, now: NOW, onReply: jest.fn() }))).toEqual(['Reply']);
    const fresh = { ...base, provider_reply: 'Thanks', provider_reply_at: '2026-05-09T00:00:00Z' };
    expect(titles(ReviewCard({ review: fresh, repliesOn: true, now: NOW, onReply: jest.fn() }))).toEqual(['Edit reply']);
    const stale = { ...base, provider_reply: 'Thanks', provider_reply_at: '2026-04-01T00:00:00Z' };
    expect(titles(ReviewCard({ review: stale, repliesOn: true, now: NOW, onReply: jest.fn() }))).toEqual([]);
  });

  it('opens the reply flow for the tapped review', () => {
    const onReply = jest.fn();
    const button = find(ReviewCard({ review: base, repliesOn: true, now: NOW, onReply }), 'Button')[0];
    (button?.props.onPress as () => void)();
    expect(onReply).toHaveBeenCalledWith(base);
  });
});
