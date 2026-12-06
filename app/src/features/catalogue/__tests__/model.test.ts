import { CATEGORY_SLUG_TO_ICON } from '../../../components/categoryIconMap';
import {
  buildCatalogueSections,
  CATALOGUE_GRID_FAMILIES,
  groupCatalogueFamilies,
  groupVerticals,
  isCatalogueGridSection,
  normaliseCatalogue,
  packagePrice,
  type CatalogueCategory,
} from '../model';
import { validateSchema, validateValues } from '../schema';
import { canPayInstantly, packageDuration, packageTotal } from '../../booking/packages/packageModel';

const category = (id: string, vertical: string, sort_order: number, patch: Partial<CatalogueCategory> = {}): CatalogueCategory => ({
  id, slug: id, name: id, icon: 'construct', pricing_mode: 'quote', sort_order, vertical, ...patch,
});

test('HSC-03 ON groups serviceable children and preserves server recurrence metadata', () => {
  const parent = category('group-household', 'household-help', 1, {
    slug: 'household-help',
    name: 'Household help',
    archetype: null as never,
    parent_id: null,
    active: false,
  });
  const service = category('house-cleaning', 'household-help', 2, {
    parent_id: parent.id,
    recurrence_allowed: true,
    allowed_frequencies: ['daily', 'weekly'],
  });
  const inactiveService = category('inactive-cleaning', 'household-help', 3, {
    parent_id: parent.id,
    active: false,
  });
  const catalogue = normaliseCatalogue([parent, service, inactiveService]);

  expect(catalogue.categories.map((item) => item.slug)).toEqual(['household-help', 'house-cleaning']);
  expect(catalogue.categories.find((item) => item.slug === 'house-cleaning')).toMatchObject({
    parent_id: parent.id,
    recurrence_allowed: true,
    allowed_frequencies: ['daily', 'weekly'],
  });
  expect(buildCatalogueSections(catalogue.verticals, true).map((section) => [
    section.label,
    section.categories.map((item) => item.slug),
  ])).toEqual([['Household help', ['house-cleaning']]]);
});

test('HSC-03 ON shows legacy cleaning-vertical categories exactly once under their parent groups', () => {
  const household = category('group-household', 'household-help', 30, {
    slug: 'household-help',
    name: 'Household help',
    archetype: null as never,
  });
  const repairs = category('group-repairs', 'home-repairs', 40, {
    slug: 'home-repairs',
    name: 'Repair & maintenance',
    archetype: null as never,
  });
  const catalogue = normaliseCatalogue([
    household,
    repairs,
    category('house-cleaning', 'cleaning', 1, { parent_id: household.id, archetype: 'fixed' }),
    category('pest-control', 'cleaning', 2, { parent_id: repairs.id, archetype: 'fixed' }),
    category('water-tank-cleaning', 'cleaning', 3, { parent_id: repairs.id, archetype: 'fixed' }),
  ]);
  const sections = buildCatalogueSections(catalogue.verticals, true);
  const slugs = sections.flatMap((section) => section.categories.map((item) => item.slug));

  expect(slugs).toEqual(['house-cleaning', 'pest-control', 'water-tank-cleaning']);
  expect(sections.map((section) => section.label)).toEqual(['Household help', 'Repair & maintenance']);
});

test('short_name is trimmed on normalise and blank values are removed', () => {
  const catalogue = normaliseCatalogue([
    category('fridge', 'home-repairs', 1, { short_name: '  Fridge repair  ' }),
    category('ac', 'home-repairs', 2, { short_name: '   ' }),
    category('oven', 'home-repairs', 3, { short_name: null }),
  ]);
  const bySlug = (slug: string) => catalogue.categories.find((item) => item.slug === slug);

  expect(bySlug('fridge')?.short_name).toBe('Fridge repair');
  expect(bySlug('ac')).not.toHaveProperty('short_name');
  expect(bySlug('oven')).not.toHaveProperty('short_name');
});

test('grid families are home and creative-events; other families stay on rows', () => {
  expect(CATALOGUE_GRID_FAMILIES).toEqual(['home', 'creative-events']);
  const section = (vertical: string) => ({ slug: vertical, label: vertical, categories: [category(vertical, vertical, 1)] });

  expect(isCatalogueGridSection(section('home-repairs'))).toBe(true);
  expect(isCatalogueGridSection(section('photo-video'))).toBe(true);
  expect(isCatalogueGridSection(section('beauty-wellness'))).toBe(false);
  expect(isCatalogueGridSection(section('learning'))).toBe(false);
});

test.each(['household-help', 'home-repairs', 'home-other'])(
  'HSC-03 ON keeps parentless %s services in an explicit fallback section',
  (vertical) => {
    const verticals = groupVerticals([
      category('uncategorized-service', vertical, 10, { parent_id: null, archetype: 'inspect_quote' }),
    ]);

    expect(buildCatalogueSections(verticals, true).map((section) => [
      section.label,
      section.categories.map((item) => item.slug),
    ])).toEqual([['Other home services', ['uncategorized-service']]]);
  },
);

test('HSC-03 ON keeps visible services whose parent group is missing in the fallback section', () => {
  const catalogue = normaliseCatalogue([
    category('service-with-missing-parent', 'home-repairs', 10, {
      parent_id: 'unreturned-group',
      archetype: 'inspect_quote',
    }),
  ]);

  expect(buildCatalogueSections(catalogue.verticals, true).map((section) => [
    section.label,
    section.categories.map((item) => item.slug),
  ])).toEqual([['Other home services', ['service-with-missing-parent']]]);
});

test('HSC-03 OFF preserves the legacy family label and flat category list', () => {
  const catalogue = normaliseCatalogue([
    category('electrician', 'home-repairs', 10, { parent_id: 'legacy-group' }),
    category('plumber', 'home-repairs', 20, { parent_id: 'legacy-group' }),
  ]);

  expect(groupCatalogueFamilies(catalogue.verticals)).toEqual([
    { slug: 'home', label: 'Home & vehicle services', verticalSlugs: ['home-repairs'] },
  ]);
  expect(buildCatalogueSections(catalogue.verticals, false).map((section) => [
    section.label,
    section.categories.map((item) => item.slug),
  ])).toEqual([['Home repairs', ['electrician', 'plumber']]]);
});

test('HSC-03 maps the expanded home-service verticals without claiming other verticals', () => {
  const homeSlugs = ['household-help', 'home-repairs', 'home-other', 'cleaning', 'auto'];
  const verticals = groupVerticals([
    ...homeSlugs.map((slug, index) => category(`group-${slug}`, slug, index + 1, {
      name: slug,
      archetype: null as never,
    })),
    category('unknown', 'specialist-services', 20),
  ]);

  expect(groupCatalogueFamilies(verticals)).toEqual([
    { slug: 'home', label: 'Home services', verticalSlugs: homeSlugs },
    { slug: 'more', label: 'More services', verticalSlugs: ['specialist-services'] },
  ]);
});

test('HSC-03 omits parent groups that have no serviceable children', () => {
  const parent = category('group-household', 'household-help', 1, {
    name: 'Household help',
    archetype: null as never,
  });

  expect(buildCatalogueSections(groupVerticals([parent]), true)).toEqual([]);
});

test('HSC-03 provides icon mappings for every seeded home-service category slug', () => {
  const seededSlugs = [
    'household-help', 'home-repairs', 'home-other', 'house-cleaning', 'deep-cleaning',
    'bathroom-cleaning', 'kitchen-cleaning', 'sofa-carpet-cleaning', 'full-house-cleaning',
    'dishwashing', 'laundry-ironing', 'cooking-meal-prep', 'daily-cook', 'part-time-cook',
    'full-time-cook', 'maid-household-helper', 'electrician', 'plumber', 'carpenter',
    'painter', 'ac-repair', 'ac-servicing', 'appliance-repair', 'fridge-washing-machine-repair',
    'ro-water-purifier-service', 'pest-control', 'water-tank-cleaning', 'appliance-installation',
    'gardening', 'packers-movers', 'home-sanitisation', 'babysitting', 'elderly-assistance',
  ];

  expect(seededSlugs.filter((slug) => !CATEGORY_SLUG_TO_ICON[slug])).toEqual([]);
});

test('normalises flat and vertical catalogue payloads without a fixed category count', () => {
  const result = normaliseCatalogue([
    { vertical: 'beauty', slug: 'beauty', categories: [category('salon', 'beauty', 2)] },
    category('plumber', 'home-repairs', 1),
    category('inactive', 'home-repairs', 0, { active: false }),
  ]);
  expect(result.categories.map((item) => item.slug)).toEqual(['plumber', 'salon']);
  expect(result.verticals.map((item) => item.slug)).toEqual(['home-repairs', 'beauty']);
});

test('groups server-returned categories by vertical', () => {
  const groups = groupVerticals([category('one', 'events', 2), category('two', 'events', 3), category('three', 'care', 1)]);
  expect(groups.map((group) => [group.slug, group.categories.length])).toEqual([['care', 1], ['events', 2]]);
});

test('maps existing verticals to customer-facing service families without dropping unknown verticals', () => {
  const verticals = groupVerticals([
    category('plumber', 'home-repairs', 1),
    category('mechanic', 'auto', 2),
    category('creator', 'creators', 3),
    category('photographer', 'photo-video', 4),
    category('tutor', 'learning', 5),
    category('specialist', 'new-market', 6),
  ]);

  expect(groupCatalogueFamilies(verticals).map((family) => [family.slug, family.label, family.verticalSlugs])).toEqual([
    ['home', 'Home & vehicle services', ['home-repairs', 'auto']],
    ['creative-events', 'Creators & events', ['creators', 'photo-video']],
    ['learning', 'Learning & sessions', ['learning']],
    ['more', 'More services', ['new-market']],
  ]);
});

test('unsupported schema keywords block rather than silently hide fields', () => {
  expect(validateSchema({ type: 'object', properties: {}, oneOf: [] })).toEqual([
    { path: '$', message: 'Unsupported keyword: oneOf' },
  ]);
});

test('validates server grammar and required values including multi-select bounds', () => {
  const schema = {
    type: 'object',
    properties: {
      guests: { type: 'integer', minimum: 10, maximum: 100 },
      cuisines: { type: 'array', items: { type: 'string', enum: ['veg', 'vegan'] }, minItems: 1, maxItems: 2, uniqueItems: true },
    },
    required: ['guests', 'cuisines'],
  };
  expect(validateValues(schema, { guests: 5, cuisines: [] })).toEqual(expect.arrayContaining([
    { path: 'guests', message: 'Minimum is 10' },
    { path: 'cuisines', message: 'Required' },
  ]));
  expect(validateValues(schema, { guests: 50, cuisines: ['veg', 'unknown'] })).toEqual([
    { path: 'cuisines', message: 'Contains an unsupported value' },
  ]);
});

test('fixed packages expose server price and exact quantity duration', () => {
  const item = {
    price_type: 'fixed' as const, price: 25000, price_min: 25000, price_max: 25000,
    unit: 'session' as const, duration_min: 45,
  };
  expect(canPayInstantly(item as never)).toBe(true);
  expect(packageTotal(item as never, 4)).toBe(100000);
  expect(packageDuration(item as never, 4)).toBe(180);
  expect(packagePrice(item)).toEqual({ type: 'fixed', amount: 25000, label: 'fixed' });
});

test('quote and range packages never become instant payments', () => {
  expect(canPayInstantly({ price_type: 'quote', price: null, price_min: null } as never)).toBe(false);
  expect(packagePrice({ price_type: 'range', price: null, price_min: 10000, price_max: 20000 })).toEqual({
    type: 'range', amount: 10000, label: 'range',
  });
});
