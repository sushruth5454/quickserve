import { useState } from 'react';
import { router } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';
import { CategoryIcon, iconForSlug } from '../../../components/CategoryIcon';
import { SkillBadge } from '../../../components/ProviderCard';
import { Badge, BottomSheet, Button, Card, Chip, EmptyState, IconButton, InlineAlert, Input, ListItem, Text } from '../../../components/ui';
import { formatINR } from '../../../lib/money';
import type { ServicePackage } from '../../../lib/types';
import { useTheme } from '../../../theme';
import type { EditableService } from '../serviceEditor';
import { ProviderPackageEditor } from '../ProviderPackageEditor';
import { packagePriceLabel } from './model';

export type ServiceCardController = {
  service: EditableService;
  skillLabels: string[];
  expertiseAvailable: boolean;
  showLinks?: boolean;
  items: NonNullable<EditableService['rate_card_items']>;
  packages: ServicePackage[];
  unusedSuggestions: string[];
  adding: boolean;
  setAdding: (value: boolean) => void;
  title: string;
  setTitle: (value: string) => void;
  price: string;
  setPrice: (value: string) => void;
  busy: boolean;
  err: string | null;
  add: () => Promise<void>;
  packageEditing: ServicePackage | 'new' | null;
  setPackageEditing: (value: ServicePackage | 'new' | null) => void;
  removeRateItem: (item: { id: string; title: string }) => Promise<void>;
  removePackage: (item: ServicePackage) => Promise<void>;
  onEdit: () => void;
  onRemove: () => void;
  onChanged: () => Promise<void>;
};

type Menu =
  | { kind: 'service' }
  | { kind: 'rate'; item: { id: string; title: string } }
  | { kind: 'package'; item: ServicePackage };

/** Oorva Services & Skills card: one header with an overflow menu, a fees line, expertise chips, then Rate card and Packages lists. */
export function OorvaServiceCardLayout({ c }: { c: ServiceCardController }) {
  const t = useTheme();
  const { service: s } = c;
  const [menu, setMenu] = useState<Menu | null>(null);
  const name = s.categories?.name ?? 'service';
  const run = (action: () => void) => {
    setMenu(null);
    action();
  };
  const menuTitle = menu?.kind === 'service' ? name : menu?.kind === 'rate' ? menu.item.title : menu?.kind === 'package' ? menu.item.title : undefined;

  return (
    <Card gap={t.spacing.md}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
        <View style={{ opacity: s.active ? 1 : 0.5 }}>
          <CategoryIcon icon={iconForSlug(s.categories?.slug)} size={40} />
        </View>
        <View style={{ flex: 1, gap: t.spacing.xs }}>
          <Text variant="title3">{s.categories?.name}</Text>
          <View style={{ flexDirection: 'row', gap: t.spacing.xs + t.spacing.xxs }}>
            <SkillBadge level={s.skill_level} />
            {!s.active ? <Badge label="Removed" tone="neutral" /> : null}
          </View>
        </View>
        <IconButton
          icon="ellipsis-horizontal"
          variant="neutral"
          accessibilityLabel={`More actions for ${name}`}
          onPress={() => setMenu({ kind: 'service' })}
        />
      </View>
      <Text variant="footnote" color="textSecondary" tabular>
        Visit {formatINR(s.visit_fee)} · Labour {formatINR(s.labour_rate)}/{s.rate_unit}
      </Text>
      {c.skillLabels.length ? (
        <View accessible accessibilityLabel={`Expertise: ${c.skillLabels.join(', ')}`} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.xs + t.spacing.xxs }}>
          {c.skillLabels.slice(0, 8).map((label) => <Badge key={label} label={label} tone="neutral" />)}
          {c.skillLabels.length > 8 ? <Badge label={`+${c.skillLabels.length - 8} more`} tone="neutral" /> : null}
        </View>
      ) : c.expertiseAvailable ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Add expertise for ${name}`} onPress={c.onEdit}>
          <InlineAlert tone="warning" title="No expertise selected" message="Customers can’t match you to specific jobs. Tap to add." />
        </Pressable>
      ) : null}
      {c.showLinks ? (
        <Button
          title="Instagram, YouTube & website links"
          size="sm"
          variant="outline"
          leftIcon="link-outline"
          onPress={() => router.push({ pathname: '/provider-profile/[section]', params: { section: 'portfolio', returnTo: 'services' } })}
        />
      ) : null}

      <View style={{ gap: t.spacing.sm, borderTopWidth: 1, borderTopColor: t.colors.border, paddingTop: t.spacing.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text variant="footnoteStrong" color="muted">Rate card</Text>
          {s.active && !c.adding ? <Button title="Add" size="sm" variant="ghost" leftIcon="add" accessibilityLabel={`Add rate card item for ${name}`} onPress={() => c.setAdding(true)} /> : null}
        </View>
        {c.items.length ? c.items.map((r) => (
          <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
            <Text variant="callout" style={{ flex: 1 }}>{r.title}</Text>
            <Text variant="calloutStrong" tabular>{formatINR(r.price)}</Text>
            <IconButton icon="ellipsis-horizontal" variant="plain" accessibilityLabel={`More actions for ${r.title}`} onPress={() => setMenu({ kind: 'rate', item: r })} />
          </View>
        )) : !c.adding ? (
          <EmptyState compact title="No rate card items yet" message="Add common services with clear prices." />
        ) : null}
        {c.adding ? (
          <View style={{ gap: t.spacing.sm }}>
            {c.unusedSuggestions.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: t.spacing.sm }}>
                {c.unusedSuggestions.map((r) => (
                  <Chip key={r} label={r} selected={c.title === r} onPress={() => c.setTitle(r)} />
                ))}
              </ScrollView>
            ) : null}
            <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
              <Input label="Rate card item" placeholder="e.g. Gas refill" value={c.title} onChangeText={c.setTitle} containerStyle={{ flex: 2 }} accessibilityLabel="Rate card item" maxLength={80} />
              <Input label="Price" prefix="₹" keyboardType="decimal-pad" value={c.price} onChangeText={(v) => c.setPrice(v.replace(/[^\d.]/g, ''))} containerStyle={{ flex: 1 }} accessibilityLabel="Price in rupees" />
            </View>
            <Button title="Add to rate card" size="sm" onPress={() => void c.add()} loading={c.busy} />
          </View>
        ) : null}
      </View>

      <View style={{ gap: t.spacing.sm, borderTopWidth: 1, borderTopColor: t.colors.border, paddingTop: t.spacing.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text variant="footnoteStrong" color="muted">Packages</Text>
          {!c.packageEditing ? <Button title="Add" size="sm" variant="ghost" leftIcon="add" accessibilityLabel={`Add package for ${name}`} onPress={() => c.setPackageEditing('new')} /> : null}
        </View>
        {c.packages.length ? c.packages.map((item) => (
          <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="callout">{item.title}</Text>
              <Text variant="footnoteStrong" color="primaryText">{packagePriceLabel(item)}</Text>
              {item.deliverables.length ? (
                <Text variant="footnote" color="textSecondary">
                  {item.deliverables.map((deliverable) => `${deliverable.qty} × ${deliverable.type} — ${deliverable.spec}`).join('\n')}
                </Text>
              ) : null}
            </View>
            {!item.active ? <Badge label="Hidden" tone="neutral" /> : null}
            <IconButton icon="ellipsis-horizontal" variant="plain" accessibilityLabel={`More actions for ${item.title}`} onPress={() => setMenu({ kind: 'package', item })} />
          </View>
        )) : !c.packageEditing ? (
          <EmptyState compact title="No packages yet" message="Add a package to show customers a fixed service option." />
        ) : null}
        {c.packageEditing ? (
          <ProviderPackageEditor
            key={c.packageEditing === 'new' ? 'new' : c.packageEditing.id}
            providerServiceId={s.id}
            servicePackage={c.packageEditing === 'new' ? undefined : c.packageEditing}
            onCancel={() => c.setPackageEditing(null)}
            onSaved={async () => {
              c.setPackageEditing(null);
              await c.onChanged();
            }}
          />
        ) : null}
      </View>
      <InlineAlert message={c.err} />

      <BottomSheet visible={menu !== null} onClose={() => setMenu(null)} title={menuTitle}>
        {menu?.kind === 'service' ? (
          <View>
            <ListItem title="Edit service" icon="create-outline" onPress={() => run(c.onEdit)} />
            {s.active ? <ListItem title="Remove service" icon="trash-outline" destructive onPress={() => run(c.onRemove)} /> : null}
          </View>
        ) : null}
        {menu?.kind === 'rate' ? (
          <ListItem title="Remove item" icon="trash-outline" destructive onPress={() => run(() => void c.removeRateItem(menu.item))} />
        ) : null}
        {menu?.kind === 'package' ? (
          <View>
            <ListItem title="Edit package" icon="create-outline" onPress={() => run(() => c.setPackageEditing(menu.item))} />
            <ListItem title="Delete package" icon="trash-outline" destructive onPress={() => run(() => void c.removePackage(menu.item))} />
          </View>
        ) : null}
      </BottomSheet>
    </Card>
  );
}
