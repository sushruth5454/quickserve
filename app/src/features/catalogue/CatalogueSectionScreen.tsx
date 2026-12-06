import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { CategoryGrid, EmptyState, ErrorState, Header, InlineAlert, Screen, SkeletonCard } from '../../components/ui';
import { useFeature } from '../../lib/featureFlags';
import { useSelectedLocation } from '../../lib/locationContext';
import { useEntityRefresh } from '../../lib/useEntityRefresh';
import { useTheme } from '../../theme';
import { getCatalogue } from './api';
import { catalogueGridItems } from './catalogueGrid';
import { buildCatalogueSections, type Catalogue } from './model';

/** Full list of one catalogue section, shown in the same 3-column grid as the drilldown preview. */
export default function CatalogueSectionScreen() {
  const t = useTheme();
  const { slug, label } = useLocalSearchParams<{ slug: string; label?: string }>();
  const brandOn = useFeature('oorva_brand');
  const gridSwitchOn = useFeature('oorva_catalogue_grid_ux');
  const gridOn = brandOn && gridSwitchOn;
  const catalogueV2Enabled = useFeature('home_services_catalogue_v2');
  const imagesOn = useFeature('category_images');
  const { location } = useSelectedLocation();
  const city = location.city;
  const scope = JSON.stringify([city]);
  const [result, setResult] = useState<{ scope: string; value: Catalogue } | null>(null);
  const [failure, setFailure] = useState<{ scope: string; message: string } | null>(null);
  const catalogue = result?.scope === scope ? result.value : null;
  const error = failure?.scope === scope ? failure.message : null;

  const load = useCallback(async (guard: { isCurrent: () => boolean }) => {
    const requestScope = scope;
    setFailure((current) => current?.scope === requestScope ? null : current);
    try {
      const value = await getCatalogue(city);
      if (guard.isCurrent()) {
        setResult({ scope: requestScope, value });
        setFailure(null);
      }
    } catch (caught) {
      if (guard.isCurrent()) setFailure({ scope: requestScope, message: (caught as Error).message });
    }
  }, [city, scope]);
  const { refresh, refreshing } = useEntityRefresh(load, {
    contextKey: scope,
    enabled: gridOn,
    intervalMs: null,
  });

  const section = useMemo(() => {
    if (!catalogue) return null;
    return buildCatalogueSections(catalogue.verticals, catalogueV2Enabled, '').find((item) => item.slug === slug) ?? null;
  }, [catalogue, catalogueV2Enabled, slug]);
  const title = section?.label ?? label ?? 'Services';

  return (
    <Screen
      header={<Header title={title} />}
      refreshing={refreshing}
      onRefresh={() => void refresh()}
      gap={t.spacing.md}
    >
      {!gridOn ? (
        <EmptyState icon="grid-outline" title="Not available" message="This list is not available right now." />
      ) : error && !catalogue ? (
        <ErrorState message={error} onRetry={() => void refresh()} />
      ) : error ? (
        <InlineAlert message={error} actionLabel="Retry" onAction={() => void refresh()} />
      ) : !catalogue ? (
        <SkeletonCard lines={2} avatar={false} />
      ) : !section ? (
        <EmptyState icon="search" title="Services unavailable" message="This group is no longer listed in your area." />
      ) : (
        <CategoryGrid
          testID="catalogue-section-grid"
          items={catalogueGridItems(section.categories, {
            imagesOn,
            onOpen: (category) => router.push({ pathname: '/category/[slug]', params: { slug: category.slug, name: category.name } }),
          })}
        />
      )}
    </Screen>
  );
}
