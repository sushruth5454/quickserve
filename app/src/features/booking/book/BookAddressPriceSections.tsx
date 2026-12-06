import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Divider, InlineAlert, PriceBreakdown, PriceRow, Text } from '../../../components/ui';
import { addressIcon } from '../../../components/AddressEditor';
import { useBrandIdentity } from '../../../branding/useBrandIdentity';
import { formatINR } from '../../../lib/money';
import { scheduleUxEnabled, totalLabel } from '../scheduleUx';
import type { BookingPricePreview } from './model';
import type { BookScreenController } from './useBookScreenController';
import { Block } from './BookControls';

export function BookAddressPriceSections({
  controller,
  firstName,
  range,
  pricePreview,
}: {
  controller: BookScreenController;
  firstName: string;
  range: [number, number] | null;
  pricePreview: BookingPricePreview;
}) {
  const { t, location, hasAddress, setEditorOpen, service } = controller;
  const bookingUxEnabled = controller.featureFlags.isOn('oorva_booking_ux');
  const identity = useBrandIdentity('paymentOverlay');
  const scheduleUx = scheduleUxEnabled(controller.featureFlags);
  const cx = controller.featureFlags.isOn('oorva_brand') && controller.featureFlags.isOn('oorva_cx_booking');
  const addressBlock = (
    <Block title="Address">
        <Card padding={t.spacing.md} style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
          <View
            style={{ width: 40, height: 40, borderRadius: t.radii.md, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}
          >
            <Ionicons name={addressIcon(location.label)} size={20} color={t.colors.textSecondary} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="calloutStrong">
              {location.label ?? (bookingUxEnabled && hasAddress ? 'Saved address' : location.area)}
            </Text>
            <Text variant="footnote" color="textSecondary">
              {location.line1 ? `${location.line1}, ${location.city}` : `${location.area}, ${location.city} · house / flat no. needed`}
            </Text>
          </View>
          <Button
            title="Change"
            variant="ghost"
            size="sm"
            onPress={() => router.push('/location')}
            accessibilityHint="Choose a different saved service address"
          />
        </Card>
        {!hasAddress ? (
          <>
            {bookingUxEnabled ? (
              <InlineAlert tone="warning" title="Saved address needed" message="Add a house or flat number before booking." />
            ) : null}
            <Button
              title="Add house / flat number"
              variant="outline"
              leftIcon="add"
              onPress={() => setEditorOpen(true)}
              fullWidth
              accessibilityHint="Save your full service address to enable booking"
            />
          </>
        ) : null}
      </Block>
  );
  return (
    <>
      {cx ? (
        <View
          ref={controller.fieldScroll.nodeFor('address')}
          onLayout={controller.fieldScroll.layoutFor('address')}
        >
          {addressBlock}
        </View>
      ) : addressBlock}

      <Block title="Price details">
        <Card gap={t.spacing.md}>
          {cx ? (
            <View style={{ gap: t.spacing.md }}>
              <PriceRow label="Visit / inspection fee" amount={pricePreview.visit_fee} hint="Adjusted in your final bill" />
              <PriceRow label="Platform fee" amount={pricePreview.platform_fee} hint="Added to the final bill — not charged now" emphasis="muted" />
              <PriceRow
                label="Estimated total (minimum)"
                amount={pricePreview.total}
                hint="Includes the platform fee. The provider's approved quote sets the final service amount."
                emphasis="muted"
              />
              <View
                testID="booking-pay-now-line"
                style={{ padding: t.spacing.md, borderRadius: t.radii.md, backgroundColor: t.colors.primarySoft }}
              >
                <PriceRow label={totalLabel(pricePreview.pay_now)} amount={pricePreview.pay_now} emphasis="total" />
              </View>
            </View>
          ) : scheduleUx ? (
            <PriceBreakdown
              lines={[
                { label: 'Visit / inspection fee', amount: pricePreview.visit_fee, hint: 'Adjusted in your final bill' },
                { label: 'Platform fee', amount: pricePreview.platform_fee, hint: 'Added to the final bill — not charged now', emphasis: 'muted' },
                { label: 'Minimum total including platform fee', amount: pricePreview.total, hint: "The provider's approved quote determines the final service amount" },
              ]}
              total={{ label: totalLabel(pricePreview.pay_now), amount: pricePreview.pay_now }}
            />
          ) : (
            <>
          <PriceRow label="Visit / inspection fee" amount={pricePreview.visit_fee} hint="Adjusted in your final bill" />
          <PriceRow
            label="Platform fee"
            amount={pricePreview.platform_fee}
            hint="Added to the final bill — not charged now"
            emphasis="muted"
          />
          <PriceRow
            label="Minimum total including platform fee"
            amount={pricePreview.total}
            hint="The provider's approved quote determines the final service amount"
          />
          <Divider />
          <PriceRow label="To pay now" amount={pricePreview.pay_now} emphasis="total" />
            </>
          )}
          {range ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
              <Ionicons name="analytics-outline" size={16} color={t.colors.muted} />
              <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
                Typical total for {service?.categories?.name ?? 'this job'}: {formatINR(range[0] * 100)}–{formatINR(range[1] * 100)}. {firstName} sends an
                itemised quote after inspecting — nothing more is charged until you approve it.
              </Text>
            </View>
          ) : null}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: t.spacing.sm,
              paddingTop: t.spacing.md,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: t.colors.border,
            }}
          >
            <Ionicons name="shield-checkmark" size={16} color={t.colors.successText} />
            <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
              Payment held by {identity.displayName} until the job is done.
            </Text>
          </View>
        </Card>
      </Block>
    </>
  );
}
