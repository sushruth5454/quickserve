import type { EditableService } from '../serviceEditor';
import { ServicesSection } from '../ServicesSection';

const mockRuntime: { index: number; slots: unknown[]; effects: (() => void)[]; ran: Set<number>; dirty: boolean; params: Record<string, string> } = {
  index: 0,
  slots: [],
  effects: [],
  ran: new Set(),
  dirty: false,
  params: {},
};

jest.mock('react', () => ({
  ...jest.requireActual<typeof import('react')>('react'),
  useState: (initial: unknown) => {
    const i = mockRuntime.index++;
    if (!(i in mockRuntime.slots)) mockRuntime.slots[i] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
    const set = (value: unknown) => {
      mockRuntime.slots[i] = typeof value === 'function' ? (value as (mockPrevious: unknown) => unknown)(mockRuntime.slots[i]) : value;
      mockRuntime.dirty = true;
    };
    return [mockRuntime.slots[i], set];
  },
  useRef: (initial: unknown) => {
    const i = mockRuntime.index++;
    if (!(i in mockRuntime.slots)) mockRuntime.slots[i] = { current: initial };
    return mockRuntime.slots[i];
  },
  useEffect: (effect: () => void) => {
    const i = mockRuntime.index++;
    if (!mockRuntime.ran.has(i)) {
      mockRuntime.ran.add(i);
      mockRuntime.effects.push(effect);
    }
  },
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useLocalSearchParams: () => mockRuntime.params }));
jest.mock('react-native', () => ({ Pressable: 'Pressable', ScrollView: 'ScrollView', View: 'View' }));
jest.mock('../../../components/CategoryIcon', () => ({ CategoryIcon: 'CategoryIcon', iconForSlug: () => 'icon' }));
jest.mock('../../../components/ui', () => ({
  Button: 'Button',
  Card: 'Card',
  InlineAlert: 'InlineAlert',
  Screen: 'Screen',
  Text: 'Text',
  useConfirm: () => jest.fn(),
  useToast: () => jest.fn(),
}));
jest.mock('../../../lib/api', () => ({ deleteService: jest.fn() }));
jest.mock('../../../lib/locationContext', () => ({ useSelectedLocation: () => ({ location: { source: 'default', city: '' } }) }));
jest.mock('../../../lib/onboarding', () => ({ onboardingApi: { saveService: jest.fn(), setStep: jest.fn() } }));
jest.mock('../../../theme', () => ({ useTheme: () => ({ spacing: { xs: 4, sm: 8, md: 12, xl: 24 } }) }));
jest.mock('../parts', () => ({ Intro: 'Intro', SectionFooter: 'SectionFooter' }));
jest.mock('../services/EditorPanel', () => ({ EditorPanel: 'EditorPanel' }));
jest.mock('../services/ServiceCard', () => ({ ServiceCard: 'ServiceCard' }));

type TestElement = { type?: unknown; props: Record<string, unknown> };

function findElements(node: unknown, type: string): TestElement[] {
  if (Array.isArray(node)) return node.flatMap((item) => findElements(item, type));
  if (!node || typeof node !== 'object') return [];
  const element = node as { type?: unknown; props?: Record<string, unknown> };
  const matches = element.type === type ? [element as TestElement] : [];
  return [...matches, ...findElements(element.props?.children, type)];
}

const makeService = (id: string, name: string) =>
  ({
    id,
    active: true,
    category_id: `c-${id}`,
    categories: { name, slug: name.toLowerCase() },
    skill_level: 'pro',
    visit_fee: 100,
    labour_rate: 200,
    rate_unit: 'hr',
    specialisations: [],
    brands: [],
    tools: [],
    attributes: {},
    rate_card_items: [],
    service_packages: [],
  }) as unknown as EditableService;

function renderSection(services: EditableService[], extra: Record<string, unknown> = {}) {
  const props = {
    data: { services, categories: [], skills: [], state: { provider: null } },
    reload: jest.fn(),
    header: null,
    mode: 'edit',
    onDone: jest.fn(),
    onBack: jest.fn(),
    ...extra,
  } as unknown as Parameters<typeof ServicesSection>[0];
  let tree: unknown;
  for (let pass = 0; pass < 5; pass++) {
    mockRuntime.index = 0;
    mockRuntime.dirty = false;
    tree = ServicesSection(props);
    const effects = mockRuntime.effects.splice(0);
    effects.forEach((effect) => effect());
    if (!mockRuntime.dirty) break;
  }
  return tree;
}

describe('ServicesSection with the editor open (UX-PRO-001)', () => {
  const services = [makeService('s1', 'Plumbing'), makeService('s2', 'Electrical'), makeService('s3', 'Painting')];

  beforeEach(() => {
    mockRuntime.slots = [];
    mockRuntime.effects = [];
    mockRuntime.ran = new Set();
    mockRuntime.params = {};
  });

  it('shows the list and no editor when nothing is being edited', () => {
    const tree = renderSection(services);
    expect(findElements(tree, 'ServiceCard')).toHaveLength(3);
    expect(findElements(tree, 'EditorPanel')).toHaveLength(0);
  });

  it('keeps all services visible while the editor is open for the edit param service', () => {
    mockRuntime.params = { edit: 's2' };
    const tree = renderSection(services);
    expect(findElements(tree, 'ServiceCard').map((card) => (card.props.service as EditableService).id)).toEqual(['s1', 's2', 's3']);
    const editors = findElements(tree, 'EditorPanel');
    expect(editors).toHaveLength(1);
    expect((editors[0]?.props.editingService as EditableService).id).toBe('s2');
  });
});

describe('ServicesSection footer by composition (UX-PRO-005)', () => {
  const services = [makeService('s1', 'Plumbing')];

  beforeEach(() => {
    mockRuntime.slots = [];
    mockRuntime.effects = [];
    mockRuntime.ran = new Set();
    mockRuntime.params = {};
  });

  const footerOf = (tree: unknown) => (tree as TestElement).props.footer as TestElement | undefined;

  it('keeps the large Done footer in legacy edit mode', () => {
    const footer = footerOf(renderSection(services));
    expect(footer?.props.primary).toBe('Done');
    expect(footer?.props.compact).toBeFalsy();
  });

  it('has no sticky footer in composition edit mode and passes composition to cards', () => {
    const tree = renderSection(services, { oorvaComposition: true });
    expect(footerOf(tree)).toBeUndefined();
    expect(findElements(tree, 'ServiceCard')[0]?.props.oorvaComposition).toBe(true);
  });

  it('uses a compact Done footer in the composition wizard', () => {
    const footer = footerOf(renderSection(services, { oorvaComposition: true, mode: 'wizard' }));
    expect(footer?.props.primary).toBe('Done');
    expect(footer?.props.compact).toBe(true);
  });
});
