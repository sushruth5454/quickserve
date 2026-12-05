import type { EditableService } from '../../serviceEditor';
import { ServiceCard } from '../ServiceCard';

const mockConfirm = jest.fn();
const mockDeleteRateCardItem = jest.fn();
const mockDeleteServicePackage = jest.fn();

jest.mock('react', () => ({
  ...jest.requireActual<typeof import('react')>('react'),
  useMemo: (factory: () => unknown) => factory(),
  useState: (initial: unknown) => [initial, jest.fn()],
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('react-native', () => ({ Pressable: 'Pressable', ScrollView: 'ScrollView', View: 'View' }));
jest.mock('../../../../components/CategoryIcon', () => ({ CategoryIcon: 'CategoryIcon', iconForSlug: () => 'icon' }));
jest.mock('../../../../components/ProviderCard', () => ({ SkillBadge: 'SkillBadge' }));
jest.mock('../../ProviderPackageEditor', () => ({ ProviderPackageEditor: 'ProviderPackageEditor' }));
jest.mock('../../../../components/ui', () => ({
  Badge: 'Badge',
  Button: 'Button',
  Card: 'Card',
  Chip: 'Chip',
  EmptyState: 'EmptyState',
  InlineAlert: 'InlineAlert',
  Input: 'Input',
  Text: 'Text',
  useConfirm: () => mockConfirm,
}));
jest.mock('../../../../lib/api', () => ({ addRateCardItem: jest.fn() }));
jest.mock('../../../../lib/money', () => ({ formatINR: (value: number) => `₹${value}` }));
jest.mock('../../../../lib/onboarding', () => ({
  onboardingApi: {
    deleteRateCardItem: (...args: unknown[]) => mockDeleteRateCardItem(...args),
    deleteServicePackage: (...args: unknown[]) => mockDeleteServicePackage(...args),
  },
}));
jest.mock('../../../../lib/onboarding/validation', () => ({ parseRupees: jest.fn() }));
jest.mock('../../../../theme', () => ({
  useTheme: () => ({
    colors: { border: '#ccc', surfaceAlt: '#eee' },
    radii: { md: 8 },
    spacing: { xs: 4, xxs: 2, sm: 8, md: 12 },
  }),
}));

function findElements(node: unknown, type: string): { props: Record<string, unknown> }[] {
  if (Array.isArray(node)) return node.flatMap((item) => findElements(item, type));
  if (!node || typeof node !== 'object') return [];
  const element = node as { type?: unknown; props?: Record<string, unknown> };
  const matches = element.type === type ? [element as { props: Record<string, unknown> }] : [];
  return [...matches, ...findElements(element.props?.children, type)];
}

const service = {
  id: 's1',
  active: true,
  category_id: 'c1',
  categories: { name: 'Plumbing', slug: 'plumbing' },
  skill_level: 'pro',
  visit_fee: 100,
  labour_rate: 200,
  rate_unit: 'hr',
  rate_card_items: [{ id: 'r1', title: 'Tap repair', price: 300 }],
  service_packages: [{ id: 'p1', title: 'Basic', active: true, deliverables: [], price_type: 'fixed', price: 500, unit: 'job' }],
} as unknown as EditableService;

function press(title: string) {
  const card = ServiceCard({ service, skillLabels: [], expertiseAvailable: false, rateSuggestions: [], onEdit: jest.fn(), onRemove: jest.fn(), onChanged: jest.fn(async () => undefined) });
  const button = findElements(card, 'Button').find((element) => element.props.title === title);
  return (button?.props.onPress as () => void)();
}

describe('ServiceCard destructive actions', () => {
  beforeEach(() => {
    mockConfirm.mockReset();
    mockDeleteRateCardItem.mockReset().mockResolvedValue(undefined);
    mockDeleteServicePackage.mockReset().mockResolvedValue(undefined);
  });

  it.each([
    ['Remove', mockDeleteRateCardItem],
    ['Delete package', mockDeleteServicePackage],
  ])('%s asks for destructive confirmation and keeps the item on cancel', async (title, deleteMock) => {
    mockConfirm.mockResolvedValueOnce(false);
    press(title);
    await new Promise((resolve) => setImmediate(resolve));
    expect(mockConfirm).toHaveBeenCalledWith(expect.objectContaining({ destructive: true }));
    expect(deleteMock).not.toHaveBeenCalled();
  });

  it.each([
    ['Remove', mockDeleteRateCardItem, 'r1'],
    ['Delete package', mockDeleteServicePackage, 'p1'],
  ])('%s deletes after confirmation', async (title, deleteMock, id) => {
    mockConfirm.mockResolvedValueOnce(true);
    press(title);
    await new Promise((resolve) => setImmediate(resolve));
    expect(deleteMock).toHaveBeenCalledWith(id);
  });
});

describe('ServiceCard composition', () => {
  it('hands off to the Oorva layout with the same handlers and no legacy buttons', () => {
    const onEdit = jest.fn();
    const card = ServiceCard({ service, skillLabels: [], expertiseAvailable: false, rateSuggestions: [], oorvaComposition: true, onEdit, onRemove: jest.fn(), onChanged: jest.fn(async () => undefined) }) as unknown as {
      props: { c: { service: unknown; onEdit: () => void; removeRateItem: unknown; removePackage: unknown } };
    };
    expect(card.props.c.service).toBe(service);
    expect(card.props.c.onEdit).toBe(onEdit);
    expect(typeof card.props.c.removeRateItem).toBe('function');
    expect(typeof card.props.c.removePackage).toBe('function');
  });
});
