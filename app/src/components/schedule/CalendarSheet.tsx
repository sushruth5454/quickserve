import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { haptics } from '../../lib/haptics';
import {
  addMonths,
  buildMonthGrid,
  compareMonths,
  dateKeyAccessibleLabel,
  formatMonthTitle,
  istDateKey,
  monthOfDateKey,
  quickDateChips,
  toDateKey,
  WEEK_HEADINGS,
  type DateInput,
  type YearMonth,
} from '../../lib/schedule';
import { useTheme } from '../../theme';
import { Chip } from '../ui/Badge';
import { BottomSheet } from '../ui/BottomSheet';
import { FooterActions } from '../ui/FooterActions';
import { IconButton } from '../ui/IconButton';
import { Text } from '../ui/Text';
import { applyDateSelection, completeRange, type CalendarMode } from './calendarSelection';

/** Documented minimum: a day cell is at least 44 × 44 (doc 21 section 2.1). */
export const CALENDAR_CELL_SIZE = 44;
const RING_WIDTH = 2;

export interface CalendarSheetProps {
  visible: boolean;
  onClose: () => void;
  /** `single` (default), `multiple` (up to `maxSelections`) or `range`. */
  mode?: CalendarMode;
  /**
   * Selected India date keys ("2026-12-10"). `single`: zero or one key. `multiple`: any number. `range`: `[start]`
   * while the end is open, `[start, end]` when complete. Keys are returned ascending.
   */
  value: string[];
  /** Called on every tap. A range left with only its start becomes a one-day range when Done is pressed. */
  onChange: (value: string[]) => void;
  /** First selectable day (inclusive). A date key, ISO instant or Date. */
  minDate?: DateInput;
  /** Last selectable day (inclusive). */
  maxDate?: DateInput;
  /** Availability. Disabled days are muted and cannot be tapped. Combined with `minDate` and `maxDate`. */
  isDateEnabled?: (dateKey: string) => boolean;
  /** Most dates in `multiple` mode. */
  maxSelections?: number;
  title?: string;
  /** Overrides "now" for the Today ring and quick chips. Tests only. */
  now?: Date;
}

const DEFAULT_TITLE: Record<CalendarMode, string> = { single: 'Select date', multiple: 'Select dates', range: 'Select dates' };

function clampMonth(ym: YearMonth, minKey?: string, maxKey?: string): YearMonth {
  const lo = minKey ? monthOfDateKey(minKey) : null;
  const hi = maxKey ? monthOfDateKey(maxKey) : null;
  if (lo && compareMonths(ym, lo) < 0) return lo;
  if (hi && compareMonths(ym, hi) > 0) return hi;
  return ym;
}

/** One calendar for every date choice: month paging, quick chips, Monday-first grid, availability, three modes. */
export function CalendarSheet({
  visible,
  onClose,
  mode = 'single',
  value,
  onChange,
  minDate,
  maxDate,
  isDateEnabled,
  maxSelections,
  title,
  now,
}: CalendarSheetProps) {
  const t = useTheme();
  const today = now ?? new Date();
  const todayKey = istDateKey(today);
  const minKey = minDate === undefined ? undefined : toDateKey(minDate) || undefined;
  const maxKey = maxDate === undefined ? undefined : toDateKey(maxDate) || undefined;
  const isEnabled = (key: string) =>
    (minKey === undefined || key >= minKey) && (maxKey === undefined || key <= maxKey) && (isDateEnabled ? isDateEnabled(key) : true);

  const startMonth = () => {
    const first = value[0];
    return clampMonth(monthOfDateKey(first ?? todayKey) ?? monthOfDateKey(todayKey)!, minKey, maxKey);
  };
  const [month, setMonth] = useState<YearMonth>(startMonth);
  useEffect(() => {
    if (visible) setMonth(startMonth());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const weeks = buildMonthGrid(month.year, month.month, { minKey, maxKey, isDateEnabled, todayKey });
  const lo = minKey ? monthOfDateKey(minKey) : null;
  const hi = maxKey ? monthOfDateKey(maxKey) : null;
  const canGoBack = !lo || compareMonths(month, lo) > 0;
  const canGoForward = !hi || compareMonths(month, hi) < 0;
  const chips = quickDateChips(today, isEnabled);

  const rangeStart = mode === 'range' ? value[0] : undefined;
  const rangeEnd = mode === 'range' && value.length > 1 ? value[value.length - 1] : undefined;

  const pick = (key: string) => {
    const result = applyDateSelection(mode, value, key, maxSelections);
    if (result.rejected) {
      haptics.warning();
      return;
    }
    haptics.select();
    onChange(result.value);
  };

  const done = () => {
    const finished = completeRange(mode, value);
    if (finished.length !== value.length) onChange(finished);
    onClose();
  };

  const subtitle = mode === 'multiple' && maxSelections !== undefined ? `${value.length} of ${maxSelections} selected` : undefined;

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={title ?? DEFAULT_TITLE[mode]}
      subtitle={subtitle}
      footer={<FooterActions primary={{ title: 'Done', onPress: done }} />}
    >
      {chips.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm }}>
          {chips.map((chip) => (
            <Chip
              key={chip.id}
              label={chip.label}
              selected={value.includes(chip.dateKey)}
              onPress={() => {
                const target = monthOfDateKey(chip.dateKey);
                if (target) setMonth(target);
                pick(chip.dateKey);
              }}
            />
          ))}
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton
          icon="chevron-back"
          accessibilityLabel="Previous month"
          variant="neutral"
          disabled={!canGoBack}
          onPress={() => setMonth(addMonths(month, -1))}
        />
        <Text variant="title3" accessibilityRole="header" accessibilityLiveRegion="polite">
          {formatMonthTitle(month)}
        </Text>
        <IconButton
          icon="chevron-forward"
          accessibilityLabel="Next month"
          variant="neutral"
          disabled={!canGoForward}
          onPress={() => setMonth(addMonths(month, 1))}
        />
      </View>

      {/* The grid bleeds into the sheet padding so seven 44 pt cells fit a 320 px screen. */}
      <View style={{ marginHorizontal: -t.spacing.lg }}>
        <View style={{ flexDirection: 'row' }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {WEEK_HEADINGS.map((heading, i) => (
            <View key={i} style={{ flex: 1, alignItems: 'center', paddingBottom: t.spacing.xs }}>
              <Text variant="caption" color="muted">
                {heading}
              </Text>
            </View>
          ))}
        </View>
        {weeks.map((week, w) => (
          <View key={w} style={{ flexDirection: 'row' }}>
            {week.map((cell, i) => {
              if (!cell) return <View key={`blank-${i}`} style={{ flex: 1, height: CALENDAR_CELL_SIZE }} />;
              const inRange = rangeStart !== undefined && rangeEnd !== undefined && cell.key > rangeStart && cell.key < rangeEnd;
              const selected = value.includes(cell.key);
              const spoken = `${dateKeyAccessibleLabel(cell.key)}${cell.enabled ? '' : ', unavailable'}${selected ? ', selected' : ''}`;
              return (
                <Pressable
                  key={cell.key}
                  accessibilityRole="button"
                  accessibilityLabel={spoken}
                  accessibilityState={{ selected, disabled: !cell.enabled }}
                  disabled={!cell.enabled}
                  onPress={() => pick(cell.key)}
                  style={{
                    flex: 1,
                    height: CALENDAR_CELL_SIZE,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: inRange ? t.colors.primarySoft : undefined,
                  }}
                >
                  <View
                    style={{
                      width: CALENDAR_CELL_SIZE - RING_WIDTH * 2,
                      height: CALENDAR_CELL_SIZE - RING_WIDTH * 2,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: t.radii.pill,
                      borderWidth: cell.isToday && !selected ? RING_WIDTH : 0,
                      borderColor: cell.enabled ? t.colors.primaryText : t.colors.border,
                      backgroundColor: selected ? t.colors.primary : undefined,
                    }}
                  >
                    <Text
                      variant={selected ? 'calloutStrong' : 'callout'}
                      color={selected ? 'onPrimary' : cell.enabled ? 'text' : 'muted'}
                      tabular
                    >
                      {cell.day}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </BottomSheet>
  );
}
