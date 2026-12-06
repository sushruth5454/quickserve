import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import { useBrandIdentity } from '../../../branding/useBrandIdentity';
import { AddressEditorSheet } from '../../../components/AddressEditor';
import { PriceFooter } from '../../../components/market/PriceFooter';
import { skillLabel } from '../../../components/ProviderCard';
import { Avatar, ErrorState, FooterActions, Header, InlineAlert, Screen, SegmentedControl, Skeleton, Text } from '../../../components/ui';
import { fromSavedAddress } from '../../../lib/locationModel';
import { formatINR } from '../../../lib/money';
import { typicalRange } from '../../../lib/pricing';
import { isServiceBookingEnabled } from '../../../lib/assistant/prefill';
import { scheduleUxEnabled } from '../scheduleUx';
import { getBookingModeOptions } from '../../recurring/customerPresentation';
import { PackageBookingScreen } from '../packages/PackageBookingScreen';
import { hasSupportedRecurringFrequency } from '../packages/packageModel';
import { BookAddressPriceSections } from './BookAddressPriceSections';
import { BookIssueSection } from './BookIssueSection';
import { BookingChecklist } from './BookingChecklist';
import { openBookRequirements } from './bookRequirements';
import { BookScheduleSection } from './BookScheduleSection';
import { getBookingStepKeys } from './model';
import type { BookScreenController } from './useBookScreenController';

export function BookScreenContent({ controller }: { controller: BookScreenController }) {
  const brandName = useBrandIdentity('ai').displayName;
  const {
    t, toast, location, setLocation, service, loadError, load, pricePreview, priceError,
    setPriceAttempt, packageId, recurringEnabled, featureFlags, description,
    editorOpen, setEditorOpen, travel, travelChecking, busy, blocker, submit, error, bookingEntry,
  } = controller;
  const bookingStepKeys = getBookingStepKeys(featureFlags.isOn('booking_steps'), recurringEnabled);
  const cx = featureFlags.isOn('oorva_brand') && featureFlags.isOn('oorva_cx_booking');
  useEffect(() => {
    if (bookingEntry?.kind === 'proposal-request' && featureFlags.archetypes?.proposal === true) {
      router.replace({ pathname: bookingEntry.pathname, params: bookingEntry.params } as Href);
    }
  }, [bookingEntry, featureFlags.archetypes?.proposal]);
  if (!service) {
    const loadingContent = loadError ? (
      <ErrorState message={loadError} onRetry={load} />
    ) : (
      <>
        <Skeleton height={72} radius={t.radii.lg} />
        <Skeleton height={180} radius={t.radii.lg} />
        <Skeleton height={140} radius={t.radii.lg} />
      </>
    );
    return <Screen header={<Header title="Book" />}>{loadingContent}</Screen>;
  }

  const providerName = service.providers?.profiles?.full_name ?? 'Provider';
  if (bookingEntry?.kind === 'fixed-package' || bookingEntry?.kind === 'time-package') {
    return <PackageBookingScreen packageId={packageId} entry={bookingEntry} prefill={controller.prefill} />;
  }
  if (bookingEntry?.kind === 'proposal-request') {
    return (
      <Screen header={<Header title="Request proposals" />}>
        {featureFlags.archetypes?.proposal === true
          ? <Skeleton height={180} radius={t.radii.lg} />
          : <InlineAlert tone="warning" message="Proposal requests are not currently available." />}
      </Screen>
    );
  }
  if (bookingEntry?.kind === 'unavailable') {
    return (
      <Screen header={<Header title="Booking unavailable" />}>
        <InlineAlert tone="warning" message="This service does not have a supported booking destination." />
      </Screen>
    );
  }
  if (!pricePreview) {
    const loadingContent = priceError ? (
      <ErrorState message={priceError} onRetry={() => setPriceAttempt((attempt) => attempt + 1)} />
    ) : (
      <>
        <Skeleton height={72} radius={t.radii.lg} />
        <Skeleton height={180} radius={t.radii.lg} />
      </>
    );
    return <Screen header={<Header title={`Book ${service.categories?.name ?? 'service'}`} />}>{loadingContent}</Screen>;
  }
  const firstName = providerName.split(' ')[0] ?? providerName;
  const slug = service.categories?.slug;
  const recurrenceCategory = service.categories;
  const serviceArchetype = recurrenceCategory?.archetype;
  const bookingModeOptions = getBookingModeOptions(
    recurringEnabled && !!serviceArchetype && featureFlags.archetypes?.[serviceArchetype] === true,
    !!recurrenceCategory?.recurrence_allowed && hasSupportedRecurringFrequency(recurrenceCategory.allowed_frequencies),
    serviceArchetype,
  );
  const range = typicalRange(slug);
  const rating = Number(service.providers?.rating_avg ?? 0);
  const ratingCount = service.providers?.rating_count ?? 0;
  const familyEnabled = bookingEntry?.kind === 'inspect' && isServiceBookingEnabled(bookingEntry, featureFlags.archetypes);
  const selectedTimeReady = controller.mode === 'asap'
    ? controller.asapOk
    : controller.hour !== null &&
      controller.scheduledAt !== undefined &&
      controller.slotOk(controller.day.date, controller.hour);
  const bookingStepReadiness = bookingStepKeys?.map((key) => {
    switch (key) {
      case 'booking.step.type':
        return true;
      case 'booking.step.time':
        return selectedTimeReady;
      case 'booking.step.address':
        return controller.hasAddress;
      case 'booking.step.review':
        return !!pricePreview && !priceError && !(cx && blocker);
    }
  });
  const issueReady = description.trim().length > 0;
  const bookingProgress = bookingStepKeys
    ? {
        completed: (bookingStepReadiness?.filter(Boolean).length ?? 0) + (cx && issueReady ? 1 : 0),
        total: bookingStepKeys.length + (cx ? 1 : 0),
      }
    : null;
  const openRequirements = cx
    ? openBookRequirements({ description, scheduledAt: controller.scheduledAt, hasAddress: controller.hasAddress })
    : [];
  const checklist = cx && openRequirements.length ? (
    <BookingChecklist
      items={openRequirements.map((item) => ({
        key: item.key,
        label: item.label,
        onPress: () => controller.fieldScroll.goTo(item.key),
      }))}
    />
  ) : null;
  const requirementBlockers = ['Describe the issue to continue', 'Add your full address to continue', 'Pick a time slot to continue'];
  const footerBlocker = cx && blocker && openRequirements.length && requirementBlockers.includes(blocker) ? null : blocker;
  const travelAction = travel?.needs_approval
    ? controller.travelPending
      ? 'Waiting for provider'
      : controller.travelApproved
        ? `Pay ${formatINR(pricePreview.pay_now)} & book`
        : `Request availability${travel.quoted_fee ? ` (+${formatINR(travel.quoted_fee)})` : ''}`
    : `Pay ${formatINR(pricePreview.pay_now)} & book`;

  const title = `Book ${service.categories?.name ?? 'service'}`;
  const footer = !familyEnabled ? null : scheduleUxEnabled(featureFlags) ? (
    <FooterActions
      cx={cx}
      primary={{
        title: travelChecking ? 'Checking travel…' : travelAction,
        onPress: () => void submit(),
        loading: busy || travelChecking,
        disabled: !!blocker || controller.travelPending,
        rightIcon: 'lock-closed',
        accessibilityLabel: travelChecking ? 'Checking travel' : travelAction,
      }}
      notice={checklist ? (
        <>
          {checklist}
          {footerBlocker ? <Text variant="caption" color="warningText">{footerBlocker}</Text> : null}
        </>
      ) : (
        <Text variant="caption" color={blocker ? 'warningText' : 'muted'}>
          {blocker ?? `Free cancellation until ${firstName} accepts · full refund if no one does`}
        </Text>
      )}
    />
  ) : (
    <PriceFooter
      caption="To pay now"
      amountLabel={formatINR(pricePreview.pay_now)}
      above={checklist}
      cta={{
        title: travelChecking ? 'Checking travel…' : travelAction,
        onPress: () => void submit(),
        loading: busy || travelChecking,
        disabled: !!blocker || controller.travelPending,
        leftIcon: 'lock-closed',
        accessibilityHint: blocker ?? undefined,
        ...(cx ? { cx: true } : {}),
      }}
      note={checklist ? (footerBlocker ? { text: footerBlocker, tone: 'warningText' } : null) : {
        text: blocker ?? `Free cancellation until ${firstName} accepts · full refund if no one does`,
        tone: blocker ? 'warningText' : 'muted',
      }}
    />
  );

  const content = (
    <>
      {!familyEnabled ? <InlineAlert tone="warning" message="Inspect bookings are not currently available. Existing bookings remain accessible from Bookings." /> : null}
      {bookingProgress ? (
        <View
          testID="booking-progress"
          accessibilityRole="progressbar"
          accessibilityLabel={`${bookingProgress.completed} of ${bookingProgress.total} checkout sections ready`}
          accessibilityValue={{ min: 0, max: bookingProgress.total, now: bookingProgress.completed }}
          style={{ gap: t.spacing.xs }}
        >
          <View style={{ height: 4, borderRadius: 2, backgroundColor: t.colors.border, overflow: 'hidden' }}>
            <View
              style={{
                width: `${Math.round((bookingProgress.completed / bookingProgress.total) * 100)}%`,
                height: 4,
                borderRadius: 2,
                backgroundColor: t.colors.primary,
              }}
            />
          </View>
          <Text variant="captionStrong">
            {bookingProgress.completed} of {bookingProgress.total} checkout sections ready
          </Text>
        </View>
      ) : null}
      {controller.prefill.fromAssistant ? (
        <View
          style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm, padding: t.spacing.md, borderRadius: t.radii.md, backgroundColor: t.colors.primarySoft }}
        >
          <Ionicons name="sparkles" size={16} color={t.colors.primaryText} />
          <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
            Pre-filled by {brandName} AI. Check the details, then pay the visit fee to send the request.
          </Text>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
        <Avatar name={providerName} size={48} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text variant="calloutStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
              {providerName}
            </Text>
            <Ionicons name="checkmark-circle" size={16} color={t.colors.primary} accessibilityLabel="Verified" />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
            {ratingCount > 0 ? (
              <>
                <Ionicons name="star" size={13} color={t.colors.star} />
                <Text variant="footnoteStrong" tabular>
                  {rating.toFixed(1)}
                </Text>
                <Text variant="footnote" color="muted">
                  ({ratingCount}) ·
                </Text>
              </>
            ) : null}
            <Text variant="footnote" color="muted" numberOfLines={1}>
              {service.categories?.name} · {skillLabel[service.skill_level]}
            </Text>
          </View>
        </View>
      </View>

      {cx ? (
        <View
          testID="booking-pay-now-summary"
          accessible
          accessibilityLabel={`To pay now ${formatINR(pricePreview.pay_now)}. Estimated minimum total ${formatINR(pricePreview.total)}`}
          style={{ padding: t.spacing.md, borderRadius: t.radii.md, backgroundColor: t.colors.primarySoft, gap: 2 }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: t.spacing.md }}>
            <Text variant="calloutStrong">To pay now</Text>
            <Text variant="title2" color="primaryText" tabular>{formatINR(pricePreview.pay_now)}</Text>
          </View>
          <Text variant="footnote" color="textSecondary">
            Estimated minimum total {formatINR(pricePreview.total)}. The final amount is the provider’s approved quote.
          </Text>
        </View>
      ) : null}

      {bookingModeOptions.length > 1 ? (
        <SegmentedControl
          options={bookingModeOptions.map((value) => ({
            value,
            label: value === 'one-time' ? 'One-time' : 'Repeat',
          }))}
          value="one-time"
          onChange={(value) => {
            if (value === 'repeat') {
              router.push({
                pathname: '/recurring/new/[providerServiceId]',
                params: {
                  providerServiceId: service.id,
                  archetype: serviceArchetype ?? 'time_based',
                  description: description.trim(),
                  addressId: location.addressId ?? '',
                },
              });
            }
          }}
          accessibilityLabel="Booking frequency"
        />
      ) : null}

      {cx ? (
        <View
          ref={controller.fieldScroll.nodeFor('issue')}
          onLayout={controller.fieldScroll.layoutFor('issue')}
        >
          <BookIssueSection controller={controller} />
        </View>
      ) : <BookIssueSection controller={controller} />}
      {cx ? (
        <View
          ref={controller.fieldScroll.nodeFor('time')}
          onLayout={controller.fieldScroll.layoutFor('time')}
        >
          <BookScheduleSection controller={controller} firstName={firstName} />
        </View>
      ) : <BookScheduleSection controller={controller} firstName={firstName} />}
      <BookAddressPriceSections controller={controller} firstName={firstName} range={range} pricePreview={pricePreview} />
      <InlineAlert message={error} />
      {service?.providers?.paused ? (
        <InlineAlert tone="warning" title="On holiday" message="This provider is not taking new bookings. Choose another provider or come back later." />
      ) : !service?.providers?.is_online ? (
        <InlineAlert title="Provider is offline" message="You can choose a future time. ASAP starts only while the provider is online." />
      ) : null}
    </>
  );
  const bookingScreen = (
    <Screen header={<Header title={title} />} gap={t.spacing.section} footer={footer} scrollRef={cx ? controller.fieldScroll.scrollRef : undefined}>
      {content}
    </Screen>
  );

  return (
    <>
      {bookingScreen}
      <AddressEditorSheet
        visible={editorOpen}
        onClose={() => setEditorOpen(false)}
        pin={location}
        title="Complete your address"
        onSaved={(a) => {
          setEditorOpen(false);
          setLocation(fromSavedAddress(a));
          toast({ message: 'Address saved', tone: 'success' });
        }}
      />
    </>
  );
}
