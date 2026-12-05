import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ReactElement } from 'react';
import { router } from 'expo-router';
import { Header } from '../../components/ui/Screen';

type TestElement = ReactElement<Record<string, any>>;

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return { ...actual, useContext: () => false };
});
jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { absoluteFill: {}, create: (styles: unknown) => styles, hairlineWidth: 1 },
  View: 'View',
  useWindowDimensions: () => ({ height: 812, width: 320 }),
}));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(), replace: jest.fn() },
  useFocusEffect: jest.fn(),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  FadeIn: { duration: jest.fn() },
  FadeOut: { duration: jest.fn() },
  FadeInUp: { springify: () => ({ damping: () => 'FadeInUp' }) },
  FadeOutDown: { springify: () => ({ damping: () => 'FadeOutDown' }) },
  LinearTransition: 'LinearTransition',
  useAnimatedStyle: (factory: () => unknown) => factory(),
  useReducedMotion: () => true,
  useSharedValue: (value: unknown) => ({ value }),
  withSpring: (value: unknown) => value,
  withTiming: (value: unknown) => value,
}));
jest.mock('react-native-gesture-handler', () => ({
  Gesture: { Pan: () => ({ onEnd() { return this; }, onUpdate() { return this; } }) },
  GestureDetector: 'GestureDetector',
  GestureHandlerRootView: 'GestureHandlerRootView',
}));
jest.mock('react-native-worklets', () => ({ scheduleOnRN: jest.fn() }));
jest.mock('../../theme', () => ({
  useTheme: () => ({
    colors: { bg: 'bg', borderStrong: 'border' },
    spacing: { xs: 4, sm: 8, md: 12, lg: 16 },
  }),
}));
jest.mock('../../lib/config', () => ({ isSeedDemoMode: false }));
jest.mock('../../lib/haptics', () => ({ haptics: {} }));
jest.mock('../../components/ui/IconButton', () => ({ IconButton: 'IconButton' }));
jest.mock('../../components/ui/Text', () => ({ Text: 'Text' }));

const src = (path: string) => readFileSync(resolve(__dirname, '../..', path), 'utf8');

function findBackButton(node: unknown): TestElement | undefined {
  if (Array.isArray(node)) return node.map(findBackButton).find(Boolean);
  if (!node || typeof node !== 'object') return undefined;
  const element = node as TestElement;
  if (element.type === 'IconButton' && element.props.accessibilityLabel === 'Go back') return element;
  return findBackButton(element.props?.children);
}

const nav = router as unknown as { back: jest.Mock; canGoBack: jest.Mock; replace: jest.Mock };

describe('Doc 20 section 4.3 back-navigation contract', () => {
  beforeEach(() => jest.clearAllMocks());

  it('default Header back uses history when it exists, else replaces with the home fallback', () => {
    nav.canGoBack.mockReturnValue(true);
    findBackButton(Header({ title: 'Category' }))?.props.onPress();
    expect(nav.back).toHaveBeenCalledTimes(1);
    expect(nav.replace).not.toHaveBeenCalled();

    nav.canGoBack.mockReturnValue(false);
    findBackButton(Header({ title: 'Category' }))?.props.onPress();
    expect(nav.back).toHaveBeenCalledTimes(1);
    expect(nav.replace).toHaveBeenCalledWith('/');
  });

  it('Me tab -> Provider profile -> section -> hub: entries push, and the hub and section screens go back in history', () => {
    expect(src('components/AccountScreen.tsx')).toContain("router.push('/provider-profile')");
    const hub = src('features/identityScreens/ProviderProfileIndexScreen.tsx');
    expect(hub).toContain('<Header title="Provider profile" />');
    expect(hub).toContain("router.push({ pathname: '/provider-profile/[section]', params: { section: s, returnTo: 'hub' } })");
    const section = src('features/identityScreens/ProviderProfileDetailScreen.tsx');
    expect(section).toContain('onBack={done}');
    expect(section).toContain('if (nav.canGoBack()) nav.back();');
  });

  it('Services -> Portfolio carries returnTo=services from every services entry point', () => {
    for (const file of [
      'features/providerOnboarding/ServicesSection.tsx',
      'features/providerOnboarding/services/ServiceCard.tsx',
      'features/providerOnboarding/services/OorvaServiceCardLayout.tsx',
    ]) {
      expect(src(file)).toContain("params: { section: 'portfolio', returnTo: 'services' }");
    }
  });

  it('Sports -> Activity -> Venue pushes each step, so Back from the venue returns to the Activity', () => {
    expect(src('features/sportsScreens/SportsIndexScreen.tsx')).toContain('router.push({');
    expect(src('features/sportsScreens/SportsDetailScreen.tsx')).toContain('router.push(`/venue/${venue.id}` as Href)');
    expect(src('features/sports/SportsVenueBookingScreen.tsx')).toContain("onBack={() => router.canGoBack() ? router.back() : router.replace('/sports' as Href)}");
  });

  it('Login -> OTP pushes verify with the phone and the OTP Edit control goes back to Login', () => {
    const login = src('features/platformScreens/AuthLoginScreen.tsx');
    expect(login).toMatch(/router\.push\(\{\s*pathname: '\/verify'/);
    expect(login).toContain('phone: e164,');
    const verify = src('features/platformScreens/AuthVerifyScreen.tsx');
    expect(verify).toContain('accessibilityLabel="Edit phone number"');
    expect(verify).toContain("onPress={() => goBackOr(router, '/login' as Href)}");
  });

  it('Home -> Category -> Provider pushes each step and the provider screen goes back in history', () => {
    expect(src('features/catalogue/CatalogueSections.tsx')).toContain("router.push({ pathname: '/category/[slug]'");
    expect(src('features/marketplaceScreens/CategoryDetailScreen.tsx')).toContain("router.push({ pathname: '/provider/[id]', params: { id: p.provider_id } })");
    expect(src('features/providerProfile/ProviderProfileScreen.tsx')).toContain('const back = () => (router.canGoBack() ? router.back() : router.replace(\'/\'));');
  });
});
