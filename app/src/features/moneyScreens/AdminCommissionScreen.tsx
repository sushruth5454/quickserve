import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, ErrorState, Header, InlineAlert, Input, Screen, Skeleton, Text, useToast } from '../../components/ui';
import {
  getCommissionConfig,
  listCommissionCategories,
  setCategoryCommission,
  setCommissionConfig,
  type AdminCommissionCategory,
  type AdminCommissionConfig,
} from '../../lib/adminApi';
import { useAuth } from '../../lib/auth';
import { useTheme } from '../../theme';
import { formatMoneyReadAt, reconcileMoneyDraft } from '../money/moneyReadback';
import { useMoneyReadback } from '../money/useMoneyReadback';

interface CommissionDraft {
  foundingDays: string;
  tiers: { id: string; minJobs: string; bp: string }[];
  timeBasedOneOffBp: string;
  timeBasedRecurringBp: string;
  repeatDiscountBp: string;
  repeatFloorBp: string;
}

let nextTierId = 0;

function toDraft(config: AdminCommissionConfig): CommissionDraft {
  return {
    foundingDays: String(config.founding_days),
    tiers: [...config.tiers]
      .sort((a, b) => b.min_jobs - a.min_jobs)
      .map((tier, index) => ({ id: `saved-${index}`, minJobs: String(tier.min_jobs), bp: String(tier.bp) })),
    timeBasedOneOffBp: String(config.time_based.one_off_bp),
    timeBasedRecurringBp: String(config.time_based.recurring_bp),
    repeatDiscountBp: String(config.repeat_discount_bp),
    repeatFloorBp: String(config.repeat_floor_bp),
  };
}

function wholeNumber(value: string, label: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (!/^\d+$/.test(value.trim())) throw new Error(`${label} must be a whole number.`);
  const parsed = Number(value);
  if (parsed < min || parsed > max) throw new Error(`${label} must be between ${min} and ${max}.`);
  return parsed;
}

function parseDraft(draft: CommissionDraft): AdminCommissionConfig {
  const founding_days = wholeNumber(draft.foundingDays, 'Founding days', 0, 365);
  const tiers = draft.tiers.map((tier) => ({
    min_jobs: wholeNumber(tier.minJobs, 'Tier job threshold'),
    bp: wholeNumber(tier.bp, 'Tier rate', 0, 3000),
  }));
  if (tiers.length === 0) throw new Error('Add at least one commission tier.');
  if (new Set(tiers.map((tier) => tier.min_jobs)).size !== tiers.length) throw new Error('Tier job thresholds must be unique.');
  tiers.sort((a, b) => b.min_jobs - a.min_jobs);
  if (tiers.at(-1)?.min_jobs !== 0) throw new Error('Include a base tier starting at 0 jobs.');
  return {
    founding_days,
    tiers,
    time_based: {
      one_off_bp: wholeNumber(draft.timeBasedOneOffBp, 'One-off session rate', 0, 3000),
      recurring_bp: wholeNumber(draft.timeBasedRecurringBp, 'Recurring session rate', 0, 3000),
    },
    repeat_discount_bp: wholeNumber(draft.repeatDiscountBp, 'Repeat discount', 0, 3000),
    repeat_floor_bp: wholeNumber(draft.repeatFloorBp, 'Repeat floor', 0, 3000),
  };
}

function categoryValue(value: string): number | null {
  if (!value.trim()) return null;
  return wholeNumber(value, 'Category commission', 0, 3000);
}

export default function AdminCommissionScreen() {
  const t = useTheme();
  const toast = useToast();
  const { userId, activeRole } = useAuth();
  const [draft, setDraft] = useState<CommissionDraft | null>(null);
  const [categories, setCategories] = useState<AdminCommissionCategory[] | null>(null);
  const [categoryValues, setCategoryValues] = useState<Record<string, string>>({});
  const [serverConfig, setServerConfig] = useState<AdminCommissionConfig | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [savingCategory, setSavingCategory] = useState<string | null>(null);
  const [draftDirty, setDraftDirty] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const draftDirtyRef = useRef(false);
  const categoryDirtyRef = useRef(new Set<string>());
  const scopeKey = `admin-commission:${userId ?? 'signed-out'}:admin:${activeRole}:defaults-categories`;
  const editorScopeRef = useRef(scopeKey);

  const readback = useMoneyReadback({
    key: scopeKey,
    enabled: Boolean(userId),
    read: async () => {
      const [config, rows] = await Promise.all([getCommissionConfig(), listCommissionCategories()]);
      return { config, rows };
    },
  });
  const load = readback.reload;

  useLayoutEffect(() => {
    if (editorScopeRef.current === scopeKey) return;
    editorScopeRef.current = scopeKey;
    draftDirtyRef.current = false;
    categoryDirtyRef.current.clear();
    setDraft(null);
    setCategories(null);
    setCategoryValues({});
    setServerConfig(null);
    setDraftDirty(false);
    setSavedNotice(null);
    setFormError(null);
    setCategoryError(null);
  }, [scopeKey]);

  useEffect(() => {
    const data = readback.data;
    if (!data) return;
    setServerConfig(data.config);
    setDraft((current) => reconcileMoneyDraft(current, toDraft(data.config), draftDirtyRef.current));
    setCategories(data.rows);
    const serverValues = Object.fromEntries(data.rows.map((row) => [
      row.id,
      row.commission_bp == null ? '' : String(row.commission_bp),
    ]));
    setCategoryValues((current) => {
      const next = { ...serverValues };
      for (const id of categoryDirtyRef.current) {
        if (Object.prototype.hasOwnProperty.call(current, id)) next[id] = current[id]!;
      }
      return next;
    });
  }, [readback.data]);

  const discardDraft = () => {
    if (serverConfig) setDraft(toDraft(serverConfig));
    if (categories) {
      setCategoryValues(Object.fromEntries(categories.map((row) => [
        row.id,
        row.commission_bp == null ? '' : String(row.commission_bp),
      ])));
    }
    draftDirtyRef.current = false;
    categoryDirtyRef.current.clear();
    setDraftDirty(false);
    setFormError(null);
    setCategoryError(null);
    void load();
  };

  const markDraftDirty = () => {
    draftDirtyRef.current = true;
    setDraftDirty(true);
    setSavedNotice(null);
  };

  const saveConfig = async () => {
    setFormError(null);
    let config: AdminCommissionConfig;
    try {
      if (!draft) return;
      config = parseDraft(draft);
    } catch (e) {
      setFormError((e as Error).message);
      return;
    }
    setSavingConfig(true);
    try {
      const saved = await setCommissionConfig(config);
      setServerConfig(saved);
      setDraft(toDraft(saved));
      draftDirtyRef.current = false;
      setDraftDirty(categoryDirtyRef.current.size > 0);
      setSavedNotice('Commission policy saved.');
      toast({ message: 'Commission policy saved', tone: 'success' });
      await load();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setSavingConfig(false);
    }
  };

  const saveCategory = async (category: AdminCommissionCategory) => {
    setCategoryError(null);
    let bp: number | null;
    try {
      bp = categoryValue(categoryValues[category.id] ?? '');
    } catch (e) {
      setCategoryError(`${category.name}: ${(e as Error).message}`);
      return;
    }
    setSavingCategory(category.id);
    setSavedNotice(null);
    try {
      await setCategoryCommission(category.id, bp);
      setCategories((rows) => rows?.map((row) => row.id === category.id ? { ...row, commission_bp: bp } : row) ?? null);
      categoryDirtyRef.current.delete(category.id);
      setDraftDirty(draftDirtyRef.current || categoryDirtyRef.current.size > 0);
      setSavedNotice(`${category.name} commission saved.`);
      toast({ message: `${category.name} commission saved`, tone: 'success' });
      await load();
    } catch (e) {
      setCategoryError((e as Error).message);
    } finally {
      setSavingCategory(null);
    }
  };

  return (
    <Screen
      header={<Header title="Commission" subtitle="Provider rates and category overrides" />}
      refreshing={readback.refreshing}
      onRefresh={load}
    >
      {readback.error && !readback.hasData ? (
        <ErrorState message={readback.error} onRetry={() => void load()} />
      ) : !draft || !categories ? (
        <Skeleton height={420} radius={t.radii.lg} />
      ) : (
        <>
          {readback.hasData && readback.lastSuccessfulAt != null ? (
            <Card gap={t.spacing.xs}>
              {readback.error ? <InlineAlert message={`Refresh failed; showing the last successful commission settings. ${readback.error}`} /> : null}
              {savedNotice ? <InlineAlert message={savedNotice} /> : null}
              <Text variant="caption" color="muted">Last updated {formatMoneyReadAt(readback.lastSuccessfulAt)}</Text>
              {readback.error ? <Button title="Retry commission refresh" size="sm" variant="outline" onPress={() => void load()} /> : null}
            </Card>
          ) : null}
          {draftDirty ? (
            <Card gap={t.spacing.sm}>
              <InlineAlert message="Unsaved commission edits are preserved while server settings refresh." />
              <Button title="Discard draft and reload server settings" size="sm" variant="outline" onPress={discardDraft} />
            </Card>
          ) : null}
          <Card gap={t.spacing.md}>
            <Text variant="title3">Default policy</Text>
            <Text variant="footnote" color="muted">Rates and discounts are in basis points (100 bp = 1%). Add up to 10 tiers; the server remains authoritative.</Text>
            <Input
              label="Founding period (days)"
              keyboardType="number-pad"
              value={draft.foundingDays}
              onChangeText={(foundingDays) => {
                markDraftDirty();
                setDraft((current) => current ? { ...current, foundingDays } : current);
              }}
            />
            <View style={{ gap: t.spacing.sm }}>
              <Text variant="subheadStrong">Standard job tiers</Text>
              {[...draft.tiers]
                .sort((a, b) => Number(b.minJobs) - Number(a.minJobs))
                .map((tier) => (
                <View key={tier.id} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.spacing.sm }}>
                  <Input
                    label="Minimum jobs"
                    keyboardType="number-pad"
                    value={tier.minJobs}
                    containerStyle={{ flex: 1 }}
                    onChangeText={(minJobs) => {
                      markDraftDirty();
                      setDraft((current) => current ? {
                        ...current,
                        tiers: current.tiers.map((item) => item.id === tier.id ? { ...item, minJobs } : item),
                      } : current);
                    }}
                  />
                  <Input
                    label="Rate (bp)"
                    keyboardType="number-pad"
                    value={tier.bp}
                    containerStyle={{ flex: 1 }}
                    onChangeText={(bp) => {
                      markDraftDirty();
                      setDraft((current) => current ? {
                        ...current,
                        tiers: current.tiers.map((item) => item.id === tier.id ? { ...item, bp } : item),
                      } : current);
                    }}
                  />
                  <Button
                    title="Remove"
                    variant="ghost"
                    size="sm"
                    disabled={draft.tiers.length === 1}
                    onPress={() => {
                      markDraftDirty();
                      setDraft((current) => current ? { ...current, tiers: current.tiers.filter((item) => item.id !== tier.id) } : current);
                    }}
                  />
                </View>
                ))}
              <Button
                title="Add tier"
                variant="outline"
                size="sm"
                disabled={draft.tiers.length >= 10}
                onPress={() => {
                  markDraftDirty();
                  setDraft((current) => current ? { ...current, tiers: [...current.tiers, { id: `new-${++nextTierId}`, minJobs: '', bp: '' }] } : current);
                }}
              />
            </View>
            <View style={{ gap: t.spacing.sm }}>
              <Text variant="subheadStrong">Time-based session rates</Text>
              <Text variant="footnote" color="muted">Default rates, separate from standard job tiers; repeat-customer discounts do not apply.</Text>
              <Input
                label="One-off session (bp)"
                keyboardType="number-pad"
                value={draft.timeBasedOneOffBp}
                onChangeText={(timeBasedOneOffBp) => {
                  markDraftDirty();
                  setDraft((current) => current ? { ...current, timeBasedOneOffBp } : current);
                }}
              />
              <Input
                label="Recurring session (bp)"
                keyboardType="number-pad"
                value={draft.timeBasedRecurringBp}
                onChangeText={(timeBasedRecurringBp) => {
                  markDraftDirty();
                  setDraft((current) => current ? { ...current, timeBasedRecurringBp } : current);
                }}
              />
            </View>
            <Text variant="subheadStrong">Repeat-customer adjustment · standard jobs</Text>
            <Input
              label="Repeat customer discount (bp)"
              keyboardType="number-pad"
              value={draft.repeatDiscountBp}
              onChangeText={(repeatDiscountBp) => {
                markDraftDirty();
                setDraft((current) => current ? { ...current, repeatDiscountBp } : current);
              }}
            />
            <Input
              label="Repeat customer floor (bp)"
              keyboardType="number-pad"
              value={draft.repeatFloorBp}
              onChangeText={(repeatFloorBp) => {
                markDraftDirty();
                setDraft((current) => current ? { ...current, repeatFloorBp } : current);
              }}
            />
            <InlineAlert message={formError} />
            <Button title="Save commission policy" loading={savingConfig} onPress={() => void saveConfig()} />
          </Card>

          <Card gap={t.spacing.md}>
            <Text variant="title3">Category overrides</Text>
            <Text variant="footnote" color="muted">Leave a field empty to use the default commission schedule for that category.</Text>
            {categories.map((category) => (
              <View key={category.id} style={{ gap: t.spacing.sm, paddingVertical: t.spacing.sm }}>
                <View>
                  <Text variant="bodyStrong">{category.name}</Text>
                  <Text variant="caption" color="muted">{category.archetype.replace('_', ' ')} · {category.active ? 'Active' : 'Inactive'}</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.spacing.sm }}>
                  <Input
                    label="Commission (bp)"
                    placeholder="Default policy"
                    keyboardType="number-pad"
                    value={categoryValues[category.id] ?? ''}
                    containerStyle={{ flex: 1 }}
                    onChangeText={(value) => {
                      categoryDirtyRef.current.add(category.id);
                      setDraftDirty(true);
                      setSavedNotice(null);
                      setCategoryValues((current) => ({ ...current, [category.id]: value }));
                    }}
                  />
                  <Button
                    title="Save"
                    size="sm"
                    loading={savingCategory === category.id}
                    disabled={savingCategory != null && savingCategory !== category.id}
                    onPress={() => void saveCategory(category)}
                  />
                </View>
              </View>
            ))}
            <InlineAlert message={categoryError} />
          </Card>
        </>
      )}
    </Screen>
  );
}
