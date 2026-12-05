import { Ionicons } from '@expo/vector-icons';
import { View } from 'react-native';
import { formatSchedule, type ScheduleInput } from '../../lib/schedule';
import { useTheme } from '../../theme';
import { Text } from '../ui/Text';

export interface ScheduleSummaryProps {
  schedule: ScheduleInput;
  /** Text size: `callout` (default, under a picker) or `footnote` (compact, in lists and cards). */
  variant?: 'callout' | 'footnote';
  testID?: string;
}

/** The one schedule line: calendar icon plus `formatSchedule()`. Renders nothing when the schedule has no readable date. */
export function ScheduleSummary({ schedule, variant = 'callout', testID }: ScheduleSummaryProps) {
  const t = useTheme();
  const text = formatSchedule(schedule);
  if (!text) return null;
  return (
    <View accessible accessibilityLabel={text} testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
      <Ionicons name="calendar-outline" size={variant === 'footnote' ? t.iconSize.sm : t.iconSize.md} color={t.colors.muted} />
      <Text variant={variant} color="textSecondary" style={{ flexShrink: 1 }}>
        {text}
      </Text>
    </View>
  );
}
