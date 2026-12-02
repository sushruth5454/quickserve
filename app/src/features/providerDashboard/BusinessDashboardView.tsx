import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { View } from 'react-native';
import { Badge, Button, Card, EmptyState, InlineAlert, Screen, Section, SkeletonCard, Text } from '../../components/ui';
import { activeStatuses, statusShort, statusTone } from '../../components/status';
import { scheduleLabel } from '../../lib/schedule';
import { listMyBusinessMemberships, type BusinessProviderContext } from '../merchantStaff/api';
import type { ProviderJob } from '../../lib/types';
import type { Theme } from '../../theme/ThemeProvider';
import { ProviderProposalInbox } from '../proposals/ProviderProposalInbox';
import { ProviderRecurringOverview } from '../recurring/ProviderRecurringOverview';

type BusinessDashboardViewProps = {
  provider: BusinessProviderContext;
  t: Theme;
  refreshing: boolean;
  setRefreshing: Dispatch<SetStateAction<boolean>>;
  load: () => Promise<void>;
  error: string | null;
  jobs: ProviderJob[] | null;
};

export function BusinessDashboardView({ provider, t, refreshing, setRefreshing, load, error, jobs }: BusinessDashboardViewProps) {
  const [businessName, setBusinessName] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    let active = true;
    setBusinessName(null);
    void listMyBusinessMemberships()
      .then((memberships) => {
        const selected = memberships.find((membership) =>
          membership.business_type === 'provider' && membership.owner_id === provider.id,
        );
        if (active) setBusinessName(selected?.business_name ?? null);
      })
      .catch(() => {
        if (active) setBusinessName(null);
      });
    return () => {
      active = false;
    };
  }, [provider.id]));

  const assignedJobs = (
    <Section title="Assigned jobs">
      {!jobs ? <SkeletonCard lines={3} /> : jobs.length === 0 ? (
        <EmptyState compact icon="briefcase-outline" title="No jobs are assigned to this business." />
      ) : jobs.map((job) => {
        const dateLabel = activeStatuses.includes(job.status) && job.scheduled_at
          ? `Scheduled ${scheduleLabel(job.scheduled_at)}`
          : `Created ${new Date(job.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
        return (
          <Card key={job.booking_id} gap={t.spacing.sm}>
            <Text variant="calloutStrong">{job.customer_name} · {job.category_name}</Text>
            <Text variant="footnote" color="muted">{dateLabel}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
              <Badge label={statusShort[job.status]} tone={statusTone[job.status]} />
              <Text variant="caption" color="muted">{job.area || 'Location shared after acceptance'}</Text>
            </View>
            <Text variant="footnote">{job.description}</Text>
            <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
              <Button
                title="Open chat"
                variant="outline"
                onPress={() => router.push({ pathname: '/merchant-job/[id]', params: { id: job.booking_id } })}
                style={{ flex: 1 }}
              />
              {provider.business_role === 'manager' && ['inspecting', 'quote_sent', 'in_progress'].includes(job.status) ? (
                <Button
                  title="Send quote"
                  onPress={() => router.push({ pathname: '/quote/[bookingId]', params: { bookingId: job.booking_id, changeOrder: '0' } })}
                  style={{ flex: 1 }}
                />
              ) : null}
            </View>
          </Card>
        );
      })}
    </Section>
  );

  const renderSections = (
    recurringActions: ReactNode,
    proposalActions: ReactNode,
    recurringSecondary: ReactNode,
    proposalSecondary: ReactNode,
  ) => (
    <Screen inTabs gap={t.spacing.md} refreshing={refreshing} onRefresh={async () => {
      setRefreshing(true);
      await load();
      setRefreshing(false);
    }}>
      <Card>
        <Text variant="title3">{businessName ?? 'Selected business'}</Text>
        <Text variant="footnote" color="muted">
          Access: {provider.business_role}. Only the business owner can change payouts, prices, verification, or staff access.
        </Text>
        <Button title="All assigned business work" variant="outline" onPress={() => router.push('/merchant-work')} />
      </Card>
      {error ? <InlineAlert message={error} /> : null}
      {recurringActions || proposalActions ? (
        <View style={{ gap: t.spacing.md }}>{recurringActions}{proposalActions}</View>
      ) : null}
      {assignedJobs}
      {recurringSecondary || proposalSecondary ? (
        <View style={{ gap: t.spacing.md }}>{recurringSecondary}{proposalSecondary}</View>
      ) : null}
    </Screen>
  );

  return (
    <ProviderRecurringOverview
      providerId={provider.id}
      role={provider.business_role}
      renderSections={(recurring) => provider.business_role === 'manager' ? (
        <ProviderProposalInbox
          providerId={provider.id}
          renderSections={(proposals) => renderSections(
            recurring.actions,
            proposals.actions,
            recurring.secondary,
            proposals.secondary,
          )}
        />
      ) : renderSections(recurring.actions, null, recurring.secondary, null)}
    />
  );
}
