import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { haptics } from '../../lib/haptics';
import { useTheme } from '../../theme';
import { Text } from '../ui/Text';
import type { SlotState } from './slotSelection';

export interface SlotChipProps {
  label: string;
  /** Second line, for example "₹600". Replaced by "Full" when `state` is `full`. */
  priceLabel?: string;
  state: SlotState;
  selected: boolean;
  onPress: () => void;
}

/** One time chip: equal width (it fills its grid cell), 48 pt high. Selected = primary fill, otherwise muted and inert. */
export function SlotChip({ label, priceLabel, state, selected, onPress }: SlotChipProps) {
  const t = useTheme();
  const available = state === 'available';
  const active = available && selected;
  const textColor = active ? 'onPrimary' : available ? 'text' : 'muted';
  const second = state === 'full' ? 'Full' : priceLabel;
  const spoken = [label, priceLabel, state === 'full' ? 'full' : state === 'unavailable' ? 'unavailable' : null, active ? 'selected' : null]
    .filter(Boolean)
    .join(', ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityState={{ selected: active, disabled: !available }}
      disabled={!available}
      onPress={() => {
        haptics.select();
        onPress();
      }}
      style={({ pressed }) => ({
        flex: 1,
        minWidth: 0,
        minHeight: t.minTouch,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: t.spacing.xs,
        paddingVertical: t.spacing.xs,
        borderRadius: t.radii.md,
        borderWidth: 1,
        borderColor: active ? t.colors.primary : available ? t.colors.outline : t.colors.border,
        backgroundColor: active ? (pressed ? t.colors.primaryPressed : t.colors.primary) : available ? (pressed ? t.colors.surfaceAlt : t.colors.surface) : t.colors.surfaceAlt,
      })}
    >
      <Text variant="subheadStrong" color={textColor} align="center">
        {label}
      </Text>
      {second ? (
        <Text variant="caption" color={textColor} align="center">
          {second}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Rows of `columns` equal-width cells. A short last row is padded so its cells keep the same width. */
export function ChipGrid({ columns, children }: { columns: number; children: ReactNode[] }) {
  const t = useTheme();
  const rows: ReactNode[][] = [];
  for (let i = 0; i < children.length; i += columns) rows.push(children.slice(i, i + columns));
  return (
    <View style={{ gap: t.spacing.sm }}>
      {rows.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row', gap: t.spacing.sm }}>
          {row}
          {Array.from({ length: columns - row.length }, (_, i) => (
            <View key={`pad-${i}`} style={{ flex: 1, minWidth: 0, paddingHorizontal: t.spacing.xs, borderWidth: 1, borderColor: 'transparent' }} />
          ))}
        </View>
      ))}
    </View>
  );
}
