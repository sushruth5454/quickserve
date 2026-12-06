import type { ServicePackage } from '../../lib/types';

const mockRuntime = { flagsOn: [] as string[] };

jest.mock('react-native', () => ({ View: 'View' }));
jest.mock('../ui', () => ({
  Card: 'Card',
  Chip: 'Chip',
  Text: 'Text',
}));
jest.mock('../../lib/featureFlags', () => ({
  useAppFeatureFlags: () => ({ isOn: (key: string) => mockRuntime.flagsOn.includes(key) }),
}));
jest.mock('../../theme', () => ({
  useTheme: () => ({ spacing: { xs: 4, sm: 8, md: 16 } }),
}));

const { ProviderServicePackages } = require('../ProviderServicePackages') as typeof import('../ProviderServicePackages');

type Node = { type?: unknown; props?: { label?: unknown; children?: unknown } } | string | number | boolean | null | undefined | Node[];

function chipLabels(node: Node): string[] {
  if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') return [];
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
  title: 'Monthly shoot',
  description: null,
  price_type: 'fixed',
  price: 1000,
  unit: 'session',
  active: true,
  deliverables: [],
  turnaround_days: 0,
  revisions_included: 0,
  raw_files_included: false,
  travel_included_km: 0,
  usage_rights: { paid_ads_days: 0, exclusivity_days: 0 },
  inclusions: ['Source files', 'Captions'],
  exclusions: ['Travel', 'Props'],
} as unknown as ServicePackage;

function render(flagsOn: string[]) {
  mockRuntime.flagsOn = flagsOn;
  return ProviderServicePackages({ packages: [pkg] });
}

describe('ProviderServicePackages CX discovery', () => {
  it('hides zero chips and lists inclusions and exclusions when brand and cx discovery are ON', () => {
    const tree = render(['oorva_brand', 'oorva_cx_discovery']);
    const chips = chipLabels(tree);
    expect(chips).not.toContain('0 revisions');
    expect(chips.some((label) => label.includes('0 day turnaround'))).toBe(false);
    const texts = textsOf(tree);
    expect(texts).toEqual(expect.arrayContaining(['Source files', 'Captions', 'Travel', 'Props']));
    expect(texts.some((text) => text.startsWith('Includes: '))).toBe(false);
  });

  it('keeps zero chips and comma-separated lines when oorva_cx_discovery is OFF', () => {
    const tree = render(['oorva_brand']);
    const chips = chipLabels(tree);
    expect(chips).toContain('0 revisions');
    expect(chips).toContain('0 day turnaround');
    expect(textsOf(tree).join('')).toContain('Includes: Source files, Captions');
  });
});
