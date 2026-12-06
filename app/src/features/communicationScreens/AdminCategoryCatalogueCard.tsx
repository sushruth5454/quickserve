import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, InlineAlert, Input, Text } from '../../components/ui';
import { setCategoryCatalogueFields, type AdminCategory } from '../../lib/adminApi';
import { useTheme } from '../../theme';

export const SHORT_NAME_MAX_LENGTH = 22;

export function normalizeShortName(input: string): { value: string | null; error: string | null } {
  const value = input.trim();
  if (value.length === 0) return { value: null, error: null };
  if (value.length > SHORT_NAME_MAX_LENGTH) {
    return { value: null, error: `Short name must be ${SHORT_NAME_MAX_LENGTH} characters or fewer.` };
  }
  return { value, error: null };
}

/** Leaf categories of the same archetype that are not merged themselves. */
export function getMergeCandidates(categoryId: string, archetype: string | null, rows: AdminCategory[]): AdminCategory[] {
  if (!archetype) return [];
  return rows
    .filter((row) => row.id !== categoryId && !row.merged_into_id && row.archetype === archetype)
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
}

export function AdminCategoryCatalogueCard({
  category,
  rows,
  hasMergedChildren,
  onSaved,
}: {
  category: AdminCategory;
  rows: AdminCategory[];
  hasMergedChildren: boolean;
  onSaved: () => void;
}) {
  const t = useTheme();
  const [shortDraft, setShortDraft] = useState(category.short_name ?? '');
  const [mergeDraft, setMergeDraft] = useState(category.merged_into_id ?? '');
  const [pendingTarget, setPendingTarget] = useState<AdminCategory | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setShortDraft(category.short_name ?? '');
    setMergeDraft(category.merged_into_id ?? '');
    setPendingTarget(null);
  }, [category.id, category.short_name, category.merged_into_id]);

  const candidates = useMemo(
    () => getMergeCandidates(category.id, category.archetype, rows),
    [category.id, category.archetype, rows],
  );
  const currentTarget = rows.find((row) => row.id === mergeDraft) ?? null;
  const short = normalizeShortName(shortDraft);
  const dirty = (short.value ?? '') !== (category.short_name ?? '') || mergeDraft !== (category.merged_into_id ?? '');

  const save = async () => {
    if (busy || short.error || pendingTarget || !dirty) return;
    setBusy(true);
    setError(null);
    try {
      await setCategoryCatalogueFields(category.id, short.value, mergeDraft || null);
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Catalogue fields could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card gap={t.spacing.md}>
      <Text variant="title3">Catalogue display</Text>
      <Input
        label="Short name (shown on photo tiles)"
        value={shortDraft}
        onChangeText={setShortDraft}
        counter={`${shortDraft.trim().length}/${SHORT_NAME_MAX_LENGTH}`}
        error={short.error}
        helper="Leave blank to show the full name on tiles."
      />
      <View style={{ width: 140, gap: t.spacing.xs }}>
        <View style={{ height: 96, borderRadius: t.radii.md, backgroundColor: t.colors.primarySoft, justifyContent: 'flex-end', padding: t.spacing.sm }}>
          <Text variant="bodyStrong" numberOfLines={2}>{short.value ?? category.name}</Text>
        </View>
        <Text variant="caption" color="muted">Tile preview (2 lines)</Text>
      </View>

      <Text variant="subhead">Merged into</Text>
      {hasMergedChildren ? (
        <Text variant="caption" color="muted">Other categories are merged into this one, so it cannot be merged into another category.</Text>
      ) : (
        <>
          <Text variant="caption" color="muted">
            {currentTarget ? `Merged into ${currentTarget.name}. Hidden from customers.` : 'Not merged. Visible to customers.'}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm }}>
            <Button
              title="No merge"
              size="sm"
              variant={mergeDraft ? 'outline' : 'secondary'}
              onPress={() => {
                setMergeDraft('');
                setPendingTarget(null);
              }}
            />
            {candidates.map((candidate) => (
              <Button
                key={candidate.id}
                title={candidate.name}
                size="sm"
                variant={mergeDraft === candidate.id ? 'secondary' : 'outline'}
                onPress={() => setPendingTarget(candidate)}
              />
            ))}
          </View>
          {candidates.length === 0 ? (
            <Text variant="caption" color="muted">No other categories of the same type can be a merge target.</Text>
          ) : null}
        </>
      )}
      {pendingTarget ? (
        <View style={{ gap: t.spacing.sm }}>
          <InlineAlert
            tone="warning"
            title={`Merge "${category.name}" into "${pendingTarget.name}"?`}
            message={`Customers will stop seeing "${category.name}". Searches and links for it will show "${pendingTarget.name}", and providers who offer "${category.name}" will appear under "${pendingTarget.name}". No provider, price, package, booking or request is rewritten. Clearing the merge undoes this. Save to apply.`}
          />
          <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
            <Button
              title="Confirm merge"
              size="sm"
              onPress={() => {
                setMergeDraft(pendingTarget.id);
                setPendingTarget(null);
              }}
            />
            <Button title="Cancel" size="sm" variant="outline" onPress={() => setPendingTarget(null)} />
          </View>
        </View>
      ) : null}
      <InlineAlert message={error} />
      <Button
        title="Save catalogue display"
        disabled={!dirty || busy || Boolean(short.error) || pendingTarget !== null}
        loading={busy}
        onPress={() => void save()}
      />
    </Card>
  );
}
