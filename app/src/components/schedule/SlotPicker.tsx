import { useMemo } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { haptics } from '../../lib/haptics';
import { useTheme } from '../../theme';
import { Button } from '../ui/Button';
import { Text } from '../ui/Text';
import { ChipGrid, SlotChip } from './SlotChip';
import { groupSlotsByDayPart, resolveSlotColumns, slotChipLabel, toggleSlot, type SlotItem, type SlotSelectionMode, type SlotToggleResult } from './slotSelection';

export interface SlotPickerProps {
  slots: readonly SlotItem[];
  /** `single`: one slot. `contiguous`: one unbroken run of slots (sports multi-slot). */
  selection: SlotSelectionMode;
  /** Selected slot keys. */
  value: string[];
  onChange: (value: string[]) => void;
  /** Longest run for `contiguous`. */
  maxContiguous?: number;
  /** Shown when no slot is available, for example "No times left on Wed, 10 Dec". */
  emptyText?: string;
  /** Adds a button under the empty message that jumps to the next day with times. */
  onNextAvailable?: () => void;
  /** Button text, for example "Next available: Thu, 11 Dec". */
  nextAvailableLabel?: string;
  /** Called when a tap is refused (a gap, or past `maxContiguous`) so the screen can explain it. */
  onReject?: (reason: NonNullable<SlotToggleResult['rejected']>) => void;
  /** Horizontal space taken by padding around the picker (px), so a nested picker drops to 2 columns when 3 would be too narrow. */
  inset?: number;
  testID?: string;
}

/**
 * Times for one day: Morning, Afternoon and Evening groups of equal-width chips, 3 columns (2 below 360 px or at
 * font scale 1.3 and up). States: available, selected, unavailable (muted, inert) and full (muted, "Full").
 */
export function SlotPicker({
  slots,
  selection,
  value,
  onChange,
  maxContiguous,
  emptyText = 'No times available',
  onNextAvailable,
  nextAvailableLabel = 'Next available',
  onReject,
  inset = 0,
  testID,
}: SlotPickerProps) {
  const t = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const columns = resolveSlotColumns(width - inset, fontScale);
  const groups = useMemo(() => groupSlotsByDayPart(slots), [slots]);
  const hasAvailable = slots.some((s) => s.state === 'available');

  const press = (key: string) => {
    const result = toggleSlot(slots, value, key, selection, maxContiguous);
    if (result.rejected && result.rejected !== 'unavailable') {
      haptics.warning();
      onReject?.(result.rejected);
      return;
    }
    onChange(result.value);
  };

  return (
    <View testID={testID} style={{ gap: t.spacing.lg }}>
      {!hasAvailable ? (
        <View
          accessibilityLiveRegion="polite"
          style={{ gap: t.spacing.sm, padding: t.spacing.lg, borderRadius: t.radii.md, backgroundColor: t.colors.surfaceAlt }}
        >
          <Text variant="callout" color="textSecondary">
            {emptyText}
          </Text>
          {onNextAvailable ? <Button title={nextAvailableLabel} variant="outline" size="sm" onPress={onNextAvailable} /> : null}
        </View>
      ) : null}
      {groups.map((group) => (
        <View key={group.part} style={{ gap: t.spacing.sm }}>
          <Text variant="subheadStrong" color="textSecondary" accessibilityRole="header">
            {group.title}
          </Text>
          <ChipGrid columns={columns}>
            {group.slots.map((slot) => (
              <SlotChip
                key={slot.key}
                label={slotChipLabel(slot)}
                priceLabel={slot.priceLabel}
                state={slot.state}
                selected={value.includes(slot.key)}
                onPress={() => press(slot.key)}
              />
            ))}
          </ChipGrid>
        </View>
      ))}
    </View>
  );
}
