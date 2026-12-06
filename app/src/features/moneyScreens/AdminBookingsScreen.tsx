import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { Badge, Button, Card, EmptyState, ErrorState, Header, InlineAlert, Input, Screen, SegmentedControl, Skeleton, Text } from '../../components/ui';
import { listBookings, type AdminBooking } from '../../lib/adminApi';
import { useAuth } from '../../lib/auth';
import { formatINR } from '../../lib/money';
import { scheduleLabel } from '../../lib/schedule';
import { useTheme } from '../../theme';
import { formatMoneyReadAt } from '../money/moneyReadback';
import { useMoneyReadback } from '../money/useMoneyReadback';
import { useAppFeatureFlags } from '../../lib/featureFlags';

function useAdminBookingsController() {
  const t = useTheme();
  const { userId, activeRole } = useAuth();
  const [filter, setFilter] = useState('active');
  const [q, setQ] = useState('');
  const read = useCallback(() => listBookings(filter, q.trim() || null), [filter, q]);
  const readback = useMoneyReadback<AdminBooking[]>({
    key: `admin-bookings:${userId ?? 'signed-out'}:admin:${activeRole}:${filter}:${q.trim()}`,
    enabled: Boolean(userId),
    read,
  });
  const rows = readback.data ?? null;
  const error = readback.error;
  const load = readback.reload;
  return { t, filter, setFilter, q, setQ, rows, error, load, readback };
}

export default function AdminBookingsScreen() {
  const { t, filter, setFilter, q, setQ, rows, error, load, readback } = useAdminBookingsController();
  const flags = useAppFeatureFlags();
  const moneyLayoutEnabled = flags.isOn('oorva_admin_money_ux');
  const cx = flags.isOn('oorva_brand') && flags.isOn('oorva_cx_admin');
  return (
    <Screen
      header={<Header title="All bookings" subtitle="Payments and disputes" />}
      refreshing={readback.refreshing}
      onRefresh={load}
    >
      <Input label="Search" placeholder="Booking, name or service" value={q} onChangeText={setQ} />
      <SegmentedControl
        options={[{ value: 'active', label: 'Active' }, { value: 'disputed', label: 'Disputes' }, { value: 'all', label: 'All' }]}
        value={filter}
        onChange={setFilter}
      />
      {moneyLayoutEnabled ? <Text variant="caption" color="muted">Active filter: {filter}{q.trim() ? ` · Search: ${q.trim()}` : ''}</Text> : null}
      {error && !readback.hasData ? <ErrorState message={error} onRetry={load} /> : !readback.hasData ? <Skeleton height={420} radius={t.radii.lg} /> : null}
      {readback.hasData && readback.lastSuccessfulAt != null ? (
        <Card gap={t.spacing.xs}>
          {error ? <InlineAlert message={`Refresh failed; showing the last successful booking list. ${error}`} /> : null}
          <Text variant="caption" color="muted">Last updated {formatMoneyReadAt(readback.lastSuccessfulAt)}</Text>
          {error ? <Button title="Retry bookings refresh" size="sm" variant="outline" onPress={() => void load()} /> : null}
        </Card>
      ) : null}
      {rows?.length === 0 ? (
        <EmptyState
          compact
          title={moneyLayoutEnabled ? 'No matching bookings' : 'No bookings'}
          message="No bookings match this filter."
          actionLabel={moneyLayoutEnabled ? 'Clear filters' : undefined}
          onAction={moneyLayoutEnabled ? () => {
            if (q === '' && filter === 'all') void load();
            else {
              setQ('');
              setFilter('all');
            }
          } : undefined}
          secondaryLabel={moneyLayoutEnabled ? 'Retry search' : undefined}
          onSecondary={moneyLayoutEnabled ? () => void load() : undefined}
        />
      ) : null}
      {moneyLayoutEnabled && rows && rows.length >= 200 ? <Text variant="caption" color="muted">Showing up to the latest 200 bookings.</Text> : null}
      {rows?.map((b) => (
        <Card key={b.id} onPress={() => router.push({ pathname: '/admin/booking/[id]', params: { id: b.id } })}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text variant="calloutStrong" style={{ flex: 1 }}>{b.category}</Text>
            <Badge label={b.status.replaceAll('_', ' ')} tone={b.status === 'disputed' ? 'danger' : 'neutral'} />
          </View>
          {moneyLayoutEnabled ? <Text variant="caption" color="muted" critical>Booking {b.id}</Text> : null}
          <Text variant="footnote" color="textSecondary">{b.customer} → {b.provider}</Text>
          <Text variant="caption" color="muted">
            {b.city} · {b.scheduled_at ? scheduleLabel(b.scheduled_at) : new Date(b.created_at).toLocaleDateString('en-IN')}
          </Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text variant="calloutStrong">Booking total {formatINR(b.total_amount)}</Text>
            {cx ? null : <Text variant="footnote" color="muted">Legacy paid total {formatINR(b.paid_paise)}</Text>}
          </View>
          {cx ? null : <View style={{ gap: t.spacing.xs }}>
            <Text variant="caption" color="muted">
              Cash captured {formatINR(b.cash_captured_paise)} · Coins applied {formatINR(b.coins_applied_paise)}
              {' · Demo captured '}{formatINR(b.demo_captured_paise)}
            </Text>
            <Text variant="caption" color="muted">
              Refund pending {formatINR(b.refund_pending_paise)} · Processing {formatINR(b.refund_processing_paise)}
              {' · Completed '}{formatINR(b.refund_completed_paise)}
              {' · Failed attempts '}{formatINR(b.refund_failed_paise)}
            </Text>
            <Text variant="captionStrong">Net held {formatINR(b.net_held_paise)}</Text>
          </View>}
          {moneyLayoutEnabled ? <Text variant="captionStrong" color="primaryText">View booking details</Text> : null}
        </Card>
      ))}
    </Screen>
  );
}
