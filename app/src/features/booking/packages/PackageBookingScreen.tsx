import * as WebBrowser from 'expo-web-browser';
import { router, type Href } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { AsapOption, DateField, ScheduleSummary, SlotPicker, type ScheduleSummaryProps } from '../../../components/schedule';
import { Button, Card, ErrorState, Header, FooterActions, IconButton, InlineAlert, Input, PriceBreakdown, PriceRow, Screen, Skeleton, Text, useToast } from '../../../components/ui';
import { PriceFooter } from '../../../components/market/PriceFooter';
import { useSelectedLocation } from '../../../lib/locationContext';
import { friendlyDbError } from '../../../lib/onboarding/supabaseOnboarding';
import { formatINR, packageCheckoutTotal } from '../../../lib/money';
import { usePayment } from '../../../lib/payments';
import { supabase } from '../../../lib/supabase';
import { asapStart, dayLabel, firstAvailableDay, formatWindow, istDateKey, nextDays, relativeTimeLabel, windowAvailable, windowLabel, windowStart, WINDOW_HOURS, WINDOW_START_HOURS } from '../../../lib/schedule';
import { onboardingApi, type ProviderSchedule } from '../../../lib/onboarding';
import { asapAvailable, windowFits } from '../../../lib/onboarding/availability';
import { useTheme } from '../../../theme';
import { useBrandIdentity } from '../../../branding/useBrandIdentity';
import { useAppFeatureFlags } from '../../../lib/featureFlags';
import { createFixedPackageBooking, createPackPayment, createTimeBooking, getCataloguePackage, getSessionPackFee, listCataloguePackages, type CataloguePackage } from '../../catalogue/api';
import { isServiceBookingEnabled, type BookPrefill, type ServiceBookingEntry } from '../../../lib/assistant/prefill';
import { SchemaForm } from '../../catalogue/SchemaForm';
import { validateValues } from '../../catalogue/schema';
import { dayIndexForKey, enabledDayKeys, scheduleUxEnabled, totalLabel, windowSlotItems } from '../scheduleUx';
import { PackageCard } from './PackageCard';
import { canPayInstantly, canProceedAfterSlotPrefill, canPurchaseSessionPack, fixedBookingDuration, getTimeBookingModes, initialPackageAsap, packageDuration, packageRepeatPlanRoute, packageTotal, timeBookingQuantity } from './packageModel';

async function getPayablePlatformFee(
  archetype: 'fixed' | 'time_based',
  providerServiceId: string,
  pack: boolean,
): Promise<number> {
  if (archetype === 'time_based' && pack) return getSessionPackFee();

  const result = archetype === 'fixed'
    ? await supabase.rpc('get_fixed_booking_fee')
    : await supabase.rpc('get_booking_price_preview', {
        p_provider_service_id: providerServiceId,
        p_quantity: 1,
      });
  if (result.error) throw new Error(result.error.message);
  const data = result.data as { platform_fee?: unknown } | number | null;
  const rawFee = archetype === 'fixed'
    ? data
    : data && typeof data === 'object'
      ? data.platform_fee
      : null;
  if (rawFee == null || typeof rawFee === 'boolean') throw new Error('The booking price is incomplete');
  const fee = Number(rawFee);
  if (!Number.isSafeInteger(fee) || fee < 0) throw new Error('The booking price is invalid');
  return fee;
}

export function PackageBookingScreen({
  packageId,
  entry,
  prefill,
}: {
  packageId?: string;
  entry: Extract<ServiceBookingEntry, { kind: 'fixed-package' | 'time-package' }>;
  prefill: BookPrefill;
}) {
  const archetype = entry.archetype;
  const providerServiceId = entry.params.providerServiceId!;
  const t = useTheme();
  const flags = useAppFeatureFlags();
  const brandName = useBrandIdentity('ai').displayName;
  const toast = useToast();
  const pay = usePayment();
  const { location } = useSelectedLocation();
  const [item, setItem] = useState<CataloguePackage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [packageChoices, setPackageChoices] = useState<CataloguePackage[] | null>(null);
  const [choiceError, setChoiceError] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [platformFee, setPlatformFee] = useState<number | null>(null);
  const [feePreviewKey, setFeePreviewKey] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [pack, setPack] = useState(false);
  const now = useMemo(() => new Date(), []);
  const days = useMemo(() => nextDays(now, 14), [now]);
  const [dayIndex, setDayIndex] = useState(prefill.dayIndex ?? firstAvailableDay(days, now));
  const [hour, setHour] = useState<number | null>(
    prefill.slotInvalid || prefill.mode === 'asap' ? null : prefill.hour ?? null,
  );
  const [slotReselected, setSlotReselected] = useState(!prefill.slotInvalid);
  const [intake, setIntake] = useState<Record<string, unknown>>(() => prefill.description ? { brief: prefill.description } : {});
  const [busy, setBusy] = useState(false);
  const [asap, setAsap] = useState(() => initialPackageAsap(archetype, prefill));
  const [sched, setSched] = useState<ProviderSchedule | null>(null);
  const familyEnabled = isServiceBookingEnabled(entry, flags.archetypes);
  const bookingUxEnabled = flags.isOn('oorva_booking_ux');
  const proposalEnabled = flags.archetypes?.proposal === true;
  const timeBookingModes = getTimeBookingModes(
    flags.isOn('recurring_bookings') && flags.archetypes?.time_based === true,
    item?.category,
  );
  const packAvailable = archetype === 'time_based' && !!item && canPurchaseSessionPack(item.package);
  const effectiveQuantity = archetype === 'time_based' ? timeBookingQuantity(pack, quantity) : quantity;
  const payableContextKey = item
    ? `${item.package.id}:${item.providerServiceId}:${archetype}:${pack}:${effectiveQuantity}`
    : null;
  const slotSelectionReady = canProceedAfterSlotPrefill(prefill.slotInvalid, slotReselected);
  useEffect(() => {
    if (pack && !packAvailable) {
      setPack(false);
      setQuantity(1);
    }
  }, [pack, packAvailable]);
  const repeatPlanAvailable = timeBookingModes.includes('repeat') && !pack && effectiveQuantity === 1;
  const day = days[dayIndex] ?? days[0]!;
  useEffect(() => {
    if (!packageId) {
      setItem(null);
      setPlatformFee(null);
      setFeePreviewKey(null);
      setError(null);
      return;
    }
    let alive = true;
    setItem(null);
    setPlatformFee(null);
    setFeePreviewKey(null);
    setError(null);
    void getCataloguePackage(packageId)
      .then((next) => {
        if (next.providerServiceId !== providerServiceId || next.category.archetype !== archetype) {
          throw new Error('This package is not available for the selected service');
        }
        if (!familyEnabled) {
          if (!alive) return;
          setItem(next);
          return;
        }
        if (!canPayInstantly(next.package)) {
          if (proposalEnabled) {
            router.replace({ pathname: '/request/new', params: { ...entry.params, package: next.package.id } } as Href);
          } else if (alive) {
            setError('Proposal requests are not currently available.');
          }
          return;
        }
        if (!alive) return;
        setItem(next);
        setQuantity(archetype === 'fixed' ? Math.max(1, Number(next.package.qty_min)) : 1);
        if (archetype === 'fixed') {
          void onboardingApi.getProviderSchedule(next.providerId).then((s) => {
            if (!alive) return;
            setSched(s);
            if (!asapAvailable(s, new Date())) setAsap(false);
          }).catch(() => undefined);
        }
      })
      .catch((caught: Error) => alive && setError(caught.message));
    return () => { alive = false; };
  }, [packageId, providerServiceId, archetype, loadAttempt, familyEnabled, proposalEnabled, entry]);

  useEffect(() => {
    if (!item || !payableContextKey) return;
    let alive = true;
    setPlatformFee(null);
    setFeePreviewKey(null);
    setError(null);
    if (!familyEnabled) {
      setPlatformFee(0);
      setFeePreviewKey(payableContextKey);
      return () => { alive = false; };
    }
    void getPayablePlatformFee(archetype, item.providerServiceId, pack)
      .then((fee) => {
        if (!alive) return;
        setPlatformFee(fee);
        setFeePreviewKey(payableContextKey);
      })
      .catch((caught: Error) => {
        if (alive) setError(caught.message);
      });
    return () => { alive = false; };
  }, [item, payableContextKey, archetype, pack, familyEnabled]);

  useEffect(() => {
    if (packageId) return;
    let alive = true;
    setPackageChoices(null);
    setChoiceError(null);
    void listCataloguePackages(entry.params.categorySlug ?? '', location.city)
      .then((rows) => {
        if (!alive) return;
        setPackageChoices(rows.filter((row) => row.providerServiceId === providerServiceId && row.category.archetype === archetype));
      })
      .catch((caught: Error) => alive && setChoiceError(caught.message));
    return () => { alive = false; };
  }, [packageId, entry.params.categorySlug, location.city, providerServiceId, archetype, loadAttempt]);

  if (!packageId) return (
    <Screen header={<Header title={archetype === 'fixed' ? 'Choose a package' : 'Choose a session'} />}>
      {!familyEnabled ? <InlineAlert tone="warning" message="This booking type is not currently available." /> : null}
      {choiceError ? (
        <ErrorState message={choiceError} onRetry={() => setLoadAttempt((attempt) => attempt + 1)} />
      ) : packageChoices === null ? (
        <Skeleton height={260} radius={t.radii.lg} />
      ) : packageChoices.length === 0 ? (
        <InlineAlert message={archetype === 'fixed' ? 'No fixed packages are available for this provider.' : 'No sessions are available for this provider.'} />
      ) : (
        packageChoices.map((choice) => {
          const canSelect = familyEnabled && (canPayInstantly(choice.package) || proposalEnabled);
          return <PackageCard
            key={choice.package.id}
            servicePackage={choice.package}
            providerName={choice.providerName}
            rating={choice.rating}
            ratingCount={choice.ratingCount}
            providerOnline={choice.providerOnline}
            providerPaused={choice.providerPaused}
            actionLabel={canSelect ? 'Choose package' : undefined}
            onPress={canSelect ? () => {
              if (!canPayInstantly(choice.package)) {
                router.push({ pathname: '/request/new', params: { ...entry.params, package: choice.package.id } } as Href);
              } else {
                router.push({
                  pathname: '/book/[providerServiceId]',
                  params: { ...entry.params, providerServiceId, packageId: choice.package.id },
                } as Href);
              }
            } : undefined}
          />;
        })
      )}
    </Screen>
  );

  if (!item || platformFee === null || feePreviewKey !== payableContextKey) return (
    <Screen header={<Header title="Book package" />}>
      {error ? <ErrorState message={error} onRetry={() => setLoadAttempt((attempt) => attempt + 1)} /> :
        <Skeleton height={260} radius={t.radii.lg} />}
    </Screen>
  );

  const schema = item.category.intake_schema ?? { type: 'object', properties: {} };
  const schemaIssues = validateValues(schema, intake);
  const total = packageTotal(item.package, effectiveQuantity);
  const dueNow = pack ? total + platformFee : packageCheckoutTotal(item.package, effectiveQuantity, platformFee);
  const totalMinutes = archetype === 'fixed'
    ? fixedBookingDuration(item.package, quantity)
    : packageDuration(item.package, 1);
  const asapOk = archetype === 'fixed' && flags.isOn('fixed_asap') && item.providerOnline && !item.providerPaused && asapAvailable(sched, new Date());
  const useAsap = asap && asapOk;
  const scheduleUx = scheduleUxEnabled(flags);
  const slotAvailableFor = (date: Date, candidate: number) => archetype !== 'fixed' || (
    windowAvailable(date, candidate, new Date()) &&
    windowFits(sched, windowStart(date, candidate), totalMinutes)
  );
  const shownDays = days.slice(0, 7);
  const start = useAsap ? asapStart(new Date()) : hour === null ? null : windowStart(day.date, hour);
  const end = start ? new Date(start.getTime() + totalMinutes * 60_000) : null;
  const scheduledSlotValid = archetype !== 'fixed' || (
    hour !== null &&
    windowAvailable(day.date, hour, new Date()) &&
    windowFits(sched, windowStart(day.date, hour), totalMinutes)
  );
  const selectedSlotValid = useAsap ? asapOk : !!start && scheduledSlotValid;
  const addressReady = !!location.addressId && !!location.line1?.trim();
  const blocker = !familyEnabled
    ? 'This booking type is not currently available'
    : !slotSelectionReady
    ? 'Choose a new time or booking mode to continue'
    : pack && !packAvailable
    ? 'Session packs are not available for this package'
    : item.providerPaused
    ? 'This provider is on holiday and is not taking bookings'
    : !canPayInstantly(item.package)
    ? 'This package requires a fixed proposal before payment'
    : !addressReady
      ? 'Choose a full service address to continue'
      : !selectedSlotValid
        ? hour === null
          ? 'Choose a day and available future time'
          : 'Choose an available future time'
      : schemaIssues.length
        ? schemaIssues[0]?.message ?? 'Complete the required details'
        : !start || start <= new Date()
          ? 'Choose a future time'
          : null;

  const dueLabel = totalLabel(dueNow);
  const priceLines = archetype === 'fixed'
    ? [
        { label: 'Package', amount: total },
        { label: 'Platform fee', amount: platformFee, hint: 'Charged once' },
      ]
    : [
        { label: pack ? 'Session pack' : 'Session service', amount: total },
        { label: pack ? 'Pack fee' : 'Platform fee', amount: platformFee, hint: pack ? undefined : 'Charged once' },
      ];
  let scheduleSummary: ScheduleSummaryProps['schedule'] | null = null;
  if (useAsap) scheduleSummary = { kind: 'asap' };
  else if (start && hour !== null) {
    scheduleSummary = archetype === 'fixed' && end
      ? { kind: 'slot', start, end }
      : { kind: 'window', date: istDateKey(day.date), startHour: hour, endHour: hour + WINDOW_HOURS };
  }

  const book = async () => {
    const addressId = location.addressId;
    if (!familyEnabled || feePreviewKey !== payableContextKey || !slotSelectionReady || (pack && !packAvailable) || blocker || !addressReady || !addressId || !start || !end || !selectedSlotValid) return;
    const currentSlotValid = useAsap
      ? flags.isOn('fixed_asap') && item.providerOnline && !item.providerPaused && asapAvailable(sched, new Date())
      : archetype !== 'fixed' || (
        hour !== null &&
        windowAvailable(day.date, hour, new Date()) &&
        windowFits(sched, windowStart(day.date, hour), totalMinutes)
      );
    if (!currentSlotValid) {
      setError('That time is no longer available. Pick another day or time slot.');
      return;
    }
    setBusy(true);
    try {
      const currentFee = await getPayablePlatformFee(archetype, item.providerServiceId, pack);
      if (currentFee !== platformFee) {
        setPlatformFee(currentFee);
        setFeePreviewKey(payableContextKey);
        setError('The platform fee changed. Review the updated total and tap Pay again.');
        return;
      }
      if (archetype === 'fixed') {
        const bookingId = await createFixedPackageBooking({
          packageId,
          quantity,
          startsAt: start,
          endsAt: end,
          addressId,
          intake,
        });
        await pay(bookingId);
        router.replace({ pathname: '/booking/[id]', params: { id: bookingId } });
      } else {
        const result = await createTimeBooking({
          packageId,
          quantity: effectiveQuantity,
          durationMin: packageDuration(item.package, 1),
          providerServiceId: item.providerServiceId,
          startsAt: start,
          addressId,
          addressLine: location.line1 ?? '',
          city: location.city,
          lat: location.lat,
          lng: location.lng,
          intake,
          pack,
        });
        if (result.kind === 'pack') {
          const payment = await createPackPayment(result.id);
          await WebBrowser.openBrowserAsync(payment.short_url);
          router.replace('/bookings');
        } else {
          await pay(result.id);
          router.replace({ pathname: '/booking/[id]', params: { id: result.id } });
        }
      }
      toast({ message: archetype === 'fixed' ? 'Package booked' : pack ? 'Pack created. Complete payment to activate it.' : 'Session booked', tone: 'success' });
    } catch (caught) {
      const message = (caught as Error).message;
      setError(/overlaps another booking|not available/i.test(message)
        ? useAsap
          ? `${item.providerName ?? 'This pro'} is busy right now. Choose Schedule and pick a time.`
          : 'That time is already taken. Pick another day or time slot.'
        : friendlyDbError(message));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      header={<Header title={archetype === 'fixed' ? 'Book package' : pack ? 'Buy a session pack' : 'Book a session'} right={<IconButton icon="location-outline" onPress={() => router.push('/location')} accessibilityLabel="Change service address" />} />}
      footer={
        familyEnabled && scheduleUx ? (
          <FooterActions
            primary={{
              title: archetype === 'fixed' ? 'Pay & book' : `Pay ${formatINR(dueNow, { alwaysShowPaise: true })}`,
              onPress: () => void book(),
              loading: busy,
              disabled: !!blocker,
              rightIcon: 'lock-closed',
              accessibilityLabel: archetype === 'fixed' ? 'Pay & book' : `Pay ${formatINR(dueNow, { alwaysShowPaise: true })}`,
            }}
            notice={blocker ? <Text variant="caption" color="warningText">{blocker}</Text> : undefined}
          />
        ) : familyEnabled && archetype === 'fixed' ? (
          <PriceFooter
            caption="To pay now"
            amountLabel={formatINR(dueNow, { alwaysShowPaise: true })}
            cta={{
              title: 'Pay & book',
              onPress: () => void book(),
              loading: busy,
              disabled: !!blocker,
              leftIcon: 'lock-closed',
              accessibilityHint: blocker ?? undefined,
            }}
            note={blocker ? { text: blocker, tone: 'warningText' } : null}
          />
        ) : familyEnabled ? (
          <View style={{ gap: t.spacing.sm }}>
            <PriceRow label={pack ? 'Session pack' : 'Session service'} amount={total} />
            <PriceRow label={pack ? 'Pack fee' : 'Platform fee'} amount={platformFee} hint={pack ? undefined : 'Charged once'} />
            <PriceRow label={pack ? `${quantity} sessions + pack fee` : 'Total'} amount={dueNow} emphasis="total" />
            <Button
              title={`Pay ${formatINR(dueNow, { alwaysShowPaise: true })}`}
              onPress={() => void book()}
              loading={busy}
              disabled={!!blocker}
              accessibilityHint={blocker ?? undefined}
              fullWidth
              size="lg"
              leftIcon="lock-closed"
            />
          </View>
        ) : null
      }
    >
      <InlineAlert message={error} />
      {!familyEnabled ? <InlineAlert tone="warning" message="This booking type is not currently available. Existing bookings remain accessible from Bookings." /> : null}
      {item.providerPaused ? (
        <InlineAlert tone="warning" title="On holiday" message="This provider is not taking new bookings. Choose another provider or come back later." />
      ) : !item.providerOnline && archetype === 'fixed' ? (
        <InlineAlert title="Provider is offline" message="You can still choose a future time. ASAP is available only while the provider is online." />
      ) : null}
      <PackageCard servicePackage={item.package} providerName={item.providerName} rating={item.rating} ratingCount={item.ratingCount} />

      {familyEnabled ? (
        <>
          {prefill.fromAssistant && prefill.description ? <InlineAlert tone="info" title={`From ${brandName} AI`} message={prefill.description} /> : null}
          {archetype === 'time_based' ? (
            <View style={{ gap: t.spacing.sm }}>
              <Text variant="title3">Booking type</Text>
              <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
                <Choice label="One session" selected={!pack} onPress={() => { setPack(false); setQuantity(1); }} />
                {repeatPlanAvailable ? (
                  <Choice
                    label="Repeat plan"
                    selected={false}
                    onPress={() => router.push(packageRepeatPlanRoute(
                      item.providerServiceId,
                      packageId,
                      packageDuration(item.package, 1),
                      JSON.stringify(intake),
                    ))}
                  />
                ) : null}
                {packAvailable ? (
                  <Choice
                    label="Session pack"
                    selected={pack}
                    onPress={() => { setPack(true); setQuantity(Math.min(item.package.qty_max, Math.max(2, Number(item.package.qty_min)))); }}
                  />
                ) : null}
              </View>
            </View>
          ) : null}

          {(archetype === 'fixed' && item.package.qty_max > item.package.qty_min) || pack ? (
            <View style={{ gap: t.spacing.sm }}>
              <Text variant="title3">{pack ? 'Number of sessions' : 'Quantity'}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
                <Button title="−" variant="outline" onPress={() => setQuantity((value) => Math.max(Number(item.package.qty_min), value - 1))} disabled={quantity <= Number(item.package.qty_min)} style={{ width: 52 }} />
                <Input
                  value={String(quantity)}
                  onChangeText={(text) => {
                    const parsed = Number(text) || 1;
                    const bounded = Math.min(Number(item.package.qty_max), Math.max(Number(item.package.qty_min), parsed));
                    setQuantity(pack ? Math.round(bounded) : bounded);
                  }}
                  keyboardType="numeric"
                  accessibilityLabel={pack ? 'Number of sessions' : 'Quantity'}
                  containerStyle={{ flex: 1 }}
                />
                <Button title="+" variant="outline" onPress={() => setQuantity((value) => Math.min(Number(item.package.qty_max), value + 1))} disabled={quantity >= Number(item.package.qty_max)} style={{ width: 52 }} />
              </View>
            </View>
          ) : null}

          {!bookingUxEnabled && archetype === 'fixed' ? (
            <Card gap={t.spacing.sm}>
              <Text variant="subheadStrong">Payment summary</Text>
              {scheduleUx ? (
                <>
                  <PriceBreakdown lines={priceLines} total={{ label: dueLabel, amount: dueNow }} />
                  <Text variant="footnote" color="textSecondary">Quantity: {effectiveQuantity} {item.package.unit}</Text>
                </>
              ) : (
                <>
              {scheduleUx ? (
                <>
                  <PriceBreakdown lines={priceLines} total={{ label: dueLabel, amount: dueNow }} />
                  <Text variant="footnote" color="textSecondary">Quantity: {effectiveQuantity} {item.package.unit}</Text>
                </>
              ) : (
                <>
              <PriceRow label="Package" amount={total} />
              <Text variant="footnote" color="textSecondary">Quantity: {effectiveQuantity} {item.package.unit}</Text>
              <PriceRow label="Platform fee" amount={platformFee} hint="Charged once" />
              <PriceRow label="Total" amount={dueNow} emphasis="total" />
                </>
              )}
                </>
              )}
              <Text variant="footnote" color="textSecondary">
                Time: {start && end ? formatFixedInterval(start, end) : 'Choose a day and time'}
              </Text>
              <Text variant="footnote" color="textSecondary">
                Address: {addressReady ? `${location.line1}, ${location.city}` : 'Choose a saved address'}
              </Text>
            </Card>
          ) : null}

          {scheduleUx && archetype === 'time_based' ? (
            <Card gap={t.spacing.sm}>
              <Text variant="subheadStrong">Price details</Text>
              <PriceBreakdown lines={priceLines} total={{ label: dueLabel, amount: dueNow }} />
            </Card>
          ) : null}

          <View style={{ gap: t.spacing.md }}>
            <Text variant="title3">When</Text>
            {scheduleUx ? (
              <>
                {archetype === 'fixed' && flags.isOn('fixed_asap') ? (
                  <AsapOption
                    selected={useAsap}
                    disabled={!asapOk}
                    disabledReason="Not available right now"
                    subtitle="within ~1 hour"
                    onPress={() => {
                      if (!asapOk) return;
                      setError(null);
                      setAsap(true);
                      setSlotReselected(true);
                    }}
                  />
                ) : null}
                <DateField
                  mode="single"
                  value={[day.key]}
                  minDate={shownDays[0]?.key}
                  maxDate={shownDays[shownDays.length - 1]?.key}
                  isDateEnabled={(key) => {
                    const match = shownDays.find((x) => x.key === key);
                    return !!match && WINDOW_START_HOURS.some((candidate) => slotAvailableFor(match.date, candidate));
                  }}
                  onChange={(keys) => {
                    const index = dayIndexForKey(shownDays, keys[0]);
                    if (index < 0) return;
                    setError(null);
                    setDayIndex(index);
                    setHour(null);
                    setAsap(false);
                    setSlotReselected(true);
                  }}
                />
                <SlotPicker
                  slots={windowSlotItems(day.date, (h) => slotAvailableFor(day.date, h), formatWindow)}
                  selection="single"
                  value={!useAsap && hour !== null ? [String(hour)] : []}
                  onChange={(keys) => {
                    if (!keys.length) return;
                    setError(null);
                    setHour(Number(keys[0]));
                    setAsap(false);
                    setSlotReselected(true);
                  }}
                />
                {useAsap ? (
                  <Text variant="footnote" color="textSecondary">
                    {item.providerName ?? 'Your pro'} arrives around {start ? relativeTimeLabel(start, new Date()) : 'soon'}. If they can't take it, you're refunded automatically.
                  </Text>
                ) : null}
                {scheduleSummary ? <ScheduleSummary schedule={scheduleSummary} /> : null}
                {pack ? (
                  <Text variant="footnote" color="muted">This is the first session; later sessions can be scheduled in Bookings.</Text>
                ) : !scheduleSummary ? (
                  <Text variant="footnote" color="muted">Choose a day and available time to continue.</Text>
                ) : null}
              </>
            ) : (
              <>
            {archetype === 'fixed' && flags.isOn('fixed_asap') ? (
              <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
                <Choice
                  label={asapOk ? 'ASAP\nwithin ~1 hour' : 'ASAP\nnot available now'}
                  selected={useAsap}
                  onPress={() => {
                    if (!asapOk) return;
                    setError(null);
                    setAsap(true);
                    setSlotReselected(true);
                  }}
                />
                <Choice
                  label={'Schedule\npick a time'}
                  selected={!useAsap}
                  onPress={() => {
                    setError(null);
                    setAsap(false);
                    setHour(null);
                    setSlotReselected(true);
                  }}
                />
              </View>
            ) : null}
            {useAsap ? (
              <Text variant="footnote" color="textSecondary">
                {item.providerName ?? 'Your pro'} arrives around {start ? relativeTimeLabel(start, new Date()) : 'soon'}. If they can't take it, you're refunded automatically.
              </Text>
            ) : (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -t.spacing.lg }} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, gap: t.spacing.sm }}>
                  {days.slice(0, 7).map((dayOption, index) => {
                    const available = archetype !== 'fixed' || WINDOW_START_HOURS.some((candidate) =>
                      windowAvailable(dayOption.date, candidate, new Date()) &&
                      windowFits(sched, windowStart(dayOption.date, candidate), totalMinutes),
                    );
                    return (
                      <Choice
                        key={dayOption.key}
                        label={`${dayOption.label}\n${dayLabel(dayOption.date)}`}
                        accessibilityLabel={`Select ${dayOption.label}, ${dayLabel(dayOption.date)}`}
                        selected={index === dayIndex}
                        disabled={!available}
                        onPress={() => {
                          setError(null);
                          setDayIndex(index);
                          setHour(null);
                          setAsap(false);
                          setSlotReselected(true);
                        }}
                      />
                    );
                  })}
                </ScrollView>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -t.spacing.lg }} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, gap: t.spacing.sm }}>
                  {WINDOW_START_HOURS.map((slot) => {
                    const available = archetype !== 'fixed' || (
                      windowAvailable(day.date, slot, new Date()) &&
                      windowFits(sched, windowStart(day.date, slot), totalMinutes)
                    );
                    return (
                      <Choice
                        key={slot}
                        label={windowLabel(slot)}
                        accessibilityLabel={windowLabel(slot)}
                        selected={hour === slot}
                        disabled={!available}
                        onPress={() => { setError(null); setHour(slot); setSlotReselected(true); }}
                      />
                    );
                  })}
                </ScrollView>
              </>
            )}
            <Text variant="footnote" color="muted">
              {pack
                ? 'This is the first session; later sessions can be scheduled in Bookings.'
                : start
                  ? archetype === 'fixed' && end
                    ? `Selected: ${formatFixedInterval(start, end)}`
                    : `Selected: ${dayLabel(start)} · ${useAsap ? relativeTimeLabel(start, new Date()) : windowLabel(hour!)}`
                  : 'Choose a day and available time to continue.'}
            </Text>
              </>
            )}          </View>

          {archetype === 'fixed' ? (
            <Card gap={t.spacing.sm}>
              <Text variant="title3">Service address</Text>
              <Text variant="calloutStrong">{addressReady ? location.label ?? 'Saved address' : 'No saved service address'}</Text>
              <Text variant="footnote" color="textSecondary">
                {addressReady ? `${location.line1}, ${location.city}` : 'Add a full saved address before booking.'}
              </Text>
              <Button
                title={addressReady ? 'Change address' : 'Choose a saved address'}
                variant="outline"
                onPress={() => router.push('/location')}
                fullWidth
              />
            </Card>
          ) : null}

          <View style={{ gap: t.spacing.md }}>
            <Text variant="title3">Service details</Text>
            <SchemaForm
              schema={schema}
              value={intake}
              onChange={(values) => setIntake({ ...values, ...(prefill.description ? { brief: prefill.description } : {}) })}
            />
          </View>
          {bookingUxEnabled && archetype === 'fixed' ? (
            <Card gap={t.spacing.sm}>
              <Text variant="subheadStrong">Payment summary</Text>
              <PriceRow label="Package" amount={total} />
              <Text variant="footnote" color="textSecondary">Quantity: {effectiveQuantity} {item.package.unit}</Text>
              <PriceRow label="Platform fee" amount={platformFee} hint="Charged once" />
              <PriceRow label="Total" amount={dueNow} emphasis="total" />
              <Text variant="footnote" color="textSecondary">
                Time: {start && end ? formatFixedInterval(start, end) : 'Choose a day and time'}
              </Text>
              <Text variant="footnote" color="textSecondary">
                Address: {addressReady ? `${location.line1}, ${location.city}` : 'Choose a saved address'}
              </Text>
            </Card>
          ) : null}
        </>
      ) : null}
    </Screen>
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

function Choice({ label, selected, onPress, disabled = false, accessibilityLabel }: {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress} style={{
      flex: 1,
      minWidth: 76,
      minHeight: 48,
      paddingHorizontal: t.spacing.md,
      paddingVertical: t.spacing.sm,
      borderRadius: t.radii.md,
      borderWidth: selected ? 2 : 1,
      borderColor: selected ? t.colors.primary : t.colors.borderStrong,
      backgroundColor: selected ? t.colors.primarySoft : t.colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
      opacity: disabled ? 0.45 : 1,
    }}>
      <Text variant="subheadStrong" color={selected ? 'primaryText' : 'text'} align="center">{label}</Text>
    </Pressable>
  );
}
