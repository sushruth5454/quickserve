import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Switch, View } from 'react-native';
import { Button, Card, ErrorState, Header, InlineAlert, Input, Screen, Skeleton, Text, useToast } from '../../components/ui';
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

export default function AdminCoinsScreen() {
  const t = useTheme();
  const toast = useToast();
  const { userId, activeRole } = useAuth();
  const moneyLayoutEnabled = useAppFeatureFlags().isOn('oorva_admin_money_ux');
  const [config, setConfig] = useState<CoinsConfig | null>(null);
  const [draft, setDraft] = useState<ReturnType<typeof coinsConfigToDraft> | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [featureError, setFeatureError] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [savingFeature, setSavingFeature] = useState<'coins_earning' | 'coins_redemption' | null>(null);
  const [draftDirty, setDraftDirty] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const draftDirtyRef = useRef(false);
  const featureStateRef = useRef<Partial<Record<CoinFeatureFlagKey, boolean>>>({});
  const featureWriteVersionsRef = useRef<Record<CoinFeatureFlagKey, number>>({
    coins_earning_enabled: 0,
    coins_redemption_enabled: 0,
  });
  const featureStateVersionsRef = useRef<Record<CoinFeatureFlagKey, number>>({
    coins_earning_enabled: 0,
    coins_redemption_enabled: 0,
  });
  const scopeKey = `admin-coins:${userId ?? 'signed-out'}:admin:${activeRole}:configuration-summary`;
  const editorScopeRef = useRef(scopeKey);

  const readback = useMoneyReadback({
    key: scopeKey,
    enabled: Boolean(userId),
    read: async () => {
      const featureWriteVersionsAtStart = { ...featureWriteVersionsRef.current };
      const [nextConfig, summary] = await Promise.all([getAdminCoinsConfig(), getAdminCoinSummary()]);
      return { config: nextConfig, summary, featureWriteVersionsAtStart };
    },
  });
  const load = readback.reload;
  const summary: AdminCoinSummary | null = readback.data?.summary ?? null;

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
    featureWriteVersionsRef.current = {
      coins_earning_enabled: 0,
      coins_redemption_enabled: 0,
    };
    featureStateVersionsRef.current = {
      coins_earning_enabled: 0,
      coins_redemption_enabled: 0,
    };
  }, [scopeKey]);

  useEffect(() => {
    const data = readback.data;
    const serverConfig = data?.config;
    if (!serverConfig) return;
    const configWithCurrentFeatureWrites = { ...serverConfig };
    const readFeatureWriteVersions = data.featureWriteVersionsAtStart ?? {
      coins_earning_enabled: 0,
      coins_redemption_enabled: 0,
    };
    const reconcileFeatureFlag = (key: CoinFeatureFlagKey) => {
      const latestLocalValue = featureStateRef.current[key];
      if (featureWriteVersionsRef.current[key] > readFeatureWriteVersions[key]) {
        if (latestLocalValue !== undefined) configWithCurrentFeatureWrites[key] = latestLocalValue;
        return;
      }

      const serverValue = serverConfig[key];
      if (serverValue !== undefined) {
        if (latestLocalValue !== serverValue) featureStateVersionsRef.current[key] += 1;
        featureStateRef.current[key] = serverValue;
      } else if (latestLocalValue !== undefined) {
        configWithCurrentFeatureWrites[key] = latestLocalValue;
      }
    };
    reconcileFeatureFlag('coins_earning_enabled');
    reconcileFeatureFlag('coins_redemption_enabled');
    setConfig(configWithCurrentFeatureWrites);
    setDraft((current) => reconcileMoneyDraft(current, coinsConfigToDraft(serverConfig), draftDirtyRef.current));
  }, [readback.data]);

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
    const featureStateVersionsAtStart = { ...featureStateVersionsRef.current };
    setSavingConfig(true);
    let saved: CoinsConfig;
    try {
      saved = await setAdminCoinsConfig(nextConfig);
    } catch (e) {
      setFormError((e as Error).message);
      setSavingConfig(false);
      return;
    }
    const savedWithCurrentFeatureState = { ...saved };
    const mergeFeatureFlag = (key: CoinFeatureFlagKey) => {
      const changedSinceSaveStarted = featureStateVersionsRef.current[key] !== featureStateVersionsAtStart[key];
      const savedValue = saved[key];
      const latestKnownValue = featureStateRef.current[key];
      if (changedSinceSaveStarted && latestKnownValue !== undefined) {
        savedWithCurrentFeatureState[key] = latestKnownValue;
      } else if (savedValue !== undefined) {
        if (latestKnownValue !== savedValue) featureStateVersionsRef.current[key] += 1;
        featureStateRef.current[key] = savedValue;
      } else if (latestKnownValue !== undefined) {
        savedWithCurrentFeatureState[key] = latestKnownValue;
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
    setSavingFeature(key);
    setFeatureError(null);
    try {
      await setCoinsFeature(key, enabled);
    } catch (e) {
      setFeatureError((e as Error).message);
      setSavingFeature(null);
      return;
    }
    const configKey = key === 'coins_earning' ? 'coins_earning_enabled' : 'coins_redemption_enabled';
    featureWriteVersionsRef.current[configKey] += 1;
    featureStateVersionsRef.current[configKey] += 1;
    featureStateRef.current[configKey] = enabled;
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

  return (
    <Screen
      header={<Header title="Coins" subtitle="Wallet policy and liability" />}
      refreshing={readback.refreshing}
      onRefresh={load}
    >
      {readback.error && !readback.hasData ? (
        <ErrorState message={readback.error} onRetry={() => void load()} />
      ) : !config || !draft || !summary ? (
        <Skeleton height={520} radius={t.radii.lg} />
      ) : (
        <>
          <Card gap={t.spacing.md}>
            <Text variant="title3">Program summary</Text>
            {readback.error ? <InlineAlert message={`Refresh failed; showing the last successful coin summary. ${readback.error}`} /> : null}
            {savedNotice ? <InlineAlert message="Coins configuration saved." /> : null}
            {readback.hasData && readback.lastSuccessfulAt != null ? (
              <Text variant="caption" color="muted">As of {formatMoneyReadAt(readback.lastSuccessfulAt)}</Text>
            ) : null}
            {readback.error ? <Button title="Retry coin summary refresh" size="sm" variant="outline" onPress={() => void load()} /> : null}
            <SummaryLine label="Earned and bonus issued" value={formatINR(summary.issued_paise)} />
            <SummaryLine label="Redeemed" value={formatINR(summary.redeemed_paise)} />
            <SummaryLine label="Expired" value={formatINR(summary.expired_paise)} />
            <SummaryLine label="Outstanding liability" value={formatINR(summary.outstanding_paise)} />
            <SummaryLine
              label="Pilot budget"
              value={summary.budget_paise == null ? 'No cap' : `${formatINR(summary.budget_paise)} · ${formatINR(summary.budget_left_paise ?? 0)} left`}
            />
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
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing.md }}>
              <Text variant="calloutStrong" style={{ flex: 1 }}>Earning</Text>
              <Switch
                value={!!config.coins_earning_enabled}
                disabled={savingFeature != null}
                onValueChange={(enabled) => void setFeature('coins_earning', enabled)}
              />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing.md }}>
              <Text variant="calloutStrong" style={{ flex: 1 }}>Redemption</Text>
              <Switch
                value={!!config.coins_redemption_enabled}
                disabled={savingFeature != null}
                onValueChange={(enabled) => void setFeature('coins_redemption', enabled)}
              />
            </View>
            {savingFeature ? (
              <Text variant="footnote" color="muted">
                Saving {savingFeature === 'coins_earning' ? 'earning' : 'redemption'} switch…
              </Text>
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
