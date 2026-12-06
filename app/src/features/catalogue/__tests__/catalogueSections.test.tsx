import { router } from 'expo-router';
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
  CategoryGrid: 'CategoryGrid',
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

function gridCategory(
  slug: string,
  name: string,
  vertical: string,
  patch: Partial<CatalogueCategory> = {},
): CatalogueCategory {
  return {
    id: slug,
    slug,
    name,
    icon: 'tv',
    image_path: null,
    pricing_mode: 'quote',
    sort_order: 1,
    active: true,
    vertical,
    archetype: 'inspect_quote',
    ...patch,
  } as CatalogueCategory;
}

function gridVertical(slug: string, count: number): CatalogueVertical {
  return {
    slug,
    label: slug,
    categories: Array.from({ length: count }, (_, index) => gridCategory(`${slug}-${index}`, `Service ${index}`, slug)),
  };
}

function turnOn(...keys: string[]) {
  for (const key of keys) mockFeatures[key] = true;
}

describe('CatalogueSections grid layout', () => {
  it('renders the first six categories of a grid family as a grid by default', () => {
    turnOn('oorva_brand', 'oorva_catalogue_grid_ux');
    const tree = CatalogueSections({ verticals: [gridVertical('home-repairs', 8)], filter: '' }) as TestElement;
    const grids = find(tree, 'CategoryGrid');
    expect(grids).toHaveLength(1);
    expect(grids[0]?.props.items).toHaveLength(6);
    expect(find(tree, 'CategoryRow')).toHaveLength(0);
  });

  it('shows a See all link only for sections with more than six items and opens the full section', () => {
    turnOn('oorva_brand', 'oorva_catalogue_grid_ux');
    const large = CatalogueSections({ verticals: [gridVertical('home-repairs', 8)], filter: '' }) as TestElement;
    const [section] = find(large, 'Section');
    expect(section?.props.actionLabel).toBe('See all 8');
    section?.props.onAction();
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/catalogue-section/[slug]',
      params: { slug: 'home-repairs', label: 'home-repairs' },
    });

    const exact = CatalogueSections({ verticals: [gridVertical('home-repairs', 6)], filter: '' }) as TestElement;
    expect(find(exact, 'Section')[0]?.props.actionLabel).toBeUndefined();
    expect(find(exact, 'Section')[0]?.props.onAction).toBeUndefined();
  });

  it('labels tiles with the short name, falls back to the name when it is blank, and keeps the full name for accessibility', () => {
    turnOn('oorva_brand', 'oorva_catalogue_grid_ux');
    const vertical: CatalogueVertical = {
      slug: 'home-repairs',
      label: 'Home repairs',
      categories: [
        gridCategory('fridge', 'Fridge & washing machine repair', 'home-repairs', { short_name: 'Fridge repair' }),
        gridCategory('ac', 'AC Repair', 'home-repairs', { short_name: '   ' }),
      ],
    };
    const [grid] = find(CatalogueSections({ verticals: [vertical], filter: '' }) as TestElement, 'CategoryGrid');
    const [first, second] = grid!.props.items;
    expect(first).toMatchObject({ label: 'Fridge repair', name: 'Fridge & washing machine repair', caption: 'Request a quote' });
    expect(second).toMatchObject({ label: 'AC Repair', name: 'AC Repair' });
  });

  it('keeps the category rows when the search filter is not empty', () => {
    turnOn('oorva_brand', 'oorva_catalogue_ux', 'oorva_catalogue_grid_ux');
    const tree = CatalogueSections({ verticals: [gridVertical('home-repairs', 8)], filter: 'service' }) as TestElement;
    expect(find(tree, 'CategoryGrid')).toHaveLength(0);
    expect(find(tree, 'CategoryRow')).toHaveLength(8);
  });

  it('keeps the category rows when oorva_catalogue_grid_ux is off', () => {
    turnOn('oorva_brand', 'oorva_catalogue_ux');
    const tree = CatalogueSections({ verticals: [gridVertical('home-repairs', 8)], filter: '' }) as TestElement;
    expect(find(tree, 'CategoryGrid')).toHaveLength(0);
    expect(find(tree, 'CategoryRow')).toHaveLength(8);
  });

  it('keeps the legacy cards when oorva_brand is off even with the grid switch on', () => {
    turnOn('oorva_catalogue_grid_ux');
    const tree = CatalogueSections({ verticals: [gridVertical('home-repairs', 2)], filter: '' }) as TestElement;
    expect(find(tree, 'CategoryGrid')).toHaveLength(0);
    expect(find(tree, 'AnimatedView')).toHaveLength(2);
  });

  it('renders Creators & events as a grid', () => {
    turnOn('oorva_brand', 'oorva_catalogue_grid_ux');
    const tree = CatalogueSections({ verticals: [gridVertical('photo-video', 3)], filter: '' }) as TestElement;
    expect(find(tree, 'CategoryGrid')).toHaveLength(1);
  });

  it('keeps families outside the grid list on rows', () => {
    turnOn('oorva_brand', 'oorva_catalogue_ux', 'oorva_catalogue_grid_ux');
    const tree = CatalogueSections({ verticals: [gridVertical('beauty-wellness', 2)], filter: '' }) as TestElement;
    expect(find(tree, 'CategoryGrid')).toHaveLength(0);
    expect(find(tree, 'CategoryRow')).toHaveLength(2);
  });
});
