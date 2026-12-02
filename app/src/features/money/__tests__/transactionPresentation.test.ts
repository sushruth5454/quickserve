import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const providerEarningsSource = readFileSync(
  join(__dirname, '..', '..', 'moneyScreens', 'ProviderEarningsScreen.tsx'),
  'utf8',
);
const earningsStatementSource = readFileSync(
  join(__dirname, '..', '..', 'moneyScreens', 'EarningsStatementScreen.tsx'),
  'utf8',
);
const adminBookingSource = readFileSync(
  join(__dirname, '..', '..', 'moneyScreens', 'AdminBookingDetailScreen.tsx'),
  'utf8',
);
const adminPayoutsSource = readFileSync(
  join(__dirname, '..', '..', 'moneyScreens', 'AdminPayoutsScreen.tsx'),
  'utf8',
);

describe('money screen text presentation', () => {
  it('MN-CARD-REFERENCE-WRAP: keeps payout references and financial breakdowns untruncated', () => {
    const rowsStart = providerEarningsSource.indexOf('{g.items.map((p, i) => {');
    const rowsEnd = providerEarningsSource.indexOf('</Card>', rowsStart);
    const rows = providerEarningsSource.slice(rowsStart, rowsEnd);

    expect(rowsStart).toBeGreaterThanOrEqual(0);
    expect(rowsEnd).toBeGreaterThan(rowsStart);
    expect(rows).toContain('bookingRef(');
    expect(rows).toContain('formatINR(p.gross)');
    expect(rows).toContain('payoutTransferTimestampLabel');
    expect(rows).not.toContain('numberOfLines={1}');
    expect(rows).toContain('critical');
  });

  it('allows the next-release InfoLine and money values to wrap at large text sizes', () => {
    const infoLineStart = providerEarningsSource.indexOf('function InfoLine(');
    const infoLine = providerEarningsSource.slice(infoLineStart);

    expect(infoLineStart).toBeGreaterThanOrEqual(0);
    expect(infoLine).not.toContain('numberOfLines={1}');
    expect(infoLine).toContain('critical');
    expect(infoLine).toContain('props.detail');
  });

  it('labels current payout amounts and reversal history without a second deduction', () => {
    expect(earningsStatementSource).toContain('Current payout amount recorded');
    expect(earningsStatementSource).toContain('Recorded transfer reversals');
    expect(earningsStatementSource).toContain('not deducted again');
    expect(earningsStatementSource).not.toContain('Net payout before reversals');

    const amountLineStart = earningsStatementSource.indexOf('function AmountLine(');
    const amountLine = earningsStatementSource.slice(amountLineStart);
    expect(amountLineStart).toBeGreaterThanOrEqual(0);
    expect(amountLine).not.toContain('numberOfLines={1}');
    expect(amountLine).toContain('critical');
  });

  it('keeps admin payout amounts, rail and gateway context, and full references visible', () => {
    expect(adminBookingSource).toContain('Current payout amount recorded');
    expect(adminBookingSource).toContain('Transfer amount recorded');
    expect(adminBookingSource).toContain('Rail {transfer.rail ||');
    expect(adminBookingSource).toContain('Gateway {transfer.gateway_status ||');
    expect(adminPayoutsSource).toContain('Current payout amount recorded');
    expect(adminPayoutsSource).toContain('Rail {transfer.rail ||');
    expect(adminPayoutsSource).toContain('Gateway {transfer.gateway_status ||');
    expect(adminPayoutsSource).toContain('Payout {payout.id}');
    expect(adminPayoutsSource).toContain('Transfer {transfer.id}');
    expect(adminPayoutsSource).not.toContain('.slice(0, 8)');
  });
});
