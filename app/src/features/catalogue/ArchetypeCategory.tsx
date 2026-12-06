import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { ProviderCard } from '../../components/ProviderCard';
import { Badge, Button, Card, EmptyState, ErrorState, Header, InlineAlert, Screen, Section, Skeleton, SkeletonProviderCard, Text } from '../../components/ui';
import { searchProviders } from '../../lib/api';
import { useAppFeatureFlags } from '../../lib/featureFlags';
import { useSelectedLocation } from '../../lib/locationContext';
import type { Category, ProviderSearchResult, SearchFilters } from '../../lib/types';
import { useTheme } from '../../theme';
import { PackageCard } from '../booking/packages/PackageCard';
import { canPayInstantly, packageDisplayPrice } from '../booking/packages/packageModel';
import { listCataloguePackages, type CataloguePackage } from './api';
import { useEntityRefresh } from '../../lib/useEntityRefresh';

export function cataloguePackageAction(
  category: Category,
  item: CataloguePackage,
  mode: 'package' | 'proposal' = 'package',
) {
  const instant = mode === 'package' && canPayInstantly(item.package);
  const label = item.providerPaused
    ? 'On holiday'
    : mode === 'proposal'
      ? 'Get proposal'
      : instant
        ? category.archetype === 'time_based' ? 'Choose session' : 'Book package'
        : item.package.price_type === 'quote' ? 'Get proposal' : 'Request final quote';
  const route = mode === 'proposal'
    ? {
      pathname: '/request/new' as const,
      params: {
        categoryId: category.id,
        name: category.name,
        providerId: item.providerId,
        providerName: item.providerName,
        package: item.package.id,
      },
    }
    : instant
      ? {
        pathname: '/book/[providerServiceId]' as const,
        params: {
          providerServiceId: item.providerServiceId,
          packageId: item.package.id,
          archetype: category.archetype!,
        },
      }
      : {
        pathname: '/request/new' as const,
        params: { categoryId: category.id, name: category.name, package: item.package.id },
      };
  return { label, route: item.providerPaused ? null : route };
}

export function ArchetypeCategory({ category }: { category: Category }) {
  const t = useTheme();
  const catalogueUx = useAppFeatureFlags().isOn('oorva_catalogue_ux');
  const { location } = useSelectedLocation();
  const city = location.city;
  const packageScope = JSON.stringify([category.slug, city]);
  const [packageResult, setPackageResult] = useState<{ scope: string; packages: CataloguePackage[] } | null>(null);
  const [packageError, setPackageError] = useState<{ scope: string; message: string } | null>(null);
  const packages = packageResult?.scope === packageScope ? packageResult.packages : null;
  const error = packageError?.scope === packageScope ? packageError.message : null;
  const load = useCallback(async (guard: { isCurrent: () => boolean }) => {
    const requestScope = packageScope;
    const requestSlug = category.slug;
    const requestCity = city;
    setPackageError((current) => current?.scope === requestScope ? null : current);
    try {
      const packages = await listCataloguePackages(requestSlug, requestCity);
      if (guard.isCurrent()) {
        setPackageResult({ scope: requestScope, packages });
        setPackageError(null);
      }
    } catch (caught) {
      if (guard.isCurrent()) setPackageError({ scope: requestScope, message: (caught as Error).message });
    }
  }, [category.slug, city, packageScope]);
  const { refresh, refreshing } = useEntityRefresh(load, {
    contextKey: packageScope,
    enabled: category.archetype !== 'proposal',
    intervalMs: null,
  });

  if (category.archetype === 'proposal') return <ProposalCategory key={packageScope} category={category} />;

  const fixed = category.archetype === 'fixed';
  const timeBased = category.archetype === 'time_based';
  return (
    <Screen
      header={<Header title={category.name} subtitle={fixed ? 'Choose a package. The price shown is the price you pay.' : 'Book a session or save with a session pack.'} />}
      refreshing={refreshing}
      onRefresh={() => void refresh()}
    >
      {error ? <ErrorState message={error} onRetry={() => void refresh()} /> : packages == null ? (
        <View style={{ gap: t.spacing.md }}><Skeleton height={220} radius={t.radii.lg} /><Skeleton height={220} radius={t.radii.lg} /></View>
      ) : packages.length === 0 ? (
        <EmptyState icon="cube-outline" title={fixed ? 'No packages live yet' : 'No sessions available yet'} message="Verified providers add packages before a category opens for booking." actionLabel="Browse other services" onAction={() => router.navigate('/')} />
      ) : (
        packages.map((item) => {
          const action = cataloguePackageAction(category, item);
          const route = action.route;
          const onPress = route ? () => router.push(route) : undefined;
          if (catalogueUx) {
            return (
              <CataloguePackageCard
                key={item.package.id}
                item={item}
                actionLabel={action.label}
                onPress={onPress}
              />
            );
          }
          return (
            <PackageCard
              key={item.package.id}
              servicePackage={item.package}
              providerName={item.providerName}
              rating={item.rating}
              ratingCount={item.ratingCount}
              providerOnline={item.providerOnline}
              providerPaused={item.providerPaused}
              actionLabel={action.label}
              onPress={onPress}
            />
          );
        })
      )}
    </Screen>
  );
}

const CREATOR_FILTERS: SearchFilters = { sort: 'recommended', minRating: null, skillLevel: null, maxVisitFee: null, onlineOnly: false };

function ProposalCategory({ category }: { category: Category }) {
  const t = useTheme();
  const flags = useAppFeatureFlags();
  const catalogueUx = flags.isOn('oorva_catalogue_ux');
  const cx = flags.isOn('oorva_brand') && flags.isOn('oorva_cx_discovery');
  const { coords, location } = useSelectedLocation();
  const city = location.city;
  const scope = JSON.stringify([category.slug, city, coords.lat, coords.lng]);
  const [proResult, setProResult] = useState<{ scope: string; pros: ProviderSearchResult[] } | null>(null);
  const [packageResult, setPackageResult] = useState<{ scope: string; packages: CataloguePackage[] } | null>(null);
  const [proFailure, setProFailure] = useState<{ scope: string; message: string } | null>(null);
  const [packageFailure, setPackageFailure] = useState<{ scope: string; message: string } | null>(null);
  const pros = proResult?.scope === scope ? proResult.pros : null;
  const packages = packageResult?.scope === scope ? packageResult.packages : null;
  const proError = proFailure?.scope === scope ? proFailure.message : null;
  const packageError = packageFailure?.scope === scope ? packageFailure.message : null;
  const load = useCallback(async (guard: { isCurrent: () => boolean }) => {
    const requestScope = scope;
    const requestSlug = category.slug;
    const requestCity = city;
    const requestCoords = { lat: coords.lat, lng: coords.lng };
    setProFailure((current) => current?.scope === requestScope ? null : current);
    setPackageFailure((current) => current?.scope === requestScope ? null : current);
    await Promise.all([
      searchProviders(requestSlug, requestCoords, CREATOR_FILTERS)
        .then((value) => {
          if (guard.isCurrent()) setProResult({ scope: requestScope, pros: value });
        })
        .catch((error: Error) => {
          if (guard.isCurrent()) setProFailure({ scope: requestScope, message: error.message });
        }),
      listCataloguePackages(requestSlug, requestCity)
        .then((value) => {
          if (guard.isCurrent()) setPackageResult({ scope: requestScope, packages: value });
        })
        .catch((error: Error) => {
          if (guard.isCurrent()) setPackageFailure({ scope: requestScope, message: error.message });
        }),
    ]);
  }, [category.slug, city, coords.lat, coords.lng, scope]);
  const { refresh, refreshing } = useEntityRefresh(load, {
    contextKey: scope,
    enabled: true,
    intervalMs: null,
  });

  const requestFrom = (pro?: ProviderSearchResult) =>
    router.push({
      pathname: '/request/new',
      params: pro
        ? { categoryId: category.id, name: category.name, providerId: pro.provider_id, providerName: pro.full_name || 'this provider' }
        : { categoryId: category.id, name: category.name },
    });

  return (
    <Screen
      header={<Header title={category.name} subtitle="Browse pros or get several proposals at once" />}
      refreshing={refreshing}
      onRefresh={() => void refresh()}
    >
      <Card variant="elevated" gap={t.spacing.md}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: t.colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="document-text-outline" size={22} color={t.colors.primaryText} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="calloutStrong">Not sure who to pick?</Text>
            <Text variant="footnote" color="muted">Describe it once and compare fixed proposals from up to 8 pros. Pay nothing until you choose one.</Text>
          </View>
        </View>
        <Button
          title={cx ? 'Compare proposals' : 'Get proposals from several pros'}
          variant={cx ? 'primary' : 'outline'}
          leftIcon="people-outline"
          onPress={() => requestFrom()}
          fullWidth
        />
      </Card>

      {packageError ? (
        <InlineAlert message={packageError} actionLabel="Retry" onAction={() => void refresh()} />
      ) : null}
      {packages?.length ? (
        <Section title={cx ? 'Choose a package' : 'Creator packages'} subtitle="Choose a package to include its terms in your request.">
          {packages.map((item) => {
            const action = cataloguePackageAction(category, item, 'proposal');
            const route = action.route;
            const onPress = route ? () => router.push(route) : undefined;
            return catalogueUx ? (
              <CataloguePackageCard
                key={item.package.id}
                item={item}
                actionLabel={action.label}
                onPress={onPress}
              />
            ) : (
              <PackageCard
                key={item.package.id}
                servicePackage={item.package}
                providerName={item.providerName}
                rating={item.rating}
                ratingCount={item.ratingCount}
                providerOnline={item.providerOnline}
                providerPaused={item.providerPaused}
                actionLabel={action.label}
                onPress={onPress}
              />
            );
          })}
        </Section>
      ) : null}

      <Section title={`${category.name} pros near you`} subtitle="Prices depend on your brief. Request a proposal to get a fixed quote.">
        {proError ? (
          <ErrorState message={proError} onRetry={() => void refresh()} />
        ) : pros == null ? (
          <View style={{ gap: t.spacing.md }}><SkeletonProviderCard /><SkeletonProviderCard /></View>
        ) : pros.length === 0 ? (
          <EmptyState
            icon="people-outline"
            title="No pros listed nearby yet"
            message="No matching pros were found for this category yet."
            actionLabel="Get proposals"
            onAction={() => requestFrom()}
          />
        ) : (
          pros.map((pro) => (
            <ProviderCard
              key={pro.provider_service_id}
              provider={pro}
              mode="proposal"
              presentation={catalogueUx ? 'oorva' : 'legacy'}
              onPress={() => router.push({ pathname: '/provider/[id]', params: { id: pro.provider_id, category: category.slug } })}
              onBook={() => requestFrom(pro)}
            />
          ))
        )}
      </Section>
    </Screen>
  );
}

function CataloguePackageCard({
  item,
  actionLabel,
  onPress,
}: {
  item: CataloguePackage;
  actionLabel: string;
  onPress?: () => void;
}) {
  const t = useTheme();
  const flags = useAppFeatureFlags();
  const cx = flags.isOn('oorva_brand') && flags.isOn('oorva_cx_discovery');
  const servicePackage = item.package;
  const availability = item.providerPaused ? 'On holiday' : item.providerOnline ? 'Online' : 'Offline';
  const price = cataloguePackagePriceLabel(servicePackage, cx);

  return (
    <Card variant="elevated" gap={t.spacing.md}>
      <View style={{ minWidth: 0, gap: t.spacing.xs }}>
        <Text variant="title3">{servicePackage.title}</Text>
        <Text variant="footnote" color="muted">{item.providerName}</Text>
        <Badge
          label={availability}
          tone={item.providerPaused ? 'warning' : item.providerOnline ? 'success' : 'neutral'}
          dot
        />
        {item.ratingCount > 0 && Number.isFinite(item.rating) ? (
          <Text variant="footnote">
            Rated {item.rating.toFixed(1)} from {item.ratingCount} reviews
          </Text>
        ) : null}
      </View>
      <Text variant="calloutStrong" color="primaryText">{price}</Text>
      {servicePackage.description ? <Text variant="callout" color="textSecondary">{servicePackage.description}</Text> : null}
      {(servicePackage.deliverables ?? []).map((deliverable, index) => (
        <Text key={`${deliverable.type}-${index}`} variant="footnote" color="text">
          {deliverable.qty} × {deliverable.type.replaceAll('_', ' ')} — {deliverable.spec}
        </Text>
      ))}
      {(servicePackage.inclusions ?? []).length ? (
        <View style={{ minWidth: 0, gap: t.spacing.xs }}>
          <Text variant="footnoteStrong" color="muted">Includes</Text>
          {(servicePackage.inclusions ?? []).map((item) => (
            <Text key={item} variant="footnote" color="textSecondary">• {item}</Text>
          ))}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.xs }}>
        {servicePackage.duration_min != null ? <Badge label={`${servicePackage.duration_min} min`} tone="neutral" /> : null}
        {servicePackage.turnaround_days != null && (!cx || servicePackage.turnaround_days > 0) ? <Badge label={`${servicePackage.turnaround_days} day delivery`} tone="neutral" /> : null}
        {!cx || (servicePackage.revisions_included ?? 0) > 0 ? (
          <Badge
            label={`${servicePackage.revisions_included ?? 0} revision${servicePackage.revisions_included === 1 ? '' : 's'}`}
            tone="neutral"
          />
        ) : null}
        {servicePackage.usage_rights?.paid_ads_days ? <Badge label={`${servicePackage.usage_rights.paid_ads_days} days paid-ad use`} tone="neutral" /> : null}
        {servicePackage.travel_included_km > 0 ? <Badge label={`${servicePackage.travel_included_km} km travel included`} tone="neutral" /> : null}
      </View>
      {servicePackage.price_type !== 'fixed' ? (
        <Text variant="caption" color="muted">A fixed final amount will be approved before any payment.</Text>
      ) : null}
      {onPress ? (
        <Button title={actionLabel} onPress={onPress} fullWidth />
      ) : (
        <Text variant="bodyStrong" color="muted">{actionLabel}</Text>
      )}
    </Card>
  );
}

function cataloguePackagePriceLabel(servicePackage: CataloguePackage['package'], cx: boolean): string {
  if (cx && servicePackage.price_type === 'quote') return 'Price on request';
  const hasPrice = servicePackage.price_type === 'fixed'
    ? servicePackage.price != null && servicePackage.price > 0
    : servicePackage.price_type === 'range'
      ? servicePackage.price_min != null && servicePackage.price_max != null
      : servicePackage.price_type === 'from'
        ? servicePackage.price_min != null
        : true;
  if (!hasPrice) return servicePackage.price_type === 'fixed' ? 'Price to be confirmed' : 'Price unavailable';
  return `${packageDisplayPrice(servicePackage)} per ${servicePackage.unit.replaceAll('_', ' ')}`;
}