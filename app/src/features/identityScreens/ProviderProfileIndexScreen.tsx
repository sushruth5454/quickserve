import { router } from 'expo-router';
import * as Linking from 'expo-linking';
import { useEffect, useState } from 'react';
import { Share, Switch, View } from 'react-native';
import { Avatar, Badge, Button, Card, ErrorState, FullScreenLoader, Header, InlineAlert, ListItem, Screen, Text, useConfirm, useToast } from '../../components/ui';
import { GoLiveStatusCard } from '../providerOnboarding/GoLiveStatusCard';
import { onboardingCompositionEnabled, OnboardingReadNotice, OnboardingReadStateProvider, ProgressBar } from '../providerOnboarding/parts';
import { documentStatusLabel, requiredCredentialRepairs } from '../providerOnboarding/PortfolioSection';
import { CHECK_LABEL, liveStatusLine, liveWithoutReasons } from '../providerOnboarding/ReviewSection';
import { SECTIONS } from '../providerOnboarding/sections';
import { useOnboardingData } from '../providerOnboarding/useOnboardingData';
import { onboardingApi, type CheckKey, type OnboardingState } from '../../lib/onboarding';
import { completeness, stepDone, type Completeness, type StepKey } from '../../lib/onboarding/completeness';
import { DEACTIVATION_CONFIRMATION_COPY } from '../../lib/onboarding/copy';
import { useFeature } from '../../lib/featureFlags';
import { useBrandIdentity } from '../../branding/useBrandIdentity';
import type { ConfirmOptions } from '../../components/ui/Confirm';
import { useTheme } from '../../theme';

export function shouldPrioritizeCredentialRepairs(oorvaComposition: boolean, repairCount: number, currentData = true): boolean {
  return oorvaComposition && currentData && repairCount > 0;
}

export async function confirmProviderDeactivation<T>(
  confirm: (options: ConfirmOptions) => Promise<boolean>,
  deactivate: (payload: null) => Promise<T>,
): Promise<T | null> {
  const confirmed = await confirm({
    title: 'Deactivate provider account?',
    message: DEACTIVATION_CONFIRMATION_COPY,
    confirmLabel: 'Deactivate',
    destructive: true,
  });
  return confirmed ? deactivate(null) : null;
}

const ICONS: Record<Exclude<StepKey, 'review'>, 'person-outline' | 'construct-outline' | 'map-outline' | 'time-outline' | 'images-outline' | 'card-outline'> = {
  basics: 'person-outline',
  services: 'construct-outline',
  area: 'map-outline',
  hours: 'time-outline',
  portfolio: 'images-outline',
  payouts: 'card-outline',
};

const CHECK_ACTION: Record<CheckKey, string> = {
  name: 'Add your name',
  photo: 'Add a profile photo',
  bio: 'Write a short bio',
  languages: 'Add your languages',
  services: 'Add a service',
  specialisations: 'Pick your specialisations',
  area: 'Set your base location',
  hours: 'Set your working hours',
  portfolio: 'Add photos of your work',
  payout: 'Add your payout account',
};

export type SectionStatusKind = 'done' | 'required' | 'recommended' | 'todo';

/** `oorva_cx_provider` (G-02): one-line state of a profile section, from completeness() and stepDone() only. */
export function sectionStatus(step: StepKey, state: OnboardingState, c: Completeness): { kind: SectionStatusKind; requiredCount: number; tip?: string } {
  if (step === 'review') return { kind: stepDone(step, state) ? 'done' : 'required', requiredCount: 0 };
  const tips = c.tips.filter((tip) => tip.step === step);
  const requiredCount = tips.filter((tip) => tip.required).length;
  if (requiredCount > 0) return { kind: 'required', requiredCount };
  if (tips.length > 0) return { kind: 'recommended', requiredCount: 0, tip: tips[0]!.text };
  return { kind: stepDone(step, state) ? 'done' : 'todo', requiredCount: 0 };
}

const STATUS_BADGE: Record<SectionStatusKind, { label: string; tone: 'warning' | 'info' | 'success' | 'neutral' }> = {
  required: { label: 'Required', tone: 'warning' },
  recommended: { label: 'Recommended', tone: 'info' },
  done: { label: 'Done', tone: 'success' },
  todo: { label: 'To do', tone: 'neutral' },
};

const stepIcon = (step: StepKey) => (step === 'review' ? 'checkmark-done-outline' as const : ICONS[step]);

function useProviderProfileIndexController() {
  const { data, error, readState, reload } = useOnboardingData({ enabled: true });
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const needsOnboarding = !!data && !data.state.provider;

  useEffect(() => {
    if (needsOnboarding) router.replace('/onboarding');
  }, [needsOnboarding]);

  const run = async (key: string, fn: () => Promise<void>, ok?: string) => {
    setBusy(key);
    setActionError(null);
    try {
      await fn();
      await reload({ afterMutation: true });
      if (ok) return ok;
      return null;
    } catch (e) {
      setActionError((e as Error).message);
      return null;
    } finally {
      setBusy(null);
    }
  };

  return { data, error, readState, reload, busy, actionError, needsOnboarding, run };
}

/** Me → Provider profile: status, completeness, sectioned editing, preview/share, holiday mode, deactivate. */
export default function ProviderProfileIndexScreen() {
  const t = useTheme();
  const toast = useToast();
  const confirm = useConfirm();
  const identity = useBrandIdentity('providerShare');
  const brandEnabled = useFeature('oorva_brand');
  const onboardingEnabled = useFeature('oorva_onboarding_ux');
  const providerCxEnabled = useFeature('oorva_cx_provider');
  const reviewsEnabled = useFeature('review_replies');
  const cx = brandEnabled && providerCxEnabled;
  const oorvaComposition = onboardingCompositionEnabled(brandEnabled, onboardingEnabled);
  const { data, error, readState, reload, busy, actionError, run } = useProviderProfileIndexController();

  if (readState.status === 'error' && !data) {
    return (
      <Screen header={<Header title="Provider profile" />}>
        <ErrorState message={error} onRetry={() => void reload().catch(() => undefined)} />
      </Screen>
    );
  }
  if (!data) return <FullScreenLoader />;
  const { state } = data;
  const p = state.provider;
  if (!p) return <FullScreenLoader />;
  const c = completeness(state.checks);
  const repairRows = requiredCredentialRepairs(data);
  const showRepairsFirst = shouldPrioritizeCredentialRepairs(oorvaComposition, repairRows.length, readState.status !== 'stale');
  const submitted = !!p.submitted_at;
  const open = (s: StepKey) => router.push({ pathname: '/provider-profile/[section]', params: { section: s, returnTo: 'hub' } });

  const share = async () => {
    const url = Linking.createURL(`/provider/${p.id}`);
    await Share.share({ message: `Book me on ${identity.displayName}: ${url}`, url }).catch(() => undefined);
  };

  const deactivate = async () => {
    const message = await confirmProviderDeactivation(confirm, (payload) =>
      run('deactivate', () => onboardingApi.deactivate(payload), 'Account deactivated'));
    if (message) toast({ message, tone: 'success' });
  };

  if (cx) {
    const stale = readState.status === 'stale';
    const requiredOpen = c.tips.filter((tip) => tip.required);
    const requiredDone = state.checks.filter((k) => k.required && k.ok);
    const showSetup = requiredOpen.length > 0 || requiredDone.length > 0 || !submitted;
    const rowProps = { cx: true as const, subtitleLines: 4 };
    const badge = (kind: SectionStatusKind) => <Badge label={STATUS_BADGE[kind].label} tone={STATUS_BADGE[kind].tone} />;
    return (
      <OnboardingReadStateProvider state={readState} reload={() => reload().catch(() => false)}>
        <Screen header={<Header title="Provider profile" />} gap={t.spacing.xl} onRefresh={() => void reload().catch(() => undefined)} refreshing={readState.refreshing}>
          <OnboardingReadNotice />
          <InlineAlert message={actionError} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
            <Avatar name={state.profile?.full_name ?? 'You'} uri={state.profile?.avatar_url} size={64} verified={!stale && state.go_live.state === 'live'} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="title2">{state.profile?.full_name || 'Your name'}</Text>
              <Text variant="footnote" color="muted">
                {[p.base_area, p.city].filter(Boolean).join(', ') || 'Service area not set'}
              </Text>
              {stale ? null : <Text variant="subheadStrong">{liveStatusLine(state.go_live, c)}</Text>}
            </View>
          </View>

          {!stale && !liveWithoutReasons(state.go_live) ? (
            <GoLiveStatusCard
              goLive={state.go_live}
              docTypes={data.docTypes}
              onFix={(s) => open(s)}
              onContinue={() => router.push('/onboarding')}
            />
          ) : null}

          {showRepairsFirst ? (
            <Card gap={t.spacing.md}>
              <Text variant="title3">Required credential repairs</Text>
              {repairRows.map((row) => {
                const type = data.docTypes.find((item) => item.code === row.code);
                const status = row.requirement
                  ? row.requirement.effective_latest_status ?? row.requirement.latest_status
                  : row.latest?.status;
                const reason = row.requirement?.reject_reason ?? row.latest?.reject_reason;
                const subtitle = [
                  `Required for ${row.categoryName ?? 'this service'}`,
                  status ? documentStatusLabel(status) : 'Missing',
                  reason ? `Reason: ${reason}` : null,
                ].filter(Boolean).join(' · ');
                return (
                  <ListItem
                    key={row.key}
                    icon="alert-circle-outline"
                    title={type?.label ?? row.code}
                    subtitle={subtitle}
                    right={<Button title="Fix" size="sm" variant="outline" cx onPress={() => open('portfolio')} />}
                    {...rowProps}
                  />
                );
              })}
            </Card>
          ) : null}

          {showSetup ? (
            <View style={{ gap: t.spacing.md }}>
              <Text variant="title3">Set up to go live</Text>
              <Card padding={0} gap={0}>
                {requiredOpen.map((tip) => (
                  <ListItem
                    key={tip.key}
                    icon={stepIcon(tip.step)}
                    title={CHECK_ACTION[tip.key]}
                    subtitle={tip.text}
                    right={badge('required')}
                    accessibilityHint="Required"
                    chevron
                    onPress={() => open(tip.step)}
                    {...rowProps}
                  />
                ))}
                {!submitted ? (
                  <ListItem
                    icon="checkmark-done-outline"
                    title="Review & submit"
                    subtitle="Accept the provider agreement and submit your profile for verification."
                    right={badge('required')}
                    accessibilityHint="Required"
                    chevron
                    onPress={() => open('review')}
                    {...rowProps}
                  />
                ) : null}
                {requiredDone.length > 0 ? (
                  <ListItem
                    icon="checkmark-circle-outline"
                    title={`${requiredDone.length} done`}
                    subtitle={`Done: ${requiredDone.map((k) => CHECK_LABEL[k.key] ?? k.key).join(', ')}`}
                    {...rowProps}
                  />
                ) : null}
              </Card>
            </View>
          ) : null}

          <View style={{ gap: t.spacing.md }}>
            <Text variant="title3">Grow your profile</Text>
            <Card gap={t.spacing.md}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text variant="calloutStrong">Profile strength</Text>
                <Text variant="calloutStrong" tabular>
                  {c.score}%
                </Text>
              </View>
              <ProgressBar value={c.score / 100} tone={c.score >= 90 ? 'success' : 'primary'} />
            </Card>
            <Card padding={0} gap={0}>
              {(Object.keys(SECTIONS) as (keyof typeof SECTIONS)[]).map((k) => {
                const status = sectionStatus(k, state, c);
                return (
                  <ListItem
                    key={k}
                    icon={ICONS[k]}
                    title={SECTIONS[k].title}
                    subtitle={status.kind === 'required' ? 'Finish the required items above.' : status.tip}
                    right={badge(status.kind)}
                    accessibilityHint={STATUS_BADGE[status.kind].label}
                    chevron
                    onPress={() => open(k)}
                    {...rowProps}
                  />
                );
              })}
              {submitted ? (
                <ListItem
                  icon="checkmark-done-outline"
                  title="Agreement & submission"
                  right={badge('done')}
                  accessibilityHint="Done"
                  chevron
                  onPress={() => open('review')}
                  {...rowProps}
                />
              ) : null}
            </Card>
            <Button
              title="Preview"
              variant="outline"
              leftIcon="eye-outline"
              cx
              onPress={() => router.push({ pathname: '/provider/[id]', params: { id: p.id, preview: '1' } })}
            />
            {reviewsEnabled ? (
              <Card padding={0} gap={0}>
                <ListItem icon="star-outline" title="Reviews" subtitle="Read what customers say and reply." chevron onPress={() => router.push('/provider-reviews')} {...rowProps} />
              </Card>
            ) : null}
          </View>

          <View style={{ gap: t.spacing.md }}>
            <Text variant="title3">Manage</Text>
            <Button title="Share profile" variant="outline" leftIcon="share-social-outline" cx onPress={() => void share()} disabled={state.go_live.state !== 'live' || stale} />
            <Card gap={t.spacing.sm}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="calloutStrong">Holiday mode</Text>
                  <Text variant="footnote" color="muted">
                    Pause new bookings. Customers still see your profile marked as unavailable.
                  </Text>
                </View>
                <Switch
                  accessibilityLabel="Holiday mode"
                  value={p.paused}
                  disabled={busy === 'pause' || !!p.deactivated_at}
                  onValueChange={(v) => {
                    void run('pause', () => onboardingApi.setPaused(v), v ? 'Holiday mode on' : 'Holiday mode off').then((message) => {
                      if (message) toast({ message, tone: 'success' });
                    });
                  }}
                  trackColor={{ true: t.colors.primary, false: t.colors.border }}
                />
              </View>
            </Card>
            {p.deactivated_at ? (
              <Button
                title="Reactivate provider account"
                cx
                onPress={() => void run('reactivate', () => onboardingApi.reactivate(), 'Account reactivated').then((message) => {
                  if (message) toast({ message, tone: 'success' });
                })}
                loading={busy === 'reactivate'}
              />
            ) : (
              <Button title="Deactivate provider account" variant="destructiveGhost" cx onPress={() => void deactivate()} loading={busy === 'deactivate'} />
            )}
          </View>
        </Screen>
      </OnboardingReadStateProvider>
    );
  }

  return (
    <OnboardingReadStateProvider state={readState} reload={() => reload().catch(() => false)}>
      <Screen header={<Header title="Provider profile" />} gap={t.spacing.xl} onRefresh={() => void reload().catch(() => undefined)} refreshing={readState.refreshing}>
        <OnboardingReadNotice />
        <InlineAlert message={actionError} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
          <Avatar name={state.profile?.full_name ?? 'You'} uri={state.profile?.avatar_url} size={64} verified={readState.status !== 'stale' && state.go_live.state === 'live'} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="title2">{state.profile?.full_name || 'Your name'}</Text>
            <Text variant="footnote" color="muted">
              {[p.base_area, p.city].filter(Boolean).join(', ') || 'Service area not set'}
            </Text>
          </View>
        </View>

        {readState.status !== 'stale' ? (
          <GoLiveStatusCard
            goLive={state.go_live}
            docTypes={data.docTypes}
            onFix={(s) => open(s)}
            onContinue={() => router.push('/onboarding')}
          />
        ) : null}

        {showRepairsFirst ? (
          <Card gap={t.spacing.md}>
            <Text variant="title3">Required credential repairs</Text>
            {repairRows.map((row) => {
              const type = data.docTypes.find((item) => item.code === row.code);
              const status = row.requirement
                ? row.requirement.effective_latest_status ?? row.requirement.latest_status
                : row.latest?.status;
              const reason = row.requirement?.reject_reason ?? row.latest?.reject_reason;
              const subtitle = [
                `Required for ${row.categoryName ?? 'this service'}`,
                status ? documentStatusLabel(status) : 'Missing',
                reason ? `Reason: ${reason}` : null,
              ].filter(Boolean).join(' · ');
              return (
                <ListItem
                  key={row.key}
                  icon="alert-circle-outline"
                  title={type?.label ?? row.code}
                  subtitle={subtitle}
                  right={<Button title="Fix" size="sm" variant="outline" onPress={() => open('portfolio')} />}
                />
              );
            })}
          </Card>
        ) : null}

        <Card gap={t.spacing.md}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text variant="title3">Profile strength</Text>
            <Text variant="title3" tabular>
              {c.score}%
            </Text>
          </View>
          <ProgressBar value={c.score / 100} tone={c.score >= 90 ? 'success' : 'primary'} />
          {c.tips.slice(0, 3).map((tip) => (
            <ListItem key={tip.key} icon={tip.required ? 'alert-circle-outline' : 'bulb-outline'} title={tip.text} chevron onPress={() => open(tip.step)} />
          ))}
        </Card>

        <Card padding={0} gap={0}>
          {(Object.keys(SECTIONS) as (keyof typeof SECTIONS)[]).map((k) => (
            <ListItem
              key={k}
              icon={ICONS[k]}
              title={SECTIONS[k].title}
              value={stepDone(k, state) ? undefined : 'To do'}
              chevron
              onPress={() => open(k)}
            />
          ))}
          <ListItem icon="checkmark-done-outline" title={submitted ? 'Agreement & submission' : 'Review & submit'} value={submitted ? undefined : 'To do'} chevron onPress={() => open('review')} />
        </Card>

        <View style={{ flexDirection: 'row', gap: t.spacing.md }}>
          <Button
            title="Preview"
            variant="outline"
            leftIcon="eye-outline"
            onPress={() => router.push({ pathname: '/provider/[id]', params: { id: p.id, preview: '1' } })}
            style={{ flex: 1 }}
          />
          <Button title="Share profile" variant="outline" leftIcon="share-social-outline" onPress={() => void share()} disabled={state.go_live.state !== 'live' || readState.status === 'stale'} style={{ flex: 1 }} />
        </View>

        <Card gap={t.spacing.sm}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="calloutStrong">Holiday mode</Text>
              <Text variant="footnote" color="muted">
                Pause new bookings. Customers still see your profile marked as unavailable.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Holiday mode"
              value={p.paused}
              disabled={busy === 'pause' || !!p.deactivated_at}
              onValueChange={(v) => {
                void run('pause', () => onboardingApi.setPaused(v), v ? 'Holiday mode on' : 'Holiday mode off').then((message) => {
                  if (message) toast({ message, tone: 'success' });
                });
              }}
              trackColor={{ true: t.colors.primary, false: t.colors.border }}
            />
          </View>
        </Card>

        {p.deactivated_at ? (
          <Button
            title="Reactivate provider account"
            onPress={() => void run('reactivate', () => onboardingApi.reactivate(), 'Account reactivated').then((message) => {
              if (message) toast({ message, tone: 'success' });
            })}
            loading={busy === 'reactivate'}
          />
        ) : (
          <Button title="Deactivate provider account" variant="destructiveGhost" onPress={() => void deactivate()} loading={busy === 'deactivate'} />
        )}
      </Screen>
    </OnboardingReadStateProvider>
  );
}
