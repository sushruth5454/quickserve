import { EditorPanel } from '../EditorPanel';
import { CategoryStep } from '../CategoryStep';

const mockUseFeature = jest.fn((_key: string) => false);
const mockTheme = {
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 },
  radii: { lg: 12 },
  colors: { primary: '#00f', primarySoft: '#eef', border: '#ccc', surface: '#fff', text: '#000', muted: '#666' },
};

jest.mock('../../../../branding/FeatureFlagsProvider', () => ({
  useFeature: (key: string) => mockUseFeature(key),
}));
jest.mock('../../../../theme', () => ({ useTheme: () => mockTheme }));
jest.mock('../../../../components/CategoryIcon', () => ({ CategoryIcon: 'CategoryIcon', iconForSlug: () => 'icon' }));
jest.mock('../../../../components/ui', () => ({
  Button: 'Button',
  Card: 'Card',
  InlineAlert: 'InlineAlert',
  Text: 'Text',
}));
jest.mock('../../../../lib/onboarding/copy', () => ({ SERVICE_EDITOR_COPY: { existingCategoryHint: 'Hint' } }));
jest.mock('../../parts', () => ({ FieldLabel: 'FieldLabel', ProgressBar: 'ProgressBar' }));
jest.mock('../CategoryStep', () => ({ CategoryStep: function CategoryStep() { return null; } }));
jest.mock('../CoverageStep', () => ({ CoverageStep: () => null }));
jest.mock('../DetailsStep', () => ({ DetailsStep: () => null }));
jest.mock('../ExpertiseStep', () => ({ ExpertiseStep: () => null }));
jest.mock('../PricingStep', () => ({ PricingStep: () => null }));
jest.mock('../ReviewStep', () => ({ ReviewStep: () => null }));

type Node = { type?: unknown; props?: Record<string, unknown> } | null | undefined | string | number | boolean | Node[];

function collect(node: Node, out: Array<{ type?: unknown; props: Record<string, unknown> }> = []) {
  if (Array.isArray(node)) node.forEach((item) => collect(item, out));
  else if (node && typeof node === 'object' && 'props' in node && node.props) {
    out.push(node as { type?: unknown; props: Record<string, unknown> });
    collect(node.props.children as Node, out);
  }
  return out;
}

const categories = [
  { id: 'c1', name: 'Electrician', slug: 'electrician' },
  { id: 'c2', name: 'Plumber', slug: 'plumber' },
];

function renderCategoryStep() {
  const element = EditorPanel({
    stepIndex: 0,
    step: 'category',
    stepCopy: { label: 'Category', title: 'Pick', hint: 'Hint' },
    state: { categoryId: null, serviceId: null },
    errors: {},
    data: { categories },
    activeCategoryIds: new Set<string>(),
    schema: {},
    categoryName: '',
    radiusKm: 10,
    city: '',
    guidance: null,
    saving: false,
    onState: jest.fn(),
    onToggle: jest.fn(),
    onSelectCategory: jest.fn(),
    onCancel: jest.fn(),
    onBack: jest.fn(),
    onContinue: jest.fn(),
    onSave: jest.fn(),
  } as never) as unknown as { props: { children: Node } };
  return collect(element.props.children);
}

describe('EditorPanel category step gate (WP-CX4 / G-05)', () => {
  beforeEach(() => mockUseFeature.mockReset().mockImplementation(() => false));

  it('renders the existing two-column CategoryStep when the gate is OFF', () => {
    const nodes = renderCategoryStep();
    expect(nodes.some((node) => node.type === CategoryStep)).toBe(true);
  });

  it('renders a single-column list with no mid-word-breaking basis when the gate is ON', () => {
    mockUseFeature.mockImplementation((key: string) => key === 'oorva_brand' || key === 'oorva_cx_provider');
    const nodes = renderCategoryStep();
    const list = nodes.find((node) => typeof node.type === 'function' && (node.type as { name: string }).name === 'CategoryList');
    expect(nodes.some((node) => node.type === CategoryStep)).toBe(false);
    expect(list).toBeDefined();

    const rendered = collect((list!.type as (props: unknown) => Node)(list!.props));
    const styles = rendered.map((node) => node.props.style as Record<string, unknown> | undefined).filter(Boolean);
    expect(styles.some((style) => style.flexBasis === '45%' || style.minWidth === 148)).toBe(false);
    const electrician = rendered.find((node) => node.props.children === 'Electrician');
    expect(electrician?.props.numberOfLines).toBeUndefined();
  });

  it('keeps the two-column layout when only one of the two gates is ON', () => {
    mockUseFeature.mockImplementation((key: string) => key === 'oorva_cx_provider');
    expect(renderCategoryStep().some((node) => node.type === CategoryStep)).toBe(true);
  });
});
