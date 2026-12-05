import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import { Badge, Button, Card, Chip, EmptyState, ErrorState, Header, InlineAlert, RatingStars, Screen, SkeletonCard, Text, useToast } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { useFeature } from '../../lib/featureFlags';
import { useTheme } from '../../theme';
import { listProviderReviews, replyToReview } from './api';
import { editableUntil, replyErrorMessage, replyState, summarize, type ProviderReview } from './model';
import { ReplySheet } from './ReplySheet';

type Filter = 'all' | 'needs_reply';

const dateLabel = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export function ReviewCard({ review, repliesOn, now, onReply }: { review: ProviderReview; repliesOn: boolean; now: number; onReply: (review: ProviderReview) => void }) {
  const t = useTheme();
  const state = replyState(review, now);
  const until = editableUntil(review);
  return (
    <Card gap={t.spacing.sm}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <RatingStars value={review.rating} size={14} label="Rating" />
        <Text variant="caption" color="muted">{dateLabel(review.created_at)}</Text>
      </View>
      <Text variant="callout" color={review.comment ? 'text' : 'muted'}>{review.comment || 'No written comment.'}</Text>
      {review.tags.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.xs }}>
          {review.tags.map((tag) => <Badge key={tag} label={tag.replaceAll('_', ' ')} tone="neutral" />)}
        </View>
      ) : null}
      {review.provider_reply ? (
        <View style={{ gap: t.spacing.xs, borderRadius: t.radii.md, backgroundColor: t.colors.surfaceAlt, padding: t.spacing.md }}>
          <Text variant="footnoteStrong" color="muted">Your reply</Text>
          <Text variant="callout">{review.provider_reply}</Text>
          {state === 'editable' && until ? <Text variant="caption" color="muted">You can edit this until {dateLabel(until.toISOString())}.</Text> : null}
          {state === 'locked' ? <Text variant="caption" color="muted">The 7-day edit window has ended.</Text> : null}
        </View>
      ) : null}
      {repliesOn && state !== 'locked' ? (
        <Button
          title={state === 'editable' ? 'Edit reply' : 'Reply'}
          size="sm"
          variant={state === 'editable' ? 'ghost' : 'outline'}
          style={{ alignSelf: 'flex-start' }}
          accessibilityLabel={`${state === 'editable' ? 'Edit reply to' : 'Reply to'} ${review.rating} star review`}
          onPress={() => onReply(review)}
        />
      ) : null}
    </Card>
  );
}

export default function ProviderReviewsScreen() {
  const t = useTheme();
  const toast = useToast();
  const { userId } = useAuth();
  const repliesOn = useFeature('review_replies');
  const [reviews, setReviews] = useState<ProviderReview[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [target, setTarget] = useState<ProviderReview | null>(null);
  const [saving, setSaving] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const sequence = useRef(0);

  const load = useCallback(async () => {
    if (!userId) return;
    const request = ++sequence.current;
    try {
      const rows = await listProviderReviews(userId);
      if (request !== sequence.current) return;
      setReviews(rows);
      setLoadError(null);
    } catch (error) {
      if (request !== sequence.current) return;
      setLoadError(error instanceof Error ? error.message : 'Reviews could not be loaded.');
    }
  }, [userId]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const submit = async (text: string) => {
    if (!target || saving) return;
    setSaving(true);
    setReplyError(null);
    try {
      await replyToReview(target.id, text);
      setTarget(null);
      toast({ message: 'Reply saved', tone: 'success' });
      await load();
    } catch (error) {
      setReplyError(replyErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const now = Date.now();
  const summary = summarize(reviews ?? []);
  const needsReply = (reviews ?? []).filter((review) => !review.provider_reply);
  const shown = filter === 'needs_reply' ? needsReply : reviews ?? [];

  return (
    <Screen
      header={<Header title="Reviews" onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />}
      gap={t.spacing.lg}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void load().finally(() => setRefreshing(false));
      }}
    >
      {reviews === null && loadError ? (
        <ErrorState title="Reviews could not be loaded" message={loadError} onRetry={() => void load()} />
      ) : reviews === null ? (
        <SkeletonCard lines={4} />
      ) : (
        <>
          <Card gap={t.spacing.xs} style={{ alignItems: 'center' }}>
            <Text variant="display" tabular>{summary.count ? summary.average.toFixed(1) : '–'}</Text>
            <RatingStars value={summary.average} size={16} count={summary.count} />
            <Text variant="footnote" color="muted">{summary.count === 1 ? '1 review' : `${summary.count} reviews`}</Text>
          </Card>
          <InlineAlert message={loadError} />
          {repliesOn && summary.count > 0 ? (
            <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
              <Chip label="All" selected={filter === 'all'} onPress={() => setFilter('all')} />
              <Chip label={`Needs reply (${needsReply.length})`} selected={filter === 'needs_reply'} onPress={() => setFilter('needs_reply')} />
            </View>
          ) : null}
          {shown.length ? (
            shown.map((review) => (
              <ReviewCard
                key={review.id}
                review={review}
                repliesOn={repliesOn}
                now={now}
                onReply={(item) => {
                  setReplyError(null);
                  setTarget(item);
                }}
              />
            ))
          ) : (
            <EmptyState
              compact
              title={summary.count ? 'Every review has a reply' : 'No reviews yet'}
              message={summary.count ? 'Nothing is waiting for a response.' : 'Customer reviews appear here after completed jobs.'}
            />
          )}
        </>
      )}
      <ReplySheet
        visible={target !== null}
        initial={target?.provider_reply ?? ''}
        saving={saving}
        error={replyError}
        onClose={() => setTarget(null)}
        onSubmit={(text) => void submit(text)}
      />
    </Screen>
  );
}
