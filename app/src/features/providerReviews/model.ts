export const REPLY_MAX_LENGTH = 1000;
export const REPLY_EDIT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export interface ProviderReview {
  id: string;
  rating: number;
  comment: string | null;
  tags: string[];
  provider_reply: string | null;
  provider_reply_at: string | null;
  created_at: string;
}

export type ReplyState = 'none' | 'editable' | 'locked';

/** The RPC anchors the 7-day edit window on the first reply; a reply stored before that column existed is locked. */
export function replyState(review: Pick<ProviderReview, 'provider_reply' | 'provider_reply_at'>, now: number): ReplyState {
  if (!review.provider_reply) return 'none';
  if (!review.provider_reply_at) return 'locked';
  return now <= Date.parse(review.provider_reply_at) + REPLY_EDIT_WINDOW_MS ? 'editable' : 'locked';
}

export function editableUntil(review: Pick<ProviderReview, 'provider_reply_at'>): Date | null {
  return review.provider_reply_at ? new Date(Date.parse(review.provider_reply_at) + REPLY_EDIT_WINDOW_MS) : null;
}

export function summarize(reviews: ProviderReview[]): { count: number; average: number; counts: number[] } {
  const counts = [0, 0, 0, 0, 0];
  let sum = 0;
  for (const review of reviews) {
    const star = Math.min(5, Math.max(1, Math.round(review.rating)));
    counts[5 - star] = (counts[5 - star] ?? 0) + 1;
    sum += review.rating;
  }
  return { count: reviews.length, average: reviews.length ? sum / reviews.length : 0, counts };
}

export function validateReply(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return 'Write a reply before sending.';
  if (trimmed.length > REPLY_MAX_LENGTH) return `Keep your reply under ${REPLY_MAX_LENGTH} characters.`;
  return null;
}

export function replyErrorMessage(error: unknown): string {
  const e = error as { code?: string; message?: string } | null;
  if (e?.code === '42501') return 'You can only reply to reviews of your own business.';
  return e?.message || 'Your reply could not be saved. Try again.';
}
