import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, ErrorState, Header, InlineAlert, Input, Screen, Skeleton, Text, useConfirm, useToast } from '../../components/ui';
import {
  getCommissionConfig,
  listCommissionCategories,
  setCategoryCommission,
  setCommissionConfig,
  type AdminCommissionCategory,
  type AdminCommissionConfig,
} from '../../lib/adminApi';
import { useAppFeatureFlags } from '../../lib/featureFlags';
import { useAuth } from '../../lib/auth';
import { useTheme } from '../../theme';
import {
  commissionConfigToDraft,
  diffAdminMoneyConfig,
  filterCommissionCategories,
  parseCategoryCommission,
  parseCommissionDraft,
} from '../money/adminMoneyConfig';
import { formatMoneyReadAt, reconcileMoneyDraft } from '../money/moneyReadback';
import { useMoneyReadback } from '../money/useMoneyReadback';

let nextTierId = 0;

function formatCommissionTierSet(tiers: { min_jobs: number; bp: number }[] | undefined): string {
  if (!tiers || tiers.length === 0) return 'No stored tiers';
  return [...tiers]
    .sort((left, right) => left.min_jobs - right.min_jobs)
    .map((tier) => `${tier.min_jobs} jobs: ${tier.bp} bp`)
    .join(', ');
}

function buildCommissionDiff(serverConfig: AdminCommissionConfig, parsedDraft: AdminCommissionConfig) {
  const fieldDiff = diffAdminMoneyConfig(serverConfig, parsedDraft)
    .filter((item) => !item.path.startsWith('tiers[') && !item.path.startsWith('fixed.tiers['));
  const tierDiff: typeof fieldDiff = [];
  const currentStandardTiers = formatCommissionTierSet(serverConfig.tiers);
  const draftStandardTiers = formatCommissionTierSet(parsedDraft.tiers);
  if (currentStandardTiers !== draftStandardTiers) {
    tierDiff.push({
      path: 'tiers',
      label: 'Standard job tiers',
      current: currentStandardTiers,
      draft: draftStandardTiers,
    });
  }
  const currentFixedTiers = formatCommissionTierSet(serverConfig.fixed?.tiers);
  const draftFixedTiers = formatCommissionTierSet(parsedDraft.fixed?.tiers);
  if (currentFixedTiers !== draftFixedTiers) {
    tierDiff.push({
      path: 'fixed.tiers',
      label: 'Fixed-price commission tiers',
      current: currentFixedTiers,
      draft: draftFixedTiers,
    });
  }
  return [...fieldDiff, ...tierDiff];
}

function categoryOverrideLabel(bp: number | null | undefined): string {
  return bp == null ? 'the default schedule' : `${bp} bp`;
}

export default function AdminCommissionScreen() {
  const t = useTheme();
  const toast = useToast();
  const confirm = useConfirm();
  const flags = useAppFeatureFlags();
  const moneyLayoutEnabled = flags.isOn('oorva_admin_money_ux');
  const cx = flags.isOn('oorva_brand') && flags.isOn('oorva_cx_admin');
  const { userId, activeRole } = useAuth();
  const [draft, setDraft] = useState<ReturnType<typeof commissionConfigToDraft> | null>(null);
  const [categories, setCategories] = useState<AdminCommissionCategory[] | null>(null);
  const [categorySearch, setCategorySearch] = useState('');
  const [categoryValues, setCategoryValues] = useState<Record<string, string>>({});
  const [acknowledgedCategoryValues, setAcknowledgedCategoryValues] = useState<Record<string, number | null>>({});
  const [serverConfig, setServerConfig] = useState<AdminCommissionConfig | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [savingCategory, setSavingCategory] = useState<string | null>(null);
  const [draftDirty, setDraftDirty] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const draftDirtyRef = useRef(false);
  const categoryDirtyRef = useRef(new Set<string>());
  const acknowledgedCategoryValuesRef = useRef(new Map<string, number | null>());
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
    setCategorySearch('');
    setCategoryValues({});
    acknowledgedCategoryValuesRef.current.clear();
    setAcknowledgedCategoryValues({});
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
    setDraft((current) => reconcileMoneyDraft(current, commissionConfigToDraft(data.config), draftDirtyRef.current));
    setCategories(data.rows);
    for (const row of data.rows) {
      acknowledgedCategoryValuesRef.current.delete(row.id);
    }
    setAcknowledgedCategoryValues(Object.fromEntries(acknowledgedCategoryValuesRef.current));
    const serverValues = Object.fromEntries(data.rows.map((row) => [
      row.id,
      row.commission_bp == null ? '' : String(row.commission_bp),
    ]));
    setCategoryValues((current) => {
      const next = { ...serverValues };
      for (const id of categoryDirtyRef.current) {
        if (Object.prototype.hasOwnProperty.call(current, id)) next[id] = current[id]!;
      }
      for (const [id, bp] of acknowledgedCategoryValuesRef.current) {
        if (!categoryDirtyRef.current.has(id) && Object.prototype.hasOwnProperty.call(next, id)) {
          next[id] = bp == null ? '' : String(bp);
        }
      }
      return next;
    });
  }, [readback.data]);

  const discardDraft = () => {
    if (savingConfig || savingCategory != null) return;
    if (serverConfig) setDraft(commissionConfigToDraft(serverConfig));
    if (categories) {
      const restoredValues = Object.fromEntries(categories.map((row) => [
        row.id,
        row.commission_bp == null ? '' : String(row.commission_bp),
      ]));
      for (const [id, bp] of acknowledgedCategoryValuesRef.current) {
        if (Object.prototype.hasOwnProperty.call(restoredValues, id)) {
          restoredValues[id] = bp == null ? '' : String(bp);
        }
      }
      setCategoryValues(restoredValues);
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
      config = parseCommissionDraft(draft, { includeExtensions: moneyLayoutEnabled });
    } catch (e) {
      setFormError((e as Error).message);
      return;
    }
    if (cx) {
      const changes = serverConfig ? buildCommissionDiff(serverConfig, config) : [];
      const summary = changes.length > 0
        ? changes.map((item) => `${item.label}: ${item.current} → ${item.draft}`).join('\n')
        : 'No field differs from the last values read from the server.';
      const approved = await confirm({
        title: 'Save commission policy?',
        message: `${summary}\n\nThe server applies the new commission policy as soon as it is saved.`,
        confirmLabel: 'Save policy',
        cancelLabel: 'Cancel',
        destructive: true,
      });
      if (!approved) return;
    }
    setSavingConfig(true);
    let saved: AdminCommissionConfig;
    try {
      saved = await setCommissionConfig(config);
    } catch (e) {
      setFormError((e as Error).message);
      setSavingConfig(false);
      return;
    }
    setServerConfig(saved);
    setDraft(commissionConfigToDraft(saved));
    draftDirtyRef.current = false;
    setDraftDirty(categoryDirtyRef.current.size > 0);
    setSavedNotice('Commission policy saved.');
    toast({ message: 'Commission policy saved', tone: 'success' });
    setSavingConfig(false);
    await load();
  };

  const saveCategory = async (category: AdminCommissionCategory) => {
    setCategoryError(null);
    let bp: number | null;
    try {
      bp = parseCategoryCommission(categoryValues[category.id] ?? '');
    } catch (e) {
      setCategoryError(`${category.name}: ${(e as Error).message}`);
      return;
    }
    if (cx) {
      const approved = await confirm({
        title: `Save ${category.name} commission?`,
        message: `Commission for ${category.name} changes from ${categoryOverrideLabel(category.commission_bp)} to ${categoryOverrideLabel(bp)}. The server applies it as soon as it is saved.`,
        confirmLabel: 'Save commission',
        cancelLabel: 'Cancel',
        destructive: true,
      });
      if (!approved) return;
    }
    setSavingCategory(category.id);
    setSavedNotice(null);
    try {
      await setCategoryCommission(category.id, bp);
    } catch (e) {
      setCategoryError(`${category.name}: ${(e as Error).message}`);
      setSavingCategory(null);
      return;
    }
    acknowledgedCategoryValuesRef.current.set(category.id, bp);
    setAcknowledgedCategoryValues(Object.fromEntries(acknowledgedCategoryValuesRef.current));
    categoryDirtyRef.current.delete(category.id);
    setDraftDirty(draftDirtyRef.current || categoryDirtyRef.current.size > 0);
    setSavedNotice(`${category.name} commission saved.`);
    toast({ message: `${category.name} commission saved`, tone: 'success' });
    setSavingCategory(null);
    await load();
  };

  let configDiff: ReturnType<typeof diffAdminMoneyConfig> | null = null;
  if (moneyLayoutEnabled && serverConfig && draft) {
    try {
      const parsedDraft = parseCommissionDraft(draft, { includeExtensions: true });
      configDiff = buildCommissionDiff(serverConfig, parsedDraft);
    } catch {
      configDiff = null;
    }
  }
  const fixedTiers = draft?.fixed?.tiers ?? [];
  const discardPending = savingConfig || savingCategory != null;
  const visibleCategories = categories
    ? filterCommissionCategories(categories, categorySearch)
    : [];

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
              {discardPending ? (
                <Text variant="caption" color="muted">Discard is disabled until the active money write completes.</Text>
              ) : null}
              <Button
                title="Discard draft and reload server settings"
                size="sm"
                variant="outline"
                disabled={discardPending}
                onPress={discardDraft}
              />
            </Card>
          ) : null}
          {moneyLayoutEnabled && serverConfig ? (
            <Card gap={t.spacing.sm}>
              <Text variant="title3">Current policy · server values</Text>
              <Text variant="footnote" color="muted">
                Scope: Server-returned values are grouped by configured scope: standard job tiers, time-based sessions, fixed-price tiers and proposal terms. Repeat adjustments use the server's non-time-based commission path (including standard, fixed-price and proposal bookings); time-based sessions use a separate path. This is policy context, not a per-booking quote.
              </Text>
              <Text variant="subheadStrong">Founding period: {serverConfig.founding_days} days</Text>
              <Text variant="subheadStrong">Standard job tiers</Text>
              {serverConfig.tiers.map((tier, index) => (
                <Text key={`current-standard-${index}`} variant="footnote" color="muted">
                  Minimum jobs {tier.min_jobs}: {tier.bp} bp
                </Text>
              ))}
              <View style={{ gap: t.spacing.xs }}>
                <Text variant="subheadStrong">Time-based sessions</Text>
                <Text variant="footnote" color="muted">One-off session: {serverConfig.time_based.one_off_bp} bp</Text>
                <Text variant="footnote" color="muted">Recurring session: {serverConfig.time_based.recurring_bp} bp</Text>
                <Text variant="footnote" color="muted">These defaults are separate from standard job tiers; repeat-customer discounts do not apply.</Text>
              </View>
              <View style={{ gap: t.spacing.xs }}>
                <Text variant="subheadStrong">Repeat-customer adjustment · non-time-based commission</Text>
                <Text variant="footnote" color="muted">
                  Repeat discount: {serverConfig.repeat_discount_bp} bp · floor: {serverConfig.repeat_floor_bp} bp
                </Text>
              </View>
              <View style={{ gap: t.spacing.xs }}>
                <Text variant="subheadStrong">Fixed-price commission tiers</Text>
                {serverConfig.fixed ? serverConfig.fixed.tiers.map((tier, index) => (
                  <Text key={`current-fixed-${index}`} variant="footnote" color="muted">
                    Fixed tier minimum jobs {tier.min_jobs}: {tier.bp} bp
                  </Text>
                )) : (
                  <Text variant="footnote" color="muted">No stored fixed-tier subtree was returned.</Text>
                )}
              </View>
              <View style={{ gap: t.spacing.xs }}>
                <Text variant="subheadStrong">Proposal commission</Text>
                {serverConfig.proposal ? (
                  <Text variant="footnote" color="muted">
                    Rate: {serverConfig.proposal.bp} bp · cap: {serverConfig.proposal.cap_paise} paise
                  </Text>
                ) : (
                  <Text variant="footnote" color="muted">No stored proposal subtree was returned.</Text>
                )}
              </View>
            </Card>
          ) : null}
          <Card gap={t.spacing.md}>
            <Text variant="title3">Default policy</Text>
            <Text variant="footnote" color="muted">Rates and discounts are in basis points (100 bp = 1%). Add up to 10 tiers; the server remains authoritative.</Text>
            <Input
              label="Founding period (days)"
              keyboardType="number-pad"
              editable={!savingConfig}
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
                    editable={!savingConfig}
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
                    editable={!savingConfig}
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
                    disabled={savingConfig || draft.tiers.length === 1}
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
                disabled={savingConfig || draft.tiers.length >= 10}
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
                editable={!savingConfig}
                value={draft.timeBasedOneOffBp}
                onChangeText={(timeBasedOneOffBp) => {
                  markDraftDirty();
                  setDraft((current) => current ? { ...current, timeBasedOneOffBp } : current);
                }}
              />
              <Input
                label="Recurring session (bp)"
                keyboardType="number-pad"
                editable={!savingConfig}
                value={draft.timeBasedRecurringBp}
                onChangeText={(timeBasedRecurringBp) => {
                  markDraftDirty();
                  setDraft((current) => current ? { ...current, timeBasedRecurringBp } : current);
                }}
              />
            </View>
            <Text variant="subheadStrong">Repeat-customer adjustment · non-time-based commission</Text>
            <Text variant="footnote" color="muted">
              Repeat adjustments use the server's non-time-based commission path (including standard, fixed-price and proposal bookings); time-based sessions use a separate path.
            </Text>
            <Input
              label="Repeat customer discount (bp)"
              keyboardType="number-pad"
              editable={!savingConfig}
              value={draft.repeatDiscountBp}
              onChangeText={(repeatDiscountBp) => {
                markDraftDirty();
                setDraft((current) => current ? { ...current, repeatDiscountBp } : current);
              }}
            />
            <Input
              label="Repeat customer floor (bp)"
              keyboardType="number-pad"
              editable={!savingConfig}
              value={draft.repeatFloorBp}
              onChangeText={(repeatFloorBp) => {
                markDraftDirty();
                setDraft((current) => current ? { ...current, repeatFloorBp } : current);
              }}
            />
            {moneyLayoutEnabled ? (
              <View style={{ gap: t.spacing.md }}>
                <View style={{ gap: t.spacing.sm }}>
                  <Text variant="subheadStrong">Fixed-price commission tiers</Text>
                  {draft.fixed ? (
                    <>
                      {fixedTiers.map((tier) => (
                        <View key={tier.id} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.spacing.sm }}>
                          <Input
                            label="Minimum jobs"
                            keyboardType="number-pad"
                            editable={!savingConfig}
                            value={tier.minJobs}
                            containerStyle={{ flex: 1 }}
                            onChangeText={(minJobs) => {
                              markDraftDirty();
                              setDraft((current) => current?.fixed ? {
                                ...current,
                                fixed: {
                                  tiers: current.fixed.tiers.map((item) => item.id === tier.id ? { ...item, minJobs } : item),
                                },
                              } : current);
                            }}
                          />
                          <Input
                            label="Rate (bp)"
                            keyboardType="number-pad"
                            editable={!savingConfig}
                            value={tier.bp}
                            containerStyle={{ flex: 1 }}
                            onChangeText={(bp) => {
                              markDraftDirty();
                              setDraft((current) => current?.fixed ? {
                                ...current,
                                fixed: {
                                  tiers: current.fixed.tiers.map((item) => item.id === tier.id ? { ...item, bp } : item),
                                },
                              } : current);
                            }}
                          />
                          <Button
                            title="Remove"
                            variant="ghost"
                            size="sm"
                            disabled={savingConfig || fixedTiers.length === 1}
                            onPress={() => {
                              markDraftDirty();
                              setDraft((current) => current?.fixed ? {
                                ...current,
                                fixed: { tiers: current.fixed.tiers.filter((item) => item.id !== tier.id) },
                              } : current);
                            }}
                          />
                        </View>
                      ))}
                      <Button
                        title="Add fixed tier"
                        variant="outline"
                        size="sm"
                        disabled={savingConfig || fixedTiers.length >= 10}
                        onPress={() => {
                          markDraftDirty();
                          setDraft((current) => current?.fixed ? {
                            ...current,
                            fixed: {
                              tiers: [...current.fixed.tiers, {
                                id: `fixed-new-${++nextTierId}`,
                                minJobs: '',
                                bp: '',
                              }],
                            },
                          } : current);
                        }}
                      />
                    </>
                  ) : (
                    <Text variant="footnote" color="muted">No stored fixed-tier subtree was returned; this editor will not invent one.</Text>
                  )}
                </View>
                <View style={{ gap: t.spacing.sm }}>
                  <Text variant="subheadStrong">Proposal commission</Text>
                  {draft.proposal ? (
                    <>
                      <Input
                        label="Proposal commission rate (bp)"
                        keyboardType="number-pad"
                        editable={!savingConfig}
                        value={draft.proposal.bp}
                        onChangeText={(bp) => {
                          markDraftDirty();
                          setDraft((current) => current?.proposal ? {
                            ...current,
                            proposal: { ...current.proposal, bp },
                          } : current);
                        }}
                      />
                      <Input
                        label="Proposal commission cap (paise)"
                        keyboardType="number-pad"
                        editable={!savingConfig}
                        value={draft.proposal.capPaise}
                        onChangeText={(capPaise) => {
                          markDraftDirty();
                          setDraft((current) => current?.proposal ? {
                            ...current,
                            proposal: { ...current.proposal, capPaise },
                          } : current);
                        }}
                      />
                    </>
                  ) : (
                    <Text variant="footnote" color="muted">No stored proposal subtree was returned; this editor will not invent one.</Text>
                  )}
                </View>
              </View>
            ) : null}
            {moneyLayoutEnabled ? (
              <Card gap={t.spacing.sm}>
                <Text variant="title3">Current → draft · review only</Text>
                {configDiff == null ? (
                  <Text variant="footnote" color="muted">Enter valid values to preview the differences. No commission or payout calculation is performed here.</Text>
                ) : configDiff.length === 0 ? (
                  <Text variant="footnote" color="muted">No configuration changes.</Text>
                ) : configDiff.map((item) => (
                  <View key={item.path} style={{ gap: t.spacing.xs }}>
                    <Text variant="calloutStrong">{item.label}</Text>
                    <Text variant="footnote" color="muted">Current: {item.current} · Draft: {item.draft}</Text>
                  </View>
                ))}
              </Card>
            ) : null}
            {savingConfig ? (
              <Text variant="footnote" color="muted">Saving commission policy. Editing is paused until the write completes.</Text>
            ) : null}
            <InlineAlert message={formError} />
            <Button title="Save commission policy" loading={savingConfig} onPress={() => void saveConfig()} />
          </Card>
          <Card gap={t.spacing.md}>
            <Text variant="title3">Category overrides</Text>
            <Text variant="footnote" color="muted">Leave a field empty to use the default commission schedule for that category.</Text>
            <Input
              label="Search category overrides"
              placeholder="Category, service type or status"
              value={categorySearch}
              onChangeText={setCategorySearch}
            />
            {visibleCategories.length === 0 ? (
              <Text variant="footnote" color="muted">No category overrides match your search.</Text>
            ) : visibleCategories.map((category) => {
              const draftValue = categoryValues[category.id] ?? '';
              let draftStatus: string;
              try {
                const draftBp = parseCategoryCommission(draftValue);
                draftStatus = draftBp == null ? 'Inherit default' : `${draftBp} bp override`;
              } catch {
                draftStatus = 'Invalid draft value';
              }
              const currentStatus = category.commission_bp == null
                ? 'Inherit default'
                : `${category.commission_bp} bp override`;
              const hasAcknowledgedValue = Object.prototype.hasOwnProperty.call(acknowledgedCategoryValues, category.id);
              const acknowledgedValue = acknowledgedCategoryValues[category.id];
              return (
                <View key={category.id} style={{ gap: t.spacing.sm, paddingVertical: t.spacing.sm }}>
                  <View>
                    <Text variant="bodyStrong">{category.name}</Text>
                    <Text variant="caption" color="muted">{(category.archetype ?? '').replace('_', ' ')} · {category.active ? 'Active' : 'Inactive'}</Text>
                    <Text variant="caption" color="muted">Current: {currentStatus} · Draft: {draftStatus}</Text>
                    {hasAcknowledgedValue ? (
                      <Text variant="caption" color="muted">
                        Save acknowledged: {acknowledgedValue == null ? 'Inherit default' : `${acknowledgedValue} bp override`}; authoritative readback has not confirmed this value.
                      </Text>
                    ) : null}
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.spacing.sm }}>
                    <Input
                      label="Commission (bp)"
                      placeholder="Default policy"
                      keyboardType="number-pad"
                      editable={savingCategory !== category.id}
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
                  {savingCategory === category.id ? (
                    <Text variant="caption" color="muted">Saving this category override…</Text>
                  ) : null}
                </View>
              );
            })}
            <InlineAlert message={categoryError} />
          </Card>
        </>
      )}
    </Screen>
  );
}
