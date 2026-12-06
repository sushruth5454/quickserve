import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Switch, View } from 'react-native';
import { Button, Card, ErrorState, Header, InlineAlert, Input, Screen, Skeleton, Text, useConfirm, useToast } from '../../components/ui';
import {
  getAdminCoinSummary,
  getAdminCoinsConfig,
  setAdminCoinsConfig,
  setCoinsFeature,
  type AdminCoinSummary,
} from '../../lib/coinsConfigApi';
import type { CoinsConfig } from '../../lib/coins';
import { useAuth } from '../../lib/auth';
import { formatINR } from '../../lib/money';
import { useAppFeatureFlags } from '../../lib/featureFlags';
import { useTheme } from '../../theme';
import {
  coinsConfigToDraft,
  diffAdminMoneyConfig,
  formatBasisPointsPreview,
  formatPaisePreview,
  parseCoinsDraft,
  type CoinsDraft,
} from '../money/adminMoneyConfig';
import { formatMoneyReadAt, reconcileMoneyDraft } from '../money/moneyReadback';
import { useMoneyReadback } from '../money/useMoneyReadback';

function SummaryLine({ label, value }: { label: string; value: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.spacing.md }}>
      <Text variant="callout" color="textSecondary">{label}</Text>
      <Text variant="calloutStrong" tabular>{value}</Text>
    </View>
  );
}

type CoinFeatureFlagKey = 'coins_earning_enabled' | 'coins_redemption_enabled';
type CoinFeatureStatus = 'verified' | 'unverified';

export default function AdminCoinsScreen() {
  const t = useTheme();
  const toast = useToast();
  const confirm = useConfirm();
  const { userId, activeRole } = useAuth();
  const flags = useAppFeatureFlags();
  const moneyLayoutEnabled = flags.isOn('oorva_admin_money_ux');
  const cx = flags.isOn('oorva_brand') && flags.isOn('oorva_cx_admin');
  const [config, setConfig] = useState<CoinsConfig | null>(null);
  const [draft, setDraft] = useState<ReturnType<typeof coinsConfigToDraft> | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [featureError, setFeatureError] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [savingFeature, setSavingFeature] = useState<'coins_earning' | 'coins_redemption' | null>(null);
  const savingFeatureRef = useRef<'coins_earning' | 'coins_redemption' | null>(null);
  const [draftDirty, setDraftDirty] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const draftDirtyRef = useRef(false);
  const featureStateRef = useRef<Partial<Record<CoinFeatureFlagKey, boolean>>>({});
  const featureWriteRequestVersionsRef = useRef<Record<CoinFeatureFlagKey, number>>({
    coins_earning_enabled: 0,
    coins_redemption_enabled: 0,
  });
  const featureWriteInFlightRef = useRef<Record<CoinFeatureFlagKey, number>>({
    coins_earning_enabled: 0,
    coins_redemption_enabled: 0,
  });
  const configWriteVersionRef = useRef(0);
  const configWriteInFlightRef = useRef(0);
  const [featureStatus, setFeatureStatus] = useState<Record<CoinFeatureFlagKey, CoinFeatureStatus>>({
    coins_earning_enabled: 'unverified',
    coins_redemption_enabled: 'unverified',
  });
  const featureStatusRef = useRef<Record<CoinFeatureFlagKey, CoinFeatureStatus>>({
    coins_earning_enabled: 'unverified',
    coins_redemption_enabled: 'unverified',
  });
  const updateFeatureStatus = useCallback((key: CoinFeatureFlagKey, status: CoinFeatureStatus) => {
    const next = { ...featureStatusRef.current, [key]: status };
    featureStatusRef.current = next;
    setFeatureStatus(next);
  }, []);
  const scopeKey = `admin-coins:${userId ?? 'signed-out'}:admin:${activeRole}:configuration-summary`;
  const editorScopeRef = useRef(scopeKey);

  const configReadback = useMoneyReadback({
    key: `${scopeKey}:configuration`,
    enabled: Boolean(userId),
    read: async () => {
      const featureWriteRequestVersionsAtStart = { ...featureWriteRequestVersionsRef.current };
      const featureWriteInFlightAtStart = { ...featureWriteInFlightRef.current };
      const configWriteVersionAtStart = configWriteVersionRef.current;
      const nextConfig = await getAdminCoinsConfig();
      return {
        config: nextConfig,
        featureWriteRequestVersionsAtStart,
        featureWriteInFlightAtStart,
        configWriteVersionAtStart,
      };
    },
  });
  const summaryReadback = useMoneyReadback({
    key: `${scopeKey}:summary`,
    enabled: Boolean(userId),
    read: getAdminCoinSummary,
  });
  const load = async () => {
    await Promise.all([configReadback.reload(), summaryReadback.reload()]);
  };
  const summary: AdminCoinSummary | null = summaryReadback.data ?? null;

  useLayoutEffect(() => {
    if (editorScopeRef.current === scopeKey) return;
    editorScopeRef.current = scopeKey;
    draftDirtyRef.current = false;
    setConfig(null);
    setDraft(null);
    setDraftDirty(false);
    setSavedNotice(false);
    setFormError(null);
    setFeatureError(null);
    featureStateRef.current = {};
    featureWriteRequestVersionsRef.current = {
      coins_earning_enabled: 0,
      coins_redemption_enabled: 0,
    };
    featureWriteInFlightRef.current = {
      coins_earning_enabled: 0,
      coins_redemption_enabled: 0,
    };
    configWriteVersionRef.current = 0;
    configWriteInFlightRef.current = 0;
    savingFeatureRef.current = null;
    const resetFeatureStatus = {
      coins_earning_enabled: 'unverified' as const,
      coins_redemption_enabled: 'unverified' as const,
    };
    featureStatusRef.current = resetFeatureStatus;
    setFeatureStatus(resetFeatureStatus);
  }, [scopeKey]);

  useEffect(() => {
    const data = configReadback.data;
    const serverConfig = data?.config;
    if (!serverConfig) return;
    const configWithCurrentFeatureWrites = { ...serverConfig };
    const readFeatureWriteRequestVersions = data.featureWriteRequestVersionsAtStart ?? {
      coins_earning_enabled: 0,
      coins_redemption_enabled: 0,
    };
    const readFeatureWriteInFlight = data.featureWriteInFlightAtStart ?? {
      coins_earning_enabled: 0,
      coins_redemption_enabled: 0,
    };
    // A pre-save read can race the response snapshot; later reads remain valid because policy writes touch a separate key.
    const configWriteOverlapped = configWriteVersionRef.current > (data.configWriteVersionAtStart ?? 0);
    const reconcileFeatureFlag = (key: CoinFeatureFlagKey) => {
      const latestLocalValue = featureStateRef.current[key];
      const featureWriteOverlapped = readFeatureWriteInFlight[key] > 0
        || featureWriteRequestVersionsRef.current[key] > readFeatureWriteRequestVersions[key]
        || featureWriteInFlightRef.current[key] > 0;
      if (configWriteOverlapped || featureWriteOverlapped) {
        if (latestLocalValue !== undefined) configWithCurrentFeatureWrites[key] = latestLocalValue;
        updateFeatureStatus(key, 'unverified');
        return;
      }

      const serverValue = serverConfig[key];
      if (serverValue !== undefined) {
        featureStateRef.current[key] = serverValue;
        updateFeatureStatus(key, 'verified');
      } else if (latestLocalValue !== undefined) {
        configWithCurrentFeatureWrites[key] = latestLocalValue;
        updateFeatureStatus(key, 'unverified');
      } else {
        updateFeatureStatus(key, 'unverified');
      }
    };
    reconcileFeatureFlag('coins_earning_enabled');
    reconcileFeatureFlag('coins_redemption_enabled');
    if (
      featureStatusRef.current.coins_earning_enabled === 'verified'
      && featureStatusRef.current.coins_redemption_enabled === 'verified'
    ) {
      setFeatureError(null);
    }
    setConfig(configWithCurrentFeatureWrites);
    setDraft((current) => reconcileMoneyDraft(current, coinsConfigToDraft(serverConfig), draftDirtyRef.current));
  }, [configReadback.data, updateFeatureStatus]);

  useEffect(() => {
    if (!configReadback.error) return;
    updateFeatureStatus('coins_earning_enabled', 'unverified');
    updateFeatureStatus('coins_redemption_enabled', 'unverified');
  }, [configReadback.error, updateFeatureStatus]);

  const updateDraft = (key: keyof CoinsDraft, value: string) => {
    draftDirtyRef.current = true;
    setDraftDirty(true);
    setSavedNotice(false);
    setDraft((current) => current ? { ...current, [key]: value } : current);
  };

  const discardDraft = () => {
    if (!config) return;
    draftDirtyRef.current = false;
    setDraftDirty(false);
    setDraft(coinsConfigToDraft(config));
    setFormError(null);
    void load();
  };

  const saveConfig = async () => {
    setFormError(null);
    let nextConfig: CoinsConfig;
    try {
      if (!draft) return;
      nextConfig = parseCoinsDraft(draft);
    } catch (e) {
      setFormError((e as Error).message);
      return;
    }
    if (configWriteInFlightRef.current > 0) return;
    if (cx) {
      let changes: ReturnType<typeof diffAdminMoneyConfig> = [];
      try {
        if (config) changes = diffAdminMoneyConfig(parseCoinsDraft(coinsConfigToDraft(config)), nextConfig);
      } catch {
        changes = [];
      }
      const summary = changes.length > 0
        ? changes.map((item) => `${item.label}: ${item.current} → ${item.draft}`).join('\n')
        : 'No field differs from the last values read from the server.';
      const approved = await confirm({
        title: 'Save coins configuration?',
        message: `${summary}\n\nThe server applies the new coin rules as soon as they are saved. Existing wallet balances are retained.`,
        confirmLabel: 'Save configuration',
        cancelLabel: 'Cancel',
        destructive: true,
      });
      if (!approved || configWriteInFlightRef.current > 0) return;
    }
    configWriteVersionRef.current += 1;
    configWriteInFlightRef.current += 1;
    setSavingConfig(true);
    let saved: CoinsConfig;
    try {
      saved = await setAdminCoinsConfig(nextConfig);
    } catch (e) {
      configWriteInFlightRef.current = Math.max(0, configWriteInFlightRef.current - 1);
      setFormError((e as Error).message);
      setSavingConfig(false);
      return;
    }
    configWriteInFlightRef.current = Math.max(0, configWriteInFlightRef.current - 1);
    const savedWithCurrentFeatureState = { ...saved };
    const mergeFeatureFlag = (key: CoinFeatureFlagKey) => {
      const savedValue = saved[key];
      const latestKnownValue = featureStateRef.current[key];
      const responseConflictsWithKnownState = savedValue !== undefined
        && latestKnownValue !== undefined
        && savedValue !== latestKnownValue;
      if (latestKnownValue !== undefined) savedWithCurrentFeatureState[key] = latestKnownValue;
      // The policy RPC has no flag version; a conflicting response needs a fresh flag read.
      if (featureStatusRef.current[key] !== 'verified' || responseConflictsWithKnownState) {
        updateFeatureStatus(key, 'unverified');
      }
    };
    mergeFeatureFlag('coins_earning_enabled');
    mergeFeatureFlag('coins_redemption_enabled');
    setConfig(savedWithCurrentFeatureState);
    setDraft(coinsConfigToDraft(savedWithCurrentFeatureState));
    draftDirtyRef.current = false;
    setDraftDirty(false);
    setSavedNotice(true);
    toast({ message: 'Coins configuration saved', tone: 'success' });
    setSavingConfig(false);
    await load();
  };

  const setFeature = async (key: 'coins_earning' | 'coins_redemption', enabled: boolean) => {
    const configKey = key === 'coins_earning' ? 'coins_earning_enabled' : 'coins_redemption_enabled';
    if (savingFeatureRef.current != null || featureStatusRef.current[configKey] !== 'verified') return;
    if (cx) {
      const label = key === 'coins_earning' ? 'earning' : 'redemption';
      const approved = await confirm({
        title: `${enabled ? 'Enable' : 'Pause'} coin ${label}?`,
        message: enabled
          ? `Customers will be able to ${key === 'coins_earning' ? 'earn' : 'redeem'} coins again. The server applies this immediately.`
          : `Customers will stop being able to ${key === 'coins_earning' ? 'earn' : 'redeem'} coins. Existing wallet balances are retained. The server applies this immediately.`,
        confirmLabel: enabled ? 'Enable' : 'Pause',
        cancelLabel: 'Cancel',
        destructive: !enabled,
      });
      if (!approved || savingFeatureRef.current != null || featureStatusRef.current[configKey] !== 'verified') return;
    }
    savingFeatureRef.current = key;
    featureWriteRequestVersionsRef.current[configKey] += 1;
    featureWriteInFlightRef.current[configKey] += 1;
    updateFeatureStatus(configKey, 'unverified');
    setSavingFeature(key);
    setFeatureError(null);
    try {
      await setCoinsFeature(key, enabled);
    } catch (e) {
      featureWriteInFlightRef.current[configKey] = Math.max(0, featureWriteInFlightRef.current[configKey] - 1);
      setFeatureError((e as Error).message);
      savingFeatureRef.current = null;
      setSavingFeature(null);
      return;
    }
    featureWriteInFlightRef.current[configKey] = Math.max(0, featureWriteInFlightRef.current[configKey] - 1);
    savingFeatureRef.current = null;
    featureStateRef.current[configKey] = enabled;
    updateFeatureStatus(configKey, 'unverified');
    setConfig((current) => current ? { ...current, [configKey]: enabled } : current);
    setFeatureError(null);
    toast({ message: `${key === 'coins_earning' ? 'Earning' : 'Redemption'} ${enabled ? 'enabled' : 'paused'}`, tone: 'success' });
    setSavingFeature(null);
    await load();
  };

  let configDiff: ReturnType<typeof diffAdminMoneyConfig> | null = null;
  if (moneyLayoutEnabled && config && draft) {
    try {
      configDiff = diffAdminMoneyConfig(
        parseCoinsDraft(coinsConfigToDraft(config)),
        parseCoinsDraft(draft),
      );
    } catch {
      configDiff = null;
    }
  }
  const hasUnverifiedFeature = Object.values(featureStatus).some((status) => status === 'unverified');

  return (
    <Screen
      header={<Header title="Coins" subtitle="Wallet policy and liability" />}
      refreshing={configReadback.refreshing || summaryReadback.refreshing}
      onRefresh={load}
    >
      {configReadback.error && !configReadback.hasData ? (
        <ErrorState message={configReadback.error} onRetry={() => void configReadback.reload()} />
      ) : !config || !draft ? (
        <Skeleton height={520} radius={t.radii.lg} />
      ) : (
        <>
          <Card gap={t.spacing.md}>
            <Text variant="title3">Program summary</Text>
            {summaryReadback.error ? (
              <InlineAlert message={summaryReadback.hasData
                ? `Refresh failed; showing the last successful coin summary. ${summaryReadback.error}`
                : `Coin summary unavailable. ${summaryReadback.error}`} />
            ) : null}
            {savedNotice ? <InlineAlert message="Coins configuration saved." /> : null}
            {summaryReadback.hasData && summaryReadback.lastSuccessfulAt != null ? (
              <Text variant="caption" color="muted">As of {formatMoneyReadAt(summaryReadback.lastSuccessfulAt)}</Text>
            ) : null}
            {summaryReadback.error ? (
              <Button title="Retry coin summary refresh" size="sm" variant="outline" onPress={() => void summaryReadback.reload()} />
            ) : null}
            {summary ? (
              <>
                <SummaryLine label="Earned and bonus issued" value={formatINR(summary.issued_paise)} />
                <SummaryLine label="Redeemed" value={formatINR(summary.redeemed_paise)} />
                <SummaryLine label="Expired" value={formatINR(summary.expired_paise)} />
                <SummaryLine label="Outstanding liability" value={formatINR(summary.outstanding_paise)} />
                <SummaryLine
                  label="Pilot budget"
                  value={summary.budget_paise == null ? 'No cap' : `${formatINR(summary.budget_paise)} · ${formatINR(summary.budget_left_paise ?? 0)} left`}
                />
              </>
            ) : summaryReadback.error ? (
              <Text variant="footnote" color="muted">The coin summary will appear after a successful refresh.</Text>
            ) : (
              <Text variant="footnote" color="muted">Loading coin summary…</Text>
            )}
          </Card>

          {draftDirty ? (
            <Card gap={t.spacing.sm}>
              <InlineAlert message="Unsaved coin configuration edits are preserved while server settings refresh." />
              <Button title="Discard draft and reload server settings" size="sm" variant="outline" onPress={discardDraft} />
            </Card>
          ) : null}
          <Card gap={t.spacing.md}>
            <Text variant="title3">Feature switches</Text>
            <Text variant="footnote" color="muted">Switches take effect on the server immediately. Existing wallet balances are retained.</Text>
            {configReadback.error ? (
              <InlineAlert message={`Feature status refresh failed; switch state is UNVERIFIED. ${configReadback.error}`} />
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing.md }}>
              <Text variant="calloutStrong" style={{ flex: 1 }}>Earning</Text>
              {featureStatus.coins_earning_enabled === 'verified' ? (
                <Switch
                  value={!!config.coins_earning_enabled}
                  disabled={savingFeature != null}
                  onValueChange={(enabled) => void setFeature('coins_earning', enabled)}
                />
              ) : (
                <Text variant="caption" color="muted">Earning status UNVERIFIED</Text>
              )}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing.md }}>
              <Text variant="calloutStrong" style={{ flex: 1 }}>Redemption</Text>
              {featureStatus.coins_redemption_enabled === 'verified' ? (
                <Switch
                  value={!!config.coins_redemption_enabled}
                  disabled={savingFeature != null}
                  onValueChange={(enabled) => void setFeature('coins_redemption', enabled)}
                />
              ) : (
                <Text variant="caption" color="muted">Redemption status UNVERIFIED</Text>
              )}
            </View>
            {savingFeature ? (
              <Text variant="footnote" color="muted">
                Saving {savingFeature === 'coins_earning' ? 'earning' : 'redemption'} switch…
              </Text>
            ) : null}
            {hasUnverifiedFeature ? (
              <>
                <InlineAlert message="Feature switch status is UNVERIFIED. Refresh before relying on ON/OFF state." />
                <Button title="Refresh feature status" size="sm" variant="outline" onPress={() => void configReadback.reload()} />
              </>
            ) : null}
            <InlineAlert message={featureError} />
          </Card>
          {moneyLayoutEnabled ? (
            <>
              <Card gap={t.spacing.md}>
                <Text variant="title3">Coin denomination settings</Text>
                <Input label="Coin denomination (paise; 1, 10 or 100)" keyboardType="number-pad" editable={!savingConfig} value={draft.coinPaise} onChangeText={(value) => updateDraft('coinPaise', value)} />
                <Text variant="footnote" color="muted">
                  {formatPaisePreview(draft.coinPaise) ?? 'Enter whole paise to preview the rupee value.'}
                </Text>
              </Card>
              <Card gap={t.spacing.md}>
                <Text variant="title3">Earning settings</Text>
                <Text variant="footnote" color="muted">The server validates and enforces all earning settings.</Text>
                <Input label="Earn rate (basis points)" keyboardType="number-pad" editable={!savingConfig} value={draft.earnRateBp} onChangeText={(value) => updateDraft('earnRateBp', value)} />
                <Text variant="footnote" color="muted">
                  {formatBasisPointsPreview(draft.earnRateBp) ?? 'Enter whole basis points to preview the percentage.'}
                </Text>
                <Input label="Per-booking cap (paise; blank = none)" keyboardType="number-pad" editable={!savingConfig} value={draft.perTxnCapPaise} onChangeText={(value) => updateDraft('perTxnCapPaise', value)} />
                <Text variant="footnote" color="muted">
                  {draft.perTxnCapPaise.trim()
                    ? formatPaisePreview(draft.perTxnCapPaise) ?? 'Enter whole paise to preview the rupee value.'
                    : 'No cap'}
                </Text>
                <Input label="First completed booking bonus (paise)" keyboardType="number-pad" editable={!savingConfig} value={draft.firstTxnBonusPaise} onChangeText={(value) => updateDraft('firstTxnBonusPaise', value)} />
                <Text variant="footnote" color="muted">
                  {formatPaisePreview(draft.firstTxnBonusPaise) ?? 'Enter whole paise to preview the rupee value.'}
                </Text>
                <Input label="Monthly earning cap (paise)" keyboardType="number-pad" editable={!savingConfig} value={draft.monthlyCapPaise} onChangeText={(value) => updateDraft('monthlyCapPaise', value)} />
                <Text variant="footnote" color="muted">
                  {formatPaisePreview(draft.monthlyCapPaise) ?? 'Enter whole paise to preview the rupee value.'}
                </Text>
              </Card>
              <Card gap={t.spacing.md}>
                <Text variant="title3">Redemption settings</Text>
                <Input label="Redemption cap (basis points)" keyboardType="number-pad" editable={!savingConfig} value={draft.redeemCapBp} onChangeText={(value) => updateDraft('redeemCapBp', value)} />
                <Text variant="footnote" color="muted">
                  {formatBasisPointsPreview(draft.redeemCapBp) ?? 'Enter whole basis points to preview the percentage.'}
                </Text>
              </Card>
              <Card gap={t.spacing.md}>
                <Text variant="title3">Expiry and budget</Text>
                <Input label="Expiry (months)" keyboardType="number-pad" editable={!savingConfig} value={draft.expiryMonths} onChangeText={(value) => updateDraft('expiryMonths', value)} />
                <Input label="Pilot budget (paise; blank = none)" keyboardType="number-pad" editable={!savingConfig} value={draft.pilotBudgetPaise} onChangeText={(value) => updateDraft('pilotBudgetPaise', value)} />
                <Text variant="footnote" color="muted">
                  {draft.pilotBudgetPaise.trim()
                    ? formatPaisePreview(draft.pilotBudgetPaise) ?? 'Enter whole paise to preview the rupee value.'
                    : 'No cap'}
                </Text>
              </Card>
              <Card gap={t.spacing.sm}>
                <Text variant="title3">Current → draft · review only</Text>
                {configDiff == null ? (
                  <Text variant="footnote" color="muted">Enter valid values to preview the differences. No reward or pricing calculations are performed here.</Text>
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
                {savingConfig ? (
                  <Text variant="footnote" color="muted">Saving coin settings. Editing is paused until the write completes.</Text>
                ) : null}
                <InlineAlert message={formError} />
                <Button title="Save coins configuration" loading={savingConfig} onPress={() => void saveConfig()} />
              </Card>
            </>
          ) : (
            <Card gap={t.spacing.md}>
              <Text variant="title3">Earning, redemption and expiry</Text>
              <Text variant="footnote" color="muted">Amounts are integer paise; 100 basis points = 1%. Blank per-booking cap or budget means uncapped. The server validates and enforces every money decision.</Text>
              <Input label="Coin denomination (paise; 1, 10 or 100)" keyboardType="number-pad" editable={!savingConfig} value={draft.coinPaise} onChangeText={(value) => updateDraft('coinPaise', value)} />
              <Input label="Earn rate (basis points)" keyboardType="number-pad" editable={!savingConfig} value={draft.earnRateBp} onChangeText={(value) => updateDraft('earnRateBp', value)} />
              <Input label="Per-booking cap (paise; blank = none)" keyboardType="number-pad" editable={!savingConfig} value={draft.perTxnCapPaise} onChangeText={(value) => updateDraft('perTxnCapPaise', value)} />
              <Input label="First completed booking bonus (paise)" keyboardType="number-pad" editable={!savingConfig} value={draft.firstTxnBonusPaise} onChangeText={(value) => updateDraft('firstTxnBonusPaise', value)} />
              <Input label="Monthly earning cap (paise)" keyboardType="number-pad" editable={!savingConfig} value={draft.monthlyCapPaise} onChangeText={(value) => updateDraft('monthlyCapPaise', value)} />
              <Input label="Redemption cap (basis points)" keyboardType="number-pad" editable={!savingConfig} value={draft.redeemCapBp} onChangeText={(value) => updateDraft('redeemCapBp', value)} />
              <Input label="Expiry (months)" keyboardType="number-pad" editable={!savingConfig} value={draft.expiryMonths} onChangeText={(value) => updateDraft('expiryMonths', value)} />
              <Input label="Pilot budget (paise; blank = none)" keyboardType="number-pad" editable={!savingConfig} value={draft.pilotBudgetPaise} onChangeText={(value) => updateDraft('pilotBudgetPaise', value)} />
              {savingConfig ? (
                <Text variant="footnote" color="muted">Saving coin settings. Editing is paused until the write completes.</Text>
              ) : null}
              <InlineAlert message={formError} />
              <Button title="Save coins configuration" loading={savingConfig} onPress={() => void saveConfig()} />
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}
