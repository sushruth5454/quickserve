import { editableUntil, REPLY_EDIT_WINDOW_MS, REPLY_MAX_LENGTH, replyErrorMessage, replyState, summarize, validateReply, type ProviderReview } from '../model';

const NOW = Date.parse('2026-05-10T12:00:00Z');
const review = (patch: Partial<ProviderReview> = {}): ProviderReview => ({
  id: 'r1',
  rating: 5,
  comment: null,
  tags: [],
  provider_reply: null,
  provider_reply_at: null,
  created_at: '2026-05-01T00:00:00Z',
  ...patch,
});

describe('replyState', () => {
  it('is none without a reply', () => {
    expect(replyState(review(), NOW)).toBe('none');
  });

  it('is editable inside the 7-day window and locked after it', () => {
    const repliedAt = new Date(NOW - REPLY_EDIT_WINDOW_MS + 60_000).toISOString();
    expect(replyState(review({ provider_reply: 'Thanks', provider_reply_at: repliedAt }), NOW)).toBe('editable');
    const old = new Date(NOW - REPLY_EDIT_WINDOW_MS - 60_000).toISOString();
    expect(replyState(review({ provider_reply: 'Thanks', provider_reply_at: old }), NOW)).toBe('locked');
  });

  it('locks a legacy reply that has no timestamp', () => {
    expect(replyState(review({ provider_reply: 'Thanks' }), NOW)).toBe('locked');
  });

  it('computes the edit deadline from the first reply', () => {
    expect(editableUntil(review({ provider_reply_at: '2026-05-01T00:00:00Z' }))?.toISOString()).toBe('2026-05-08T00:00:00.000Z');
    expect(editableUntil(review())).toBeNull();
  });
});

describe('summarize', () => {
  it('averages and buckets ratings from 5 stars down', () => {
    const result = summarize([review({ rating: 5 }), review({ rating: 5 }), review({ rating: 3 }), review({ rating: 1 })]);
    expect(result.count).toBe(4);
    expect(result.average).toBe(3.5);
    expect(result.counts).toEqual([2, 0, 1, 0, 1]);
  });

  it('handles no reviews', () => {
    expect(summarize([])).toEqual({ count: 0, average: 0, counts: [0, 0, 0, 0, 0] });
  });
});

describe('validateReply / replyErrorMessage', () => {
  it('enforces 1-1000 trimmed characters', () => {
    expect(validateReply('   ')).not.toBeNull();
    expect(validateReply('x'.repeat(REPLY_MAX_LENGTH))).toBeNull();
    expect(validateReply('x'.repeat(REPLY_MAX_LENGTH + 1))).not.toBeNull();
  });

  it('maps a permission error and passes server messages through', () => {
    expect(replyErrorMessage({ code: '42501', message: 'x' })).toMatch(/your own business/);
    expect(replyErrorMessage(new Error('Edit window has ended'))).toBe('Edit window has ended');
  });
});
