import { router } from 'expo-router';
import { View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { CategoryIcon, iconForCategory } from '../../components/CategoryIcon';
import { CategoryGrid, CategoryRow, CategoryRowGroup, Card, EmptyState, Section, Text } from '../../components/ui';
import { useFeature } from '../../lib/featureFlags';
import { categoryActionCaption } from '../../lib/categoryCaption';
import { categoryImageUrl } from '../../lib/categoryImage';
import type { Category } from '../../lib/types';
import { useTheme } from '../../theme';
import { catalogueGridItems, catalogueGridPreview, catalogueGridSeeAllLabel } from './catalogueGrid';
import {
  buildCatalogueSections,
  isCatalogueGridSection,
  type CatalogueCategory,
  type CatalogueVertical,
} from './model';

export function CatalogueSections({
  verticals,
  filter,
  verticalSlugs,
}: {
  verticals: CatalogueVertical[];
  filter: string;
  verticalSlugs?: string[];
}) {
  const t = useTheme();
  const catalogueV2Enabled = useFeature('home_services_catalogue_v2');
  const brandOn = useFeature('oorva_brand');
  const catalogueUxOn = useFeature('oorva_catalogue_ux');
  const imagesOn = useFeature('category_images');
  const gridOn = useFeature('oorva_catalogue_grid_ux');
  const rowLayout = brandOn && catalogueUxOn;
  const photos = rowLayout && imagesOn;
  const gridLayout = brandOn && gridOn && filter.trim() === '';
  const allowedVerticals = verticalSlugs ? new Set(verticalSlugs) : null;
  const selectedVerticals = verticals.filter((vertical) => !allowedVerticals || allowedVerticals.has(vertical.slug));
  const sections = buildCatalogueSections(selectedVerticals, catalogueV2Enabled, filter);

  if (sections.length === 0) {
    return (
      <EmptyState
        compact
        icon="search"
        title={filter.trim() ? 'No matching service' : 'No services available'}
        message={filter.trim() ? `We don't have "${filter.trim()}" yet. Try another word.` : 'There are no services available in this group right now.'}
      />
    );
  }

  return (
    <View style={{ gap: t.spacing.xl }}>
      {sections.map((section, sectionIndex) => {
        if (gridLayout && isCatalogueGridSection(section)) {
          const seeAllLabel = catalogueGridSeeAllLabel(section);
          return (
            <Section
              key={section.slug}
              title={section.label}
              actionLabel={seeAllLabel}
              onAction={seeAllLabel ? () => router.push({ pathname: '/catalogue-section/[slug]', params: { slug: section.slug, label: section.label } }) : undefined}
            >
              <CategoryGrid
                testID={`catalogue-grid-${section.slug}`}
                items={catalogueGridItems(catalogueGridPreview(section), {
                  imagesOn,
                  onOpen: (category: CatalogueCategory) => router.push({ pathname: '/category/[slug]', params: { slug: category.slug, name: category.name } }),
                })}
              />
            </Section>
          );
        }
        return (
          <Section key={section.slug} title={section.label}>
            {rowLayout ? (
              <CategoryRowGroup delay={sectionIndex * 5}>
                {section.categories.map((category) => (
                  <CategoryRow
                    key={category.id}
                    name={category.name}
                    caption={categoryActionCaption(category)}
                    icon={iconForCategory(category)}
                    imageUri={photos ? categoryImageUrl(category.image_path) : null}
                    onPress={() => router.push({ pathname: '/category/[slug]', params: { slug: category.slug, name: category.name } })}
                  />
                ))}
              </CategoryRowGroup>
            ) : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.md }}>
                {section.categories.map((category, index) => (
                  <Animated.View key={category.id} entering={FadeInDown.delay(Math.min(sectionIndex * 5 + index, 10) * 20).duration(220)} style={{ width: '47%' }}>
                    <CategoryTile category={category} />
                  </Animated.View>
                ))}
              </View>
            )}
          </Section>
        );
      })}
    </View>
  );
}

function CategoryTile({ category }: { category: Category }) {
  const t = useTheme();
  const action = categoryActionCaption(category);
  return (
    <Card
      onPress={() => router.push({ pathname: '/category/[slug]', params: { slug: category.slug, name: category.name } })}
      accessibilityLabel={`${category.name}, ${action}`}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, minHeight: 56 }}>
        <CategoryIcon icon={iconForCategory(category)} size={48} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyStrong" numberOfLines={2}>{category.name}</Text>
          <Text variant="caption" color="muted">{action}</Text>
        </View>
      </View>
    </Card>
  );
}
