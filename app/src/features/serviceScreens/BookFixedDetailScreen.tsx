import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { AddressEditorSheet } from '../../components/AddressEditor';
import { PriceFooter } from '../../components/market/PriceFooter';
import { Button, Card, ErrorState, Header, InlineAlert, PriceRow, Screen, SegmentedControl, Skeleton, Text, useToast } from '../../components/ui';
import { getProviderService, type ProviderServiceWithProvider } from '../../lib/api';
import { createFixedBooking, listFixedPackages } from '../../lib/fixedBooking';
import { useAppFeatureFlags, useFeature } from '../../lib/featureFlags';
import { useSelectedLocation } from '../../lib/locationContext';
import { fromSavedAddress } from '../../lib/locationModel';
import { formatINR, packageCheckoutTotal } from '../../lib/money';
import { usePayment } from '../../lib/payments';
import { supabase } from '../../lib/supabase';
import type { ServicePackage } from '../../lib/types';
import { windowFits } from '../../lib/onboarding/availability';
import { onboardingApi, type ProviderSchedule } from '../../lib/onboarding';
import { dayLabel, firstAvailableDay, nextDays, windowAvailable, windowLabel, windowStart, WINDOW_START_HOURS } from '../../lib/schedule';
import { useTheme } from '../../theme';
import { getBookingStepKeys } from '../booking/book/model';
import { BookingChecklist, type BookingRequirement } from '../booking/book/BookingChecklist';
import { useFieldScroll } from '../booking/book/useFieldScroll';
import { hasSupportedRecurringFrequency } from '../booking/packages/packageModel';
import { getFixedBookingModeOptions } from '../recurring/customerPresentation';

type FixedCheckoutState = ReturnType<typeof useBookFixedDetailController>;

function quantityBounds(servicePackage: ServicePackage) {
  const minimum = Math.max(1, servicePackage.qty_min);
  return { minimum, maximum: Math.max(minimum, servicePackage.qty_max) };
}

export function BookFixedDetailScreen() {
  const state = useBookFixedDetailController();
  const t = state.t;

  if (!state.packages || state.platformFee === null) {
    const loadingContent = state.error ? (
      <ErrorState message={state.error} onRetry={() => router.replace(`/book-fixed/${state.providerServiceId}`)} />
    ) : (
      <Skeleton height={240} radius={t.radii.lg} />
    );
    return renderScreen(loadingContent, null);
  }

  if (!state.packages.length) {
    return renderScreen(
      <ErrorState title="No fixed packages" message="This provider has no active fixed-price package." />,
      null,
    );
  }

  const fixedRequirements: BookingRequirement[] = state.cx && state.familyEnabled
    ? [
        ...(!state.selected ? [{ key: 'package', label: 'Choose a package' }] : []),
        ...(!state.timeReady ? [{ key: 'time', label: 'Pick a day and time slot' }] : []),
        ...(!state.addressReady ? [{ key: 'address', label: 'Choose a saved address' }] : []),
      ].map((item) => ({ ...item, onPress: () => state.fieldScroll.goTo(item.key) }))
    : [];
  const checklist = fixedRequirements.length ? <BookingChecklist items={fixedRequirements} /> : null;
  const section = (key: string, node: ReactNode) => state.cx ? (
    <View ref={state.fieldScroll.nodeFor(key)} onLayout={state.fieldScroll.layoutFor(key)}>{node}</View>
  ) : node;
  const footer = (
    <PriceFooter
      caption="To pay now"
      amountLabel={formatINR(state.checkoutTotal, { alwaysShowPaise: true })}
      above={checklist}
      cta={{
        title: 'Pay & book',
        onPress: () => void state.submit(),
        loading: state.busy,
        disabled: !!state.blocker,
        leftIcon: 'lock-closed',
        accessibilityHint: state.blocker ?? undefined,
        ...(state.cx ? { cx: true } : {}),
      }}
      note={state.blocker && !checklist ? { text: state.blocker, tone: 'warningText' } : null}
    />
  );

  const progressIndicator = state.bookingProgress ? (
    <View
      testID="booking-progress"
      accessibilityRole="progressbar"
      accessibilityLabel={`${state.bookingProgress.completed} of ${state.bookingProgress.total} checkout sections ready`}
      accessibilityValue={{
        min: 0,
        max: state.bookingProgress.total,
        now: state.bookingProgress.completed,
      }}
      style={{ gap: t.spacing.xs }}
    >
      <View style={{ height: 4, borderRadius: 2, backgroundColor: t.colors.border, overflow: 'hidden' }}>
        <View
          style={{
            width: `${Math.round((state.bookingProgress.completed / state.bookingProgress.total) * 100)}%`,
            height: 4,
            borderRadius: 2,
            backgroundColor: t.colors.primary,
          }}
        />
      </View>
      <Text variant="captionStrong">
        {state.bookingProgress.completed} of {state.bookingProgress.total} checkout sections ready
      </Text>
    </View>
  ) : null;
  const packageChoices = (
    <View style={{ gap: t.spacing.md }}>
      {state.packages.map((item) => (
        <Pressable
          key={item.id}
          accessibilityRole="button"
          accessibilityLabel={`Select ${item.title}`}
          accessibilityState={{ selected: state.selected?.id === item.id }}
          onPress={() => state.selectPackage(item)}
        >
          <Card
            variant="outlined"
            gap={t.spacing.sm}
            style={{
              borderColor: state.selected?.id === item.id ? t.colors.primary : t.colors.border,
              borderWidth: state.selected?.id === item.id ? 2 : 1,
            }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.spacing.md }}>
              <Text variant="title3" style={{ flex: 1 }}>{item.title}</Text>
              <Text variant="title3" color="primaryText" tabular>{formatINR(item.price ?? 0)}</Text>
            </View>
            {item.description ? <Text variant="footnote" color="textSecondary">{item.description}</Text> : null}
            <Text variant="footnote" color="muted">{item.duration_min ?? 60} min · {item.unit} · 100% due now</Text>
            {(item.inclusions ?? []).length ? (
              <Text variant="footnote">Includes: {(item.inclusions ?? []).join(', ')}</Text>
            ) : null}
            {(item.exclusions ?? []).length ? (
              <Text variant="footnote" color="textSecondary">Not included: {(item.exclusions ?? []).join(', ')}</Text>
            ) : null}
          </Card>
        </Pressable>
      ))}
    </View>
  );
  const quantity = state.selected && state.selected.qty_max > state.selected.qty_min ? (
    <View style={{ flexDirection: 'row', gap: t.spacing.sm, alignItems: 'center', justifyContent: 'space-between' }}>
      <Text variant="calloutStrong">Quantity</Text>
      <View style={{ flexDirection: 'row', gap: t.spacing.sm, alignItems: 'center' }}>
        <Button
          title="−"
          accessibilityLabel="Decrease quantity"
          variant="secondary"
          onPress={() => {
            state.clearError();
            state.setQuantity((value) => Math.max(state.minimumQuantity, value - 1));
          }}
          disabled={state.quantity <= state.minimumQuantity}
        />
        <Text variant="title3" tabular>{state.quantity}</Text>
        <Button
          title="+"
          accessibilityLabel="Increase quantity"
          variant="secondary"
          onPress={() => {
            state.clearError();
            state.setQuantity((value) => Math.min(state.maximumQuantity, value + 1));
          }}
          disabled={state.quantity >= state.maximumQuantity}
        />
      </View>
    </View>
  ) : null;
  const schedule = (
    <View style={{ gap: t.spacing.md }} testID="fixed-schedule-section">
      <Text variant="title3">When</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -t.spacing.lg }}
        contentContainerStyle={{ paddingHorizontal: t.spacing.lg, gap: t.spacing.sm }}
      >
        {state.days.slice(0, 7).map((dayOption, index) => {
          const anyAvailable = WINDOW_START_HOURS.some((hour) => state.slotAvailable(dayOption.date, hour));
          return (
            <Pressable
              key={dayOption.key}
              accessibilityRole="button"
              accessibilityLabel={`Select ${dayOption.label}, ${dayLabel(dayOption.date)}`}
              accessibilityState={{ selected: index === state.dayIndex, disabled: !anyAvailable }}
              disabled={!anyAvailable}
              onPress={() => {
                state.clearError();
                state.setDayIndex(index);
                state.setHour(null);
              }}
            >
              <Card
                variant="outlined"
                padding={t.spacing.sm}
                style={{
                  minWidth: 76,
                  alignItems: 'center',
                  borderColor: index === state.dayIndex ? t.colors.primary : t.colors.border,
                }}
              >
                <Text variant="caption" color={index === state.dayIndex ? 'primaryText' : 'muted'}>{dayOption.label}</Text>
                <Text variant="title3" tabular>{dayOption.dayOfMonth}</Text>
              </Card>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm }}>
        {WINDOW_START_HOURS.map((hour) => {
          const available = state.slotAvailable(state.day.date, hour);
          return (
            <Pressable
              key={hour}
              accessibilityRole="button"
              accessibilityLabel={windowLabel(hour)}
              accessibilityState={{ selected: state.hour === hour, disabled: !available }}
              disabled={!available}
              onPress={() => {
                state.clearError();
                state.setHour(hour);
              }}
            >
              <Card
                variant="outlined"
                padding={t.spacing.sm}
                style={{
                  minWidth: 96,
                  alignItems: 'center',
                  borderColor: state.hour === hour ? t.colors.primary : t.colors.border,
                  backgroundColor: state.hour === hour ? t.colors.primarySoft : t.colors.surface,
                }}
              >
                <Text variant="subheadStrong" color={state.hour === hour ? 'primaryText' : available ? 'text' : 'muted'}>
                  {windowLabel(hour)}
                </Text>
              </Card>
            </Pressable>
          );
        })}
      </View>
      <Text variant="footnote" color="textSecondary">
        {state.start && state.end
          ? `Selected: ${formatFixedInterval(state.start, state.end)}`
          : 'Choose a day and available time to continue.'}
      </Text>
    </View>
  );
  const address = (
    <View style={{ gap: t.spacing.sm }} testID="fixed-address-section">
      <Text variant="title3">Service address</Text>
      <Card gap={t.spacing.sm}>
        <Text variant="calloutStrong">{state.addressReady ? state.location.label ?? 'Saved address' : 'No saved service address'}</Text>
        <Text variant="footnote" color="textSecondary">
          {state.addressReady
            ? `${state.location.line1}, ${state.location.city}`
            : 'Add a full saved address before booking.'}
        </Text>
        <Button
          title={state.addressReady ? 'Change address' : 'Add house / flat number'}
          variant="outline"
          onPress={() => state.setEditorOpen(true)}
          fullWidth
        />
      </Card>
    </View>
  );
  const review = (
    <View testID="fixed-payment-review">
      <Card gap={t.spacing.sm}>
        <Text variant="subheadStrong">Payment summary</Text>
        <PriceRow label="Package" amount={state.serviceTotal} />
        {state.selected ? <Text variant="footnote" color="textSecondary">Quantity: {state.quantity} {state.selected.unit}</Text> : null}
        <PriceRow label="Platform fee" amount={state.platformFee} hint="Charged once" />
        <PriceRow label="Total" amount={state.checkoutTotal} emphasis="total" />
        <Text variant="footnote" color="textSecondary">
          Time: {state.start && state.end ? formatFixedInterval(state.start, state.end) : 'Choose a day and time'}
        </Text>
        <Text variant="footnote" color="textSecondary">
          Address: {state.addressReady ? `${state.location.line1}, ${state.location.city}` : 'Choose a saved address'}
        </Text>
      </Card>
    </View>
  );
  const content = (
    <>
      <InlineAlert
        tone="info"
        title="Fixed price, paid upfront"
        message="The package price and platform fee are calculated by the server. Any on-site add-on requires your approval."
      />
      {!state.familyEnabled ? (
        <InlineAlert tone="warning" message="Fixed-price bookings are not currently available. Existing bookings remain accessible from Bookings." />
      ) : null}
      {progressIndicator}
      {state.bookingModeOptions.length > 1 ? (
        <SegmentedControl
          options={state.bookingModeOptions.map((value) => ({
            value,
            label: value === 'one-time' ? 'One-time' : 'Repeat',
          }))}
          value="one-time"
          onChange={(value) => {
            if (value === 'repeat') {
              router.push({
                pathname: '/recurring/new/[providerServiceId]',
                params: {
                  providerServiceId: state.providerServiceId,
                  archetype: 'fixed',
                  packageId: state.selected?.id ?? '',
                  packageQty: String(state.quantity),
                  addressId: state.location.addressId ?? '',
                },
              });
            }
          }}
          accessibilityLabel="Booking frequency"
        />
      ) : null}
      {state.cx ? (
        <View
          testID="booking-pay-now-summary"
          accessible
          accessibilityLabel={`To pay now ${formatINR(state.checkoutTotal, { alwaysShowPaise: true })}`}
          style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: t.spacing.md, padding: t.spacing.md, borderRadius: t.radii.md, backgroundColor: t.colors.primarySoft }}
        >
          <Text variant="calloutStrong">To pay now</Text>
          <Text variant="title2" color="primaryText" tabular>{formatINR(state.checkoutTotal, { alwaysShowPaise: true })}</Text>
        </View>
      ) : null}
      {section('package', packageChoices)}
      {quantity}
      {!state.bookingUxEnabled ? review : null}
      {section('time', schedule)}
      {section('address', address)}
      {state.bookingUxEnabled ? review : null}
      {state.error ? <InlineAlert tone="danger" title="Could not book" message={state.error} /> : null}
    </>
  );
  const screen = (
    <Screen header={<Header title="Book a package" />} gap={t.spacing.lg} footer={footer} scrollRef={state.cx ? state.fieldScroll.scrollRef : undefined}>
      {content}
    </Screen>
  );

  return (
    <>
      {screen}
      <AddressEditorSheet
        visible={state.editorOpen}
        onClose={() => state.setEditorOpen(false)}
        pin={state.location}
        title="Choose a saved service address"
        onSaved={(saved) => {
          state.setEditorOpen(false);
          state.setLocation(fromSavedAddress(saved));
          state.clearError();
          state.toast({ message: 'Address saved', tone: 'success' });
        }}
      />
    </>
  );
}

function formatFixedInterval(start: Date, end: Date): string {
  const formatTime = (value: Date) => new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(value);
  return `${dayLabel(start)} · ${formatTime(start)}–${formatTime(end)}`;
}

function renderScreen(content: ReactNode, footer: ReactNode) {
  return <Screen header={<Header title="Book a package" />} footer={footer}>{content}</Screen>;
}

function useBookFixedDetailController() {
  const t = useTheme();
  const toast = useToast();
  const pay = usePayment();
  const recurringEnabled = useFeature('recurring_bookings');
  const featureFlags = useAppFeatureFlags();
  const bookingUxEnabled = featureFlags.isOn('oorva_booking_ux');
  const cx = featureFlags.isOn('oorva_brand') && featureFlags.isOn('oorva_cx_booking');
  const fieldScroll = useFieldScroll();
  const bookingStepKeys = getBookingStepKeys(featureFlags.isOn('booking_steps'), recurringEnabled);
  const { providerServiceId } = useLocalSearchParams<{ providerServiceId: string }>();
  const { location, setLocation } = useSelectedLocation();
  const now = useMemo(() => new Date(), []);
  const days = useMemo(() => nextDays(now, 14), [now]);
  const [providerService, setProviderService] = useState<ProviderServiceWithProvider | null>(null);
  const [packages, setPackages] = useState<ServicePackage[] | null>(null);
  const [selected, setSelected] = useState<ServicePackage | null>(null);
  const [platformFee, setPlatformFee] = useState<number | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [dayIndex, setDayIndex] = useState(() => firstAvailableDay(days, now));
  const [hour, setHour] = useState<number | null>(null);
  const [schedule, setSchedule] = useState<ProviderSchedule | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  useEffect(() => {
    if (!providerServiceId) return;
    let active = true;
    setPackages(null);
    setPlatformFee(null);
    setError(null);
    void Promise.all([
      listFixedPackages(providerServiceId),
      supabase.rpc('get_fixed_booking_fee'),
    ]).then(([rows, feeResult]) => {
      if (feeResult.error) throw new Error(feeResult.error.message);
      if (feeResult.data == null || typeof feeResult.data === 'boolean') throw new Error('The fixed booking fee is unavailable');
      const fee = Number(feeResult.data);
      if (!Number.isSafeInteger(fee) || fee < 0) throw new Error('The fixed booking fee is invalid');
      if (!active) return;
      setPackages(rows);
      const first = rows[0] ?? null;
      setSelected(first);
      setQuantity(first ? quantityBounds(first).minimum : 1);
      setPlatformFee(fee);
    }).catch((caught: Error) => {
      if (active) setError(caught.message);
    });
    return () => {
      active = false;
    };
  }, [providerServiceId]);

  useEffect(() => {
    if (!providerServiceId) return;
    let active = true;
    setSchedule(null);
    getProviderService(providerServiceId)
      .then((service) => {
        if (!active) return;
        setProviderService(service);
        if (!service) return;
        void onboardingApi.getProviderSchedule(service.provider_id)
          .then((next) => active && setSchedule(next))
          .catch(() => active && setSchedule(null));
      })
      .catch(() => active && setSchedule(null));
    return () => {
      active = false;
    };
  }, [providerServiceId]);

  const day = days[dayIndex] ?? days[0]!;
  const selectedQuantityBounds = selected ? quantityBounds(selected) : { minimum: 1, maximum: 1 };
  const minimumQuantity = selectedQuantityBounds.minimum;
  const maximumQuantity = selectedQuantityBounds.maximum;
  const durationMinutes = selected
    ? Math.max(60, selected.duration_min ?? 60) * Math.max(1, Math.ceil(quantity))
    : 60;
  const slotAvailable = (date: Date, startHour: number) => {
    const start = windowStart(date, startHour);
    return windowAvailable(date, startHour, new Date()) && windowFits(schedule, start, durationMinutes);
  };
  const start = hour === null ? null : windowStart(day.date, hour);
  const end = start ? new Date(start.getTime() + durationMinutes * 60_000) : null;
  const selectedSlotAvailable = hour !== null && slotAvailable(day.date, hour);
  const addressReady = !!location.addressId && !!location.line1?.trim();
  const familyEnabled = featureFlags.archetypes?.fixed === true;
  const serviceTotal = selected ? Math.round((selected.price ?? 0) * quantity) : 0;
  const checkoutTotal = selected && platformFee !== null
    ? packageCheckoutTotal(selected, quantity, platformFee)
    : 0;
  const recurrenceCategory = providerService?.categories;
  const bookingModeOptions = getFixedBookingModeOptions(
    recurringEnabled && featureFlags.archetypes?.fixed === true,
    !!recurrenceCategory?.recurrence_allowed && hasSupportedRecurringFrequency(recurrenceCategory.allowed_frequencies),
  );
  const timeReady = selectedSlotAvailable && !!start && !!end;
  const blocker = !familyEnabled
    ? 'Fixed-price bookings are not currently available'
    : !selected
      ? 'Choose a package to continue'
      : hour === null || !start || !end
        ? 'Choose a day and available future time'
        : !selectedSlotAvailable
          ? 'Choose an available future time'
          : !addressReady
            ? 'Choose a saved address to continue'
            : null;
  const bookingStepReadiness = bookingStepKeys?.map((key) => {
    switch (key) {
      case 'booking.step.type':
        return cx ? !!selected : true;
      case 'booking.step.time':
        return selectedSlotAvailable;
      case 'booking.step.address':
        return addressReady;
      case 'booking.step.review':
        return !!selected && platformFee !== null && !(cx && blocker);
    }
  });
  const bookingProgress = bookingStepKeys
    ? {
        completed: bookingStepReadiness?.filter(Boolean).length ?? 0,
        total: bookingStepKeys.length,
      }
    : null;

  const selectPackage = (next: ServicePackage) => {
    const bounds = quantityBounds(next);
    setError(null);
    setSelected(next);
    setQuantity((current) => Math.min(bounds.maximum, Math.max(bounds.minimum, current)));
  };
  const clearError = () => setError(null);

  const submit = async () => {
    const addressId = location.addressId;
    const addressLine = location.line1;
    if (
      !familyEnabled ||
      !selected ||
      !addressReady ||
      !addressId ||
      !addressLine ||
      !start ||
      !end ||
      blocker
    ) return;
    if (hour === null || !slotAvailable(day.date, hour)) {
      setError('That time is no longer available. Pick another day or time slot.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const currentFeeResult = await supabase.rpc('get_fixed_booking_fee');
      if (currentFeeResult.error) throw new Error(currentFeeResult.error.message);
      if (currentFeeResult.data == null || typeof currentFeeResult.data === 'boolean') {
        throw new Error('The fixed booking fee is unavailable');
      }
      const currentFee = Number(currentFeeResult.data);
      if (!Number.isSafeInteger(currentFee) || currentFee < 0) throw new Error('The fixed booking fee is invalid');
      if (currentFee !== platformFee) {
        setPlatformFee(currentFee);
        setError('The platform fee changed. Review the updated total and tap Pay again.');
        return;
      }
      const bookingId = await createFixedBooking({
        packageId: selected.id,
        quantity,
        windowStart: start,
        windowEnd: end,
        location: {
          mode: 'at_customer',
          addressId,
          addressLine,
          city: location.city,
          lat: location.lat,
          lng: location.lng,
        },
      });
      const result = await pay(bookingId);
      if (result === 'paid') toast({ message: 'Package booked and paid.', tone: 'success' });
      router.replace({ pathname: '/booking/[id]', params: { id: bookingId } });
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return {
    t,
    toast,
    providerServiceId,
    packages,
    platformFee,
    selected,
    setSelected,
    selectPackage,
    quantity,
    setQuantity,
    minimumQuantity,
    maximumQuantity,
    day,
    dayIndex,
    days,
    setDayIndex,
    hour,
    setHour,
    slotAvailable,
    start,
    end,
    location,
    setLocation,
    addressReady,
    serviceTotal,
    checkoutTotal,
    bookingModeOptions,
    familyEnabled,
    bookingUxEnabled,
    cx,
    fieldScroll,
    timeReady,
    bookingProgress,
    busy,
    blocker,
    error,
    clearError,
    editorOpen,
    setEditorOpen,
    submit,
  };
}
