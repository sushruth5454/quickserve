import type { ReactElement } from 'react';
import type { CatalogueCategory, CatalogueVertical } from '../model';

type TestElement = ReactElement<Record<string, any>>;

const mockFeatures: Record<string, boolean> = {};

jest.mock('react-native', () => ({ View: 'View' }));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  FadeInDown: { delay: () => ({ duration: () => undefined }) },
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('../../../components/CategoryIcon', () => ({
  CategoryIcon: 'CategoryIcon',
  iconForCategory: (category: { icon: string }) => category.icon,
}));
jest.mock('../../../components/ui', () => ({
  Card: 'Card',
  CategoryRow: 'CategoryRow',
  CategoryRowGroup: 'CategoryRowGroup',
  EmptyState: 'EmptyState',
  Section: 'Section',
  Text: 'Text',
}));
jest.mock('../../../lib/featureFlags', () => ({ useFeature: (key: string) => mockFeatures[key] === true }));
jest.mock('../../../lib/categoryImage', () => ({
  categoryImageUrl: (path: string | null) => (path ? `https://abc.supabase.co/storage/v1/object/public/category-images/${path}` : null),
}));
jest.mock('../../../theme', () => ({ useTheme: () => ({ spacing: { md: 12, xl: 20 } }) }));

import { CatalogueSections } from '../CatalogueSections';

function category(slug: string, name: string, image_path: string | null): CatalogueCategory {
  return {
    id: slug,
    slug,
    name,
    icon: 'tv',
    image_path,
    pricing_mode: 'quote',
    sort_order: 1,
    active: true,
    vertical: 'home-repairs',
    archetype: 'inspect_quote',
  } as CatalogueCategory;
}

const verticals: CatalogueVertical[] = [
  {
    slug: 'home-repairs',
    label: 'Home repairs',
    categories: [
      category('fridge-washing-machine-repair', 'Fridge & washing machine repair', 'categories/fridge-washing-machine-repair.webp'),
      category('ac-repair', 'AC Repair', null),
    ],
  },
];

function find(node: unknown, type: string): TestElement[] {
  if (Array.isArray(node)) return node.flatMap((child) => find(child, type));
  if (!node || typeof node !== 'object') return [];
  const element = node as TestElement;
  return [...(element.type === type ? [element] : []), ...find(element.props?.children, type)];
}

function render() {
  return CatalogueSections({ verticals, filter: '' }) as TestElement;
}

beforeEach(() => {
  for (const key of Object.keys(mockFeatures)) delete mockFeatures[key];
});

describe('CatalogueSections layout', () => {
  it('keeps the two-column cards when the Oorva switches are off', () => {
    const tree = render();
    expect(find(tree, 'CategoryRow')).toHaveLength(0);
    expect(find(tree, 'CategoryRowGroup')).toHaveLength(0);
    expect(find(tree, 'AnimatedView').map((element) => element.props.style)).toEqual([{ width: '47%' }, { width: '47%' }]);
  });

  it('needs both oorva_brand and oorva_catalogue_ux for the row layout', () => {
    mockFeatures.oorva_brand = true;
    expect(find(render(), 'CategoryRow')).toHaveLength(0);
    mockFeatures.oorva_brand = false;
    mockFeatures.oorva_catalogue_ux = true;
    expect(find(render(), 'CategoryRow')).toHaveLength(0);
  });

  it('renders one group of single-column rows with the action caption and no photo while category_images is off', () => {
    mockFeatures.oorva_brand = true;
    mockFeatures.oorva_catalogue_ux = true;
    const tree = render();
    const rows = find(tree, 'CategoryRow');
    expect(find(tree, 'CategoryRowGroup')).toHaveLength(1);
    expect(rows.map((row) => row.props.name)).toEqual(['Fridge & washing machine repair', 'AC Repair']);
    expect(rows.map((row) => row.props.caption)).toEqual(['Request a quote', 'Request a quote']);
    expect(rows.map((row) => row.props.imageUri)).toEqual([null, null]);
  });

  it('passes the photo URL only when the path exists and category_images is on; otherwise the icon fallback stays', () => {
    mockFeatures.oorva_brand = true;
    mockFeatures.oorva_catalogue_ux = true;
    mockFeatures.category_images = true;
    const rows = find(render(), 'CategoryRow');
    expect(rows[0]?.props.imageUri).toBe(
      'https://abc.supabase.co/storage/v1/object/public/category-images/categories/fridge-washing-machine-repair.webp',
    );
    expect(rows[1]?.props.imageUri).toBeNull();
    expect(rows[1]?.props.icon).toBe('tv');
  });
});
