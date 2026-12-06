import { iconForCategory } from '../../components/CategoryIcon';
import type { CategoryGridTileProps } from '../../components/ui';
import { categoryActionCaption } from '../../lib/categoryCaption';
import { categoryImageUrl } from '../../lib/categoryImage';
import type { CatalogueCategory, CatalogueSection } from './model';

/** Grid sections show this many tiles; a larger section links to its full list. */
export const CATALOGUE_GRID_PREVIEW_COUNT = 6;

export function catalogueGridLabel(category: Pick<CatalogueCategory, 'name' | 'short_name'>): string {
  return category.short_name?.trim() || category.name;
}

export function catalogueGridPreview(section: CatalogueSection): CatalogueCategory[] {
  return section.categories.slice(0, CATALOGUE_GRID_PREVIEW_COUNT);
}

export function catalogueGridSeeAllLabel(section: CatalogueSection): string | undefined {
  return section.categories.length > CATALOGUE_GRID_PREVIEW_COUNT ? `See all ${section.categories.length}` : undefined;
}

export function catalogueGridItems(
  categories: CatalogueCategory[],
  { imagesOn, onOpen }: { imagesOn: boolean; onOpen: (category: CatalogueCategory) => void },
): Array<CategoryGridTileProps & { id: string }> {
  return categories.map((category) => ({
    id: category.id,
    label: catalogueGridLabel(category),
    name: category.name,
    caption: categoryActionCaption(category),
    icon: iconForCategory(category),
    imageUri: imagesOn ? categoryImageUrl(category.image_path) : null,
    onPress: () => onOpen(category),
  }));
}
