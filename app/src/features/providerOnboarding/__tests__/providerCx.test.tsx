import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ReactElement } from 'react';

const mockFlags: Record<string, boolean> = { oorva_brand: true, oorva_cx_provider: true, review_replies: true };
const mockOnboarding: { current: unknown } = { current: null };

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useContext: () => null,
    useEffect: jest.fn(),
    useState: (initial: unknown) => [typeof initial === 'function' ? (initial as () => unknown)() : initial, jest.fn()],
  };
});
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('expo-linking', () => ({ createURL: (path: string) => `https://example.test${path}` }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), dismissTo: jest.fn(), push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({}),
}));
jest.mock('react-native', () => ({
  Pressable: 'Pressable',
  Share: { share: jest.fn() },
  Switch: 'Switch',
  View: 'View',
}));
jest.mock('../../../components/ui', () => ({
  Avatar: 'Avatar',
  Badge: 'Badge',
  BottomSheet: 'BottomSheet',
  Button: 'Button',
  Card: 'Card',
  Chip: 'Chip',
  ErrorState: 'ErrorState',
  FullScreenLoader: 'FullScreenLoader',
  Header: 'Header',
  InlineAlert: 'InlineAlert',
  Input: 'Input',
  ListItem: 'ListItem',
  Screen: 'Screen',
  Text: 'Text',
  useConfirm: () => jest.fn(),
  useToast: () => jest.fn(),
}));
jest.mock('../../../theme', () => ({ useTheme: () => ({ colors: {}, spacing: {}, radii: {} }) }));
jest.mock('../../../lib/onboarding', () => ({ onboardingApi: {} }));
jest.mock('../../../lib/featureFlags', () => ({ useFeature: (key: string) => mockFlags[key] === true }));
jest.mock('../../../branding/useBrandIdentity', () => ({ useBrandIdentity: () => ({ displayName: 'Oorva' }) }));
jest.mock('../media', () => ({ pickDocument: jest.fn(), pickPhoto: jest.fn() }));
jest.mock('../useOnboardingData', () => ({ useOnboardingData: () => mockOnboarding.current }));
jest.mock('../BasicsSection', () => ({ BasicsSection: 'BasicsSection' }));
jest.mock('../ServicesSection', () => ({ ServicesSection: 'ServicesSection' }));
jest.mock('../AreaSection', () => ({ AreaSection: 'AreaSection' }));
jest.mock('../HoursSection', () => ({ HoursSection: 'HoursSection' }));
jest.mock('../PayoutSection', () => ({ PayoutSection: 'PayoutSection' }));

import ProviderProfileIndexScreen, { sectionStatus } from '../../identityScreens/ProviderProfileIndexScreen';
import { completeness } from '../../../lib/onboarding/completeness';
import type { CheckKey, GoLive } from '../../../lib/onboarding';
import { GoLiveStatusCard } from '../GoLiveStatusCard';
import { liveStatusLine, ReviewSection } from '../ReviewSection';

type El = ReactElement<Record<string, any>>;

const REQUIRED: CheckKey[] = ['name', 'bio', 'services', 'area', 'hours', 'payout'];
const ALL_KEYS: CheckKey[] = ['name', 'photo', 'bio', 'languages', 'services', 'specialisations', 'area', 'hours', 'portfolio', 'payout'];

function checksWith(missing: CheckKey[]) {
  return ALL_KEYS.map((key) => ({ key, required: REQUIRED.includes(key), ok: !missing.includes(key) }));
}

function dataFor(missing: CheckKey[], goLive: GoLive, submitted: boolean) {
  return {
    state: {
      provider: { id: 'p1', paused: false, deactivated_at: null, base_area: 'Madhapur', city: 'Hyderabad', submitted_at: submitted ? '2026-11-27T00:00:00Z' : null, terms_version: 'v1' },
      profile: { full_name: 'Kiran', avatar_url: null },
      payout: null,
      documents: [],
      availability: [],
      time_off: [],
      portfolio: [],
      checks: checksWith(missing),
      go_live: goLive,
      terms_version: 'v1',
    },
    docTypes: [],
    categories: [],
    services: [],
    skills: [],
  };
}

// Draft provider: 2 required (services, payout) and 4 recommended items open.
const DRAFT = dataFor(['services', 'payout', 'photo', 'languages', 'specialisations', 'portfolio'], { state: 'draft', reasons: [], paused: false }, false);
// Live provider: all required done, only the photo is open.
const LIVE = dataFor(['photo'], { state: 'live', reasons: [], paused: false }, true);

function setOnboarding(data: unknown, status = 'ready') {
  mockOnboarding.current = { data, error: null, readState: { status, refreshing: false }, reload: jest.fn() };
}

function walk(node: unknown, visit: (el: El) => void): void {
  if (Array.isArray(node)) return node.forEach((child) => walk(child, visit));
  if (!node || typeof node !== 'object') return;
  const el = node as El;
  visit(el);
  walk(el.props?.children, visit);
}

function find(tree: unknown, type: unknown): El[] {
  const found: El[] = [];
  walk(tree, (el) => {
    if (el.type === type) found.push(el);
  });
  return found;
}

function textOf(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return textOf((node as El).props?.children);
}

function texts(tree: unknown): string[] {
  return find(tree, 'Text').map((el) => textOf(el));
}

function hub() {
  return ProviderProfileIndexScreen() as El;
}

beforeEach(() => {
  mockFlags.oorva_brand = true;
  mockFlags.oorva_cx_provider = true;
  mockFlags.review_replies = true;
});

describe('WP-CX3 oorva_cx_provider is ON by default (Oorva is final)', () => {
  it('registers the switch enabled in migration 0157 and renders the grouped hub with only the parent on', () => {
    const sql = readFileSync(resolve(__dirname, '../../../../../supabase/migrations/0157_cx_switches.sql'), 'utf8');
    expect(sql).toMatch(/\('oorva_cx_provider',\s*true,/);
    setOnboarding(DRAFT);
    expect(texts(hub())).toContain('Set up to go live');
  });
});

describe('WP-CX3 provider profile hub (G-01, G-02)', () => {
  it('orders header status, set up to go live, grow your profile, then manage, with labelled uncut rows', () => {
    setOnboarding(DRAFT);
    const tree = hub();
    const all = texts(tree);
    const order = ['Not live — 2 required steps left', 'Set up to go live', 'Grow your profile', 'Manage'].map((label) => all.indexOf(label));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);

    const rows = find(tree, 'ListItem');
    const titles = rows.map((row) => row.props.title);
    expect(titles.slice(0, 4)).toEqual(['Add a service', 'Add your payout account', 'Review & submit', '4 done']);
    const setupRows = rows.slice(0, 3);
    for (const row of setupRows) {
      expect(row.props.cx).toBe(true);
      expect(row.props.subtitleLines).toBe(4);
      expect(row.props.right.props.label).toBe('Required');
    }
    expect(setupRows[0]!.props.subtitle).toBe('Add at least one service with your visit fee and labour rate.');

    const about = rows.find((row) => row.props.title === 'About you')!;
    expect(about.props.right.props.label).toBe('Recommended');
    expect(about.props.subtitle).toBe('Add a clear photo of your face. Customers see it before they book.');
    expect(about.props.subtitleLines).toBe(4);
    expect(rows.find((row) => row.props.title === 'Service area')!.props.right.props.label).toBe('Done');
    expect(rows.find((row) => row.props.title === 'Payouts & verification')!.props.right.props.label).toBe('Required');
    expect(rows.map((row) => row.props.title)).toEqual(expect.arrayContaining(['About you', 'Services & skills', 'Service area', 'Working hours & time off', 'Links, work photos & documents', 'Payouts & verification', 'Reviews']));
  });

  it('keeps preview, share, holiday mode and the confirmed deactivation reachable, destructive last', () => {
    setOnboarding(DRAFT);
    const tree = hub();
    const buttons = find(tree, 'Button').map((button) => button.props.title);
    expect(buttons).toEqual(['Preview', 'Share profile', 'Deactivate provider account']);
    expect(find(tree, 'Switch')).toHaveLength(1);
    expect(texts(tree)).toContain('Profile strength');
  });

  it('shows one live statement and drops the repeated status card for a live provider', () => {
    setOnboarding(LIVE);
    const tree = hub();
    expect(texts(tree)).toContain('Live — 1 recommended step left');
    expect(find(tree, GoLiveStatusCard)).toHaveLength(0);
    expect(find(tree, 'ListItem')[0]!.props.title).toBe('6 done');
  });

  it('keeps the status card for a provider that is not live', () => {
    setOnboarding(DRAFT);
    expect(find(hub(), GoLiveStatusCard)).toHaveLength(1);
  });

  it.each([
    { oorva_brand: true, oorva_cx_provider: false },
    { oorva_brand: false, oorva_cx_provider: true },
    { oorva_brand: false, oorva_cx_provider: false },
  ])('renders the previous layout when the gate is off (%j)', (flags) => {
    Object.assign(mockFlags, flags);
    setOnboarding(DRAFT);
    const tree = hub();
    const all = texts(tree);
    expect(all).toEqual(expect.arrayContaining(['Profile strength', 'Holiday mode']));
    expect(all).not.toContain('Set up to go live');
    expect(all).not.toContain('Grow your profile');
    expect(find(tree, 'Badge')).toHaveLength(0);
    expect(find(tree, GoLiveStatusCard)).toHaveLength(1);
    const rows = find(tree, 'ListItem');
    expect(rows.every((row) => row.props.cx === undefined && row.props.subtitleLines === undefined)).toBe(true);
    expect(rows.map((row) => row.props.title)).not.toContain('Reviews');
    expect(rows.filter((row) => row.props.value === 'To do').map((row) => row.props.title)).toEqual(['About you', 'Services & skills', 'Payouts & verification', 'Review & submit']);
    expect(find(tree, 'Button').map((button) => button.props.title)).toEqual(['Preview', 'Share profile', 'Deactivate provider account']);
    expect(find(tree, 'Button').every((button) => button.props.cx === undefined)).toBe(true);
  });

  it('shows the Reviews row only when review_replies is on', () => {
    setOnboarding(LIVE);
    mockFlags.review_replies = false;
    expect(find(hub(), 'ListItem').map((row) => row.props.title)).not.toContain('Reviews');
  });

  it('derives each section state from completeness() and stepDone()', () => {
    const state = DRAFT.state as never;
    const c = completeness(DRAFT.state.checks);
    expect(sectionStatus('services', state, c)).toMatchObject({ kind: 'required', requiredCount: 1 });
    expect(sectionStatus('basics', state, c).kind).toBe('recommended');
    expect(sectionStatus('area', state, c).kind).toBe('done');
    expect(sectionStatus('review', state, c).kind).toBe('required');
    expect(sectionStatus('review', LIVE.state as never, completeness(LIVE.state.checks)).kind).toBe('done');
  });
});

describe('WP-CX3 onboarding review shows one live statement (G-03)', () => {
  const render = (data: typeof DRAFT) => ReviewSection({ data: data as never, reload: jest.fn(), header: null, mode: 'edit', onDone: jest.fn(), onBack: jest.fn(), onJump: jest.fn() } as never) as El;

  it('replaces "You are live" beside "required left" with a single statement consistent with the count', () => {
    const live = render(LIVE);
    const liveTexts = texts(live);
    expect(liveTexts).toContain('Live — 1 recommended step left');
    expect(liveTexts).not.toContain('You are live');
    expect(liveTexts.some((line) => /required left|Ready to submit/.test(line))).toBe(false);
    expect(find(live, GoLiveStatusCard)).toHaveLength(0);

    const draft = texts(render(DRAFT));
    expect(draft).toContain('Not live — 2 required steps left');
    expect(draft.some((line) => /required left|Ready to submit/.test(line))).toBe(false);
  });

  it('keeps the previous summary and status card when the gate is off', () => {
    mockFlags.oorva_cx_provider = false;
    const live = render(LIVE);
    expect(find(live, GoLiveStatusCard)).toHaveLength(1);
    expect(texts(live)).toContain('Ready to submit');
    expect(texts(render(DRAFT))).toContain('2 required left');
  });

  it('words the statement from the go-live state and completeness() counts only', () => {
    const none = completeness(checksWith([]));
    const twoRequired = completeness(checksWith(['services', 'payout']));
    const oneRecommended = completeness(checksWith(['photo']));
    const draft: GoLive = { state: 'draft', reasons: [], paused: false };
    expect(liveStatusLine(draft, twoRequired)).toBe('Not live — 2 required steps left');
    expect(liveStatusLine(draft, none)).toBe('Not live — ready to submit');
    expect(liveStatusLine({ ...draft, state: 'under_review' }, none)).toBe('Not live — under review');
    expect(liveStatusLine({ ...draft, state: 'live' }, oneRecommended)).toBe('Live — 1 recommended step left');
    expect(liveStatusLine({ ...draft, state: 'live' }, none)).toBe('Live — all steps done');
  });
});
