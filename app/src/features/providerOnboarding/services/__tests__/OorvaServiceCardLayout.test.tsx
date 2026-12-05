import type { EditableService } from '../../serviceEditor';
import { OorvaServiceCardLayout, type ServiceCardController } from '../OorvaServiceCardLayout';

const mockState: { menu: unknown } = { menu: null };

jest.mock('react', () => ({
  ...jest.requireActual<typeof import('react')>('react'),
  useState: () => [mockState.menu, jest.fn()],
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('react-native', () => ({ Pressable: 'Pressable', ScrollView: 'ScrollView', View: 'View' }));
jest.mock('../../../../components/CategoryIcon', () => ({ CategoryIcon: 'CategoryIcon', iconForSlug: () => 'icon' }));
jest.mock('../../../../components/ProviderCard', () => ({ SkillBadge: 'SkillBadge' }));
jest.mock('../../ProviderPackageEditor', () => ({ ProviderPackageEditor: 'ProviderPackageEditor' }));
jest.mock('../../../../components/ui', () => ({
  Badge: 'Badge',
  BottomSheet: 'BottomSheet',
  Button: 'Button',
  Card: 'Card',
  Chip: 'Chip',
  EmptyState: 'EmptyState',
  IconButton: 'IconButton',
  InlineAlert: 'InlineAlert',
  Input: 'Input',
  ListItem: 'ListItem',
  Text: 'Text',
}));
jest.mock('../../../../lib/money', () => ({ formatINR: (value: number) => `₹${value}` }));
jest.mock('../../../../theme', () => ({
  useTheme: () => ({
    colors: { border: '#ccc', surfaceAlt: '#eee' },
    radii: { md: 8 },
    spacing: { xs: 4, xxs: 2, sm: 8, md: 12 },
  }),
}));

type El = { props: Record<string, unknown> };

function findElements(node: unknown, type: string): El[] {
  if (Array.isArray(node)) return node.flatMap((item) => findElements(item, type));
  if (!node || typeof node !== 'object') return [];
  const element = node as { type?: unknown; props?: Record<string, unknown> };
  const matches = element.type === type ? [element as El] : [];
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
} as unknown as EditableService;

const rateItem = { id: 'r1', title: 'Tap repair', price: 300 };
const pkg = { id: 'p1', title: 'Basic', active: true, deliverables: [], price_type: 'fixed', price: 500, unit: 'job' };

function controller(overrides: Partial<ServiceCardController> = {}): ServiceCardController {
  return {
    service,
    skillLabels: [],
    expertiseAvailable: true,
    items: [rateItem],
    packages: [pkg],
    unusedSuggestions: [],
    adding: false,
    setAdding: jest.fn(),
    title: '',
    setTitle: jest.fn(),
    price: '',
    setPrice: jest.fn(),
    busy: false,
    err: null,
    add: jest.fn(async () => undefined),
    packageEditing: null,
    setPackageEditing: jest.fn(),
    removeRateItem: jest.fn(async () => undefined),
    removePackage: jest.fn(async () => undefined),
    onEdit: jest.fn(),
    onRemove: jest.fn(),
    onChanged: jest.fn(async () => undefined),
    ...overrides,
  } as ServiceCardController;
}

const buttonTitles = (tree: unknown) => findElements(tree, 'Button').map((b) => b.props.title);

describe('OorvaServiceCardLayout', () => {
  beforeEach(() => {
    mockState.menu = null;
  });

  it('keeps destructive actions out of the card body and offers Add buttons per section', () => {
    const tree = OorvaServiceCardLayout({ c: controller() });
    const titles = buttonTitles(tree);
    expect(titles).not.toContain('Remove');
    expect(titles).not.toContain('Remove service');
    expect(titles).not.toContain('Delete package');
    expect(titles.filter((t) => t === 'Add')).toHaveLength(2);
    const labels = findElements(tree, 'IconButton').map((b) => b.props.accessibilityLabel);
    expect(labels).toEqual(['More actions for Plumbing', 'More actions for Tap repair', 'More actions for Basic']);
  });

  it('shows the add-expertise prompt when nothing is selected', () => {
    const tree = OorvaServiceCardLayout({ c: controller() });
    expect(findElements(tree, 'InlineAlert').some((a) => a.props.title === 'No expertise selected')).toBe(true);
  });

  it('routes the service menu to Edit and Remove', () => {
    mockState.menu = { kind: 'service' };
    const c = controller();
    const items = findElements(OorvaServiceCardLayout({ c }), 'ListItem');
    expect(items.map((i) => i.props.title)).toEqual(['Edit service', 'Remove service']);
    (items[0]?.props.onPress as () => void)();
    expect(c.onEdit).toHaveBeenCalled();
    (items[1]?.props.onPress as () => void)();
    expect(c.onRemove).toHaveBeenCalled();
  });

  it('sends rate item and package removal through the confirming handlers', () => {
    const c = controller();
    mockState.menu = { kind: 'rate', item: rateItem };
    (findElements(OorvaServiceCardLayout({ c }), 'ListItem')[0]?.props.onPress as () => void)();
    expect(c.removeRateItem).toHaveBeenCalledWith(rateItem);
    mockState.menu = { kind: 'package', item: pkg };
    const items = findElements(OorvaServiceCardLayout({ c }), 'ListItem');
    expect(items.map((i) => i.props.title)).toEqual(['Edit package', 'Delete package']);
    (items[1]?.props.onPress as () => void)();
    expect(c.removePackage).toHaveBeenCalledWith(pkg);
  });
});
