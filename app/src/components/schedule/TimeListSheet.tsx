import { useMemo } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { dayPart } from '../../lib/schedule';
import { useTheme } from '../../theme';
import { BottomSheet } from '../ui/BottomSheet';
import { Text } from '../ui/Text';
import { ChipGrid, SlotChip } from './SlotChip';
import { resolveSlotColumns } from './slotSelection';
import { buildTimeOptions, type TimeOption } from './timeOptions';

export interface TimeListSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Selected "HH:MM", or empty. */
  value: string;
  /** Called with the picked "HH:MM". The sheet closes itself afterwards. */
  onChange: (value: string) => void;
  /** Earliest choice, "HH:MM" inclusive. */
  min?: string;
  /** Latest choice, "HH:MM" inclusive. */
  max?: string;
  /** Minutes between choices (default 30). */
  step?: number;
  title?: string;
}

const PARTS = [
  { part: 'morning', title: 'Morning' },
  { part: 'afternoon', title: 'Afternoon' },
  { part: 'evening', title: 'Evening' },
] as const;

/** Times of day in 30-minute steps, 12-hour labels, grouped Morning, Afternoon, Evening. Picking one closes the sheet. */
export function TimeListSheet({ visible, onClose, value, onChange, min, max, step, title = 'Select time' }: TimeListSheetProps) {
  const t = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const columns = resolveSlotColumns(width, fontScale);
  const options = useMemo(() => buildTimeOptions({ step, min, max }), [step, min, max]);
  const groups = PARTS.map((p) => ({ ...p, items: options.filter((o: TimeOption) => dayPart(o.minutes / 60) === p.part) })).filter(
    (g) => g.items.length > 0,
  );

  return (
    <BottomSheet visible={visible} onClose={onClose} title={title}>
      {options.length === 0 ? (
        <Text variant="callout" color="muted">
          No times available
        </Text>
      ) : null}
      {groups.map((group) => (
        <View key={group.part} style={{ gap: t.spacing.sm }}>
          <Text variant="subheadStrong" color="textSecondary" accessibilityRole="header">
            {group.title}
          </Text>
          <ChipGrid columns={columns}>
            {group.items.map((option) => (
              <SlotChip
                key={option.value}
                label={option.label}
                state="available"
                selected={option.value === value}
                onPress={() => {
                  onChange(option.value);
                  onClose();
                }}
              />
            ))}
          </ChipGrid>
        </View>
      ))}
    </BottomSheet>
  );
}
