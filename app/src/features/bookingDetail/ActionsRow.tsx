import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { Fragment, useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { Button, Card, InlineAlert, OTPInput, Text, useConfirm, useToast } from '../../components/ui';
import * as api from '../../lib/api';
import type { Booking } from '../../lib/types';
import { DEMO_PROVIDER_END_CODE, DEMO_PROVIDER_START_CODE } from '../../lib/demo/seed';
import { isDemoMode } from '../../lib/config';
import { useTheme } from '../../theme';
import type { BookingUiCapabilities } from './capabilities';

type Theme = ReturnType<typeof useTheme>;

export function canShowProviderOtp(
  status: Booking['status'],
  archetype: Booking['archetype'],
  isTimeBased: boolean,
  capabilities: BookingUiCapabilities,
): boolean {
  return capabilities.viewer_role === 'provider_owner'
    && (
      ((status === 'en_route' || (isTimeBased && status === 'accepted') || (status === 'confirmed' && archetype === 'proposal'))
        && capabilities.can_verify_start)
      || (status === 'completion_requested' && capabilities.can_verify_completion)
    );
}

export function ActionsRow({
  status,
  archetype,
  quoteEditorMode,
  isCustomer,
  isTimeBased,
  capabilities,
  theme,
  otp,
  otpMsg,
  first,
  onSetOtp,
  onSetOtpMsg,
  onSubmitOtp,
  onOpenEditor,
  showProviderOtp = true,
}: {
  status: Booking['status'];
  archetype: Booking['archetype'];
  quoteEditorMode?: 'itemized' | 'fixed_addons' | null;
  isCustomer: boolean;
  isTimeBased: boolean;
  capabilities: BookingUiCapabilities;
  theme: Theme;
  otp: string;
  otpMsg: string | null;
  first: string;
  onSetOtp: (value: string) => void;
  onSetOtpMsg: (value: string | null) => void;
  onSubmitOtp: (value?: string) => Promise<void>;
  onOpenEditor: (changeOrder: boolean) => void;
  showProviderOtp?: boolean;
}) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const confirm = useConfirm();
  const toast = useToast();
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const providerCanCancel = capabilities.can_provider_cancel;
  const canReportNoShow = !isDemoMode && capabilities.can_report_no_show && capabilities.report_party !== null;
  const providerOtpVisible = showProviderOtp && canShowProviderOtp(status, archetype, isTimeBased, capabilities);
  const runSafetyAction = async (action: () => Promise<void>, successMessage: string) => {
    if (!id || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await action();
      toast({ message: successMessage, tone: 'success' });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      setActionBusy(false);
    }
  };
  const cancelBooking = async () => {
    const confirmed = await confirm({
      title: "Can't attend this visit?",
      message: 'The booking will be cancelled and settled under the current cancellation policy. Check Payments for the recorded outcome.',
      confirmLabel: 'Cancel booking',
      cancelLabel: 'Keep booking',
      destructive: true,
    });
    if (confirmed) {
      await runSafetyAction(
        () => api.providerCancelBooking(id, 'provider_cancellation'),
        'Booking cancelled',
      );
    }
  };
  const reportNoShow = async () => {
    const confirmed = await confirm({
      title: 'Report a no-show?',
      message: 'A support case will be opened and any pending provider payout will be frozen while it is reviewed.',
      confirmLabel: 'Report no-show',
      cancelLabel: 'Not now',
      destructive: true,
    });
    if (confirmed) {
      await runSafetyAction(
        () => api.reportNoShow(id, capabilities.report_party!),
        'No-show report sent to support',
      );
    }
  };

  return (
    <Fragment>
      {isCustomer && archetype === 'inspect_quote' && status === 'requested' ? (
        <InlineAlert
          tone="success"
          title="Request sent"
          message="Your provider has been notified and will respond shortly."
        />
      ) : null}
      {providerOtpVisible ? (
        <ProviderOtpCard
          status={status}
          archetype={archetype}
          isTimeBased={isTimeBased}
          theme={theme}
          first={first}
          otp={otp}
          otpMsg={otpMsg}
          onSetOtp={onSetOtp}
          onSetOtpMsg={onSetOtpMsg}
          onSubmitOtp={onSubmitOtp}
        />
      ) : null}
      {capabilities.can_manage_quotes && !isCustomer && quoteEditorMode === 'itemized' && status === 'quote_sent' ? (
        <Button title="Revise quote" leftIcon="create-outline" variant="outline" onPress={() => onOpenEditor(false)} />
      ) : null}
      {capabilities.can_manage_quotes && !isCustomer && status === 'in_progress' && (quoteEditorMode === 'itemized' || quoteEditorMode === 'fixed_addons') ? (
        <Button
          title={quoteEditorMode === 'fixed_addons' ? 'Add package extras' : 'Send change order'}
          variant="outline"
          leftIcon="add-circle-outline"
          onPress={() => onOpenEditor(true)}
        />
      ) : null}
      {providerCanCancel ? (
        <Button
          title="Can't attend"
          variant="outline"
          leftIcon="close-circle-outline"
          loading={actionBusy}
          onPress={() => void cancelBooking()}
        />
      ) : null}
      {canReportNoShow ? (
        <Button
          title="Report a missed visit"
          variant="outline"
          leftIcon="flag-outline"
          loading={actionBusy}
          onPress={() => void reportNoShow()}
        />
      ) : null}
      {actionError ? <InlineAlert tone="danger" message={actionError} /> : null}
    </Fragment>
  );
}

export function ProviderOtpCard({
  status,
  archetype,
  isTimeBased,
  theme,
  first,
  otp,
  otpMsg,
  onSetOtp,
  onSetOtpMsg,
  onSubmitOtp,
}: {
  status: Booking['status'];
  archetype: Booking['archetype'];
  isTimeBased: boolean;
  theme: Theme;
  first: string;
  otp: string;
  otpMsg: string | null;
  onSetOtp: (value: string) => void;
  onSetOtpMsg: (value: string | null) => void;
  onSubmitOtp: (value?: string) => Promise<void>;
}) {
  const t = theme;
  return (
    <Card variant="elevated" gap={t.spacing.lg}>
      <Text variant="subheadStrong" color="textSecondary" align="center">
        {status === 'completion_requested' ? 'Completion code' : 'Start code'} from {first}
      </Text>
      <OTPInput
        length={4}
        value={otp}
        onChange={(v) => {
          onSetOtp(v);
          onSetOtpMsg(null);
        }}
        onComplete={(v) => void onSubmitOtp(v)}
        error={!!otpMsg}
        accessibilityLabel="4-digit code from the customer"
      />
      <InlineAlert message={otpMsg} />
      {isDemoMode ? (
        <InlineAlert
          tone="warning"
          icon="flask-outline"
          message={`Demo: the customer's code is ${status === 'en_route' || (isTimeBased && status === 'accepted') || (status === 'confirmed' && archetype === 'proposal') ? DEMO_PROVIDER_START_CODE : DEMO_PROVIDER_END_CODE}.`}
        />
      ) : null}
    </Card>
  );
}

export function OtpCard(props: { title: string; hint: string; code: string | null; locked: boolean; onRegenerate: () => void }) {
  const t = useTheme();
  const reduceMotion = useReducedMotion();
  const digits = (props.code ?? '····').split('');
  return (
    <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(250)}>
      <Card variant="elevated" gap={t.spacing.md} style={{ alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="key-outline" size={16} color={t.colors.textSecondary} />
          <Text variant="subheadStrong" color="textSecondary">
            {props.title}
          </Text>
        </View>
        <View
          style={{ flexDirection: 'row', gap: t.spacing.sm }}
          accessible
          accessibilityLabel={`${props.title}: ${props.code ? props.code.split('').join(' ') : 'not available'}`}
        >
          {digits.map((d, i) => (
            <View
              key={i}
              style={{
                width: 56,
                height: 64,
                borderRadius: t.radii.md,
                backgroundColor: t.colors.surfaceAlt,
                borderWidth: 1,
                borderColor: t.colors.border,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text variant="display" color="text" tabular maxFontSizeMultiplier={1.2}>
                {d}
              </Text>
            </View>
          ))}
        </View>
        <Text variant="footnote" color="muted" align="center" style={{ maxWidth: 300 }}>
          {props.hint}
        </Text>
        {props.locked ? (
          <View style={{ alignSelf: 'stretch', gap: t.spacing.sm }}>
            <InlineAlert message="Too many wrong attempts. Generate a new code." />
            <Button title="Generate new code" variant="outline" leftIcon="refresh" onPress={props.onRegenerate} />
          </View>
        ) : null}
      </Card>
    </Animated.View>
  );
}
