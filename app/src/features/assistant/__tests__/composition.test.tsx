import type React from 'react';

type Hook =
  | { kind: 'state'; value: unknown }
  | { kind: 'ref'; value: { current: unknown } }
  | { kind: 'memo'; value: unknown; deps: readonly unknown[] | undefined };

const mockRuntime: {
  hookIndex: number;
  hooks: Hook[];
  flags: Record<string, unknown>;
  params: Record<string, string | undefined>;
  identityContexts: string[];
  collectEffects: boolean;
  effects: Array<() => void | (() => void)>;
} = {
  hookIndex: 0,
  hooks: [],
  flags: { ai_assistant: true, oorva_brand: false, oorva_external_brand: false, oorva_ai_ux: false, archetypes: {} },
  params: {},
  identityContexts: [],
  collectEffects: false,
  effects: [],
};

const mockRouter = { back: jest.fn(), canGoBack: jest.fn(() => true), push: jest.fn(), replace: jest.fn() };
const mockSendToAssistant = jest.fn();
const mockListConversations = jest.fn();
const mockLoadConversation = jest.fn();
const mockThemeFor = (variant: string) => {
  const base = {
    colors: new Proxy(
      { onPrimary: `on-primary-${variant}`, primary: `primary-${variant}`, primaryPressed: `primary-pressed-${variant}` },
      { get: (target, key: PropertyKey) => target[key as keyof typeof target] ?? `color-${String(key)}-${variant}` },
    ),
    radii: { md: 12, pill: 999 },
    spacing: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 40 },
  };
  return new Proxy(base, {
    get: (target, key: PropertyKey) =>
      key === 'fontFamily' ? { regular: `test-font-${variant}` } : target[key as keyof typeof target],
  });
};
let mockTheme = mockThemeFor('light');
const mockSameDeps = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) =>
  a === b || (!!a && !!b && a.length === b.length && a.every((value, index) => Object.is(value, b[index])));

jest.mock('react', () => {
  const actual = jest.requireActual<typeof import('react')>('react');
  return {
    ...actual,
    useCallback: (callback: unknown, deps: readonly unknown[]) => {
      const index = mockRuntime.hookIndex++;
      const previous = mockRuntime.hooks[index];
      if (previous?.kind === 'memo' && mockSameDeps(previous.deps, deps)) return previous.value;
      mockRuntime.hooks[index] = { kind: 'memo', value: callback, deps };
      return callback;
    },
    useEffect: (effect: () => void | (() => void)) => {
      mockRuntime.hookIndex++;
      if (mockRuntime.collectEffects) mockRuntime.effects.push(effect);
    },
    useMemo: (factory: () => unknown, deps: readonly unknown[]) => {
      const index = mockRuntime.hookIndex++;
      const previous = mockRuntime.hooks[index];
      if (previous?.kind === 'memo' && mockSameDeps(previous.deps, deps)) return previous.value;
      const mockMemoValue = factory();
      mockRuntime.hooks[index] = { kind: 'memo', value: mockMemoValue, deps };
      return mockMemoValue;
    },
    useRef: (initial: unknown) => {
      const index = mockRuntime.hookIndex++;
      const previous = mockRuntime.hooks[index];
      if (previous?.kind === 'ref') return previous.value;
      const mockRefValue = { current: initial };
      mockRuntime.hooks[index] = { kind: 'ref', value: mockRefValue };
      return mockRefValue;
    },
    useState: (initial: unknown) => {
      const index = mockRuntime.hookIndex++;
      const previous = mockRuntime.hooks[index];
      if (previous?.kind !== 'state') {
        mockRuntime.hooks[index] = {
          kind: 'state',
          value: typeof initial === 'function' ? (initial as () => unknown)() : initial,
        };
      }
      return [
        (mockRuntime.hooks[index] as Extract<Hook, { kind: 'state' }>).value,
        (next: unknown) => {
          const current = mockRuntime.hooks[index] as Extract<Hook, { kind: 'state' }>;
          current.value = typeof next === 'function' ? (next as (mockPrevious: unknown) => unknown)(current.value) : next;
        },
      ];
    },
  };
});

jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Linking: { openSettings: jest.fn(), openURL: jest.fn() },
  Platform: { OS: 'web' },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  TextInput: 'TextInput',
  View: 'View',
}));
jest.mock('../../../components/CategoryIcon', () => ({
  CategoryIcon: 'CategoryIcon',
  iconForSlug: () => 'home',
}));
jest.mock('../../../components/ProviderCard', () => ({
  skillLabel: { certified: 'Certified', expert: 'Expert', skilled: 'Skilled' },
}));
jest.mock('../../../lib/money', () => ({ formatINR: (amount: number) => `₹${amount}` }));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  FadeInDown: { duration: () => undefined },
  cancelAnimation: jest.fn(),
  useAnimatedStyle: (factory: () => unknown) => factory(),
  useReducedMotion: () => false,
  useSharedValue: (mockSharedValue: unknown) => ({ value: mockSharedValue }),
  withRepeat: (mockRepeated: unknown) => mockRepeated,
  withTiming: (mockTimed: unknown) => mockTimed,
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('expo-image-picker', () => ({
  launchCameraAsync: jest.fn(async () => ({ canceled: false, assets: [{ base64: 'cGhvdG8=', uri: 'photo://new', mimeType: 'image/jpeg' }] })),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ base64: 'cGhvdG8=', uri: 'photo://new', mimeType: 'image/jpeg' }] })),
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock('expo-image-manipulator', () => ({
  ImageManipulator: {
    manipulate: () => ({
      resize: jest.fn(),
      renderAsync: async () => ({
        saveAsync: async () => ({ uri: 'photo://new', width: 800, height: 600, base64: 'cGhvdG8=' }),
      }),
    }),
  },
  SaveFormat: { JPEG: 'jpeg' },
}));
jest.mock('expo-router', () => ({
  router: mockRouter,
  useLocalSearchParams: () => mockRuntime.params,
}));
jest.mock('../../../components/ui', () => ({
  Avatar: 'Avatar',
  Badge: 'Badge',
  Button: 'Button',
  Card: 'Card',
  Divider: 'Divider',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  Header: 'Header',
  IconButton: 'IconButton',
  InlineAlert: 'InlineAlert',
  Screen: 'Screen',
  Skeleton: 'Skeleton',
  Text: 'Text',
  useToast: () => jest.fn(),
}));
jest.mock('../../../components/assistant/AssistantCards', () => ({
  DiagnosisCardView: 'DiagnosisCardView',
  DraftCardView: 'DraftCardView',
  EstimateCardView: 'EstimateCardView',
  OORVA_ASSISTANT_BRAND_COPY: { displayName: 'Oorva', tagline: 'Your world, closer.' },
  ProvidersCardView: 'ProvidersCardView',
  SafetyCardView: 'SafetyCardView',
}));
jest.mock('../../../components/assistant/ChatBits', () => ({
  AssistantAvatar: 'AssistantAvatar',
  AssistantBubble: 'AssistantBubble',
  FeedbackBar: 'FeedbackBar',
  HandoffCard: 'HandoffCard',
  QuickReplies: 'QuickReplies',
  StarterList: 'StarterList',
  UserBubble: 'UserBubble',
}));
jest.mock('../../../components/assistant/Composer', () => ({ Composer: 'Composer' }));
jest.mock('../../../components/assistant/ProgressSteps', () => ({ ProgressSteps: 'ProgressSteps' }));
jest.mock('../../../components/assistant/VoicePreview', () => ({ VoicePreview: 'VoicePreview' }));
jest.mock('../../../branding/useBrandIdentity', () => ({
  useBrandIdentity: (context: string) => {
    mockRuntime.identityContexts.push(context);
    const branded = mockRuntime.flags.oorva_brand === true;
    return {
      displayName: branded ? 'Oorva' : 'QuickServe',
      tagline: branded ? 'Your world, closer.' : null,
      source: branded ? 'bundled' : 'legacy',
    };
  },
}));
jest.mock('../../../lib/featureFlags', () => {
  const { isFeatureOn } = jest.requireActual<typeof import('../../../lib/featureFlagModel')>(
    '../../../lib/featureFlagModel',
  );
  return {
    useAppFeatureFlags: () => ({
      ...mockRuntime.flags,
      isOn: (key: string) => isFeatureOn(mockRuntime.flags, key),
    }),
  };
});
jest.mock('../../../theme', () => ({ useTheme: () => mockTheme }));
jest.mock('../../../i18n', () => ({ useT: () => (key: string) => key }));
jest.mock('../../../lib/analytics', () => ({ track: jest.fn() }));
jest.mock('../../../lib/api', () => ({
  getMyProfile: jest.fn(async () => null),
  getProviderService: jest.fn(),
  listMyBookings: jest.fn(async () => []),
}));
jest.mock('../../../lib/assistant/client', () => ({
  AssistantError: class AssistantError extends Error {
    code: string;
    kind: string;
    requestId: string | null;
    messageSource: string;
    constructor(
      message: string,
      code: string,
      kind: string,
      requestId: string | null = null,
      messageSource = 'fixed',
    ) {
      super(message);
      this.code = code;
      this.kind = kind;
      this.requestId = requestId;
      this.messageSource = messageSource;
    }
  },
  sendToAssistant: (...args: unknown[]) => mockSendToAssistant(...args),
  transcribeVoice: jest.fn(),
}));
jest.mock('../../../lib/assistant/history', () => ({
  HISTORY_LIMIT: 20,
  listConversations: (...args: unknown[]) => mockListConversations(...args),
  loadConversation: (...args: unknown[]) => mockLoadConversation(...args),
  photoUrl: jest.fn(),
  setFeedback: jest.fn(),
}));
jest.mock('../../../lib/errors', () => ({ friendlyError: () => ({ key: '' }) }));
jest.mock('../../../features/ai/imagePrivacy', () => ({ visualPiiRedactionReady: true }));
jest.mock('../../../lib/assistant/prefill', () => ({
  isServiceBookingEnabled: () => true,
  resolveServiceBookingEntry: () => ({ kind: 'unavailable' }),
}));
jest.mock('../../../lib/assistant/progress', () => ({
  applyStage: (rows: unknown[]) => rows,
  progressSummary: () => 'Done',
  stageLabel: (key: string) => key,
  uiLanguage: () => 'en',
  uiText: () => 'Working',
}));
jest.mock('../../../lib/assistant/speech', () => ({ speak: jest.fn(), stopSpeaking: jest.fn() }));
jest.mock('../../../lib/assistant/suggestions', () => ({ starterPrompts: () => [] }));
jest.mock('../../../lib/config', () => ({ aiAssistantEnabled: true, isDemoMode: false }));
jest.mock('../../../lib/locationContext', () => ({
  useSelectedLocation: () => ({
    location: { area: 'Madhapur', city: 'Hyderabad', lat: 17.4, lng: 78.4, addressId: null },
  }),
}));
jest.mock('../../../lib/locationModel', () => ({ locationTitle: () => 'Madhapur, Hyderabad' }));

const ReactRuntime = require('react') as typeof import('react');
const { default: AssistantScreen } = require('../../platformScreens/AssistantScreen') as typeof import('../../platformScreens/AssistantScreen');
const { default: AssistantHistoryScreen } = require('../../platformScreens/AssistantHistoryScreen') as typeof import('../../platformScreens/AssistantHistoryScreen');
const { TextComposer } = require('../../../components/assistant/TextComposer') as typeof import('../../../components/assistant/TextComposer');
const { ProgressSteps: ActualProgressSteps } = jest.requireActual<typeof import('../../../components/assistant/ProgressSteps')>(
  '../../../components/assistant/ProgressSteps',
);
const ActualAssistantCards = jest.requireActual('../../../components/assistant/AssistantCards') as {
  EstimateCardView: (props: Record<string, unknown>) => React.ReactElement;
  ProvidersCardView: (props: Record<string, unknown>) => React.ReactElement;
  DraftCardView: (props: Record<string, unknown>) => React.ReactElement;
};
const OORVA_ASSISTANT_BRAND = { displayName: 'Oorva', tagline: 'Your world, closer.' } as const;
const { AssistantError: MockAssistantError } = require('../../../lib/assistant/client') as {
  AssistantError: new (
    message: string,
    code: string,
    kind: string,
    requestId?: string | null,
    messageSource?: 'server' | 'fallback' | 'fixed',
  ) => Error;
};
const { parseAssistantReply } = require('../../../lib/assistant/parse') as typeof import('../../../lib/assistant/parse');
const { HISTORY_LIMIT } = require('../../../lib/assistant/history') as typeof import('../../../lib/assistant/history');

function resetRuntime() {
  mockRuntime.hookIndex = 0;
  mockRuntime.hooks = [];
  mockRuntime.flags = { ai_assistant: true, oorva_brand: false, oorva_external_brand: false, oorva_ai_ux: false, archetypes: {} };
  mockRuntime.params = {};
  mockRuntime.identityContexts = [];
  mockRuntime.collectEffects = false;
  mockRuntime.effects = [];
  mockTheme = mockThemeFor('light');
  mockRouter.back.mockClear();
  mockRouter.canGoBack.mockClear().mockReturnValue(true);
  mockRouter.push.mockClear();
  mockRouter.replace.mockClear();
  mockSendToAssistant.mockClear();
  mockListConversations.mockReset().mockResolvedValue([]);
  mockLoadConversation.mockReset().mockResolvedValue([]);
}

function render<T>(screen: () => T): T {
  mockRuntime.hookIndex = 0;
  if (mockRuntime.collectEffects) mockRuntime.effects = [];
  return screen();
}

function runEffects() {
  const effects = mockRuntime.effects;
  mockRuntime.effects = [];
  effects.forEach((effect) => void effect());
}

async function settlePromises() {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function elements(node: unknown, type: unknown): Array<React.ReactElement<Record<string, any>>> {
  if (Array.isArray(node)) return node.flatMap((child) => elements(child, type));
  if (!ReactRuntime.isValidElement(node)) return [];
  const element = node as React.ReactElement<Record<string, any>>;
  return [
    ...(element.type === type ? [element] : []),
    ...elements(element.props.children, type),
    ...elements(element.props.header, type),
    ...elements(element.props.footer, type),
  ];
}

function renderActualComponents(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(renderActualComponents);
  if (!ReactRuntime.isValidElement(node)) return node;
  const element = node as React.ReactElement<Record<string, any>>;
  if (typeof element.type === 'function') {
    return renderActualComponents((element.type as (props: Record<string, any>) => unknown)(element.props));
  }
  return ReactRuntime.cloneElement(element, { children: renderActualComponents(element.props.children) });
}

function textContents(tree: unknown): string[] {
  const content = (value: unknown): string[] =>
    Array.isArray(value)
      ? value.flatMap(content)
      : typeof value === 'string' || typeof value === 'number'
        ? [String(value)]
        : [];
  return elements(tree, 'Text').flatMap((element) => content(element.props.children));
}

function siblingAfterAssistantText(
  node: unknown,
  targetText: string,
): React.ReactElement<Record<string, any>> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = siblingAfterAssistantText(child, targetText);
      if (found) return found;
    }
    return null;
  }
  if (!ReactRuntime.isValidElement(node)) return null;
  const element = node as React.ReactElement<Record<string, any>>;
  const children = Array.isArray(element.props.children) ? element.props.children : [element.props.children];
  const index = children.findIndex(
    (child) =>
      ReactRuntime.isValidElement(child) &&
      child.type === 'AssistantBubble' &&
      (child as React.ReactElement<Record<string, any>>).props.text === targetText,
  );
  if (index >= 0) {
    const next = children[index + 1];
    return ReactRuntime.isValidElement(next) ? (next as React.ReactElement<Record<string, any>>) : null;
  }
  for (const child of children) {
    const found = siblingAfterAssistantText(child, targetText);
    if (found) return found;
  }
  return null;
}

function cappedAssistantReply() {
  const note = 'Estimate note '.repeat(30);
  const reason = 'Provider reason '.repeat(12);
  const detail = 'Customer detail '.repeat(12);
  const reply = parseAssistantReply({
    reply_text: 'QuickServe appeared in the customer words; keep this answer unchanged.',
    user_turn: { voice: false, transcript_original: null, transcript_en: null, photo: true },
    cards: [
      {
        type: 'estimate',
        category_slug: 'ac-repair',
        category_name: 'AC Repair',
        visit_fee: { min: 100, median: 150, max: 200, count: 4 },
        typical_total: { low: 500, median: 700, high: 900, count: 10 },
        note,
      },
      {
        type: 'providers',
        category_slug: 'ac-repair',
        category_name: 'AC Repair',
        providers: [{
          provider_id: 'p-1',
          provider_service_id: 'ps-1',
          name: 'Ravi',
          visit_fee: 150,
          jobs_completed: 3,
          reason,
        }],
      },
      {
        type: 'draft',
        category_slug: 'ac-repair',
        category_name: 'AC Repair',
        provider: { provider_id: 'p-1', provider_service_id: 'ps-1', name: 'Ravi', visit_fee: 150 },
        brief: {
          issue_summary: 'AC not cooling',
          customer_reported: 'QuickServe appeared in the customer words',
          details: [detail],
        },
        description: 'AC not cooling',
        slot: { type: 'asap', label: 'As soon as possible' },
        address: { label: 'Home', area: 'Madhapur', city: 'Hyderabad' },
      },
    ],
  });
  return { reply, note: note.slice(0, 300), reason: reason.slice(0, 120), detail: detail.slice(0, 120) };
}

function parsedEstimateCard(categoryName: string, note: string) {
  const estimate = parseAssistantReply({
    reply_text: '',
    cards: [
      {
        type: 'estimate',
        category_slug: 'home-repair',
        category_name: categoryName,
        visit_fee: { min: 100, median: 150, max: 200, count: 4 },
        typical_total: { low: 500, median: 700, high: 900, count: 10 },
        note,
      },
    ],
  }).cards.find((card) => card.type === 'estimate');
  if (!estimate || estimate.type !== 'estimate') throw new Error('Expected estimate card');
  return estimate;
}

function assistantReplyWithText(replyText: string) {
  return parseAssistantReply({ reply_text: replyText, cards: [] });
}

describe('O36C assistant conversation and history composition', () => {
  beforeEach(resetRuntime);

  it('gates only the new conversation composition while identity remains controlled by oorva_brand', () => {
    mockRuntime.flags = { ai_assistant: true, oorva_brand: true, oorva_external_brand: true, oorva_ai_ux: false, archetypes: {} };
    const legacyLeaf = render(() => AssistantScreen());
    const legacyHeader = elements(legacyLeaf, 'Header')[0];
    expect(legacyHeader?.props.title).toBe('Oorva AI');
    expect(legacyHeader?.props.subtitle).toBe('Your world, closer.');
    expect(elements(legacyLeaf, 'Pressable').some((item) => item.props.testID === 'o36c-assistant-composition')).toBe(false);
    expect(mockRuntime.identityContexts).toContain('assistant');

    resetRuntime();
    mockRuntime.flags = { ai_assistant: true, oorva_brand: true, oorva_external_brand: true, oorva_ai_ux: true, archetypes: {} };
    const composed = render(() => AssistantScreen());
    const composedHeader = elements(composed, 'Header')[0];
    expect(composedHeader?.props.title).toBe('Oorva AI');
    expect(composedHeader?.props.subtitle).toBe('Your world, closer.');
    expect(elements(composed, 'Pressable').some((item) => item.props.testID === 'o36c-assistant-composition')).toBe(true);

    for (const flags of [
      { ai_assistant: true, oorva_brand: false, oorva_ai_ux: true, archetypes: {} },
      { ai_assistant: false, oorva_brand: true, oorva_external_brand: true, oorva_ai_ux: true, archetypes: {} },
    ]) {
      resetRuntime();
      mockRuntime.flags = flags;
      const tree = render(() => AssistantScreen());
      expect(elements(tree, 'Pressable').some((item) => item.props.testID === 'o36c-assistant-composition')).toBe(false);
    }
  });

  it('uses the parent brand for assistant identity while outbound copy remains dual-gated', () => {
    const cases: Array<{
      label: string;
      flags: Record<string, unknown>;
      assistantName: string;
      subtitle: string;
    }> = [
      {
        label: 'parent and external ON',
        flags: { ai_assistant: true, oorva_brand: true, oorva_external_brand: true, oorva_ai_ux: false },
        assistantName: 'Oorva AI',
        subtitle: 'Your world, closer.',
      },
      {
        label: 'parent ON and external OFF',
        flags: { ai_assistant: true, oorva_brand: true, oorva_external_brand: false, oorva_ai_ux: false },
        assistantName: 'Oorva AI',
        subtitle: "Describe the problem. I'll find the right pro.",
      },
      {
        label: 'parent OFF and external ON',
        flags: { ai_assistant: true, oorva_brand: false, oorva_external_brand: true, oorva_ai_ux: false },
        assistantName: 'QuickServe AI',
        subtitle: "Describe the problem. I'll find the right pro.",
      },
      {
        label: 'parent and external OFF',
        flags: { ai_assistant: true, oorva_brand: false, oorva_external_brand: false, oorva_ai_ux: false },
        assistantName: 'QuickServe AI',
        subtitle: "Describe the problem. I'll find the right pro.",
      },
      {
        label: 'external flag missing',
        flags: { ai_assistant: true, oorva_brand: true, oorva_ai_ux: false },
        assistantName: 'Oorva AI',
        subtitle: "Describe the problem. I'll find the right pro.",
      },
      {
        label: 'external flag malformed',
        flags: { ai_assistant: true, oorva_brand: true, oorva_external_brand: 'true', oorva_ai_ux: false },
        assistantName: 'Oorva AI',
        subtitle: "Describe the problem. I'll find the right pro.",
      },
    ];

    for (const testCase of cases) {
      resetRuntime();
      mockRuntime.flags = testCase.flags;
      const tree = render(() => AssistantScreen());
      const header = elements(tree, 'Header')[0];
      expect(header?.props.title).toBe(testCase.assistantName);
      expect(header?.props.subtitle).toBe(testCase.subtitle);
      expect(elements(header?.props.right, 'IconButton')[0]?.props.accessibilityLabel).toBe(
        testCase.assistantName === 'Oorva AI' ? 'Past conversations with Oorva AI' : 'Past conversations',
      );

      const composerName = elements(tree, 'Composer')[0]?.props.assistantName as string | undefined;
      expect(composerName).toBe(testCase.assistantName);
      const composerTree = render(() => TextComposer({ busy: false, onSend: jest.fn(), assistantName: composerName }));
      expect(elements(composerTree, 'TextInput')[0]?.props.accessibilityLabel).toBe(`Message ${testCase.assistantName}`);
    }
  });

  it('uses the approved Oorva disabled display only when both brand flags are effective', () => {
    const cases: Array<{
      label: string;
      flags: Record<string, unknown>;
      title: string;
      emptyTitle: string;
      emptyMessage: string;
    }> = [
      {
        label: 'external brand ON with parent ON and AI leaf OFF',
        flags: { ai_assistant: false, oorva_brand: true, oorva_external_brand: true, oorva_ai_ux: false },
        title: 'Oorva AI',
        emptyTitle: 'Oorva AI is not available right now.',
        emptyMessage: 'You can still book from the service list. Your world, closer.',
      },
      {
        label: 'external brand OFF',
        flags: { ai_assistant: false, oorva_brand: true, oorva_external_brand: false },
        title: 'Oorva AI',
        emptyTitle: 'Oorva AI is not available',
        emptyMessage: 'You can still find a pro and book from the service list.',
      },
      {
        label: 'brand parent OFF',
        flags: { ai_assistant: false, oorva_brand: false, oorva_external_brand: true },
        title: 'QuickServe AI',
        emptyTitle: 'QuickServe AI is not available',
        emptyMessage: 'You can still find a pro and book from the service list.',
      },
      {
        label: 'external flag missing',
        flags: { ai_assistant: false, oorva_brand: true },
        title: 'Oorva AI',
        emptyTitle: 'Oorva AI is not available',
        emptyMessage: 'You can still find a pro and book from the service list.',
      },
      {
        label: 'external flag malformed',
        flags: { ai_assistant: false, oorva_brand: true, oorva_external_brand: 'true' },
        title: 'Oorva AI',
        emptyTitle: 'Oorva AI is not available',
        emptyMessage: 'You can still find a pro and book from the service list.',
      },
    ];

    for (const testCase of cases) {
      resetRuntime();
      mockRuntime.flags = testCase.flags;
      const tree = render(() => AssistantScreen());
      expect(elements(tree, 'Header')[0]?.props.title).toBe(testCase.title);
      expect(elements(tree, 'EmptyState')[0]?.props.title).toBe(testCase.emptyTitle);
      expect(elements(tree, 'EmptyState')[0]?.props.message).toBe(testCase.emptyMessage);
    }
  });

  it('renders the separate approved tagline beside capped structured fields without rewriting them', () => {
    const { reply, note, reason, detail } = cappedAssistantReply();
    const estimate = reply.cards.find((card) => card.type === 'estimate');
    const providers = reply.cards.find((card) => card.type === 'providers');
    const draft = reply.cards.find((card) => card.type === 'draft');
    expect(estimate?.type).toBe('estimate');
    expect(providers?.type).toBe('providers');
    expect(draft?.type).toBe('draft');

    const estimateTree = renderActualComponents(ActualAssistantCards.EstimateCardView({
      card: estimate,
      outboundBrandCopy: OORVA_ASSISTANT_BRAND,
    }));
    const providerTree = renderActualComponents(ActualAssistantCards.ProvidersCardView({
      card: providers,
      onOpen: jest.fn(),
      onBook: jest.fn(),
      outboundBrandCopy: OORVA_ASSISTANT_BRAND,
    }));
    const draftTree = renderActualComponents(ActualAssistantCards.DraftCardView({
      card: draft,
      onReview: jest.fn(),
      outboundBrandCopy: OORVA_ASSISTANT_BRAND,
      showPhotoTagline: true,
    }));

    expect(textContents(estimateTree)).toContain(note);
    expect(textContents(estimateTree)).toContain(OORVA_ASSISTANT_BRAND.tagline);
    expect(textContents(providerTree)).toContain(reason);
    expect(textContents(providerTree)).toContain(OORVA_ASSISTANT_BRAND.tagline);
    expect(textContents(draftTree)).toContain('• ');
    expect(textContents(draftTree)).toContain(detail);
    expect(textContents(draftTree)).toContain(OORVA_ASSISTANT_BRAND.tagline);
    expect(estimate?.type === 'estimate' ? estimate.note : null).toBe(note);
    expect(providers?.type === 'providers' ? providers.providers[0]?.reason : null).toBe(reason);
    expect(draft?.type === 'draft' ? draft.brief?.details[0] : null).toBe(detail);
  });

  it('renders a separate Oorva identity when the capped dynamic estimate note may hide it', () => {
    const categoryName = `QuickServe ${'long category '.repeat(24)}`;
    const fullNote = `Based on 10 ${categoryName} jobs on Oorva in the last 180 days. The pro sends an itemised quote after inspecting.`;
    const estimate = parsedEstimateCard(categoryName, fullNote);
    const cappedNote = fullNote.slice(0, 300);
    expect(estimate.note).toBe(cappedNote);
    expect(estimate.note).toContain('QuickServe');
    expect(estimate.note).not.toContain('jobs on Oorva');
    expect(estimate.category_name).toBe(categoryName.slice(0, 60));

    const brandedTree = renderActualComponents(
      ActualAssistantCards.EstimateCardView({ card: estimate, outboundBrandCopy: OORVA_ASSISTANT_BRAND }),
    );
    const brandedText = textContents(brandedTree);
    expect(brandedText).toContain(cappedNote);
    expect(brandedText).toContain('Oorva');
    expect(brandedText).toContain(OORVA_ASSISTANT_BRAND.tagline);
    expect(brandedText.filter((text) => text === OORVA_ASSISTANT_BRAND.tagline)).toHaveLength(1);

    const legacyTree = renderActualComponents(
      ActualAssistantCards.EstimateCardView({ card: estimate, outboundBrandCopy: null }),
    );
    const legacyText = textContents(legacyTree);
    expect(legacyText).toContain(cappedNote);
    expect(legacyText).not.toContain('Oorva');
    expect(legacyText).not.toContain(OORVA_ASSISTANT_BRAND.tagline);
  });

  it('does not append a second tagline when a complete estimate note already ends with it', () => {
    const tagline = OORVA_ASSISTANT_BRAND.tagline;
    const note = `Based on 10 AC repair jobs on Oorva in the last 180 days. ${tagline}`;
    const estimate = parsedEstimateCard('AC repair', note);
    const tree = renderActualComponents(
      ActualAssistantCards.EstimateCardView({ card: estimate, outboundBrandCopy: OORVA_ASSISTANT_BRAND }),
    );
    expect(textContents(tree).join('\n').split(tagline).length - 1).toBe(1);
  });

  it('keeps new estimate identity gated by both parent and external flags', async () => {
    const { reply } = cappedAssistantReply();
    const cases = [
      { flags: { ai_assistant: true, oorva_brand: true, oorva_external_brand: false }, expected: null },
      { flags: { ai_assistant: true, oorva_brand: false, oorva_external_brand: true }, expected: null },
    ];

    for (const testCase of cases) {
      resetRuntime();
      mockRuntime.flags = testCase.flags;
      mockSendToAssistant.mockResolvedValue(reply);
      const initial = render(() => AssistantScreen());
      const onSend = elements(initial, 'Composer')[0]?.props.onSend as ((text: string) => void) | undefined;
      onSend?.('A new estimate request');
      await settlePromises();

      const live = render(() => AssistantScreen());
      expect(elements(live, 'EstimateCardView')[0]?.props.outboundBrandCopy).toBe(testCase.expected);
    }
  });

  it('passes outbound branding only to new eligible displays and keeps user text and stored history unchanged', async () => {
    const { reply } = cappedAssistantReply();
    mockRuntime.flags = { ai_assistant: true, oorva_brand: true, oorva_external_brand: true, oorva_ai_ux: false };
    mockSendToAssistant.mockResolvedValue(reply);
    const initial = render(() => AssistantScreen());
    const initialComposer = elements(initial, 'Composer')[0];
    const attach = initialComposer?.props.attach;
    const choosePhoto = elements(attach, 'Pressable')[0]?.props.onPress as (() => void) | undefined;
    choosePhoto?.();
    await settlePromises();
    const withPhoto = render(() => AssistantScreen());
    const onSend = elements(withPhoto, 'Composer')[0]?.props.onSend as ((text: string) => void) | undefined;
    onSend?.('The customer typed QuickServe');
    await settlePromises();

    const live = render(() => AssistantScreen());
    expect((mockSendToAssistant.mock.calls[0]?.[0] as { image?: unknown })?.image).toBeDefined();
    expect(elements(live, 'UserBubble').some((item) => item.props.text === 'The customer typed QuickServe')).toBe(true);
    expect(elements(live, 'AssistantBubble').some((item) => item.props.text === reply.reply_text)).toBe(true);
    expect(elements(live, 'EstimateCardView')[0]?.props.outboundBrandCopy).toEqual(OORVA_ASSISTANT_BRAND);
    expect(elements(live, 'ProvidersCardView')[0]?.props.outboundBrandCopy).toEqual(OORVA_ASSISTANT_BRAND);
    expect(elements(live, 'DraftCardView')[0]?.props.outboundBrandCopy).toEqual(OORVA_ASSISTANT_BRAND);
    expect(elements(live, 'DraftCardView')[0]?.props.showPhotoTagline).toBe(true);

    resetRuntime();
    mockRuntime.flags = { ai_assistant: true, oorva_brand: true, oorva_external_brand: true, oorva_ai_ux: false };
    mockRuntime.params = { conversation: 'stored-conversation' };
    mockLoadConversation.mockResolvedValue([
      { id: 21, role: 'user', text: 'Stored customer text mentioning QuickServe' },
      {
        id: 22,
        role: 'assistant',
        text: reply.reply_text,
        cards: reply.cards,
        quickReplies: [],
        language: 'en',
        feedback: null,
        handoff: null,
      },
    ]);
    mockRuntime.collectEffects = true;
    render(() => AssistantScreen());
    runEffects();
    await settlePromises();
    const history = render(() => AssistantScreen());
    expect(elements(history, 'UserBubble').some((item) => item.props.text === 'Stored customer text mentioning QuickServe')).toBe(true);
    expect(elements(history, 'AssistantBubble').some((item) => item.props.text === reply.reply_text)).toBe(true);
    expect(elements(history, 'EstimateCardView')[0]?.props.outboundBrandCopy).toBeNull();
    expect(elements(history, 'ProvidersCardView')[0]?.props.outboundBrandCopy).toBeNull();
    expect(elements(history, 'DraftCardView')[0]?.props.outboundBrandCopy).toBeNull();
    expect(elements(history, 'DraftCardView')[0]?.props.showPhotoTagline).toBe(false);
  });

  it('adds the tagline as a sibling after fresh assistant text only when both brand flags are effective', async () => {
    const replyText = 'You quoted “Oorva”; I will preserve it verbatim.';
    const userText = 'Please echo “Oorva” exactly.';
    const cases: Array<{ label: string; flags: Record<string, unknown>; expectedSuffixes: number }> = [
      {
        label: 'parent and external ON',
        flags: { ai_assistant: true, oorva_brand: true, oorva_external_brand: true },
        expectedSuffixes: 1,
      },
      {
        label: 'external OFF',
        flags: { ai_assistant: true, oorva_brand: true, oorva_external_brand: false },
        expectedSuffixes: 0,
      },
      {
        label: 'parent OFF',
        flags: { ai_assistant: true, oorva_brand: false, oorva_external_brand: true },
        expectedSuffixes: 0,
      },
      {
        label: 'external flag missing',
        flags: { ai_assistant: true, oorva_brand: true },
        expectedSuffixes: 0,
      },
      {
        label: 'external flag malformed',
        flags: { ai_assistant: true, oorva_brand: true, oorva_external_brand: 'true' },
        expectedSuffixes: 0,
      },
    ];

    for (const testCase of cases) {
      resetRuntime();
      mockRuntime.flags = testCase.flags;
      mockSendToAssistant.mockResolvedValue(assistantReplyWithText(replyText));
      const initial = render(() => AssistantScreen());
      const onSend = elements(initial, 'Composer')[0]?.props.onSend as ((text: string) => void) | undefined;
      onSend?.(userText);
      await settlePromises();

      const live = render(() => AssistantScreen());
      const assistantBubble = elements(live, 'AssistantBubble').find((bubble) => bubble.props.text === replyText);
      expect(assistantBubble?.props.text).toBe(replyText);
      expect(elements(live, 'UserBubble').some((bubble) => bubble.props.text === userText)).toBe(true);
      expect(elements(live, 'Text').filter((element) => element.props.children === OORVA_ASSISTANT_BRAND.tagline)).toHaveLength(
        testCase.expectedSuffixes,
      );
      if (testCase.expectedSuffixes) {
        const next = siblingAfterAssistantText(live, replyText);
        expect(next?.type).toBe('Text');
        expect(next?.props.children).toBe(OORVA_ASSISTANT_BRAND.tagline);
      }
    }
  });

  it('does not append a suffix for partial brand tokens or when the tagline is already in assistant text', async () => {
    const tagline = OORVA_ASSISTANT_BRAND.tagline;
    const replies = [
      'The identifiers OorvaAI and MyOorva are not whole brand tokens.',
      `The product is Oorva. ${tagline}`,
    ];

    for (const replyText of replies) {
      resetRuntime();
      mockRuntime.flags = { ai_assistant: true, oorva_brand: true, oorva_external_brand: true };
      mockSendToAssistant.mockResolvedValue(assistantReplyWithText(replyText));
      const initial = render(() => AssistantScreen());
      const onSend = elements(initial, 'Composer')[0]?.props.onSend as ((text: string) => void) | undefined;
      onSend?.('A new question');
      await settlePromises();

      const live = render(() => AssistantScreen());
      expect(elements(live, 'AssistantBubble').some((bubble) => bubble.props.text === replyText)).toBe(true);
      expect(elements(live, 'Text').filter((element) => element.props.children === tagline)).toHaveLength(0);
    }
  });

  it('hides the live reply suffix when either effective brand flag turns off after creation', async () => {
    for (const flag of ['oorva_brand', 'oorva_external_brand'] as const) {
      resetRuntime();
      mockRuntime.flags = { ai_assistant: true, oorva_brand: true, oorva_external_brand: true };
      const replyText = 'The assistant references Oorva.';
      mockSendToAssistant.mockResolvedValue(assistantReplyWithText(replyText));
      const initial = render(() => AssistantScreen());
      const onSend = elements(initial, 'Composer')[0]?.props.onSend as ((text: string) => void) | undefined;
      onSend?.('A new question');
      await settlePromises();

      const branded = render(() => AssistantScreen());
      expect(elements(branded, 'Text').filter((element) => element.props.children === OORVA_ASSISTANT_BRAND.tagline)).toHaveLength(1);

      mockRuntime.flags[flag] = false;
      const unbranded = render(() => AssistantScreen());
      expect(elements(unbranded, 'AssistantBubble').some((bubble) => bubble.props.text === replyText)).toBe(true);
      expect(elements(unbranded, 'Text').filter((element) => element.props.children === OORVA_ASSISTANT_BRAND.tagline)).toHaveLength(0);
    }
  });

  it('does not suffix historical assistant text or user messages containing the brand token', async () => {
    const userText = 'Stored customer text mentions Oorva.';
    const replyText = 'Stored assistant text quotes “Oorva”.';
    mockRuntime.flags = { ai_assistant: true, oorva_brand: true, oorva_external_brand: true };
    mockRuntime.params = { conversation: 'stored-brand-conversation' };
    mockLoadConversation.mockResolvedValue([
      { id: 31, role: 'user', text: userText },
      {
        id: 32,
        role: 'assistant',
        text: replyText,
        cards: [],
        quickReplies: [],
        language: 'en',
        feedback: null,
        handoff: null,
      },
    ]);
    mockRuntime.collectEffects = true;
    render(() => AssistantScreen());
    runEffects();
    await settlePromises();

    const history = render(() => AssistantScreen());
    expect(elements(history, 'UserBubble').some((bubble) => bubble.props.text === userText)).toBe(true);
    expect(elements(history, 'AssistantBubble').some((bubble) => bubble.props.text === replyText)).toBe(true);
    expect(elements(history, 'Text').filter((element) => element.props.children === OORVA_ASSISTANT_BRAND.tagline)).toHaveLength(0);
  });

  it('preserves server-provided error wording, classification, and request id when outbound branding is on', async () => {
    const serverError = new MockAssistantError('Server-maintained detail', 'ai_unavailable', 'retry', 'req-9', 'server');
    mockRuntime.flags = { ai_assistant: true, oorva_brand: true, oorva_external_brand: true, oorva_ai_ux: true };
    mockSendToAssistant.mockRejectedValue(serverError);
    const initial = render(() => AssistantScreen());
    const onSend = elements(initial, 'Composer')[0]?.props.onSend as ((text: string) => void) | undefined;
    onSend?.('A new question');
    await settlePromises();

    const failed = render(() => AssistantScreen());
    const error = elements(failed, 'AssistantBubble').find((item) => item.props.error);
    expect(error?.props.text).toBe('Server-maintained detail (Ref req-9)');
    expect(error?.props.actionLabel).toBeUndefined();
    expect(mockSendToAssistant).toHaveBeenCalledTimes(1);
  });

  it('brands only locally synthesized disabled/retry fallbacks behind both effective flags', async () => {
    const cases: Array<{ flags: Record<string, unknown>; branded: boolean }> = [
      { flags: { ai_assistant: true, oorva_brand: true, oorva_external_brand: true, oorva_ai_ux: false }, branded: true },
      { flags: { ai_assistant: true, oorva_brand: true, oorva_external_brand: false }, branded: false },
      { flags: { ai_assistant: true, oorva_brand: false, oorva_external_brand: true }, branded: false },
      { flags: { ai_assistant: true, oorva_brand: true }, branded: false },
    ];
    const fallbacks = [
      {
        code: 'ai_disabled',
        kind: 'disabled',
        legacy: 'QuickServe AI is not available right now. You can still book from the service list.',
        branded: 'Oorva AI is not available right now. You can still book from the service list. Your world, closer.',
      },
      {
        code: 'ai_unavailable',
        kind: 'retry',
        legacy: 'QuickServe AI is unavailable right now. Please try again.',
        branded: 'Oorva AI is unavailable right now. Please try again. Your world, closer.',
      },
    ];

    for (const testCase of cases) {
      for (const fallback of fallbacks) {
        resetRuntime();
        mockRuntime.flags = testCase.flags;
        mockSendToAssistant.mockRejectedValue(
          new MockAssistantError(fallback.legacy, fallback.code, fallback.kind, null, 'fallback'),
        );
        const initial = render(() => AssistantScreen());
        const onSend = elements(initial, 'Composer')[0]?.props.onSend as ((text: string) => void) | undefined;
        onSend?.('A new question');
        await settlePromises();

        const failed = render(() => AssistantScreen());
        const error = elements(failed, 'AssistantBubble').find((item) => item.props.error);
        expect(error?.props.text).toBe(testCase.branded ? fallback.branded : fallback.legacy);
        expect(error?.props.actionLabel).toBe(fallback.kind === 'disabled' ? 'Browse services' : undefined);
      }
    }
  });

  it('uses the assistant identity in history while retaining the actual history limit and destination', async () => {
    const legacy = render(() => AssistantHistoryScreen());
    expect(elements(legacy, 'Header')[0]?.props.subtitle).toBe(`Your last ${HISTORY_LIMIT} chats with QuickServe AI`);

    resetRuntime();
    mockRuntime.flags.oorva_brand = true;
    mockRuntime.flags.oorva_external_brand = true;
    mockListConversations.mockResolvedValue([
      { id: 'conversation-42', title: 'Kitchen tap repair', updatedAt: '2026-11-30T12:00:00.000Z' },
    ]);
    mockRuntime.collectEffects = true;
    const loading = render(() => AssistantHistoryScreen());
    const loadingHeader = elements(loading, 'Header')[0];
    expect(loadingHeader?.props.title).toBe('Past conversations');
    expect(loadingHeader?.props.subtitle).toBe(`Your last ${HISTORY_LIMIT} chats with Oorva AI`);
    expect(mockRuntime.identityContexts).toContain('assistant');
    mockRuntime.effects.forEach((effect) => effect());
    await Promise.resolve();
    await Promise.resolve();

    const populated = render(() => AssistantHistoryScreen());
    const row = elements(populated, 'Pressable')[0];
    expect(row?.props.accessibilityLabel).toContain('Kitchen tap repair');
    row?.props.onPress();
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: '/assistant',
      params: { conversation: 'conversation-42' },
    });
  });

  it('does not start an AI request through a stale composer callback after ai_assistant turns off', async () => {
    mockRuntime.flags = { ai_assistant: true, oorva_brand: true, oorva_external_brand: true, oorva_ai_ux: true, archetypes: {} };
    const beforeOff = render(() => AssistantScreen());
    const onSend = elements(beforeOff, 'Composer')[0]?.props.onSend as ((text: string) => void) | undefined;
    expect(onSend).toBeDefined();

    mockRuntime.flags.ai_assistant = false;
    render(() => AssistantScreen());
    await onSend?.('The kitchen tap is leaking');
    expect(mockSendToAssistant).not.toHaveBeenCalled();
  });

  it('keeps an explicit send when the pending automatic resume lookup completes later', async () => {
    mockRuntime.flags = { ai_assistant: true, oorva_brand: true, oorva_ai_ux: true, archetypes: {} };
    const historyLookup = deferred<Array<{ id: string; title: string; updatedAt: string }>>();
    const sendReply = deferred<ReturnType<typeof parseAssistantReply>>();
    mockListConversations.mockReturnValue(historyLookup.promise);
    mockSendToAssistant.mockReturnValue(sendReply.promise);
    mockRuntime.collectEffects = true;

    const initial = render(() => AssistantScreen());
    runEffects();

    expect(mockListConversations).toHaveBeenCalledTimes(1);
    const onSend = elements(initial, 'Composer')[0]?.props.onSend as ((text: string) => void) | undefined;
    onSend?.('A new question from this chat');
    expect(mockSendToAssistant).toHaveBeenCalledTimes(1);
    const requestOptions = mockSendToAssistant.mock.calls[0]?.[1] as { signal: AbortSignal };
    expect(requestOptions.signal.aborted).toBe(false);

    historyLookup.resolve([
      { id: 'recent-conversation', title: 'Earlier chat', updatedAt: new Date().toISOString() },
    ]);
    await settlePromises();

    const abortedWhenLookupSettled = requestOptions.signal.aborted;
    sendReply.resolve(parseAssistantReply({ reply_text: 'The current send completed', cards: [] }));
    await settlePromises();
    expect(abortedWhenLookupSettled).toBe(false);
    expect(requestOptions.signal.aborted).toBe(false);
    expect(mockLoadConversation).not.toHaveBeenCalled();
    const completed = render(() => AssistantScreen());
    expect(elements(completed, 'UserBubble').some((item) => item.props.text === 'A new question from this chat')).toBe(true);
    expect(elements(completed, 'AssistantBubble').some((item) => item.props.text === 'The current send completed')).toBe(true);
    expect(mockLoadConversation).not.toHaveBeenCalled();
  });

  it('still auto-resumes recent history without a send, and preserves explicit history and New chat', async () => {
    const turns = [
      { id: 41, role: 'user', text: 'An earlier question' },
      { id: 42, role: 'assistant', text: 'An earlier answer', cards: [], quickReplies: [], language: 'en' },
    ];
    const recent = [{ id: 'recent-conversation', title: 'Earlier chat', updatedAt: new Date().toISOString() }];
    mockRuntime.flags = { ai_assistant: true, oorva_brand: true, oorva_ai_ux: true, archetypes: {} };
    mockListConversations.mockResolvedValue(recent);
    mockLoadConversation.mockResolvedValue(turns);
    mockRuntime.collectEffects = true;

    render(() => AssistantScreen());
    runEffects();
    await settlePromises();
    const resumed = render(() => AssistantScreen());
    expect(mockLoadConversation).toHaveBeenCalledWith('recent-conversation');
    expect(elements(resumed, 'UserBubble').some((item) => item.props.text === 'An earlier question')).toBe(true);
    expect(elements(resumed, 'Text').some((item) => item.props.children === 'Continuing your last chat')).toBe(true);

    const resumedHeader = elements(resumed, 'Header')[0];
    const newChat = elements(resumedHeader?.props.right, 'IconButton').find((item) => item.props.accessibilityLabel === 'New chat');
    newChat?.props.onPress();
    const freshChat = render(() => AssistantScreen());
    runEffects();
    await settlePromises();
    expect(mockListConversations).toHaveBeenCalledTimes(1);
    expect(elements(freshChat, 'UserBubble')).toHaveLength(0);
    expect(elements(freshChat, 'Text').some((item) => item.props.children === 'Continuing your last chat')).toBe(false);

    resetRuntime();
    mockRuntime.flags = { ai_assistant: true, oorva_brand: true, oorva_ai_ux: true, archetypes: {} };
    mockRuntime.params = { conversation: 'explicit-history-id' };
    mockLoadConversation.mockResolvedValue(turns);
    mockRuntime.collectEffects = true;
    render(() => AssistantScreen());
    runEffects();
    await settlePromises();
    const explicitHistory = render(() => AssistantScreen());
    expect(mockLoadConversation).toHaveBeenCalledWith('explicit-history-id');
    expect(mockListConversations).not.toHaveBeenCalled();
    expect(elements(explicitHistory, 'UserBubble').some((item) => item.props.text === 'An earlier question')).toBe(true);

    const explicitHeader = elements(explicitHistory, 'Header')[0];
    const explicitNewChat = elements(explicitHeader?.props.right, 'IconButton').find((item) => item.props.accessibilityLabel === 'New chat');
    explicitNewChat?.props.onPress();
    mockRuntime.params = {};
    const explicitFreshChat = render(() => AssistantScreen());
    runEffects();
    await settlePromises();
    expect(mockRouter.replace).toHaveBeenCalledWith('/assistant');
    expect(mockListConversations).not.toHaveBeenCalled();
    expect(elements(explicitFreshChat, 'UserBubble')).toHaveLength(0);
  });

  it('retains entered text across theme changes and uses the semantic primary foreground', () => {
    const onSend = jest.fn();
    const props = { busy: false, onSend, assistantName: 'Oorva AI' };
    const initial = render(() => TextComposer(props));
    const input = elements(initial, 'TextInput')[0];
    input?.props.onChangeText('Keep this draft');

    mockTheme = mockThemeFor('oorva');
    const themed = render(() => TextComposer(props));
    const themedInput = elements(themed, 'TextInput')[0];
    expect(themedInput?.props.value).toBe('Keep this draft');
    expect(themedInput?.props.accessibilityLabel).toBe('Message Oorva AI');
    expect(elements(themed, 'Ionicons').find((icon) => icon.props.name === 'arrow-up')?.props.color).toBe('on-primary-oorva');
  });

  it('announces failed server progress as failed rather than skipped', () => {
    const props = {
      rows: [{ key: 'services', status: 'failed' }] as never,
      live: false,
      lang: 'en' as const,
      elapsedMs: 1200,
    };
    const collapsed = render(() => ActualProgressSteps(props));
    elements(collapsed, 'Pressable')[0]?.props.onPress();
    const tree = render(() => ActualProgressSteps(props));

    expect(elements(tree, 'View').some((item) => item.props.accessibilityLabel === 'services: failed')).toBe(true);
  });

  it('keeps only validated structured provider evidence and preserves safety-first card ordering', () => {
    const reply = parseAssistantReply({
      reply_text: '',
      cards: [
        {
          type: 'providers',
          category_slug: 'plumbing',
          providers: [
            {
              provider_id: 'p-1',
              provider_service_id: 'ps-1',
              visit_fee: 350,
              evidence_quotes: ['Repairs taps', 7, ''],
            },
          ],
        },
        { type: 'safety', steps: ['Turn off the water supply'] },
      ],
    });

    expect(reply.cards.map((card) => card.type)).toEqual(['safety', 'providers']);
    expect(reply.cards[1]?.type === 'providers' ? reply.cards[1].providers[0]?.evidence_quotes : undefined).toEqual([
      'Repairs taps',
    ]);
  });
});
