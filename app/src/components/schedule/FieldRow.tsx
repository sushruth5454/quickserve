import { Ionicons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';
import { useTheme } from '../../theme';
import type { IconName } from '../ui/Button';
import { Text } from '../ui/Text';

export interface FieldRowProps {
  icon: IconName;
  label: string;
  /** Text for the current value. Empty shows the placeholder. */
  valueText: string;
  placeholder: string;
  error?: string;
  disabled?: boolean;
  onPress: () => void;
  accessibilityHint?: string;
  testID?: string;
  /** Half-width rows: drops the trailing "Change ›" and tightens padding so the value is not squeezed. */
  compact?: boolean;
}

/** The 56 pt tappable row shared by `DateField` and `TimeField`: icon, label over value, trailing "Change ›". */
export function FieldRow({ icon, label, valueText, placeholder, error, disabled, onPress, accessibilityHint, testID, compact }: FieldRowProps) {
  const t = useTheme();
  const hasValue = valueText.length > 0;
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${hasValue ? valueText : placeholder}`}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled: !!disabled }}
        disabled={disabled}
        onPress={onPress}
        testID={testID}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: compact ? t.spacing.sm : t.spacing.md,
          minHeight: 56,
          paddingHorizontal: compact ? t.spacing.md : t.spacing.lg,
          paddingVertical: t.spacing.sm,
          borderRadius: t.radii.md,
          borderWidth: 1,
          borderColor: error ? t.colors.danger : t.colors.outline,
          backgroundColor: pressed ? t.colors.surfaceAlt : t.colors.surface,
          opacity: disabled ? 0.5 : 1,
        })}
      >
        <Ionicons name={icon} size={t.iconSize.lg} color={t.colors.primaryText} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="caption" color="muted">
            {label}
          </Text>
          <Text variant="bodyStrong" color={hasValue ? 'text' : 'muted'} numberOfLines={2}>
            {hasValue ? valueText : placeholder}
          </Text>
        </View>
        {compact ? null : (
          <Text variant="subheadStrong" color="primaryText">
            {hasValue ? 'Change ›' : 'Select ›'}
          </Text>
        )}
      </Pressable>
      {error ? (
        <Text variant="footnote" color="dangerText" accessibilityLiveRegion="polite" style={{ marginTop: t.spacing.xs, marginHorizontal: t.spacing.xs }}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}
