import {
  formatIstDate,
  formatIstDateTime,
  payoutBreakdownMatches,
  payoutStateCopy,
} from '../providerInsights';
import type { PayoutDisplayState, PayoutStatusRow } from '../types';

const status = (overrides: Partial<PayoutStatusRow>): PayoutStatusRow => ({
  payout_id: 'payout-1',
  payout_state: 'queued',
  state_at: null,
  hold_until: null,
  failed_attempts: null,
  transferred_amount: 0,
  reversed_amount: 0,
  recovered_amount: 0,
  utr: null,
  ...overrides,
});

describe('formatIstDateTime / formatIstDate', () => {
  it('converts UTC instants to IST wall-clock time', () => {
    // 2026-12-08 13:49 UTC is 19:19 IST on the same day.
    expect(formatIstDateTime('2026-12-08T13:49:00Z')).toBe('8 Dec 2026, 7:19 pm IST');
    expect(formatIstDate('2026-12-08T13:49:00Z')).toBe('8 Dec 2026');
  });

  it('rolls over the date across the IST midnight boundary', () => {
    // 2026-12-07 19:00 UTC is 2026-12-08 00:30 IST.
    expect(formatIstDateTime('2026-12-07T19:00:00Z')).toBe('8 Dec 2026, 12:30 am IST');
  });

  it('handles invalid input without throwing', () => {
    expect(formatIstDateTime('not-a-date')).toBe('an unknown time');
    expect(formatIstDate('not-a-date')).toBe('an unknown date');
  });
});

describe('payoutBreakdownMatches', () => {
  it('matches gross − commission − GST on commission = amount (demo booking figures)', () => {
    expect(payoutBreakdownMatches({ gross: 240000, commission: 10000, gst: 1800, amount: 228200 })).toBe(true);
  });

  it('flags a breakdown that does not reconcile', () => {
    expect(payoutBreakdownMatches({ gross: 240000, commission: 10000, gst: 1800, amount: 228000 })).toBe(false);
  });
});

describe('payoutStateCopy', () => {
  const cases: Array<[PayoutDisplayState, Partial<PayoutStatusRow>, string]> = [
    ['on_hold', { hold_until: '2026-12-08T13:49:21Z' }, 'On hold until 8 Dec 2026, 7:19 pm IST'],
    ['needs_account', {}, 'Payout account needed'],
    ['rail_not_enabled', {}, 'Payouts not enabled yet'],
    ['processing', { state_at: '2026-12-09T10:00:00Z' }, 'Processing'],
    ['transferred', { state_at: '2026-12-09T10:00:00Z', utr: 'UTR123' }, 'Transferred on 9 Dec 2026'],
    ['retrying', { failed_attempts: 2, state_at: '2026-12-09T10:00:00Z' }, "Failed — we'll retry"],
    ['failed', {}, 'Transfer failed'],
    ['reversed', {}, 'Reversed'],
    ['partially_reversed', {}, 'Partly reversed'],
    ['dispute_hold', {}, 'On hold · dispute'],
    ['demo', {}, 'Demo only'],
    ['partially_transferred', {}, 'Partly transferred'],
    ['queued', {}, 'Queued for transfer'],
    ['unknown', {}, 'Status unavailable'],
  ];

  it.each(cases)('renders %s with the expected label', (state, extra, label) => {
    expect(payoutStateCopy(status({ payout_state: state, ...extra })).label).toBe(label);
  });

  it('asks for a payout account only in the needs_account state', () => {
    const states: PayoutDisplayState[] = [
      'on_hold', 'needs_account', 'rail_not_enabled', 'processing', 'transferred', 'retrying',
      'failed', 'reversed', 'partially_reversed', 'dispute_hold', 'demo', 'partially_transferred', 'queued', 'unknown',
    ];
    for (const state of states) {
      expect(payoutStateCopy(status({ payout_state: state })).needsAccount).toBe(state === 'needs_account');
    }
  });

  it('explains the 24 h hold with the release date in IST', () => {
    const copy = payoutStateCopy(status({ payout_state: 'on_hold', hold_until: '2026-12-08T13:49:21Z' }));
    expect(copy.detail).toBe('Held for 24 h after completion for disputes and refunds.');
    expect(copy.tone).toBe('warning');
  });

  it('shows the UTR when one is recorded and says so when it is not', () => {
    expect(payoutStateCopy(status({ payout_state: 'transferred', utr: 'UTR123' })).detail).toBe('Bank reference (UTR): UTR123');
    expect(payoutStateCopy(status({ payout_state: 'transferred' })).detail).toBe('The bank reference is not available here.');
  });

  it('counts the failed attempts in the retry copy', () => {
    const one = payoutStateCopy(status({ payout_state: 'retrying', failed_attempts: 1 }));
    const three = payoutStateCopy(status({ payout_state: 'retrying', failed_attempts: 3 }));
    expect(one.detail).toMatch(/^The last attempt did not go through/);
    expect(three.detail).toMatch(/^The last 3 attempts did not go through/);
  });

  it('never describes a payout as processing unless the server says so', () => {
    const copy = payoutStateCopy(status({ payout_state: 'on_hold' }));
    expect(copy.label).not.toMatch(/processing/i);
    expect(copy.detail).not.toMatch(/may still be processing/);
  });
});
