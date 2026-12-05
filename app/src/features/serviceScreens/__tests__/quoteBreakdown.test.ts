import { quoteBreakdownLines } from '../quoteBreakdown';

const labourOnly = { labour: 50000, parts: 0, other: 0 };

describe('quoteBreakdownLines (quote detail parity with the legacy PriceRow list)', () => {
  it('shows labour alone when there are no parts or other costs', () => {
    expect(
      quoteBreakdownLines({ quoteMode: 'labour', workflowLayoutEnabled: false, addonTotal: 0, subtotals: labourOnly, hasTravel: false }),
    ).toEqual([{ label: 'Labour', amount: 50000 }]);
  });

  it('adds parts and other lines with the same amounts and hints as before', () => {
    const lines = quoteBreakdownLines({
      quoteMode: 'labour',
      workflowLayoutEnabled: false,
      addonTotal: 0,
      subtotals: { labour: 50000, parts: 12000, other: 3000 },
      hasTravel: true,
    });
    expect(lines).toEqual([
      { label: 'Labour', amount: 50000 },
      { label: 'Parts', amount: 12000, hint: 'No commission' },
      { label: 'Other, including travel', amount: 3000, hint: 'Travel is included' },
    ]);
  });

  it('uses the pass-through hint for other costs when there is no travel', () => {
    const [, other] = quoteBreakdownLines({
      quoteMode: 'labour',
      workflowLayoutEnabled: false,
      addonTotal: 0,
      subtotals: { labour: 0, parts: 0, other: 700 },
      hasTravel: false,
    });
    expect(other).toEqual({ label: 'Other, including travel', amount: 700, hint: 'No commission · passed through at cost' });
  });

  it('shows the add-on amount for fixed add-ons when the workflow layout is off', () => {
    expect(
      quoteBreakdownLines({ quoteMode: 'fixed_addons', workflowLayoutEnabled: false, addonTotal: 8900, subtotals: labourOnly, hasTravel: false }),
    ).toEqual([{ label: 'Add-ons only', amount: 8900, hint: 'The approved package remains unchanged' }]);
  });

  it('returns no lines for fixed add-ons when the workflow layout is on (text shown instead)', () => {
    expect(
      quoteBreakdownLines({ quoteMode: 'fixed_addons', workflowLayoutEnabled: true, addonTotal: 8900, subtotals: labourOnly, hasTravel: false }),
    ).toEqual([]);
  });
});
