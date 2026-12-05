import { buildTimeOptions, formatTimeValue } from '../timeOptions';
import { parseTimeOfDay } from '../../../lib/schedule';

describe('TimeField value round-trip', () => {
  it('stores 24-hour HH:MM that parses back to the same minutes', () => {
    for (const option of buildTimeOptions({ step: 30 })) {
      expect(formatTimeValue(option.minutes)).toBe(option.value);
      expect(parseTimeOfDay(option.value)).toBe(option.minutes);
    }
  });

  it('keeps stored values in HH:MM while labels stay 12-hour', () => {
    const options = buildTimeOptions({ step: 60, min: '06:00', max: '07:00' });
    expect(options.map((option) => option.value)).toEqual(['06:00', '07:00']);
    expect(options[0]!.label).toMatch(/6:00\s*AM/);
  });
});
