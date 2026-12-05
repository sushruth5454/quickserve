import { useState } from 'react';
import { CalendarSheet, type CalendarSheetProps } from './CalendarSheet';
import { formatDateValue } from './calendarSelection';
import { FieldRow } from './FieldRow';

export interface DateFieldProps extends Omit<CalendarSheetProps, 'visible' | 'onClose' | 'title'> {
  /** Row label (default "Date"). Also the calendar sheet title unless `title` is set. */
  label?: string;
  /** Calendar sheet title. */
  title?: string;
  /** Shown when `value` is empty (default "Select a date"). */
  placeholder?: string;
  error?: string;
  disabled?: boolean;
  testID?: string;
}

/** The only way to choose a date: a 56 pt row ("Wed, 10 Dec · Change ›") that opens `CalendarSheet`. */
export function DateField({ label = 'Date', title, placeholder = 'Select a date', error, disabled, testID, ...calendar }: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const mode = calendar.mode ?? 'single';
  return (
    <>
      <FieldRow
        icon="calendar-outline"
        label={label}
        valueText={formatDateValue(mode, calendar.value)}
        placeholder={placeholder}
        error={error}
        disabled={disabled}
        onPress={() => setOpen(true)}
        accessibilityHint="Opens the calendar"
        testID={testID}
      />
      <CalendarSheet {...calendar} title={title ?? label} visible={open} onClose={() => setOpen(false)} />
    </>
  );
}
