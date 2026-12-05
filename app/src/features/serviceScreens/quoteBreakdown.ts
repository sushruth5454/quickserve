import type { PriceLine } from '../../components/ui';

/** Itemised quote lines (excluding the total). Amounts are paise and match the legacy PriceRow list. */
export function quoteBreakdownLines(input: {
  quoteMode: string;
  workflowLayoutEnabled: boolean;
  addonTotal: number;
  subtotals: { labour: number; parts: number; other: number };
  hasTravel: boolean;
}): PriceLine[] {
  const { quoteMode, workflowLayoutEnabled, addonTotal, subtotals, hasTravel } = input;
  if (quoteMode === 'fixed_addons') {
    return workflowLayoutEnabled ? [] : [{ label: 'Add-ons only', amount: addonTotal, hint: 'The approved package remains unchanged' }];
  }
  const lines: PriceLine[] = [{ label: 'Labour', amount: subtotals.labour }];
  if (subtotals.parts > 0) lines.push({ label: 'Parts', amount: subtotals.parts, hint: 'No commission' });
  if (subtotals.other > 0) {
    lines.push({ label: 'Other, including travel', amount: subtotals.other, hint: hasTravel ? 'Travel is included' : 'No commission · passed through at cost' });
  }
  return lines;
}
