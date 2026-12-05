import { supabase } from '../../lib/supabase';
import type { ProviderReview } from './model';

const REVIEW_COLUMNS = 'id, rating, comment, tags, provider_reply, provider_reply_at, created_at';
const REVIEW_LIMIT = 100;

export async function listProviderReviews(providerId: string): Promise<ProviderReview[]> {
  const { data, error } = await supabase
    .from('reviews')
    .select(REVIEW_COLUMNS)
    .eq('provider_id', providerId)
    .order('created_at', { ascending: false })
    .limit(REVIEW_LIMIT);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as (Omit<ProviderReview, 'tags'> & { tags: string[] | null })[];
  return rows.map((row) => ({ ...row, tags: row.tags ?? [] }));
}

/** Errors keep their Postgres `code` so the screen can tell "not your review" (42501) from a closed edit window. */
export async function replyToReview(reviewId: string, reply: string): Promise<{ provider_reply: string; provider_reply_at: string }> {
  const { data, error } = await supabase.rpc('reply_to_review', { p_review_id: reviewId, p_reply: reply });
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data as { provider_reply: string; provider_reply_at: string };
}
