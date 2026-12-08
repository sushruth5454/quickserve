import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Card, EmptyState, ErrorState, Header, Screen, Skeleton, Text } from '../../components/ui';
import { getClientErrorSummary, type ClientErrorSummary } from '../../lib/adminApi';
import { useTheme } from '../../theme';

const WINDOWS = [
  { hours: 24, label: 'Last 24 h' },
  { hours: 168, label: 'Last 7 d' },
] as const;

export default function AdminClientErrorsScreen() {
  const t = useTheme();
  const [windowHours, setWindowHours] = useState<number>(24);
  const [summary, setSummary] = useState<ClientErrorSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const generationRef = useRef(0);

  const load = useCallback(async () => {
    const generation = ++generationRef.current;
    setRefreshing(true);
    try {
      const next = await getClientErrorSummary(windowHours);
      if (generation !== generationRef.current) return;
      setSummary(next);
      setError(null);
    } catch (e) {
      if (generation !== generationRef.current) return;
      setError((e as Error).message);
    } finally {
      if (generation === generationRef.current) setRefreshing(false);
    }
  }, [windowHours]);

  useEffect(() => {
    setSummary(null);
    void load();
  }, [load]);

  return (
    <Screen
      header={<Header title="Client errors" subtitle="Crashes and handled errors reported by the app. Personal data is scrubbed on device." />}
      refreshing={refreshing}
      onRefresh={load}
    >
      <Card gap={t.spacing.sm}>
        {WINDOWS.map((w) => (
          <Button
            key={w.hours}
            title={w.label}
            size="sm"
            variant={windowHours === w.hours ? 'primary' : 'outline'}
            onPress={() => setWindowHours(w.hours)}
          />
        ))}
      </Card>
      {error && !summary ? <ErrorState message={error} onRetry={load} /> : null}
      {!summary && !error ? <Skeleton height={320} radius={t.radii.lg} /> : null}
      {summary ? (
        <>
          <Card gap={t.spacing.xs}>
            <Text variant="calloutStrong">{summary.total_occurrences} occurrences in {summary.total_events} reports</Text>
            {error ? <Text variant="caption" color="muted">Refresh failed: {error}</Text> : null}
          </Card>
          <Card gap={t.spacing.xs}>
            <Text variant="calloutStrong">By platform</Text>
            {summary.by_platform.length === 0 ? <Text variant="caption" color="muted">No reports</Text> : null}
            {summary.by_platform.map((p) => (
              <Text key={p.platform} variant="footnote">{p.platform}: {p.occurrences}</Text>
            ))}
          </Card>
          <Card gap={t.spacing.xs}>
            <Text variant="calloutStrong">By app version</Text>
            {summary.by_version.length === 0 ? <Text variant="caption" color="muted">No reports</Text> : null}
            {summary.by_version.map((v) => (
              <Text key={`${v.app_version ?? 'unknown'}-${v.platform}`} variant="footnote">
                {v.app_version ?? 'unknown'} · {v.platform}: {v.occurrences}
              </Text>
            ))}
          </Card>
          {summary.top.length === 0 ? <EmptyState compact title="No client errors" message="Nothing was reported in this window." /> : null}
          {summary.top.map((row) => (
            <Card key={row.fingerprint} gap={t.spacing.xs}>
              <Text variant="calloutStrong">{row.error_name ?? 'Error'}: {row.message ?? '—'}</Text>
              <Text variant="caption" color="muted">Fingerprint {row.fingerprint} · route {row.route ?? '—'}</Text>
              <Text variant="caption" color="muted">
                {row.occurrences} occurrences · {row.installs} installs · last seen {new Date(row.last_seen).toLocaleString('en-IN')}
              </Text>
              {row.stack ? <Text variant="caption" color="muted">{row.stack.slice(0, 400)}</Text> : null}
            </Card>
          ))}
        </>
      ) : null}
    </Screen>
  );
}
