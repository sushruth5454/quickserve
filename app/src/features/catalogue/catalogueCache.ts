import { isPerfClientEfficiencyEnabled } from '../../lib/perfClientEfficiency';
import type { Catalogue } from './model';

export const CATALOGUE_CACHE_TTL_MS = 5 * 60 * 1000;

interface CacheEntry {
  value: Catalogue;
  expiresAt: number;
}

const entries = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<Catalogue>>();
let generation = 0;

/**
 * Returns the catalogue for a city, reusing a fresh cached copy or an in-flight request for the same city.
 * Failed loads are never cached. With the perf_client_efficiency switch OFF every call loads directly.
 */
export function loadCatalogueCached(city: string, load: () => Promise<Catalogue>, now: () => number = Date.now): Promise<Catalogue> {
  if (!isPerfClientEfficiencyEnabled()) return load();

  const cached = entries.get(city);
  if (cached && cached.expiresAt > now()) return Promise.resolve(cached.value);

  const pending = inFlight.get(city);
  if (pending) return pending;

  const startedAt = generation;
  const request: Promise<Catalogue> = load()
    .then((value) => {
      if (startedAt === generation) entries.set(city, { value, expiresAt: now() + CATALOGUE_CACHE_TTL_MS });
      return value;
    })
    .finally(() => {
      if (inFlight.get(city) === request) inFlight.delete(city);
    });
  inFlight.set(city, request);
  return request;
}

/** Drops every cached catalogue and detaches in-flight loads so their results are not stored. */
export function clearCatalogueCache(): void {
  generation += 1;
  entries.clear();
  inFlight.clear();
}
