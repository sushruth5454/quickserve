import { router } from 'expo-router';
import { Fragment, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { HeroAmount } from '../../components/Money';
import {
  Badge,
  Button,
  Card,
  Divider,
  EmptyState,
  ErrorState,
  Header,
  InlineAlert,
  Screen,
  SegmentedControl,
  Skeleton,
  SkeletonCard,
  Text,
} from '../../components/ui';
import { getCommissionTerms, getMyPayoutStatuses, getMyProvider, listMyPayouts, type CommissionTerms } from '../../lib/api';
import { useAppFeatureFlags } from '../../lib/featureFlags';
import { haptics } from '../../lib/haptics';
import { formatINR } from '../../lib/money';
import {
  payoutTransferTimestampLabel,
  payoutVerificationCopy,
  tierProgress,
} from '../../lib/providerInsights';
import { useAuth } from '../../lib/auth';
import type { Payout, PayoutStatusRow, Provider } from '../../lib/types';
import { bookingRef } from '../../lib/schedule';
import { useTheme } from '../../theme';
import { formatMoneyReadAt } from '../money/moneyReadback';
import { useMoneyReadback } from '../money/useMoneyReadback';
import { TransactionCard } from '../../components/money/TransactionCard';
import { payoutAttentionScrollTarget, presentMoneyTransaction } from '../money/transactionPresentation';

const DAY = 24 * 60 * 60 * 1000;
const fmtDay = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const fmtWhen = (iso: string) => new Date(iso).toLocaleString('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function dayLabel(d: Date) {
  const today = startOfDay(new Date());
  const diff = Math.round((today.getTime() - startOfDay(d).getTime()) / DAY);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

function presentProviderPayout(p: Payout, serverStatus?: PayoutStatusRow | null) {
  const parent = p.sports_booking_id
    ? { kind: 'sports' as const, id: p.sports_booking_id }
    : p.booking_id ? { kind: 'service' as const, id: p.booking_id } : null;
  return presentMoneyTransaction({
    kind: 'payout', actor: 'provider_owner', parent, id: p.id, amount: p.amount,
    status: p.status, gross: p.gross, commission: p.commission, gst: p.gst_on_commission,
    reversal: p.reversed_amount, createdAt: p.created_at, releaseAfter: p.release_after,
    transferredAt: p.transferred_at, transferRef: p.razorpay_transfer_id, utr: p.utr,
    serverStatus,
  });
}

type Period = 'week' | 'month';

export default function Earnings() {
  const t = useTheme();
  const flags = useAppFeatureFlags();
  const { userId, activeRole } = useAuth();
  const statementEnabled = flags.isOn('provider_earnings_statement');
  const moneyLayoutEnabled = flags.isOn('oorva_provider_ux');
  const [period, setPeriod] = useState<Period>('week');
  const [picked, setPicked] = useState<number | null>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const attentionLayout = useRef<{
    historyY: number | null;
    groups: Record<string, number>;
    rows: Record<string, { group: string; y: number }>;
  }>({ historyY: null, groups: {}, rows: {} });

  const statusClarityEnabled = flags.isOn('payout_status_clarity');
  const readback = useMoneyReadback({
    key: `provider-earnings:${userId ?? 'signed-out'}:${activeRole}:${period}:${statusClarityEnabled}`,
    enabled: Boolean(userId),
    read: async () => {
      const [payouts, provider] = await Promise.all([listMyPayouts(), getMyProvider()]);
      let commissionTerms: CommissionTerms | null = null;
      let commissionError: string | null = null;
      try {
        commissionTerms = await getCommissionTerms();
      } catch (e) {
        commissionError = (e as Error).message;
      }
      const payoutStatuses = statusClarityEnabled && payouts.length > 0
        ? await getMyPayoutStatuses(payouts.map((p) => p.id))
        : [];
      return { payouts, provider, commissionTerms, commissionError, payoutStatuses };
    },
  });
  const load = readback.reload;
  const payouts = readback.data?.payouts ?? null;
  const provider = readback.data?.provider ?? null;
  const providerLoaded = readback.hasData;
  const commissionTerms = readback.data?.commissionTerms ?? null;
  const commissionError = readback.data?.commissionError ?? null;
  const error = readback.error;
  const refreshing = readback.refreshing;
  const verification = provider ? payoutVerificationCopy(provider.kyc_status) : null;
  const serverStatusById = useMemo(() => {
    const map = new Map<string, PayoutStatusRow>();
    for (const row of readback.data?.payoutStatuses ?? []) map.set(row.payout_id, row);
    return map;
  }, [readback.data?.payoutStatuses]);
  const openPayoutAccount = () => router.push({ pathname: '/provider-profile/[section]', params: { section: 'payouts', returnTo: 'hub' } });

  const summary = useMemo(() => {
    const list = payouts ?? [];
    const sod = startOfDay(new Date());
    const startOfWeek = new Date(sod);
    startOfWeek.setDate(startOfWeek.getDate() - ((startOfWeek.getDay() + 6) % 7));
    const financial = list.filter((p) => p.status !== 'demo');
    const earned = financial.filter((p) => p.status !== 'reversed' && p.status !== 'frozen');
    const sum = (xs: Payout[]) => xs.reduce((acc, p) => acc + p.amount, 0);
    const between = (from: Date, to: Date) => sum(earned.filter((p) => new Date(p.created_at) >= from && new Date(p.created_at) < to));

    const week = Array.from({ length: 7 }).map((_, i) => {
      const from = new Date(startOfWeek);
      from.setDate(from.getDate() + i);
      const to = new Date(from);
      to.setDate(to.getDate() + 1);
      return {
        short: from.toLocaleDateString('en-IN', { weekday: 'narrow' }),
        long: from.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }),
        value: between(from, to),
        future: from > sod,
      };
    });
    const month = Array.from({ length: 4 }).map((_, i) => {
      const from = new Date(startOfWeek);
      from.setDate(from.getDate() - (3 - i) * 7);
      const to = new Date(from);
      to.setDate(to.getDate() + 7);
      return { short: fmtDay(from), long: `Week of ${fmtDay(from)}`, value: between(from, to), future: false };
    });
    const todayIndex = (sod.getDay() + 6) % 7;
    return {
      week,
      month,
      todayIndex,
      weekTotal: week.reduce((total, day) => total + day.value, 0),
      monthTotal: month.reduce((a, b) => a + b.value, 0),
      pending: sum(financial.filter((p) => p.status === 'pending')),
      frozen: sum(financial.filter((p) => p.status === 'frozen')),
      failed: sum(financial.filter((p) => p.status === 'failed')),
      transferred: sum(financial.filter((p) => p.status === 'transferred')),
      commission: financial.reduce((acc, p) => acc + p.commission, 0),
      gstOnCommission: financial.reduce((acc, p) => acc + p.gst_on_commission, 0),
      gross: financial.reduce((acc, p) => acc + p.gross, 0),
      nextRelease: financial
        .filter((p) => p.status === 'pending')
        .sort((a, b) => a.release_after.localeCompare(b.release_after))[0] ?? null,
    };
  }, [payouts]);

  const bars = period === 'week' ? summary.week : summary.month;
  const selected = picked ?? (period === 'week' ? summary.todayIndex : bars.length - 1);
  const sel = bars[selected];
  const max = Math.max(1, ...bars.map((b) => b.value));

  const groups = useMemo(() => {
    const out: { key: string; label: string; items: Payout[] }[] = [];
    for (const p of payouts ?? []) {
      const d = new Date(p.created_at);
      const key = d.toDateString();
      const last = out[out.length - 1];
      if (last && last.key === key) last.items.push(p);
      else out.push({ key, label: dayLabel(d), items: [p] });
    }
    return out;
  }, [payouts]);
  const scrollToAttention = (status: 'frozen' | 'failed') => {
    const target = payoutAttentionScrollTarget(payouts ?? [], status, attentionLayout.current, t.spacing.md);
    if (target) scrollRef.current?.scrollTo({ y: target.y, animated: true });
  };

  return (
    <Screen
      inTabs
      header={<Header title="Earnings" large back={false} />}
      refreshing={refreshing}
      onRefresh={load}
      scrollRef={scrollRef}
    >
      {error && !readback.hasData ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      {readback.hasData && readback.lastSuccessfulAt != null ? (
        <View style={{ gap: t.spacing.xs }}>
          {error ? <InlineAlert message={`Refresh failed; showing the last successful earnings data. ${error}`} /> : null}
          <Text variant="caption" color="muted">Last updated {formatMoneyReadAt(readback.lastSuccessfulAt)}</Text>
          {error ? <Button title="Retry earnings refresh" size="sm" variant="outline" onPress={() => void load()} /> : null}
        </View>
      ) : null}

      <Card variant={moneyLayoutEnabled ? 'outlined' : 'elevated'} gap={moneyLayoutEnabled ? t.spacing.md : t.spacing.lg}>
        <SegmentedControl<Period>
          options={[
            { value: 'week', label: 'This week' },
            { value: 'month', label: 'Last 4 weeks' },
          ]}
          value={period}
          onChange={(v) => {
            setPeriod(v);
            setPicked(null);
          }}
          accessibilityLabel="Earnings period"
        />
        <View style={{ gap: 2 }}>
          <Text variant="footnote" color="muted">
            {moneyLayoutEnabled
              ? period === 'week' ? 'Recorded earnings this week' : 'Recorded earnings in the last 4 weeks'
              : period === 'week' ? 'Earned this week' : 'Earned in the last 4 weeks'}
          </Text>
          {!payouts ? <Skeleton width={160} height={36} /> : <HeroAmount paise={period === 'week' ? summary.weekTotal : summary.monthTotal} />}
        </View>
        <View style={{ gap: t.spacing.sm }}>
          <Text variant="footnote" color="textSecondary" tabular>
            {sel ? `${sel.long} · ${formatINR(sel.value)}` : ' '}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: moneyLayoutEnabled ? 56 : 96, gap: 6 }} accessibilityRole="adjustable" accessibilityLabel="Earnings chart">
            {bars.map((b, i) => {
              const h = b.value > 0 ? Math.max(8, Math.round((b.value / max) * (moneyLayoutEnabled ? 48 : 88))) : 4;
              const isSel = i === selected;
              return (
                <Pressable
                  key={b.long}
                  accessibilityRole="button"
                  accessibilityLabel={`${b.long}: ${formatINR(b.value)}`}
                  accessibilityState={{ selected: isSel }}
                  onPress={() => {
                    haptics.select();
                    setPicked(i);
                  }}
                  style={{ flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center' }}
                >
                  <View
                    style={{
                      width: '64%',
                      maxWidth: 32,
                      height: h,
                      borderRadius: 6,
                      backgroundColor:
                        b.value === 0 ? t.colors.border : isSel ? t.colors.primary : t.colors.primarySoft,
                    }}
                  />
                </Pressable>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {bars.map((b, i) => (
              <Text
                key={b.long}
                variant={i === selected ? 'captionStrong' : 'caption'}
                color={i === selected ? 'text' : 'muted'}
                align="center"
                numberOfLines={1}
                style={{ flex: 1 }}
              >
                {b.short}
              </Text>
            ))}
          </View>
        </View>
      </Card>

      {moneyLayoutEnabled ? <Text variant="caption" color="muted">All-time payout summaries</Text> : null}
      <View style={{ flexDirection: 'row', gap: t.spacing.md, marginTop: -t.spacing.sm }}>
        <MiniStat label="Pending payout" value={summary.pending} loading={!payouts} />
        <MiniStat label="Transfer recorded / offset" value={summary.transferred} loading={!payouts} />
      </View>
      <View style={{ flexDirection: 'row', gap: t.spacing.md, marginTop: -t.spacing.sm }}>
        <MiniStat label="On hold · dispute" value={summary.frozen} loading={!payouts}
          onPress={moneyLayoutEnabled && payouts?.some((p) => p.status === 'frozen') ? () => scrollToAttention('frozen') : undefined} />
        <MiniStat label="Payment problem" value={summary.failed} loading={!payouts}
          onPress={moneyLayoutEnabled && payouts?.some((p) => p.status === 'failed') ? () => scrollToAttention('failed') : undefined} />
      </View>

      {!moneyLayoutEnabled ? (provider ? <TierCard provider={provider} terms={commissionTerms} error={commissionError} /> : providerLoaded ? null : <SkeletonCard avatar={false} lines={2} />) : null}

      <Card padding={0} gap={0}>
        {provider && verification ? (
          <>
            <InfoLine
              icon="business-outline"
              title="Payout verification"
              value={verification.label}
              detail={`${verification.detail} This does not confirm eligibility for every pending transfer.`}
              tone={verification.tone}
              actionLabel={moneyLayoutEnabled ? 'Manage payout details' : undefined}
              onPress={() => router.push('/onboarding')}
            />
            <Divider inset={t.spacing.lg + 32 + t.spacing.md} />
          </>
        ) : null}
        <InfoLine
          icon="calendar-outline"
          title="Next payout"
          value={
            summary.nextRelease
              ? `${formatINR(summary.nextRelease.amount)} · ${
                  new Date(summary.nextRelease.release_after).getTime() > Date.now()
                    ? `scheduled ${fmtWhen(summary.nextRelease.release_after)} · awaiting transfer`
                    : `awaiting transfer since ${fmtWhen(summary.nextRelease.release_after)}`
                }`
              : 'Nothing pending'
          }
        />
        {statementEnabled ? (
          <>
            <Divider inset={t.spacing.lg + 32 + t.spacing.md} />
            <InfoLine
              icon="document-text-outline"
              title="Monthly statement"
              value="View payout rows"
              onPress={() => router.push('/earnings-statement')}
            />
          </>
        ) : null}
      </Card>
      <Text variant="footnote" color="muted" style={{ marginTop: -t.spacing.sm, paddingHorizontal: t.spacing.xs }}>
        Commission: {formatINR(summary.commission)} · GST on commission: {formatINR(summary.gstOnCommission)} on {formatINR(summary.gross)} billed.
        {' '}Statutory deductions, if any, will be shown here.
      </Text>

      <View style={{ gap: t.spacing.md }}
        onLayout={moneyLayoutEnabled ? (event) => { attentionLayout.current.historyY = event.nativeEvent.layout.y; } : undefined}>
        <Text variant="title3" accessibilityRole="header">
          Jobs & payouts
        </Text>
        {!payouts ? (
          Array.from({ length: 3 }).map((_, i) => <SkeletonCard key={i} avatar={false} lines={2} />)
        ) : payouts.length === 0 ? (
          <EmptyState icon="wallet-outline" title="No payouts yet" message="Complete your first job to see earnings here." />
        ) : (
          groups.map((g) => (
            <View key={g.key} style={{ gap: t.spacing.sm }}
              onLayout={moneyLayoutEnabled ? (event) => { attentionLayout.current.groups[g.key] = event.nativeEvent.layout.y; } : undefined}>
              <Text variant="overline" color="muted" style={{ paddingHorizontal: t.spacing.lg }}>
                {g.label}
              </Text>
              {moneyLayoutEnabled ? g.items.map((p) => {
                const serverStatus = serverStatusById.get(p.id);
                const transaction = presentProviderPayout(p, serverStatus);
                return transaction ? (
                  <View key={p.id} style={{ gap: t.spacing.xs }} onLayout={(event) => {
                    attentionLayout.current.rows[p.id] = { group: g.key, y: event.nativeEvent.layout.y };
                  }}>
                    <TransactionCard transaction={transaction} onOpen={(target) => {
                      if (target.kind === 'sports') router.push({ pathname: '/sports-booking/[id]', params: { id: target.id } });
                      else if (target.kind === 'service') router.push({ pathname: '/booking/[id]', params: { id: target.id } });
                    }} />
                    {serverStatus?.payout_state === 'needs_account' ? (
                      <Button title="Set up payout account" size="sm" variant="outline" onPress={openPayoutAccount} />
                    ) : null}
                  </View>
                ) : null;
              }) : <Card padding={0} gap={0} style={{ overflow: 'hidden' }}>
                {g.items.map((p, i) => {
                  const serverStatus = serverStatusById.get(p.id);
                  const transaction = presentProviderPayout(p, serverStatus);
                  if (!transaction) return null;
                  const billed = transaction.breakdownRows.find((row) => row.label === 'Provider bill')?.value ?? formatINR(p.gross);
                  const commission = transaction.breakdownRows.find((row) => row.label === 'Commission')?.value ?? formatINR(-p.commission);
                  const gst = transaction.breakdownRows.find((row) => row.label === 'GST on commission')?.value ?? formatINR(-p.gst_on_commission);
                  const reversal = transaction.breakdownRows.find((row) => row.label === 'Recorded transfer reversals (not deducted again)');
                  const detail = transaction.qualifiers[0] ?? '';
                  return (
                    <Fragment key={p.id}>
                      {i > 0 ? <Divider inset={t.spacing.lg} /> : null}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${bookingRef(p.sports_booking_id ?? p.booking_id ?? p.id)}, ${transaction.amountText}, ${transaction.statusLabel}, ${detail}`}
                        onPress={() => {
                          if (p.sports_booking_id) {
                            router.push({ pathname: '/sports-booking/[id]', params: { id: p.sports_booking_id } });
                          } else if (p.booking_id) {
                            router.push({ pathname: '/booking/[id]', params: { id: p.booking_id } });
                          }
                        }}
                        style={({ pressed }) => ({
                          paddingHorizontal: t.spacing.lg,
                          paddingVertical: t.spacing.md,
                          gap: 4,
                          backgroundColor: pressed ? t.colors.surfaceAlt : 'transparent',
                        })}
                      >
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing.sm }}>
                          <Text variant="bodyStrong" tabular critical style={{ flexShrink: 1 }}>
                            {transaction.amountText}
                          </Text>
                          <Badge label={transaction.statusLabel} tone={transaction.tone} dot />
                        </View>
                        <Text variant="caption" color={p.status === 'failed' ? 'dangerText' : 'muted'} critical>
                          {detail}
                        </Text>
                        <Text variant="footnote" color="muted" tabular critical>
                          {`Billed ${billed} · Commission ${commission} · GST ${gst}`}
                        </Text>
                        <Text variant="footnote" color="muted" tabular critical>
                          {`Net payout ${transaction.amountText}`}
                        </Text>
                        {reversal ? <Text variant="footnote" color="muted" tabular critical>{reversal.label}: {reversal.value}</Text> : null}
                        <Text variant="footnote" color="muted" critical>
                          {bookingRef(p.sports_booking_id ?? p.booking_id ?? p.id)}
                        </Text>
                        <Text variant="footnote" color="muted" critical>
                          Payout {p.id}{p.sports_booking_id ? ` · Sports booking ${p.sports_booking_id}` : p.booking_id ? ` · Booking ${p.booking_id}` : ''}
                        </Text>
                        {p.razorpay_transfer_id ? <Text variant="footnote" color="muted" critical>Transfer {p.razorpay_transfer_id}</Text> : null}
                        {p.utr ? <Text variant="footnote" color="muted" critical>UTR {p.utr}</Text> : null}
                        {serverStatus ? null : p.transferred_at ? (
                          <Text variant="footnote" color="muted" critical>
                            {payoutTransferTimestampLabel(p.status, p.transferred_at)} {fmtWhen(p.transferred_at)}
                          </Text>
                        ) : (
                          <Text variant="footnote" color="muted" critical>
                            {p.status === 'pending'
                              ? new Date(p.release_after).getTime() > Date.now()
                                ? `Scheduled ${fmtWhen(p.release_after)}`
                                : 'Awaiting transfer; scheduled release time passed'
                              : `Created ${fmtWhen(p.created_at)}`}
                          </Text>
                        )}
                      </Pressable>
                      {serverStatus?.payout_state === 'needs_account' ? (
                        <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.md, alignItems: 'flex-start' }}>
                          <Button title="Set up payout account" size="sm" variant="outline" onPress={openPayoutAccount} />
                        </View>
                      ) : null}
                    </Fragment>
                  );
                })}
              </Card>}
            </View>
          ))
        )}
      </View>
      {moneyLayoutEnabled ? (provider ? <TierCard provider={provider} terms={commissionTerms} error={commissionError} /> : providerLoaded ? null : <SkeletonCard avatar={false} lines={2} />) : null}
    </Screen>
  );
}

function MiniStat({ label, value, loading, onPress }: { label: string; value: number; loading: boolean; onPress?: () => void }) {
  return (
    <Card style={{ flex: 1 }} gap={4} onPress={onPress}
      accessibilityLabel={onPress ? `${label}, ${formatINR(value)}. View affected payouts` : undefined}>
      <Text variant="footnote" color="muted" critical>
        {label}
      </Text>
      {loading ? (
        <Skeleton width={90} height={24} />
      ) : (
        <Text variant="title2" tabular critical style={{ minHeight: 26 }}>
          {formatINR(value)}
        </Text>
      )}
    </Card>
  );
}

function TierCard({ provider, terms, error }: { provider: Provider; terms: CommissionTerms | null; error: string | null }) {
  const t = useTheme();
  if (!terms) {
    return (
      <Card gap={t.spacing.sm}>
        <Text variant="calloutStrong">Commission information unavailable</Text>
        <Text variant="footnote" color="muted">{error ?? 'Try refreshing to load the current provider terms.'}</Text>
      </Card>
    );
  }
  const tier = tierProgress({ jobsCompleted: provider.jobs_completed, terms, at: new Date() });
  const rate = tier.rateBp == null ? null : tier.rateBp / 100;
  const title = tier.freeUntil ? 'Standard jobs · 0% commission' : rate == null ? 'Standard-job commission unavailable' : `Standard jobs · ${rate}% commission`;
  const percent = (bp: number) => `${bp / 100}%`;
  const sub = tier.freeUntil
    ? `Your ${terms.founding_days}-day free period ends ${tier.freeUntil.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}.${tier.nextRateBp != null ? ` Then ${percent(tier.nextRateBp)} at your current job count.` : ''}`
    : tier.nextRateBp != null && tier.jobsToNext != null
      ? `${tier.jobsToNext} more completed in-app job${tier.jobsToNext === 1 ? '' : 's'} to ${percent(tier.nextRateBp)}`
      : 'You are on the lowest commission tier.';
  const tiers = [...terms.tiers].sort((a, b) => a.min_jobs - b.min_jobs);
  return (
    <Card gap={t.spacing.md}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="trending-down" size={20} color={t.colors.primaryText} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="calloutStrong">{title}</Text>
          <Text variant="footnote" color="muted">
            {sub}
          </Text>
        </View>
        <Text variant="title3" tabular>
          {provider.jobs_completed}
          <Text variant="footnote" color="muted">
            {' '}
            jobs
          </Text>
        </Text>
      </View>
      <Text variant="caption" color="muted">Standard-job terms are defaults, not a quotation for every booking.</Text>
      {!tier.freeUntil && tier.nextRateBp != null ? (
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(tier.progress * 100) }}
          style={{ height: 8, borderRadius: 4, backgroundColor: t.colors.surfaceAlt, overflow: 'hidden' }}
        >
          <View style={{ width: `${Math.round(tier.progress * 100)}%`, height: '100%', borderRadius: 4, backgroundColor: t.colors.primary }} />
        </View>
      ) : null}
      <Text variant="captionStrong" color="muted">Standard job tiers</Text>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {tiers.map((configuredTier, index) => {
          const nextThreshold = tiers[index + 1]?.min_jobs;
          const jobs = nextThreshold == null ? `${configuredTier.min_jobs}+` : `${configuredTier.min_jobs}–${nextThreshold - 1}`;
          const on = !tier.freeUntil && tier.currentTierMinJobs === configuredTier.min_jobs;
          return (
            <View key={configuredTier.min_jobs} style={{ alignItems: 'center', flex: 1 }}>
              <Text variant={on ? 'subheadStrong' : 'subhead'} color={on ? 'primaryText' : 'muted'}>
                {percent(configuredTier.bp)}
              </Text>
              <Text variant="caption" color="muted">
                {jobs} jobs
              </Text>
            </View>
          );
        })}
      </View>
      <View style={{ gap: t.spacing.sm }}>
        <Text variant="subheadStrong">Time-based sessions</Text>
        <Text variant="caption" color="muted">
          Default rates after the {terms.founding_days}-day founding period · no repeat-customer discount
        </Text>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.spacing.md }}>
          <View style={{ flex: 1 }}>
            <Text variant="caption" color="muted">One-off</Text>
            <Text variant="calloutStrong">{percent(terms.time_based.one_off_bp)}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="caption" color="muted">Recurring</Text>
            <Text variant="calloutStrong">{percent(terms.time_based.recurring_bp)}</Text>
          </View>
        </View>
      </View>
    </Card>
  );
}

function InfoLine(props: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  value: string;
  detail?: string;
  actionLabel?: string;
  tone?: 'success' | 'warning' | 'danger' | 'neutral';
  onPress?: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      disabled={!props.onPress}
      onPress={props.onPress}
      accessibilityRole={props.onPress ? 'button' : 'text'}
      accessibilityLabel={`${props.title}: ${props.value}${props.detail ? `. ${props.detail}` : ''}${props.actionLabel ? `. ${props.actionLabel}` : ''}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: t.spacing.md,
        paddingHorizontal: t.spacing.lg,
        paddingVertical: t.spacing.md,
        backgroundColor: pressed ? t.colors.surfaceAlt : 'transparent',
      })}
    >
      <View style={{ width: 32, height: 32, borderRadius: t.radii.sm, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={props.icon} size={18} color={t.colors.textSecondary} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text variant="body" critical>{props.title}</Text>
        <Text
          variant="footnoteStrong"
          critical
          color={props.tone === 'success'
            ? 'successText'
            : props.tone === 'warning'
              ? 'warningText'
              : props.tone === 'danger'
                ? 'dangerText'
                : 'textSecondary'}
        >
          {props.value}
        </Text>
        {props.detail ? <Text variant="caption" color="muted" critical>{props.detail}</Text> : null}
        {props.actionLabel ? <Text variant="captionStrong" color="primaryText" critical>{props.actionLabel}</Text> : null}
      </View>
      {props.onPress ? <Ionicons name="chevron-forward" size={16} color={t.colors.subtle} /> : null}
    </Pressable>
  );
}