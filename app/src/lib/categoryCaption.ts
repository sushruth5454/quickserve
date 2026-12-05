import type { Category } from './types';

/** Booking action shown under a category name in every service row, derived from the archetype. */
export function categoryActionCaption(category: Pick<Category, 'archetype'>): string {
  switch (category.archetype) {
    case 'proposal':
      return 'Compare quotes';
    case 'time_based':
      return 'Book a session';
    case 'fixed':
      return 'View packages';
    default:
      return 'Request a quote';
  }
}
