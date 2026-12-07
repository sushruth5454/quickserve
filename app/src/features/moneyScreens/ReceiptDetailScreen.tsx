import { router, useLocalSearchParams } from 'expo-router';
import { Linking, View } from 'react-native';
import { Button, Card, EmptyState, ErrorState, Header, InlineAlert, Screen, Skeleton, Text } from '../../components/ui';
import { getReceipt } from '../../lib/api';
import type { PaymentReceipt } from '../../lib/apiTypes';
import { useAuth } from '../../lib/auth';
import { useAppFeatureFlags } from '../../lib/featureFlags';
import { formatReceipt } from '../receipts/formatReceipt';
import { useTheme } from '../../theme';
import { formatMoneyReadAt } from '../money/moneyReadback';
import { useMoneyReadback } from '../money/useMoneyReadback';
import { useBrandIdentity } from '../../branding/useBrandIdentity';

function ReceiptRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 16 }}>
      <Text variant={strong ? 'bodyStrong' : 'callout'} color={strong ? 'text' : 'muted'} critical style={{ flex: 1, minWidth: 0 }}>
        {label}
      </Text>
      <Text variant={strong ? 'bodyStrong' : 'callout'} color="text" tabular critical>
        {value}
      </Text>
    </View>
  );
}

function CurrentReceiptStatus({ formatted }: { formatted: ReturnType<typeof formatReceipt> }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.spacing.sm }}>
      <ReceiptRow label="Current payment status" value={formatted.currentPaymentStatus} />
      {formatted.readAt ? <Text variant="footnote" color="muted">Current status read at {formatted.readAt}</Text> : null}
      {formatted.isDemoPayment ? <Text variant="footnote" color="muted">Simulated demo payment</Text> : null}
      <Text variant="bodyStrong">Current refunds</Text>
      {formatted.currentRefunds.length === 0 ? (
        <Text variant="footnote" color="muted">None currently recorded</Text>
      ) : formatted.currentRefunds.map((refund) => (
        <ReceiptRow
          key={refund.id}
          label={`Refund ${refund.id} · Payment ${refund.paymentId} · ${refund.status}${refund.createdAt ? ` · Created ${refund.createdAt}` : ''}${refund.processedAt ? ` · Processed ${refund.processedAt}` : ''}`}
          value={refund.amount}
        />
      ))}
    </View>
  );
}

export default function ReceiptDetailScreen() {
  const t = useTheme();
  const { paymentId } = useLocalSearchParams<{ paymentId: string }>();
  const { userId, activeRole } = useAuth();
  const flags = useAppFeatureFlags();
  const receiptsEnabled = flags.isOn('payment_receipts');
  const moneyLayoutEnabled = flags.isOn('oorva_booking_ux');
  const displayIdentity = useBrandIdentity('home');
  const readback = useMoneyReadback<PaymentReceipt | null>({
    key: `receipt:${userId ?? 'signed-out'}:${activeRole}:${paymentId ?? ''}`,
    enabled: receiptsEnabled && Boolean(paymentId && userId),
    read: () => getReceipt(paymentId!),
  });
  const receipt = readback.data ?? null;
  const formatted = receipt ? formatReceipt(receipt, displayIdentity) : null;
  const bookingAction = formatted?.disputeLink && receipt ? (
    <Button title="Open booking" size="sm" variant="outline"
      onPress={() => router.push({ pathname: '/booking/[id]', params: { id: receipt.booking_id } })} />
  ) : null;
  const disclosures = formatted ? (
    <>
      <Text variant="footnote" color="muted">
        Release timing follows the terms stored for this booking.
      </Text>
      <Text variant="footnote" color="muted">This is a payment receipt, not a tax invoice.</Text>
      {formatted.taxInvoiceUrl ? (
        <Button
          title={formatted.taxInvoiceLabel}
          size="sm"
          variant="outline"
          onPress={() => void Linking.openURL(formatted.taxInvoiceUrl!)}
        />
      ) : (
        <Text variant="footnote" color="muted">Tax invoice: {formatted.taxInvoiceLabel}</Text>
      )}
    </>
  ) : null;

  return (
    <Screen
      header={<Header title="Payment receipt" onBack={() => router.back()} />}
      gap={t.spacing.md}
      refreshing={readback.refreshing}
      onRefresh={readback.reload}
    >
      {!receiptsEnabled ? (
        <EmptyState
          icon="receipt-outline"
          title="Receipt access is off"
          message="Payment receipt access is currently turned off."
          actionLabel="Back to booking"
          onAction={() => router.back()}
        />
      ) : readback.error && !readback.hasData ? (
        <ErrorState
          title="Receipt refresh failed"
          message={`Receipt could not be refreshed. ${readback.error}`}
          onRetry={() => void readback.reload()}
        />
      ) : !readback.hasData ? (
        <Skeleton height={420} radius={t.radii.lg} />
      ) : !formatted || !receipt ? (
        <>
          {readback.lastSuccessfulAt != null ? (
            <Text variant="caption" color="muted">Receipt read at {formatMoneyReadAt(readback.lastSuccessfulAt)}</Text>
          ) : null}
          <EmptyState
            icon="receipt-outline"
            title="Receipt unavailable"
            message="This payment receipt is unavailable."
            actionLabel="Back to booking"
            onAction={() => router.back()}
          />
        </>
      ) : (
        <>
          <Card gap={t.spacing.xs}>
            {readback.error ? <InlineAlert message={`Refresh failed; showing the last successful receipt data. ${readback.error}`} /> : null}
            {readback.lastSuccessfulAt != null ? <Text variant="caption" color="muted">Last updated {formatMoneyReadAt(readback.lastSuccessfulAt)}</Text> : null}
            {readback.error ? <Button title="Retry receipt refresh" size="sm" variant="outline" onPress={() => void readback.reload()} /> : null}
          </Card>
          <Card variant="elevated" gap={t.spacing.md}>
            <View style={{ gap: 4 }}>
              <Text variant="title3">{formatted.displayBrandName} — Payment receipt</Text>
              <Text variant="footnote" color="muted" critical>{moneyLayoutEnabled ? 'Original receipt' : 'Receipt no'}: {formatted.receiptNumber}</Text>
              <Text variant="footnote" color="muted">
                {formatted.issuedAt ? `${moneyLayoutEnabled ? 'Issued at' : 'Date & time'}: ${formatted.issuedAt}` : 'Date & time unavailable'}
                {' · Status at issue: '}{formatted.statusAtIssue}
              </Text>
            </View>

          <View style={{ gap: 3 }}>
            <Text variant="callout">{formatted.bookingRef} · {formatted.category}</Text>
            <Text variant="footnote" color="muted">Provider: {formatted.providerDisplayName}</Text>
            <Text variant="footnote" color="muted">
              Billed to: {formatted.customerName}{formatted.customerLocality ? ` · ${formatted.customerLocality}` : ''}
            </Text>
          </View>

          <View style={{ gap: t.spacing.sm }}>
            <Text variant="bodyStrong">Items</Text>
            {formatted.items.length === 0 ? (
              <Text variant="footnote" color="muted">No itemized services on this payment.</Text>
            ) : formatted.items.map((item, index) => (
              <View key={`${item.description}-${index}`} style={{ gap: 2 }}>
                <ReceiptRow label={item.description} value={item.amount} />
                <Text variant="footnote" color="muted">
                  {item.qty} × {item.unitPrice} · {item.kind.replace(/_/g, ' ')}
                </Text>
              </View>
            ))}
          </View>

          <View style={{ gap: t.spacing.sm }}>
            <ReceiptRow label="Service subtotal" value={formatted.subtotal} />
            <ReceiptRow label="Platform fee" value={formatted.platformFee} />
            {formatted.taxLines.map((line, index) => (
              <ReceiptRow key={`${line.label}-${index}`} label={line.label} value={line.amount} />
            ))}
            {receipt.snapshot.coins_discount > 0 ? (
              <ReceiptRow
                label={`Seva Coins (funded by ${formatted.displayBrandName})`}
                value={formatted.coinsDiscount}
              />
            ) : null}
            {formatted.totalAdjustment ? (
              <ReceiptRow label="Booking total adjustment" value={formatted.totalAdjustment} />
            ) : null}
            <ReceiptRow label="Total" value={formatted.total} strong />
            {formatted.correction ? (
              <View style={{ gap: 2 }}>
                <ReceiptRow label="Corrected total" value={formatted.correction.correctedTotal} strong />
                <Text variant="footnote" color="muted">
                  Corrected from {formatted.correction.originalTotal} ({formatted.correction.delta}) on {formatted.correction.recordedAt}. The original receipt is unchanged.
                </Text>
              </View>
            ) : null}
          </View>

          {formatted.priorPayments.length > 0 ? (
            <View style={{ gap: t.spacing.sm }}>
              <Text variant="bodyStrong">Paid earlier</Text>
              {formatted.priorPayments.map((payment, index) => (
                <View key={`${payment.label}-${index}`} style={{ gap: 2 }}>
                  <ReceiptRow label={payment.label} value={`−${payment.amount}`} />
                  <Text variant="footnote" color="muted">
                    {payment.paidAt ?? 'Date unavailable'} · {payment.method}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          <View style={{ gap: 2 }}>
            <ReceiptRow label={`Original payment on receipt (${formatted.paidNowMethod})`} value={formatted.paidNow} strong />
            {formatted.paidNowGatewayRef ? (
              <Text variant="footnote" color="muted">Reference: {formatted.paidNowGatewayRef}</Text>
            ) : null}
            <ReceiptRow label="Balance at issue time" value={formatted.balanceDueAtIssue} strong />
          </View>

          {!moneyLayoutEnabled ? <CurrentReceiptStatus formatted={formatted} /> : null}

          {formatted.refundsAtIssue.length > 0 ? (
            <View style={{ gap: t.spacing.sm }}>
              <Text variant="bodyStrong">Refunds recorded on original receipt</Text>
              {formatted.refundsAtIssue.map((refund, index) => (
                <ReceiptRow
                  key={`${refund.amount}-${index}`}
                  label={`Refund · ${refund.status}${refund.processedAt ? ` · ${refund.processedAt}` : ''}`}
                  value={refund.amount}
                />
              ))}
            </View>
          ) : null}

          {!moneyLayoutEnabled ? disclosures : null}
          {!moneyLayoutEnabled ? bookingAction : null}
          </Card>
          {moneyLayoutEnabled ? (
            <Card gap={t.spacing.sm}>
              <Text variant="title3">Current payment and refunds</Text>
              <CurrentReceiptStatus formatted={formatted} />
              {disclosures}
              {bookingAction}
            </Card>
          ) : null}
        </>
      )}
    </Screen>
  );
}
