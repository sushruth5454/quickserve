import { useState } from 'react';
import { formatTimeOfDay } from '../../lib/schedule';
import { FieldRow } from './FieldRow';
import { TimeListSheet } from './TimeListSheet';

export interface TimeFieldProps {
  /** Stored value, 24-hour "HH:MM" (for example "18:00"). Empty when unset. Shown as "6:00 PM". */
  value: string;
  onChange: (value: string) => void;
  /** Row label (default "Time"). Also the sheet title. */
  label?: string;
  /** Earliest choice, "HH:MM" inclusive. */
  min?: string;
  /** Latest choice, "HH:MM" inclusive. */
  max?: string;
  /** Minutes between choices (default 30). */
  step?: number;
  /** Shown when `value` is empty (default "Select a time"). */
  placeholder?: string;
  error?: string;
  disabled?: boolean;
  testID?: string;
  /** Use in half-width rows (see FieldRow). */
  compact?: boolean;
}

/** Time of day without typing: a 56 pt row that opens a list of times. The value stays a 24-hour "HH:MM" string. */
export function TimeField({ value, onChange, label = 'Time', min, max, step, placeholder = 'Select a time', error, disabled, testID, compact }: TimeFieldProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <FieldRow
        icon="time-outline"
        label={label}
        valueText={value ? formatTimeOfDay(value) : ''}
        placeholder={placeholder}
        error={error}
        disabled={disabled}
        onPress={() => setOpen(true)}
        accessibilityHint="Opens the list of times"
        testID={testID}
        compact={compact}
      />
      <TimeListSheet visible={open} onClose={() => setOpen(false)} value={value} onChange={onChange} min={min} max={max} step={step} title={label} />
    </>
  );
}
