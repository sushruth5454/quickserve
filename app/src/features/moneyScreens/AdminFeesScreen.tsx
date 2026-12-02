import { router } from 'expo-router';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, Card, EmptyState, Header, InlineAlert, Input, Screen, Skeleton, Text, useToast } from '../../components/ui';
import { getPlatformFees, setPlatformFees, type AdminPlatformFees } from '../../lib/adminApi';
import { useAppFeatureFlags } from '../../lib/featureFlags';
import { useAuth } from '../../lib/auth';
import { parseRupees } from '../../lib/onboarding/validation';
import { useTheme } from '../../theme';
import { formatMoneyReadAt, reconcileMoneyDraft } from '../money/moneyReadback';
import { useMoneyReadback } from '../money/useMoneyReadback';

interface FeeDraft {
  inspectQuote: string;
  timeBasedSession: string;
  pack: string;
  proposalPercent: string;
  proposalMinimum: string;
  proposalMaximum: string;
}

function toDraft(fees: AdminPlatformFees): FeeDraft {
  return {
    inspectQuote: (fees.inspect_quote / 100).toFixed(2),
    timeBasedSession: (fees.time_based_session / 100).toFixed(2),
    pack: (fees.pack / 100).toFixed(2),
    proposalPercent: (fees.proposal.bp / 100).toFixed(2),
    proposalMinimum: (fees.proposal.min / 100).toFixed(2),
    proposalMaximum: (fees.proposal.max / 100).toFixed(2),
  };
}

function amountPaise(value: string, label: string): number {
  const parsed = parseRupees(value);
  if (parsed == null || !Number.isSafeInteger(parsed) || parsed > 100000000) {
    throw new Error(`${label} must be a non-negative rupee amount within the supported range.`);
  }
  return parsed;
}

function percentBp(value: string): number {
  if (!/^(0|[1-9]\d*)(\.\d{1,2})?$/.test(value.trim())) {
    throw new Error('Proposal percentage must be a number from 0 to 100 with at most two decimals.');
  }
  const bp = Math.round(Number(value) * 100);
  if (!Number.isSafeInteger(bp) || bp > 10000) {
    throw new Error('Proposal percentage must be between 0 and 100.');
  }
  return bp;
}

function parseDraft(draft: FeeDraft): AdminPlatformFees {
  const config = {
    inspect_quote: amountPaise(draft.inspectQuote, 'Inspect booking fee'),
    time_based_session: amountPaise(draft.timeBasedSession, 'Session fee'),
    pack: amountPaise(draft.pack, 'Pack fee'),
    proposal: {
      bp: percentBp(draft.proposalPercent),
      min: amountPaise(draft.proposalMinimum, 'Proposal minimum'),
      max: amountPaise(draft.proposalMaximum, 'Proposal maximum'),
    },
  };
  if (config.proposal.min > config.proposal.max) {
    throw new Error('Proposal minimum cannot exceed its maximum.');
  }
  return config;
}

export default function AdminFeesScreen() {
  const t = useTheme();
  const toast = useToast();
  const feeSettingsEnabled = useAppFeatureFlags().isOn('platform_fee_settings');
  const { userId, activeRole } = useAuth();
  const [config, setConfig] = useState<AdminPlatformFees | null>(null);
  const [draft, setDraft] = useState<FeeDraft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [draftDirty, setDraftDirty] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const draftDirtyRef = useRef(false);
  const scopeKey = `admin-fees:${userId ?? 'signed-out'}:admin:${activeRole}:${feeSettingsEnabled ? 'enabled' : 'disabled'}`;
  const editorScopeRef = useRef(scopeKey);

  const readback = useMoneyReadback({
    key: scopeKey,
    enabled: feeSettingsEnabled && Boolean(userId),
    read: getPlatformFees,
  });
  const load = readback.reload;

  useLayoutEffect(() => {
    if (editorScopeRef.current === scopeKey) return;
    editorScopeRef.current = scopeKey;
    draftDirtyRef.current = false;
    setConfig(null);
    setDraft(null);
    setDraftDirty(false);
    setSavedNotice(false);
    setFormError(null);
  }, [scopeKey]);

  useEffect(() => {
    const serverConfig = readback.data;
    if (!serverConfig) return;
    setConfig(serverConfig);
    setDraft((current) => reconcileMoneyDraft(current, toDraft(serverConfig), draftDirtyRef.current));
  }, [readback.data]);

  const discardDraft = () => {
    if (!config) return;
    draftDirtyRef.current = false;
    setDraftDirty(false);
    setDraft(toDraft(config));
    setFormError(null);
    void load();
  };

  const set = (key: keyof FeeDraft, value: string) => {
    draftDirtyRef.current = true;
    setDraftDirty(true);
    setSavedNotice(false);
    setDraft((current) => current ? { ...current, [key]: value } : current);
  };

  const save = async () => {
    setFormError(null);
    if (!draft) return;
    let next: AdminPlatformFees;
    try {
      next = parseDraft(draft);
    } catch (error) {
      setFormError((error as Error).message);
      return;
    }
    setSaving(true);
    try {
      const saved = await setPlatformFees(next);
      setConfig(saved);
      setDraft(toDraft(saved));
      draftDirtyRef.current = false;
      setDraftDirty(false);
      setSavedNotice(true);
      toast({ message: 'Platform fees saved', tone: 'success' });
      await load();
    } catch (error) {
      setFormError((error as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen
      header={<Header title="Platform fees" subtitle="New bookings · amounts in rupees" />}
      refreshing={readback.refreshing}
      onRefresh={load}
    >
      {!feeSettingsEnabled ? (
        <EmptyState
          icon="toggle-outline"
          title="Fee settings are off"
          message="Current fees continue to apply. Enable Platform fee settings from Features to edit them."
          actionLabel="Features"
          onAction={() => router.push('/admin/features')}
        />
      ) : readback.error && !readback.hasData ? (
        <EmptyState icon="alert-circle-outline" title="Fee settings unavailable" message={readback.error} actionLabel="Retry" onAction={load} />
      ) : !config || !draft ? (
        <Skeleton height={460} radius={t.radii.lg} />
      ) : (
        <>
          {readback.hasData && readback.lastSuccessfulAt != null ? (
            <Card gap={t.spacing.xs}>
              {readback.error ? <InlineAlert message={`Refresh failed; showing the last successful fee settings. ${readback.error}`} /> : null}
              {savedNotice ? <InlineAlert message="Platform fees saved." /> : null}
              <Text variant="caption" color="muted">Last updated {formatMoneyReadAt(readback.lastSuccessfulAt)}</Text>
              {readback.error ? <Button title="Retry fee settings refresh" size="sm" variant="outline" onPress={() => void load()} /> : null}
            </Card>
          ) : null}
          {draftDirty ? (
            <Card gap={t.spacing.sm}>
              <InlineAlert message="Unsaved fee edits are preserved while server settings refresh." />
              <Button title="Discard draft and reload server settings" size="sm" variant="outline" onPress={discardDraft} />
            </Card>
          ) : null}
          <Card gap={t.spacing.md}>
            <Text variant="callout" color="textSecondary">
              Changes apply to new bookings only. Existing bookings keep their saved fee.
            </Text>
            <Input label="Inspect booking platform fee (₹)" value={draft.inspectQuote} onChangeText={(value) => set('inspectQuote', value)} keyboardType="decimal-pad" />
            <Input label="Time-based session fee (₹)" value={draft.timeBasedSession} onChangeText={(value) => set('timeBasedSession', value)} keyboardType="decimal-pad" />
            <Input label="Session pack fee (₹)" value={draft.pack} onChangeText={(value) => set('pack', value)} keyboardType="decimal-pad" />
            <Input label="Proposal fee rate (%)" value={draft.proposalPercent} onChangeText={(value) => set('proposalPercent', value)} keyboardType="decimal-pad" />
            <Input label="Proposal fee minimum (₹)" value={draft.proposalMinimum} onChangeText={(value) => set('proposalMinimum', value)} keyboardType="decimal-pad" />
            <Input label="Proposal fee maximum (₹)" value={draft.proposalMaximum} onChangeText={(value) => set('proposalMaximum', value)} keyboardType="decimal-pad" />
            <InlineAlert message={formError} />
            <Button title="Save fee settings" onPress={() => void save()} loading={saving} />
          </Card>
        </>
      )}
    </Screen>
  );
}
