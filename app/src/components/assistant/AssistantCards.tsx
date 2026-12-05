import { Ionicons } from '@expo/vector-icons';
import { Linking, Pressable, View } from 'react-native';
import type { DiagnosisCard, DraftCard, EstimateCard, ProviderPick, ProvidersCard, SafetyCard } from '../../lib/assistant/types';
import { formatINR } from '../../lib/money';
import { draftWhenText } from '../../features/booking/scheduleUx';
import { useTheme } from '../../theme';
import { CategoryIcon, iconForSlug } from '../CategoryIcon';
import { skillLabel } from '../ProviderCard';
import { Avatar, Badge, Button, Card, Divider, Text } from '../ui';

export interface AssistantOutboundBrandCopy {
  displayName: 'Oorva';
  tagline: 'Your world, closer.';
}

export const OORVA_ASSISTANT_BRAND_COPY: AssistantOutboundBrandCopy = {
  displayName: 'Oorva',
  tagline: 'Your world, closer.',
};

function OutboundTagline({ brandCopy }: { brandCopy: AssistantOutboundBrandCopy }) {
  return (
    <Text variant="caption" color="textSecondary">
      {brandCopy.tagline}
    </Text>
  );
}

function CardTitle({ icon, title, color }: { icon: keyof typeof Ionicons.glyphMap; title: string; color?: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
      <Ionicons name={icon} size={18} color={color ?? t.colors.primaryText} />
      <Text variant="calloutStrong" style={{ flex: 1 }}>
        {title}
      </Text>
    </View>
  );
}

function Bullets({ items, icon = 'ellipse' }: { items: string[]; icon?: keyof typeof Ionicons.glyphMap }) {
  const t = useTheme();
  return (
    <View style={{ gap: 6 }}>
      {items.map((s, i) => (
        <View key={`${i}-${s}`} style={{ flexDirection: 'row', gap: t.spacing.sm, alignItems: 'flex-start' }}>
          <Ionicons name={icon} size={icon === 'ellipse' ? 6 : 14} color={t.colors.muted} style={{ marginTop: icon === 'ellipse' ? 7 : 3 }} />
          <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
            {s}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function SafetyCardView({ card }: { card: SafetyCard }) {
  const t = useTheme();
  return (
    <Card variant="tinted" tint={t.colors.dangerSoft} gap={t.spacing.md} accessibilityLabel={`Safety: ${card.title}`}>
      <CardTitle icon="warning" title={card.title} color={t.colors.dangerText} />
      <View style={{ gap: 6 }}>
        {card.steps.map((s, i) => (
          <View key={`${i}-${s}`} style={{ flexDirection: 'row', gap: t.spacing.sm }}>
            <Text variant="footnoteStrong" color="dangerText" tabular>
              {i + 1}.
            </Text>
            <Text variant="footnote" color="text" style={{ flex: 1 }}>
              {s}
            </Text>
          </View>
        ))}
      </View>
      {card.emergency.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm }}>
          {card.emergency.map((e) => (
            <Button
              key={e.number}
              title={`${e.label} ${e.number}`}
              variant="destructive"
              size="sm"
              leftIcon="call"
              onPress={() => void Linking.openURL(`tel:${e.number}`)}
              accessibilityLabel={`Call ${e.label}, ${e.number}`}
            />
          ))}
        </View>
      ) : null}
    </Card>
  );
}

export function DiagnosisCardView({ card }: { card: DiagnosisCard }) {
  const t = useTheme();
  return (
    <Card gap={t.spacing.md} accessibilityLabel={`Diagnosis: ${card.title}. Confidence ${card.confidence}`}>
      <CardTitle icon="medkit-outline" title={card.title} />
      <Badge
        label={card.confidence === 'high' ? 'Likely cause is clear' : card.confidence === 'medium' ? 'A few possible causes' : 'Needs an on-site check'}
        tone={card.confidence === 'high' ? 'success' : card.confidence === 'medium' ? 'info' : 'neutral'}
      />
      {card.likely_issues.length ? (
        <View style={{ gap: 6 }}>
          <Text variant="overline" color="muted">
            Likely causes
          </Text>
          <Bullets items={card.likely_issues} />
        </View>
      ) : null}
      {card.pro_checks.length ? (
        <View style={{ gap: 6 }}>
          <Text variant="overline" color="muted">
            What the pro will check
          </Text>
          <Bullets items={card.pro_checks} icon="checkmark" />
        </View>
      ) : null}
      {card.safety_tip ? (
        <View
          style={{
            flexDirection: 'row',
            gap: t.spacing.sm,
            padding: t.spacing.md,
            borderRadius: t.radii.sm,
            backgroundColor: t.colors.warningSoft,
          }}
        >
          <Ionicons name="shield-half-outline" size={16} color={t.colors.warningText} style={{ marginTop: 1 }} />
          <Text variant="footnote" color="text" style={{ flex: 1 }}>
            {card.safety_tip}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

export function EstimateCardView({
  card,
  outboundBrandCopy,
}: {
  card: EstimateCard;
  outboundBrandCopy?: AssistantOutboundBrandCopy | null;
}) {
  const t = useTheme();
  const v = card.visit_fee;
  const tot = card.typical_total;
  return (
    <Card gap={t.spacing.md} accessibilityLabel={`Price estimate for ${card.category_name}`}>
      <CardTitle icon="pricetag-outline" title={`Typical prices · ${card.category_name}`} />
      <View style={{ flexDirection: 'row', gap: t.spacing.md }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="caption" color="muted">
            Visit fee (pay now)
          </Text>
          <Text variant="bodyStrong" tabular>
            {v ? (v.min === v.max ? formatINR(v.min) : `${formatINR(v.min)}–${formatINR(v.max)}`) : 'No data yet'}
          </Text>
          {v ? (
            <Text variant="caption" color="muted">
              Usually {formatINR(v.median)}
            </Text>
          ) : null}
        </View>
        <View style={{ width: 1, backgroundColor: t.colors.border }} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="caption" color="muted">
            Typical total
          </Text>
          <Text variant="bodyStrong" tabular>
            {tot ? `${formatINR(tot.low)}–${formatINR(tot.high)}` : 'Not enough data'}
          </Text>
          {tot ? (
            <Text variant="caption" color="muted">
              Median {formatINR(tot.median)}
            </Text>
          ) : null}
        </View>
      </View>
      {card.note ? (
        <Text variant="caption" color="textSecondary">
          {card.note}
        </Text>
      ) : null}
      {outboundBrandCopy && card.note && card.typical_total && card.note.length >= 300 ? (
        <Text variant="caption" color="textSecondary">
          {outboundBrandCopy.displayName}
        </Text>
      ) : null}
      {outboundBrandCopy && card.note && card.typical_total && !card.note.trimEnd().endsWith(outboundBrandCopy.tagline) ? (
        <OutboundTagline brandCopy={outboundBrandCopy} />
      ) : null}
    </Card>
  );
}

function ProviderRow({
  p,
  onOpen,
  onBook,
  outboundBrandCopy,
}: {
  p: ProviderPick;
  onOpen: () => void;
  onBook: () => void;
  outboundBrandCopy?: AssistantOutboundBrandCopy | null;
}) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`${p.name}, rated ${p.rating_avg.toFixed(1)}. ${p.reason}. View profile`}
        style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, opacity: pressed ? 0.7 : 1 })}
      >
        <Avatar name={p.name} size={44} online={p.is_online} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="subheadStrong" style={{ flexShrink: 1 }}>
            {p.name}
          </Text>
          {p.tier ? (
            <Text variant="captionStrong" color="primaryText">
              {p.tier === 'best_match' ? 'Best match for this request' : p.tier === 'nearest_best' ? 'Nearest good option' : 'Strong match'}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
            {p.rating_count > 0 ? (
              <>
                <Ionicons name="star" size={12} color={t.colors.star} />
                <Text variant="caption" tabular>
                  {p.rating_avg.toFixed(1)} ({p.rating_count})
                </Text>
                <Text variant="caption" color="muted">
                  ·
                </Text>
              </>
            ) : null}
            <Text variant="caption" color="muted" numberOfLines={1}>
              Visit {formatINR(p.visit_fee)}
              {p.distance_km != null ? ` · ${p.distance_km.toFixed(1)} km` : ''}
              {p.skill_level && skillLabel[p.skill_level as keyof typeof skillLabel] ? ` · ${skillLabel[p.skill_level as keyof typeof skillLabel]}` : ''}
            </Text>
          </View>
          {p.reason ? (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Ionicons name={p.previously_booked ? 'heart' : 'sparkles'} size={12} color={t.colors.primaryText} />
                <Text variant="caption" color="primaryText" style={{ flex: 1 }}>
                  {p.reason}
                </Text>
              </View>
              {outboundBrandCopy && !p.reason.trimEnd().endsWith(outboundBrandCopy.tagline) ? (
                <View style={{ marginLeft: 16 }}>
                  <OutboundTagline brandCopy={outboundBrandCopy} />
                </View>
              ) : null}
            </>
          ) : null}
          {p.evidence_quotes?.[0] ? (
            <Text variant="caption" color="muted" numberOfLines={2}>
              “{p.evidence_quotes[0]}”
            </Text>
          ) : null}
        </View>
      </Pressable>
      <Button title="Book" size="sm" variant="secondary" onPress={onBook} accessibilityLabel={`Book ${p.name}`} />
    </View>
  );
}

export function ProvidersCardView({
  card,
  onOpen,
  onBook,
  outboundBrandCopy,
}: {
  card: ProvidersCard;
  onOpen: (p: ProviderPick) => void;
  onBook: (p: ProviderPick) => void;
  outboundBrandCopy?: AssistantOutboundBrandCopy | null;
}) {
  const t = useTheme();
  return (
    <Card gap={t.spacing.md} accessibilityLabel={`Recommended ${card.category_name} pros`}>
      <CardTitle icon="people-outline" title={`Recommended ${card.category_name} pros`} />
      {card.providers.map((p, i) => (
        <View key={p.provider_service_id} style={{ gap: t.spacing.md }}>
          {i > 0 ? <Divider /> : null}
          <ProviderRow p={p} onOpen={() => onOpen(p)} onBook={() => onBook(p)} outboundBrandCopy={outboundBrandCopy} />
        </View>
      ))}
    </Card>
  );
}

function DraftRow({ icon, label, value, hint, note }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string; hint?: string; note?: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: t.spacing.md, alignItems: 'flex-start' }}>
      <Ionicons name={icon} size={18} color={t.colors.muted} style={{ marginTop: 2 }} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text variant="caption" color="muted">
          {label}
        </Text>
        <Text variant="subhead" color="text">
          {value}
        </Text>
        {note ? (
          <Text variant="caption" color="textSecondary">
            {note}
          </Text>
        ) : null}
        {hint ? (
          <Text variant="caption" color="warningText">
            {hint}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export function DraftCardView({
  card,
  onReview,
  outboundBrandCopy,
  showPhotoTagline = false,
  scheduleUx = false,
}: {
  card: DraftCard;
  onReview: () => void;
  outboundBrandCopy?: AssistantOutboundBrandCopy | null;
  showPhotoTagline?: boolean;
  scheduleUx?: boolean;
}) {
  const t = useTheme();
  const where = [card.address.label, card.address.area, card.address.city].filter(Boolean).join(', ');
  return (
    <Card variant="elevated" gap={t.spacing.md} style={{ borderColor: t.colors.primary, borderWidth: 1.5 }} accessibilityLabel="Booking draft">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
        <CategoryIcon icon={iconForSlug(card.category_slug)} size={40} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="overline" color="primaryText">
            Booking draft
          </Text>
          <Text variant="calloutStrong" style={{ flexShrink: 1 }}>
            {card.category_name} · {card.provider.name}
          </Text>
        </View>
        <Badge label="Not booked yet" tone="neutral" />
      </View>
      <Divider />
      {card.brief ? (
        <>
          <DraftRow icon="construct-outline" label="Issue" value={card.brief.issue_summary} />
          <DraftRow
            icon="chatbubble-outline"
            label="You reported"
            value={`“${card.brief.customer_reported}”`}
            note={card.brief.customer_reported_en ? `In English: “${card.brief.customer_reported_en}”` : undefined}
          />
          {card.brief.details.length ? (
            <View style={{ marginLeft: 30, gap: 2 }} accessibilityLabel={`Details: ${card.brief.details.join('. ')}`}>
              {card.brief.details.map((d) => (
                <Text key={d} variant="caption" color="textSecondary">
                  • {d}
                </Text>
              ))}
            </View>
          ) : null}
          {card.brief.likely_cause ? (
            <DraftRow
              icon="sparkles-outline"
              label={`AI assessment · ${card.brief.likely_cause_confidence ?? 'low'} confidence`}
              value={card.brief.likely_cause}
              note="To be confirmed by the pro on inspection"
            />
          ) : null}
          {showPhotoTagline && outboundBrandCopy ? <OutboundTagline brandCopy={outboundBrandCopy} /> : null}
        </>
      ) : (
        <DraftRow icon="document-text-outline" label="Problem" value={card.description} />
      )}
      {card.problem_chips.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginLeft: 30 }}>
          {card.problem_chips.map((c) => (
            <Badge key={c} label={c} tone="info" />
          ))}
        </View>
      ) : null}
      <DraftRow icon={card.slot.type === 'asap' ? 'flash-outline' : 'calendar-outline'} label="When" value={draftWhenText(card.slot, scheduleUx)} />
      <DraftRow
        icon="location-outline"
        label="Address"
        value={where || 'Your selected location'}
        hint={card.address.needs_full_address ? 'Add your house / flat number at checkout' : undefined}
      />
      <DraftRow icon="wallet-outline" label="Pay now" value={`${formatINR(card.provider.visit_fee)} visit fee · rest after you approve the quote`} />
      <Button title="Review & pay" leftIcon="arrow-forward-circle" onPress={onReview} fullWidth accessibilityHint="Opens checkout with these details. Nothing is booked until you pay." />
      <Text variant="caption" color="muted" align="center">
        The pro's fee and availability are re-checked at checkout.
      </Text>
    </Card>
  );
}
