import { Ionicons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';
import { haptics } from '../../lib/haptics';
import { useTheme } from '../../theme';
import { Text } from '../ui/Text';

export interface AsapOptionProps {
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  /** Why ASAP is unavailable. Replaces the subtitle while `disabled`. */
  disabledReason?: string;
  /** Archetype copy, for example "~15 min to accept" (inspect/quote) or "within ~1 hour" (fixed). */
  subtitle?: string;
  testID?: string;
}

/** "As soon as possible" card, the same everywhere. Sits above the date field; selecting it clears the date and time. */
export function AsapOption({ selected, onPress, disabled, disabledReason, subtitle, testID }: AsapOptionProps) {
  const t = useTheme();
  const detail = disabled ? (disabledReason ?? subtitle) : subtitle;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={`As soon as possible${detail ? `, ${detail}` : ''}${disabled ? ', unavailable' : ''}`}
      accessibilityState={{ selected: !!selected && !disabled, disabled: !!disabled }}
      disabled={disabled}
      onPress={() => {
        haptics.select();
        onPress();
      }}
      testID={testID}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: t.spacing.md,
        minHeight: 64,
        padding: t.spacing.lg,
        borderRadius: t.radii.lg,
        borderWidth: selected && !disabled ? 2 : 1,
        borderColor: disabled ? t.colors.border : selected ? t.colors.primary : t.colors.outline,
        backgroundColor: disabled ? t.colors.surfaceAlt : selected ? t.colors.primarySoft : pressed ? t.colors.surfaceAlt : t.colors.surface,
      })}
    >
      <Ionicons name="flash-outline" size={t.iconSize.lg} color={disabled ? t.colors.muted : t.colors.primaryText} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="bodyStrong" color={disabled ? 'muted' : 'text'}>
          As soon as possible
        </Text>
        {detail ? (
          <Text variant="footnote" color="muted">
            {detail}
          </Text>
        ) : null}
      </View>
      <Ionicons
        name={selected && !disabled ? 'radio-button-on' : 'radio-button-off'}
        size={t.iconSize.lg}
        color={disabled ? t.colors.subtle : selected ? t.colors.primaryText : t.colors.outline}
      />
    </Pressable>
  );
}
