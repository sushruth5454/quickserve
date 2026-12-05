import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useMemo, useState, type ComponentProps } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppFeatureFlags } from '../lib/featureFlags';
import { useTheme } from '../theme';
import type { BrandContext } from '../branding/identity';
import { Text, tabBarHeight } from './ui';

type TabOptions = Extract<NonNullable<ComponentProps<typeof Tabs>['screenOptions']>, object>;
type IonName = ComponentProps<typeof Ionicons>['name'];

/**
 * One-header rule (UX-NAV-001/003): navigators never draw a native header. Each screen renders exactly one
 * `Header` from components/ui, so there is a single title and a single back control. The brand lives on
 * login and role selection only; the identity name is no longer repeated in a native bar.
 */
export const NATIVE_HEADER_OPTIONS = { headerShown: false } as const;

export function useNavigationIdentityOptions(_context: BrandContext) {
  return NATIVE_HEADER_OPTIONS;
}

export function useUnreadCountBadgeStyle() {
  const t = useTheme();
  return useMemo(
    () => ({
      ...t.typography.micro,
      backgroundColor: t.colors.dangerStrong,
      color: t.colors.onDanger,
    }),
    [t.colors.dangerStrong, t.colors.onDanger, t.typography.micro],
  );
}

/**
 * Oorva tab label: one line, text scale capped at 1.2 and the size shrunk to the slot width (floor 7) so labels such as
 * "Bookings" are never cut to "Booki" at large text or narrow widths. Assumes up to five tabs.
 */
export function tabLabelFontSize(slotWidth: number, label: string) {
  const fit = slotWidth / (Math.max(label.length, 1) * 0.62 * TAB_LABEL_MAX_SCALE);
  return Math.max(7, Math.min(11, fit));
}

const TAB_LABEL_MAX_SCALE = 1.2;

function OorvaTabLabel({ children, color }: { children: string; color: ColorValue }) {
  const { width } = useWindowDimensions();
  const [slot, setSlot] = useState<number | null>(null);
  const fontSize = tabLabelFontSize(slot ?? width / 5 - 4, children);
  return (
    <View style={{ alignSelf: 'stretch', alignItems: 'center' }} onLayout={(event) => setSlot(event.nativeEvent.layout.width - 4)}>
      <Text
        variant="caption"
        numberOfLines={1}
        maxFontSizeMultiplier={TAB_LABEL_MAX_SCALE}
        style={{ color, fontSize, lineHeight: Math.ceil(fontSize * 1.4), overflow: 'visible' }}
      >
        {children}
      </Text>
    </View>
  );
}

const oorvaTabLabel = ({ children, color }: { children: string; color: ColorValue }) => <OorvaTabLabel color={color}>{children}</OorvaTabLabel>;

export function useTabScreenOptions(context: BrandContext = 'home'): TabOptions {
  const t = useTheme();
  const brandOn = useAppFeatureFlags().isOn('oorva_brand');
  const insets = useSafeAreaInsets();
  const height = tabBarHeight(insets);
  const identityOptions = useNavigationIdentityOptions(context);
  return useMemo<TabOptions>(
    () => ({
      ...identityOptions,
      ...(brandOn ? { tabBarLabel: oorvaTabLabel } : null),
      tabBarActiveTintColor: t.colors.primaryText,
      tabBarInactiveTintColor: t.colors.muted,
      tabBarLabelStyle: { fontFamily: t.fontFamily.medium, fontSize: 11, lineHeight: 13 },
      tabBarItemStyle: { paddingTop: Platform.OS === 'ios' ? 0 : 8 },
      tabBarStyle: {
        backgroundColor: t.colors.surface,
        borderTopColor: t.colors.borderStrong,
        borderTopWidth: StyleSheet.hairlineWidth,
        height,
        paddingBottom: insets.bottom + (Platform.OS === 'ios' ? 0 : 8),
      },
      sceneStyle: { backgroundColor: t.colors.bg },
      animation: 'fade',
    }),
    [t, height, insets.bottom, identityOptions, brandOn],
  );
}

/** Tab icon: outline when idle, filled when selected; Android adds the M3 pill indicator behind the active icon. */
export function TabIcon({ name, activeName, focused, color }: { name: IonName; activeName: IonName; focused: boolean; color: string }) {
  const t = useTheme();
  const icon = <Ionicons name={focused ? activeName : name} size={24} color={color} />;
  if (Platform.OS !== 'android') return icon;
  return (
    <View
      style={{
        width: 56,
        height: 28,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: focused ? t.colors.primarySoft : 'transparent',
      }}
    >
      {icon}
    </View>
  );
}
