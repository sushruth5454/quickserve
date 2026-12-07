import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, EmptyState, ErrorState, Header, InlineAlert, ListItem, Screen, Skeleton, Text } from '../../components/ui';
import { getAdminRfqDashboard, type AdminRfqDashboard } from '../rfq/api';
import { useAppFeatureFlags } from '../../lib/featureFlags';
import { ADMIN_PAGE_SIZE, adminAtCap, adminPeekPage, adminSlicePage } from '../../lib/adminPaging';
import { rfqViewState } from '../rfq/rfqStateModel';
import { useTheme } from '../../theme';

type AdminRecentRfq = AdminRfqDashboard['recent_rfqs'][number] & { expires_at: string };
type AdminRfqDashboardWithDeadlines = Omit<AdminRfqDashboard, 'recent_rfqs'> & {
  recent_rfqs: AdminRecentRfq[];
};

export default function AdminRfqsScreen() {
  const t = useTheme();
  const flags = useAppFeatureFlags();
  const cx = flags.isOn('oorva_brand') && flags.isOn('oorva_cx_admin');
  const [dashboard, setDashboard] = useState<AdminRfqDashboardWithDeadlines | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const cxRef = useRef(cx);
  cxRef.current = cx;
  const shown = useRef(ADMIN_PAGE_SIZE);
  const [hasMore, setHasMore] = useState(false);

  const load = useCallback(async () => {
    setNowMs(Date.now());
    setLoading(true);
    setError(null);
    try {
      if (cxRef.current) {
        const page = await getAdminRfqDashboard(adminPeekPage(shown.current)) as AdminRfqDashboardWithDeadlines;
        const sliced = adminSlicePage(page.recent_rfqs, shown.current);
        setHasMore(sliced.hasMore);
        setDashboard({ ...page, recent_rfqs: sliced.rows });
      } else {
        setDashboard(await getAdminRfqDashboard() as AdminRfqDashboardWithDeadlines);
      }
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const loadMore = () => {
    shown.current += ADMIN_PAGE_SIZE;
    void load();
  };

  return (
    <Screen header={<Header title="Product RFQs" subtitle="Marketplace quotation activity" />} gap={t.spacing.md} refreshing={loading} onRefresh={() => void load()}>
      {loading && !dashboard ? <Skeleton height={180} radius={t.radii.lg} /> : null}
      {!loading && error && !dashboard ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      {error && dashboard ? <InlineAlert message={`Refresh failed. Showing saved results. ${error}`} actionLabel="Retry" onAction={() => void load()} /> : null}
      {dashboard ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm }}>
            <Card style={{ flex: 1, minWidth: 140, gap: t.spacing.xs }}>
              <Text variant="caption" color="muted">Open RFQs</Text>
              <Text variant="title2">{dashboard.open_rfqs}</Text>
              <Text variant="caption" color="muted">Raw-open requests past their deadline are excluded.</Text>
            </Card>
            <Card style={{ flex: 1, minWidth: 140, gap: t.spacing.xs }}>
              <Text variant="caption" color="muted">Quotes per RFQ</Text>
              <Text variant="title2">{dashboard.average_quotes_per_rfq}</Text>
              <Text variant="caption" color="muted">{dashboard.total_quotes} current quotes across {dashboard.total_rfqs} requests</Text>
            </Card>
          </View>
          <Card style={{ gap: t.spacing.xs }}>
            <Text variant="caption" color="muted">Average first response time</Text>
            <Text variant="title2">{dashboard.average_response_minutes} min</Text>
          </Card>
          <Text variant="title3">Recent requests</Text>
          {dashboard.recent_rfqs.length ? (() => {
            const rows = dashboard.recent_rfqs.map((rfq) => ({
              rfq,
              state: rfqViewState({
                status: rfq.status,
                expiresAt: rfq.expires_at,
                quoteStatus: null,
                myOutcome: null,
                canSendQuote: false,
                nowMs,
              }),
            }));
            const needsAttention = ({ rfq, state }: (typeof rows)[number]) =>
              rfq.status === 'open' && (rfq.quote_count === 0 || state.blockReason === 'rfq_expired' || state.blockReason === 'deadline_unavailable');
            const ordered = cx
              ? [...rows].sort((a, b) => Number(needsAttention(b)) - Number(needsAttention(a)))
              : rows;
            return ordered.map(({ rfq, state }) => (
              <ListItem
                key={rfq.id}
                icon="document-text-outline"
                title={rfq.title}
                subtitle={cx
                  ? `${rfq.city} · ${state.rfqLabel}${rfq.status === 'open' && rfq.quote_count === 0 ? ' · No quotes yet' : ''} · Deadline ${new Date(rfq.expires_at).toLocaleDateString()} · ${rfq.quote_count} quote(s)`
                  : `${rfq.city} · Raw status ${rfq.status} · ${state.rfqLabel} · Deadline ${new Date(rfq.expires_at).toLocaleDateString()} · ${rfq.quote_count} quote(s)`}
                chevron={false}
              />
            ));
          })() : <EmptyState title="No product RFQs" message="RFQ activity will appear here when the feature is enabled." />}
          {cx && hasMore ? (
            adminAtCap(shown.current, hasMore) ? (
              <Text variant="caption" color="muted">Showing the first {dashboard.recent_rfqs.length} requests, needs-attention first.</Text>
            ) : (
              <Button title="Load more" variant="outline" loading={loading} disabled={loading} onPress={loadMore} />
            )
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
