import type { Pillar } from './pillars';

/** Bundled pillar photos (not stored in the database). Shown only when `category_images` is on. */
export const PILLAR_IMAGES: Record<Pillar, number> = {
  home: require('../../../assets/pillars/home.webp'),
  shops: require('../../../assets/pillars/shops.webp'),
  sports: require('../../../assets/pillars/sports.webp'),
  creators: require('../../../assets/pillars/creators.webp'),
};