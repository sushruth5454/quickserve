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
import { useTheme } from '../../theme';
import { formatMoneyReadAt, reconcileMoneyDraft } from '../money/moneyReadback';
import { useMoneyReadback } from '../money/useMoneyReadback';

interface CoinsDraft {
  coinPaise: string;
  earnRateBp: string;
  perTxnCapPaise: string;
  firstTxnBonusPaise: string;
  monthlyCapPaise: string;
  redeemCapBp: string;
  expiryMonths: string;
  pilotBudgetPaise: string;
}

function toDraft(config: CoinsConfig): CoinsDraft {
  return {
    coinPaise: String(config.coin_paise),
    earnRateBp: String(config.earn_rate_bp),
    perTxnCapPaise: config.per_txn_cap_paise == null ? '' : String(config.per_txn_cap_paise),
    firstTxnBonusPaise: String(config.first_txn_bonus_paise),
    monthlyCapPaise: String(config.monthly_cap_paise),
    redeemCapBp: String(config.redeem_cap_bp),
    expiryMonths: String(config.expiry_months),
    pilotBudgetPaise: config.pilot_budget_paise == null ? '' : String(config.pilot_budget_paise),
  };
}

function wholeNumber(value: string, label: string, max = 2147483647): number {
  if (!/^\d+$/.test(value.trim())) throw new Error(`${label} must be a non-negative whole number.`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > max) throw new Error(`${label} is out of range.`);
  return parsed;
}

function optionalWholeNumber(value: string, label: string): number | null {
  return value.trim() ? wholeNumber(value, label) : null;
}

function parseDraft(draft: CoinsDraft): CoinsConfig {
  const config: CoinsConfig = {
    coin_paise: wholeNumber(draft.coinPaise, 'Coin denomination'),
    earn_rate_bp: wholeNumber(draft.earnRateBp, 'Earn rate', 10000),
    per_txn_cap_paise: optionalWholeNumber(draft.perTxnCapPaise, 'Per-booking cap'),
    first_txn_bonus_paise: wholeNumber(draft.firstTxnBonusPaise, 'First-booking bonus'),
    monthly_cap_paise: wholeNumber(draft.monthlyCapPaise, 'Monthly cap'),
    redeem_cap_bp: wholeNumber(draft.redeemCapBp, 'Redemption cap', 10000),
    expiry_months: wholeNumber(draft.expiryMonths, 'Expiry months'),
    pilot_budget_paise: optionalWholeNumber(draft.pilotBudgetPaise, 'Pilot budget'),
  };
  if (![1, 10, 100].includes(config.coin_paise)) throw new Error('Coin denomination must be 1, 10, or 100 paise.');
  return config;
}

function SummaryLine({ label, value }: { label: string; value: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.spacing.md }}>
      <Text variant="callout" color="textSecondary">{label}</Text>
      <Text variant="calloutStrong" tabular>{value}</Text>
    </View>
  );
}

export default function AdminCoinsScreen() {
  const t = useTheme();
  const toast = useToast();
  const { userId, activeRole } = useAuth();
  const [config, setConfig] = useState<CoinsConfig | null>(null);
  const [draft, setDraft] = useState<CoinsDraft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [savingFeature, setSavingFeature] = useState<'coins_earning' | 'coins_redemption' | null>(null);
  const [draftDirty, setDraftDirty] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const draftDirtyRef = useRef(false);
  const scopeKey = `admin-coins:${userId ?? 'signed-out'}:admin:${activeRole}:configuration-summary`;
  const editorScopeRef = useRef(scopeKey);

  const readback = useMoneyReadback({
    key: scopeKey,
    enabled: Boolean(userId),
    read: async () => {
      const [nextConfig, summary] = await Promise.all([getAdminCoinsConfig(), getAdminCoinSummary()]);
      return { config: nextConfig, summary };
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
  }, [scopeKey]);

  useEffect(() => {
    const serverConfig = readback.data?.config;
    if (!serverConfig) return;
    setConfig(serverConfig);
    setDraft((current) => reconcileMoneyDraft(current, toDraft(serverConfig), draftDirtyRef.current));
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
    setDraft(toDraft(config));
    setFormError(null);
    void load();
  };

  const saveConfig = async () => {
    setFormError(null);
    let nextConfig: CoinsConfig;
    try {
      if (!draft) return;
      nextConfig = parseDraft(draft);
    } catch (e) {
      setFormError((e as Error).message);
      return;
    }
    setSavingConfig(true);
    try {
      const saved = await setAdminCoinsConfig(nextConfig);
      setConfig(saved);
      setDraft(toDraft(saved));
      draftDirtyRef.current = false;
      setDraftDirty(false);
      setSavedNotice(true);
      toast({ message: 'Coins configuration saved', tone: 'success' });
      await load();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setSavingConfig(false);
    }
  };

  const setFeature = async (key: 'coins_earning' | 'coins_redemption', enabled: boolean) => {
    setSavingFeature(key);
    setFormError(null);
    try {
      await setCoinsFeature(key, enabled);
      if (key === 'coins_earning') {
        setConfig((current) => current ? { ...current, coins_earning_enabled: enabled } : current);
      } else {
        setConfig((current) => current ? { ...current, coins_redemption_enabled: enabled } : current);
      }
      toast({ message: `${key === 'coins_earning' ? 'Earning' : 'Redemption'} ${enabled ? 'enabled' : 'paused'}`, tone: 'success' });
      await load();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setSavingFeature(null);
    }
  };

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
          {readback.hasData && readback.lastSuccessfulAt != null ? (
            <Card gap={t.spacing.xs}>
              {readback.error ? <InlineAlert message={`Refresh failed; showing the last successful coin summary. ${readback.error}`} /> : null}
              {savedNotice ? <InlineAlert message="Coins configuration saved." /> : null}
              <Text variant="caption" color="muted">Last updated {formatMoneyReadAt(readback.lastSuccessfulAt)}</Text>
              {readback.error ? <Button title="Retry coin summary refresh" size="sm" variant="outline" onPress={() => void load()} /> : null}
            </Card>
          ) : null}
          {draftDirty ? (
            <Card gap={t.spacing.sm}>
              <InlineAlert message="Unsaved coin configuration edits are preserved while server settings refresh." />
              <Button title="Discard draft and reload server settings" size="sm" variant="outline" onPress={discardDraft} />
            </Card>
          ) : null}
          <Card gap={t.spacing.md}>
            <Text variant="title3">Program summary</Text>
            <SummaryLine label="Earned and bonus issued" value={formatINR(summary.issued_paise)} />
            <SummaryLine label="Redeemed" value={formatINR(summary.redeemed_paise)} />
            <SummaryLine label="Expired" value={formatINR(summary.expired_paise)} />
            <SummaryLine label="Outstanding liability" value={formatINR(summary.outstanding_paise)} />
            <SummaryLine
              label="Pilot budget"
              value={summary.budget_paise == null ? 'No cap' : `${formatINR(summary.budget_paise)} · ${formatINR(summary.budget_left_paise ?? 0)} left`}
            />
          </Card>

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
          </Card>

          <Card gap={t.spacing.md}>
            <Text variant="title3">Earning, redemption and expiry</Text>
            <Text variant="footnote" color="muted">Amounts are integer paise; 100 basis points = 1%. Blank per-booking cap or budget means uncapped. The server validates and enforces every money decision.</Text>
            <Input label="Coin denomination (paise; 1, 10 or 100)" keyboardType="number-pad" value={draft.coinPaise} onChangeText={(value) => updateDraft('coinPaise', value)} />
            <Input label="Earn rate (basis points)" keyboardType="number-pad" value={draft.earnRateBp} onChangeText={(value) => updateDraft('earnRateBp', value)} />
            <Input label="Per-booking cap (paise; blank = none)" keyboardType="number-pad" value={draft.perTxnCapPaise} onChangeText={(value) => updateDraft('perTxnCapPaise', value)} />
            <Input label="First completed booking bonus (paise)" keyboardType="number-pad" value={draft.firstTxnBonusPaise} onChangeText={(value) => updateDraft('firstTxnBonusPaise', value)} />
            <Input label="Monthly earning cap (paise)" keyboardType="number-pad" value={draft.monthlyCapPaise} onChangeText={(value) => updateDraft('monthlyCapPaise', value)} />
            <Input label="Redemption cap (basis points)" keyboardType="number-pad" value={draft.redeemCapBp} onChangeText={(value) => updateDraft('redeemCapBp', value)} />
            <Input label="Expiry (months)" keyboardType="number-pad" value={draft.expiryMonths} onChangeText={(value) => updateDraft('expiryMonths', value)} />
            <Input label="Pilot budget (paise; blank = none)" keyboardType="number-pad" value={draft.pilotBudgetPaise} onChangeText={(value) => updateDraft('pilotBudgetPaise', value)} />
            <InlineAlert message={formError} />
            <Button title="Save coins configuration" loading={savingConfig} onPress={() => void saveConfig()} />
          </Card>
        </>
      )}
    </Screen>
  );
}
