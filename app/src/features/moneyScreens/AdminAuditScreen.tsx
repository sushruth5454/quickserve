import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Card, EmptyState, ErrorState, Header, InlineAlert, Input, Screen, Skeleton, Text } from '../../components/ui';
import { listAudit, type AdminAuditEntry } from '../../lib/adminApi';
import { ADMIN_PAGE_SIZE, adminAtCap, adminPeekPage, adminSlicePage } from '../../lib/adminPaging';
import { useAuth } from '../../lib/auth';
import { useTheme } from '../../theme';
import { formatMoneyReadAt } from '../money/moneyReadback';
import { useMoneyReadback } from '../money/useMoneyReadback';
import { useAppFeatureFlags } from '../../lib/featureFlags';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default function AdminAuditScreen() {
  const t = useTheme();
  const { userId, activeRole } = useAuth();
  const flags = useAppFeatureFlags();
  const moneyLayoutEnabled = flags.isOn('oorva_admin_money_ux');
  const cx = flags.isOn('oorva_brand') && flags.isOn('oorva_cx_admin');
  const { target: routeTarget } = useLocalSearchParams<{ target?: string }>();
  const [targetInput, setTargetInput] = useState(routeTarget ?? '');
  const [target, setTarget] = useState(routeTarget ?? '');
  const [filterError, setFilterError] = useState<string | null>(null);
  const [shown, setShown] = useState(ADMIN_PAGE_SIZE);
  const [loadingMore, setLoadingMore] = useState(false);
  const shownRef = useRef(ADMIN_PAGE_SIZE);

  useEffect(() => {
    const nextTarget = routeTarget ?? '';
    setTargetInput(nextTarget);
    setTarget(nextTarget);
  }, [routeTarget]);

  const normalized = target.trim();
  useEffect(() => {
    shownRef.current = ADMIN_PAGE_SIZE;
    setShown(ADMIN_PAGE_SIZE);
  }, [normalized]);
  const read = useCallback(() => {
    if (normalized && !UUID.test(normalized)) {
      return Promise.reject(new Error('Enter a full target UUID or leave the filter blank.'));
    }
    if (cx) return listAudit(normalized || null, adminPeekPage(shownRef.current).limit);
    return listAudit(normalized || null, 100);
  }, [normalized, cx]);
  const readback = useMoneyReadback({
    key: `admin-audit:${userId ?? 'signed-out'}:admin:${activeRole}:${normalized}`,
    enabled: Boolean(userId),
    read,
  });
  const page = cx && readback.data ? adminSlicePage(readback.data, shown) : null;
  const rows: AdminAuditEntry[] | null = page ? page.rows : readback.data ?? null;
  const load = readback.reload;
  const loadMore = async () => {
    shownRef.current += ADMIN_PAGE_SIZE;
    setShown(shownRef.current);
    setLoadingMore(true);
    try {
      await load();
    } finally {
      setLoadingMore(false);
    }
  };

  const applyFilter = () => {
    const normalized = targetInput.trim();
    if (normalized && !UUID.test(normalized)) {
      setFilterError('Enter a full target UUID or leave the filter blank.');
      return;
    }
    setFilterError(null);
    setTarget(normalized);
  };

  return (
    <Screen
      header={<Header title="Admin audit log" subtitle="Administrative actions and dispute outcomes" />}
      refreshing={readback.refreshing}
      onRefresh={load}
    >
      <Card gap={t.spacing.md}>
        <Input
          label="Target ID (optional)"
          placeholder="UUID"
          value={targetInput}
          onChangeText={setTargetInput}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Button title="Apply filter" variant="outline" onPress={applyFilter} />
        {moneyLayoutEnabled ? <Text variant="caption" color="muted" critical>Active target: {normalized || 'All targets'}</Text> : null}
        {filterError ? <InlineAlert message={filterError} /> : null}
      </Card>
      {readback.error && !readback.hasData ? <ErrorState message={readback.error} onRetry={load} /> : !readback.hasData ? <Skeleton height={420} radius={t.radii.lg} /> : null}
      {readback.hasData && readback.lastSuccessfulAt != null ? (
        <Card gap={t.spacing.xs}>
          {readback.error ? <InlineAlert message={`Refresh failed; showing the last successful audit read. ${readback.error}`} /> : null}
          <Text variant="caption" color="muted">Last updated {formatMoneyReadAt(readback.lastSuccessfulAt)}</Text>
          {readback.error ? <Button title="Retry audit refresh" size="sm" variant="outline" onPress={() => void load()} /> : null}
        </Card>
      ) : null}
      {rows?.length === 0 ? <EmptyState compact title="No audit entries" message="Try a different target ID or clear the filter." /> : null}
      {rows?.map((row) => moneyLayoutEnabled ? <AuditDetail key={row.id} row={row} /> : (
        <Card key={row.id} gap={t.spacing.sm}>
          <Text variant="calloutStrong">{row.action.replaceAll('_', ' ')}</Text>
          <Text variant="footnote">By {row.admin_name} · {new Date(row.created_at).toLocaleString('en-IN')}</Text>
          <Text variant="caption" color="muted">Target: {row.target_id ?? '—'}</Text>
          <Text variant="caption" color="muted">{JSON.stringify(row.details)}</Text>
        </Card>
      ))}
      {cx && rows?.length ? (
        <>
          <Text variant="caption" color="muted">Showing latest {rows.length} entries{page?.hasMore ? '' : ' · end of the log'}</Text>
          {page?.hasMore && adminAtCap(shown, page.hasMore) ? (
            <Text variant="caption" color="muted">Older entries are not listed here. Filter by target ID to find them.</Text>
          ) : page?.hasMore ? (
            <Button title="Load more" variant="outline" loading={loadingMore} disabled={loadingMore} onPress={() => void loadMore()} />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

function AuditDetail({ row }: { row: AdminAuditEntry }) {
  const t = useTheme();
  const [expanded, setExpanded] = useState(false);
  return (
    <Card gap={t.spacing.sm}>
      <Text variant="calloutStrong" critical>{row.action.replaceAll('_', ' ')}</Text>
      <Text variant="footnote" critical>By {row.admin_name} · {new Date(row.created_at).toLocaleString('en-IN')}</Text>
      <Text variant="caption" color="muted" critical>Target: {row.target_id ?? '—'}</Text>
      <Button title={expanded ? 'Hide evidence' : 'Show evidence'} variant="outline" onPress={() => setExpanded(!expanded)} />
      {expanded ? (
        <>
          <Text variant="caption" critical>Action key: {row.action}</Text>
          <Text variant="caption" critical>Actor ID: {row.admin_id}</Text>
          <Text variant="caption" critical>{JSON.stringify(row.details)}</Text>
        </>
      ) : null}
    </Card>
  );
}
