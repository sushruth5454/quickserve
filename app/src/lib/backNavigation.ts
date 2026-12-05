import type { Href } from 'expo-router';

type BackNav = {
  back: () => void;
  canGoBack: () => boolean;
  replace: (href: Href) => void;
};

type DismissNav = BackNav & { dismissTo: (href: Href) => void };

/** UX-NAV-002: go back when history exists, otherwise replace with the sensible parent (deep links, refreshes). */
export function goBackOr(nav: BackNav, fallback: Href) {
  if (nav.canGoBack()) nav.back();
  else nav.replace(fallback);
}

/** Dismiss to a known parent when history exists, otherwise replace with it. */
export function dismissToOr(nav: DismissNav, target: Href) {
  if (nav.canGoBack()) nav.dismissTo(target);
  else nav.replace(target);
}
