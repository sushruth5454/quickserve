import { router } from 'expo-router';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge, Button, Card, CountBadge, Divider, EmptyState, ErrorState, IconButton, InlineAlert, LIST_INSET, Screen, Section, SkeletonCard, Text, useToast } from '../../components/ui';
import { CategoryIcon } from '../../components/CategoryIcon';
import { statusShort, statusTone } from '../../components/status';
import { acceptBooking, declineBooking } from '../../lib/api';
import { formatINR, settleVisitOnly } from '../../lib/money';
import { pct } from '../../lib/providerInsights';
import { useFeature } from '../../lib/featureFlags';
import { useBrandIdentity } from '../../branding/useBrandIdentity';
import type { ProviderJob } from '../../lib/types';
import type { BusinessProviderContext } from '../merchantStaff/api';
import { useUnread } from '../../lib/unreadContext';
import type { Theme } from '../../theme/ThemeProvider';
import { GoLiveStatusCard } from '../providerOnboarding/GoLiveStatusCard';
import type { DocumentType, GoLive } from '../../lib/onboarding';
import { TravelRequestInbox } from '../travel/TravelRequestInbox';
import { ProviderProposalInbox } from '../proposals/ProviderProposalInbox';
import { ProviderRecurringOverview } from '../recurring/ProviderRecurringOverview';
import { firstName, getPayoutChip, getPayoutSetupLabel, shouldShowStaffManagementShortcut } from './model';
import { AvailabilityCard } from './AvailabilityCard';
import { openBooking } from './navigation';
import { DeclineSheet, NextJobCard, RequestCard } from './JobCards';
import { getNextStep, OnlineCard, StatsStrip } from './DashboardWidgets';

type ProviderDashboardViewProps = {
  t: Theme;
  insets: ReturnType<typeof useSafeAreaInsets>;
  gutter: { paddingHorizontal: number };
  refreshing: boolean;
  setRefreshing: Dispatch<SetStateAction<boolean>>;
  load: () => Promise<void>;
  provider: Extract<BusinessProviderContext, { business_role: 'owner' }> | null;
  online: boolean | null;
  toggleOnline: (value: boolean) => Promise<void>;
  goLive: { status: GoLive; docTypes: DocumentType[] } | null;
  goLiveReadFailed: boolean;
  payoutReadFailed: boolean;
  error: string | null;
  bellCount: number;
  stats: { acceptance: number | null; completion: number | null };
  today: number | null;
  me: string;
  incoming: ProviderJob[];
  jobs: ProviderJob[] | null;
  photos: Record<string, string[]>;
  now: number;
  earningRates: Record<string, number | null>;
  busyId: string | null;
  unread: ReturnType<typeof useUnread>;
  iconFor: (name: string) => string | undefined;
  act: (id: string, fn: () => Promise<void>, msg: string, expectedStatus: ProviderJob['status']) => Promise<void>;
  primaryAction: (job: ProviderJob) => unknown;
  next: ProviderJob | undefined;
  rest: ProviderJob[];
  declining: ProviderJob | null;
  setDeclining: Dispatch<SetStateAction<ProviderJob | null>>;
  toast: ReturnType<typeof useToast>;
};

function ProviderBrandLogo({ dark }: { dark: boolean }) {
  const { BrandLogo } = require('../../branding/BrandLogo') as typeof import('../../branding/BrandLogo');
  return (
    <BrandLogo
      context="account"
      variant="compact"
      colorScheme={dark ? 'dark' : 'light'}
      imageStyle={{ width: 32, height: 32 }}
      testID="oorva-brand-provider"
    />
  );
}

export function ProviderDashboardView(props: ProviderDashboardViewProps) {
  const { t, insets, gutter, refreshing, setRefreshing, load, provider, online, toggleOnline, goLive, goLiveReadFailed, payoutReadFailed, error, bellCount, stats, today, me, incoming, jobs, photos, now, earningRates, busyId, unread, iconFor, act, primaryAction, next, rest, declining, setDeclining, toast } = props;
  const merchantStaffEnabled = useFeature('merchant_staff');
  const branded = useFeature('oorva_brand');
  const providerUxEnabled = useFeature('oorva_provider_ux');
  const reviewRepliesEnabled = useFeature('review_replies');
  const compositionEnabled = branded && providerUxEnabled;
  const identity = useBrandIdentity('providerShare');
  const readinessReadFailed = goLiveReadFailed || !!error;
  const readinessSection = (
    <View style={{ gap: t.spacing.lg }}>
      <OnlineCard online={online} radiusKm={provider?.service_radius_km ?? null} onChange={(v) => void toggleOnline(v)} disabled={!provider} />
      {shouldShowStaffManagementShortcut(provider?.business_role ?? null, merchantStaffEnabled) ? (
        <Button title="Manage business staff" variant="outline" onPress={() => router.push('/merchant-staff')} />
      ) : null}

      {provider ? (
        readinessReadFailed || !goLive ? (
          <InlineAlert title="Marketplace readiness unknown" message="We couldn't verify marketplace eligibility. Refresh to try again." />
        ) : (
          <GoLiveStatusCard
            goLive={goLive.status}
            docTypes={goLive.docTypes}
            compact
            onFix={(s) => router.push({ pathname: '/provider-profile/[section]', params: { section: s, returnTo: 'hub' } })}
            onContinue={() => router.push('/onboarding')}
          />
        )
      ) : null}
      {provider ? (
        <View style={{ gap: t.spacing.xs }}>
          <Text variant="caption" color="muted">
            Payout setup: {getPayoutSetupLabel(goLive?.status ?? null, readinessReadFailed)}
          </Text>
          {payoutReadFailed || !!error ? (
            <InlineAlert title="Payout activity unknown" message="Today's payout total is unavailable. Refresh to check again." />
          ) : null}
        </View>
      ) : null}
      {provider?.suspended ? <InlineAlert title="Account suspended" message="Contact support to restore access." /> : null}
      {error ? <InlineAlert message={error} /> : null}
    </View>
  );
  const availabilitySection = (
    <View style={{ gap: t.spacing.lg }}>
      <AvailabilityCard
        online={online}
        radiusKm={provider?.service_radius_km ?? null}
        onChange={(v) => void toggleOnline(v)}
        disabled={!provider}
        goLive={goLive}
        readinessUnknown={readinessReadFailed}
        onFix={(s) => router.push({ pathname: '/provider-profile/[section]', params: { section: s, returnTo: 'hub' } })}
        onContinue={() => router.push('/onboarding')}
      />
      {provider?.suspended ? <InlineAlert title="Account suspended" message="Contact support to restore access." /> : null}
      {error ? <InlineAlert message={error} /> : null}
    </View>
  );
  const payoutChip = getPayoutChip(goLive?.status ?? null, readinessReadFailed);
  const payoutSection = provider ? (
    <View style={{ gap: t.spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
        <Text variant="caption" color="muted">Payout setup</Text>
        <Badge label={payoutChip.label} tone={payoutChip.tone} dot />
      </View>
      {payoutReadFailed || !!error ? (
        <InlineAlert title="Payout activity unknown" message="Today's payout total is unavailable. Refresh to check again." />
      ) : null}
    </View>
  ) : null;
  const showStaffShortcut = shouldShowStaffManagementShortcut(provider?.business_role ?? null, merchantStaffEnabled);
  const toolsSection = provider && (showStaffShortcut || reviewRepliesEnabled) ? (
    <View style={[gutter, { gap: t.spacing.sm }]}>
      {reviewRepliesEnabled ? <Button title="Reviews" variant="outline" leftIcon="star-outline" onPress={() => router.push('/provider-reviews')} /> : null}
      {showStaffShortcut ? <Button title="Manage business staff" variant="outline" onPress={() => router.push('/merchant-staff')} /> : null}
    </View>
  ) : null;
  const requestsSection = (
    <View style={gutter}>
      <Section title={compositionEnabled ? 'Priority requests' : 'New requests'}>
        {!jobs ? (
          error ? (
            <ErrorState message={error} onRetry={() => void load()} compact />
          ) : (
            <SkeletonCard lines={3} />
          )
        ) : incoming.length === 0 ? (
          <EmptyState
            compact
            icon={online === null ? 'help-circle-outline' : online ? 'radio-outline' : 'moon-outline'}
            title={online === null ? 'Availability preference unknown' : online ? 'Waiting for requests' : 'Online preference is off'}
            message={online === null
              ? 'Refresh to check your new-request preference.'
              : online
                ? 'This preference does not guarantee marketplace visibility or booking eligibility.'
                : 'Marketplace visibility and booking eligibility are shown separately.'}
          />
        ) : (
          incoming.map((j) => (
            <RequestCard
              key={j.booking_id}
              job={j}
              icon={iconFor(j.category_name)}
              photos={photos[j.booking_id] ?? []}
              now={now}
              minEarning={(
                j.archetype === 'fixed' ||
                j.archetype === 'inspect_quote' ||
                j.archetype === 'time_based'
              ) && earningRates[j.booking_id] != null
                ? settleVisitOnly({ visitFee: j.visit_fee, rateBp: earningRates[j.booking_id]! }).payout
                : null}
              busy={busyId === j.booking_id}
              unread={unread.countFor(j.booking_id)}
              onAccept={() => void act(
                j.booking_id,
                () => acceptBooking(j.booking_id),
                j.archetype === 'time_based'
                  ? 'Request accepted. Open the job to enter the session start code.'
                  : 'Accepted! Start your trip when ready.',
                'accepted',
              )}
              onDecline={() => setDeclining(j)}
              onViewDetails={() => openBooking(j.booking_id)}
            />
          ))
        )}
      </Section>
    </View>
  );
  const nextJobSection = next ? (
    <View style={gutter}>
      <Section title="Next job">
        <NextJobCard
          job={next}
          icon={iconFor(next.category_name)}
          busy={busyId === next.booking_id}
          onPrimary={() => primaryAction(next)}
          unread={unread.countFor(next.booking_id)}
          onNavigate={
            next.lat != null && next.lng != null
              ? () =>
                  void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${next.lat},${next.lng}`).catch(() =>
                    toast({ message: 'Could not open maps.', tone: 'error' }),
                  )
              : null
          }
        />
      </Section>
    </View>
  ) : null;
  const otherJobsSection = (
    <View style={gutter}>
      <Section title={next ? 'Other active jobs' : 'Active jobs'} actionLabel="All jobs" onAction={() => router.push('/jobs')}>
        {!jobs ? (
          <SkeletonCard lines={2} />
        ) : rest.length === 0 ? (
          <EmptyState compact icon="briefcase-outline" title={next ? 'No other active jobs.' : 'No active jobs right now.'} />
        ) : (
          <Card padding={0} gap={0}>
            {rest.map((j, i) => (
              <View key={j.booking_id}>
                {i > 0 ? <Divider inset={LIST_INSET + 8} /> : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${j.category_name} for ${j.customer_name}. Next: ${getNextStep(j)?.label ?? ''}`}
                  onPress={() => openBooking(j.booking_id)}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: t.spacing.md,
                    paddingHorizontal: t.spacing.lg,
                    paddingVertical: t.spacing.md,
                    backgroundColor: pressed ? t.colors.surfaceAlt : 'transparent',
                  })}
                >
                  <CategoryIcon icon={iconFor(j.category_name)} size={40} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="calloutStrong" numberOfLines={1}>
                      {firstName(j.customer_name)} · {j.category_name}
                    </Text>
                    <Text variant="footnote" color="muted" numberOfLines={1}>
                      Next: {getNextStep(j)?.label ?? '—'}
                    </Text>
                  </View>
                  <CountBadge count={unread.countFor(j.booking_id)} />
                  <Badge label={statusShort[j.status]} tone={statusTone[j.status]} dot />
                </Pressable>
              </View>
            ))}
          </Card>
        )}
      </Section>
    </View>
  );
  const metricsSection = (
    <View style={[gutter, { gap: t.spacing.xl }]}>
      {compositionEnabled ? payoutSection : null}
      <StatsStrip
        items={[
          { label: 'Payouts today', value: today === null ? 'Unknown' : formatINR(today), onPress: () => router.navigate('/earnings') },
          { label: 'Rating', value: provider && provider.rating_count > 0 ? Number(provider.rating_avg).toFixed(1) : '—', icon: 'star' },
          { label: 'Acceptance', value: pct(stats.acceptance) },
          { label: 'Completion', value: pct(stats.completion) },
        ]}
      />
    </View>
  );
  const renderWorkSections = (
    recurringActions: ReactNode,
    proposalActions: ReactNode,
    recurringSecondary: ReactNode,
    proposalSecondary: ReactNode,
  ) => (
    <>
      <View style={gutter}>
        <TravelRequestInbox />
      </View>
      {requestsSection}
      {recurringActions || proposalActions ? (
        <View style={gutter}>{recurringActions}{proposalActions}</View>
      ) : null}
      {nextJobSection}
      {otherJobsSection}
      {metricsSection}
      {recurringSecondary || proposalSecondary ? (
        <View style={gutter}>{recurringSecondary}{proposalSecondary}</View>
      ) : null}
      {compositionEnabled ? toolsSection : null}
    </>
  );
  return (
    <Screen
      inTabs
      padded={false}
      gap={t.spacing.xl}
      refreshing={refreshing}
      onRefresh={async () => {
        setRefreshing(true);
        await load();
        setRefreshing(false);
      }}
    >
      <View style={[gutter, { paddingTop: insets.top + t.spacing.md, gap: t.spacing.lg }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, ...(branded ? { flexWrap: 'wrap' as const } : null) }}>
          <View style={branded ? { flexGrow: 1, flexShrink: 1, flexBasis: 160, minWidth: 0, gap: 2 } : { flex: 1, gap: 2 }}>
            <Text variant="caption" color="muted">{identity.displayName}</Text>
            <Text variant="footnote" color="muted">
              {new Date(now).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
            </Text>
            <Text variant="title1" accessibilityRole="header" numberOfLines={branded ? undefined : 1}>
              {me ? `Hi ${me}` : 'Your jobs'}
            </Text>
          </View>
          {branded && !compositionEnabled ? <ProviderBrandLogo dark={t.dark} /> : null}
          <IconButton
            icon="notifications-outline"
            accessibilityLabel={bellCount ? `Notifications, ${bellCount} unread` : 'Notifications'}
            onPress={() => router.push('/notifications')}
            variant="neutral"
            badge={bellCount}
          />
        </View>

        {compositionEnabled ? availabilitySection : readinessSection}
      </View>
      {provider ? (
        <ProviderRecurringOverview
          providerId={provider.id}
          role={provider.business_role}
          renderSections={(recurring) => (
            <ProviderProposalInbox
              providerId={provider.id}
              renderSections={(proposals) => renderWorkSections(
                recurring.actions,
                proposals.actions,
                recurring.secondary,
                proposals.secondary,
              )}
            />
          )}
        />
      ) : renderWorkSections(null, null, null, null)}

      <DeclineSheet
        job={declining}
        busy={!!declining && busyId === declining.booking_id}
        onClose={() => setDeclining(null)}
        onConfirm={(reason) => {
          const j = declining;
          if (!j) return;
          setDeclining(null);
          void act(j.booking_id, () => declineBooking(j.booking_id, reason), 'Request declined · the customer is refunded', 'declined');
        }}
      />
    </Screen>
  );
}
