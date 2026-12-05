import { Ionicons } from '@expo/vector-icons';
import { Switch, View } from 'react-native';
import { Badge, Button, Card, Divider, InlineAlert, Text } from '../../components/ui';
import type { DocumentType, GoLive, GoLiveState } from '../../lib/onboarding';
import { GO_LIVE_BODY, GO_LIVE_TITLE, reasonCopy, type ReasonCopy } from '../../lib/onboarding/copy';
import { useFeature } from '../../lib/featureFlags';
import { useTheme } from '../../theme';

const STATE_TONE: Record<GoLiveState, 'success' | 'warning' | 'danger' | 'info' | 'neutral'> = {
  draft: 'info',
  under_review: 'warning',
  action_needed: 'danger',
  live: 'success',
  suspended: 'danger',
  deactivated: 'neutral',
};

type AvailabilityCardProps = {
  online: boolean | null;
  radiusKm: number | null;
  onChange: (value: boolean) => void;
  disabled: boolean;
  goLive: { status: GoLive; docTypes: DocumentType[] } | null;
  readinessUnknown: boolean;
  onFix: (section: NonNullable<ReasonCopy['section']>) => void;
  onContinue: () => void;
};

/** One card for the online preference and the marketplace go-live status (Oorva provider workspace). */
export function AvailabilityCard({ online, radiusKm, onChange, disabled, goLive, readinessUnknown, onFix, onContinue }: AvailabilityCardProps) {
  const t = useTheme();
  const branded = useFeature('oorva_brand');
  const providerUx = useFeature('oorva_provider_ux');
  const flexible = branded && providerUx;
  const known = online !== null;
  const isOnline = online === true;
  // react-native-web paints the ON thumb teal unless activeThumbColor is set (not in the RN types).
  const webSwitchThumb = { activeThumbColor: t.colors.onPrimary } as object;
  const status = readinessUnknown ? null : goLive?.status ?? null;
  const reasons = status
    ? status.reasons.map((r) => ({ r, c: reasonCopy(r, goLive?.docTypes.find((d) => d.code === r.doc_type)?.label) }))
    : [];
  return (
    <Card gap={t.spacing.md} accessibilityLabel="Availability and marketplace status">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, ...(flexible ? { flexWrap: 'wrap' as const } : null) }}>
        <Ionicons
          name={isOnline ? 'radio' : 'moon-outline'}
          size={22}
          color={isOnline ? t.colors.successText : t.colors.textSecondary}
        />
        <View style={flexible ? { flexGrow: 1, flexShrink: 1, flexBasis: 160, minWidth: 0, gap: 2 } : { flex: 1, gap: 2 }}>
          <Text variant="calloutStrong">
            {!known ? 'Availability preference unknown' : isOnline ? "You're marked online" : "You're marked offline"}
          </Text>
          <Text variant="footnote" color="muted">
            {!known
              ? 'Refresh to check your online preference.'
              : `${isOnline && radiusKm ? `Request radius: ${radiusKm} km. ` : ''}Marketplace visibility and booking eligibility are shown separately.`}
          </Text>
        </View>
        <Switch
          value={isOnline}
          onValueChange={onChange}
          disabled={disabled || !known}
          trackColor={{ true: t.colors.success, false: t.colors.outline }}
          thumbColor={t.colors.onPrimary}
          {...webSwitchThumb}
          accessibilityLabel={!known ? 'Online preference unknown' : isOnline ? 'Online preference is on' : 'Online preference is off'}
        />
      </View>
      {disabled ? null : <Divider />}
      {disabled ? null : readinessUnknown || !status ? (
        <InlineAlert title="Marketplace readiness unknown" message="We couldn't verify marketplace eligibility. Refresh to try again." />
      ) : (
        <View style={{ gap: t.spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: flexible ? 'wrap' : 'nowrap', gap: t.spacing.sm }}>
            <Text variant="caption" color="muted">Marketplace status</Text>
            <Badge label={status.paused && status.state === 'live' ? 'Holiday mode' : GO_LIVE_TITLE[status.state]} tone={status.paused && status.state === 'live' ? 'warning' : STATE_TONE[status.state]} dot />
          </View>
          {status.state !== 'live' ? <Text variant="footnote" color="muted">{GO_LIVE_BODY[status.state]}</Text> : null}
          {reasons.map(({ r, c }, i) => (
            <View key={`${r.code}-${i}`} style={{ flexDirection: 'row', gap: t.spacing.sm, alignItems: 'flex-start' }}>
              <Ionicons name={r.severity === 'action' ? 'alert-circle' : 'time'} size={16} color={r.severity === 'action' ? t.colors.dangerText : t.colors.warningText} style={{ marginTop: 2 }} />
              <View style={flexible ? { flexGrow: 1, flexShrink: 1, flexBasis: 120, minWidth: 0, gap: 2 } : { flex: 1, gap: 2 }}>
                <Text variant="subheadStrong">{c.title}</Text>
                <Text variant="footnote" color="textSecondary">{c.body}</Text>
              </View>
              {c.section ? <Button title="Fix" size="sm" variant="outline" onPress={() => onFix(c.section!)} /> : null}
            </View>
          ))}
          {status.state === 'draft' ? <Button title="Continue setup" rightIcon="arrow-forward" onPress={onContinue} /> : null}
        </View>
      )}
    </Card>
  );
}
