import { router } from 'expo-router';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, EmptyState, Header, InlineAlert, Input, Screen, Skeleton, Text, useConfirm, useToast } from '../../components/ui';
import { getPlatformFees, setPlatformFees, type AdminPlatformFees } from '../../lib/adminApi';
import { useAppFeatureFlags } from '../../lib/featureFlags';
import { useAuth } from '../../lib/auth';
import { useTheme } from '../../theme';
import {
  diffAdminMoneyConfig,
  feesConfigToDraft,
  formatBasisPointsPreview,
  formatPaisePreview,
  parseFeesDraft,
  type FeesDraft,
} from '../money/adminMoneyConfig';
import { formatMoneyReadAt, reconcileMoneyDraft } from '../money/moneyReadback';
import { useMoneyReadback } from '../money/useMoneyReadback';

export default function AdminFeesScreen() {
  const t = useTheme();
  const toast = useToast();
  const confirm = useConfirm();
  const featureFlags = useAppFeatureFlags();
  const feeSettingsEnabled = featureFlags.isOn('platform_fee_settings');
  const moneyLayoutEnabled = featureFlags.isOn('oorva_admin_money_ux');
  const cx = featureFlags.isOn('oorva_brand') && featureFlags.isOn('oorva_cx_admin');
  const { userId, activeRole } = useAuth();
  const [config, setConfig] = useState<AdminPlatformFees | null>(null);
  const [draft, setDraft] = useState<ReturnType<typeof feesConfigToDraft> | null>(null);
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
    setDraft((current) => reconcileMoneyDraft(current, feesConfigToDraft(serverConfig), draftDirtyRef.current));
  }, [readback.data]);

  const discardDraft = () => {
    if (!config) return;
    draftDirtyRef.current = false;
    setDraftDirty(false);
    setDraft(feesConfigToDraft(config));
    setFormError(null);
    void load();
  };

  const set = (key: keyof FeesDraft, value: string) => {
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
      next = parseFeesDraft(draft);
    } catch (error) {
      setFormError((error as Error).message);
      return;
    }
    if (cx) {
      const changes = config ? diffAdminMoneyConfig(config, next) : [];
      const summary = changes.length > 0
        ? changes.map((item) => `${item.label}: ${item.current} → ${item.draft}`).join('\n')
        : 'No field differs from the last values read from the server.';
      const approved = await confirm({
        title: 'Save platform fees?',
        message: `${summary}\n\nApplies to new bookings only; existing bookings keep their saved fee.`,
        confirmLabel: 'Save fees',
        cancelLabel: 'Cancel',
        destructive: true,
      });
      if (!approved) return;
    }
    setSaving(true);
    let saved: AdminPlatformFees;
    try {
      saved = await setPlatformFees(next);
    } catch (error) {
      setFormError((error as Error).message);
      setSaving(false);
      return;
    }
    setConfig(saved);
    setDraft(feesConfigToDraft(saved));
    draftDirtyRef.current = false;
    setDraftDirty(false);
    setSavedNotice(true);
    toast({ message: 'Platform fees saved', tone: 'success' });
    setSaving(false);
    await load();
  };

  let configDiff: ReturnType<typeof diffAdminMoneyConfig> | null = null;
  let parsedDraft: AdminPlatformFees | null = null;
  if (moneyLayoutEnabled && config && draft) {
    try {
      parsedDraft = parseFeesDraft(draft);
      configDiff = diffAdminMoneyConfig(config, parsedDraft);
    } catch {
      parsedDraft = null;
      configDiff = null;
    }
  }

  const unitPreview = (value: number | undefined, format: (value: string) => string | null) => {
    if (!moneyLayoutEnabled || value == null) return null;
    const preview = format(String(value));
    return preview ? <Text variant="footnote" color="muted">{preview}</Text> : null;
  };

  const fixedFeeFields = (
    <>
      <Input label="Inspect booking platform fee (₹)" value={draft?.inspectQuote ?? ''} onChangeText={(value) => set('inspectQuote', value)} keyboardType="decimal-pad" editable={!saving} />
      {unitPreview(parsedDraft?.inspect_quote, formatPaisePreview)}
      <Input label="Time-based session fee (₹)" value={draft?.timeBasedSession ?? ''} onChangeText={(value) => set('timeBasedSession', value)} keyboardType="decimal-pad" editable={!saving} />
      {unitPreview(parsedDraft?.time_based_session, formatPaisePreview)}
      <Input label="Session pack fee (₹)" value={draft?.pack ?? ''} onChangeText={(value) => set('pack', value)} keyboardType="decimal-pad" editable={!saving} />
      {unitPreview(parsedDraft?.pack, formatPaisePreview)}
    </>
  );
  const proposalFeeFields = (
    <>
      <Input label="Proposal fee rate (%)" value={draft?.proposalPercent ?? ''} onChangeText={(value) => set('proposalPercent', value)} keyboardType="decimal-pad" editable={!saving} />
      {unitPreview(parsedDraft?.proposal.bp, formatBasisPointsPreview)}
      <Input label="Proposal fee minimum (₹)" value={draft?.proposalMinimum ?? ''} onChangeText={(value) => set('proposalMinimum', value)} keyboardType="decimal-pad" editable={!saving} />
      {unitPreview(parsedDraft?.proposal.min, formatPaisePreview)}
      <Input label="Proposal fee maximum (₹)" value={draft?.proposalMaximum ?? ''} onChangeText={(value) => set('proposalMaximum', value)} keyboardType="decimal-pad" editable={!saving} />
      {unitPreview(parsedDraft?.proposal.max, formatPaisePreview)}
    </>
  );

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
          {moneyLayoutEnabled ? (
            <>
              <Card gap={t.spacing.md}>
                <Text variant="title3">Fixed platform fees</Text>
                <Text variant="callout" color="textSecondary">Changes apply to new bookings only. Existing bookings keep their saved fee.</Text>
                {fixedFeeFields}
              </Card>
              <Card gap={t.spacing.md}>
                <Text variant="title3">Proposal fee terms</Text>
                <Text variant="footnote" color="muted">Rates are percentages; minimum and maximum are rupee amounts. The server validates and applies the fee.</Text>
                {proposalFeeFields}
                <InlineAlert message={formError} />
              </Card>
              <Card gap={t.spacing.sm}>
                <Text variant="title3">Current → draft · review only</Text>
                {configDiff == null ? (
                  <Text variant="footnote" color="muted">Enter valid values to preview the differences. No client-side fee calculation is performed.</Text>
                ) : configDiff.length === 0 ? (
                  <Text variant="footnote" color="muted">No configuration changes.</Text>
                ) : configDiff.map((item) => (
                  <View key={item.path} style={{ gap: t.spacing.xs }}>
                    <Text variant="calloutStrong">{item.label}</Text>
                    <Text variant="footnote" color="muted">Current: {item.current} · Draft: {item.draft}</Text>
                  </View>
                ))}
              </Card>
              <Card gap={t.spacing.md}>
                {saving ? (
                  <Text variant="footnote" color="muted">Saving platform fees. Editing is paused until the write completes.</Text>
                ) : null}
                <Button title="Save fee settings" onPress={() => void save()} loading={saving} />
              </Card>
            </>
          ) : (
            <Card gap={t.spacing.md}>
              <Text variant="callout" color="textSecondary">
                Changes apply to new bookings only. Existing bookings keep their saved fee.
              </Text>
              {fixedFeeFields}
              {proposalFeeFields}
              {saving ? (
                <Text variant="footnote" color="muted">Saving platform fees. Editing is paused until the write completes.</Text>
              ) : null}
              <InlineAlert message={formError} />
              <Button title="Save fee settings" onPress={() => void save()} loading={saving} />
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}
