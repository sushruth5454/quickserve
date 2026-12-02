import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Button, Card, EmptyState, ErrorState, Header, InlineAlert, Input, Screen, Skeleton, Text } from '../../components/ui';
import { listAudit, type AdminAuditEntry } from '../../lib/adminApi';
import { useAuth } from '../../lib/auth';
import { useTheme } from '../../theme';
import { formatMoneyReadAt } from '../money/moneyReadback';
import { useMoneyReadback } from '../money/useMoneyReadback';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default function AdminAuditScreen() {
  const t = useTheme();
  const { userId, activeRole } = useAuth();
  const { target: routeTarget } = useLocalSearchParams<{ target?: string }>();
  const [targetInput, setTargetInput] = useState(routeTarget ?? '');
  const [target, setTarget] = useState(routeTarget ?? '');
  const [filterError, setFilterError] = useState<string | null>(null);

  useEffect(() => {
    const nextTarget = routeTarget ?? '';
    setTargetInput(nextTarget);
    setTarget(nextTarget);
  }, [routeTarget]);

  const normalized = target.trim();
  const read = useCallback(() => {
    if (normalized && !UUID.test(normalized)) {
      return Promise.reject(new Error('Enter a full target UUID or leave the filter blank.'));
    }
    return listAudit(normalized || null, 100);
  }, [normalized]);
  const readback = useMoneyReadback({
    key: `admin-audit:${userId ?? 'signed-out'}:admin:${activeRole}:${normalized}`,
    enabled: Boolean(userId),
    read,
  });
  const rows: AdminAuditEntry[] | null = readback.data ?? null;
  const load = readback.reload;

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
      {rows?.map((row) => (
        <Card key={row.id} gap={t.spacing.sm}>
          <Text variant="calloutStrong">{row.action.replaceAll('_', ' ')}</Text>
          <Text variant="footnote">By {row.admin_name} · {new Date(row.created_at).toLocaleString('en-IN')}</Text>
          <Text variant="caption" color="muted">Target: {row.target_id ?? '—'}</Text>
          <Text variant="caption" color="muted">{JSON.stringify(row.details)}</Text>
        </Card>
      ))}
    </Screen>
  );
}
