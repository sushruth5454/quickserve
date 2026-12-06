import type { ServicePackage } from '../../../../lib/types';

const mockRuntime = { flagsOn: [] as string[] };

jest.mock('react-native', () => ({ Pressable: 'Pressable', View: 'View' }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('../../../../components/ui', () => ({
  Badge: 'Badge',
  Card: 'Card',
  Chip: 'Chip',
  Text: 'Text',
}));
jest.mock('../../../../lib/featureFlags', () => ({
  useAppFeatureFlags: () => ({ isOn: (key: string) => mockRuntime.flagsOn.includes(key) }),
}));
jest.mock('../../../../theme', () => ({
  useTheme: () => ({
    spacing: { xs: 4, sm: 8, md: 16 },
    colors: { star: 'star' },
  }),
}));
jest.mock('../packageModel', () => ({ packageDisplayPrice: () => 'PRICE' }));

const { PackageCard } = require('../PackageCard') as typeof import('../PackageCard');

type Node = { type?: unknown; props?: { label?: unknown; children?: unknown } } | string | number | boolean | null | undefined | Node[];

function chipLabels(node: Node): string[] {
  if (node == null || typeof node === 'boolean') return [];
  if (typeof node === 'string' || typeof node === 'number') return [];
  if (Array.isArray(node)) return node.flatMap(chipLabels);
  const own = node.type === 'Chip' && typeof node.props?.label === 'string' ? [node.props.label] : [];
  return [...own, ...chipLabels(node.props?.children as Node)];
}

function textsOf(node: Node): string[] {
  if (node == null || typeof node === 'boolean') return [];
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (Array.isArray(node)) return node.flatMap(textsOf);
  return textsOf(node.props?.children as Node);
}

const pkg = {
  id: 'p1',
  title: 'Reel package',
  description: null,
  price_type: 'fixed',
  price: 1000,
  unit: 'session',
  duration_min: null,
  turnaround_days: 0,
  revisions_included: 0,
  travel_included_km: 0,
  raw_files_included: false,
  usage_rights: { paid_ads_days: 0, exclusivity_days: 0 },
  deliverables: [],
  inclusions: ['Source files', 'Captions'],
  exclusions: ['Travel'],
  active: true,
} as unknown as ServicePackage;

function render(flagsOn: string[]) {
  mockRuntime.flagsOn = flagsOn;
  return PackageCard({ servicePackage: pkg, providerName: 'Asha' });
}

describe('PackageCard CX discovery chips', () => {
  it('hides zero revisions and zero day delivery when brand and cx discovery are ON', () => {
    const chips = chipLabels(render(['oorva_brand', 'oorva_cx_discovery']));
    expect(chips).not.toContain('0 revisions');
    expect(chips.some((label) => label.includes('0 day delivery'))).toBe(false);
    expect(textsOf(render(['oorva_brand', 'oorva_cx_discovery']))).toEqual(expect.arrayContaining(['Source files', 'Captions', 'Travel']));
  });

  it('keeps zero chips when oorva_cx_discovery is OFF', () => {
    const chips = chipLabels(render(['oorva_brand']));
    expect(chips).toContain('0 revisions');
    expect(chips).toContain('0 day delivery');
  });

  it('keeps zero chips when oorva_brand is OFF even if cx discovery is ON', () => {
    const chips = chipLabels(render(['oorva_cx_discovery']));
    expect(chips).toContain('0 revisions');
    expect(chips).toContain('0 day delivery');
  });
});
