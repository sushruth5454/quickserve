// Bounded read-mix load test for the hosted Quickserve DEMO Supabase project.
// Env: SUPABASE_URL, SUPABASE_ANON_KEY, optional PERF_CUSTOMER_JWT and PERF_CUSTOMER_UID.
// Anonymous reads always run; the authenticated bookings read runs only when a customer JWT is present.
import http from 'k6/http';
import { check, sleep, fail } from 'k6';

const BASE = __ENV.SUPABASE_URL;
const ANON = __ENV.SUPABASE_ANON_KEY;
const JWT = __ENV.PERF_CUSTOMER_JWT || '';
const UID = __ENV.PERF_CUSTOMER_UID || '';
const BOOKING_SELECT =
  '*,travel_requests(distance_km,quoted_fee,status,expires_at),categories(name,slug,review_tags),providers(city,rating_avg,rating_count,profiles(full_name))';

export const options = {
  stages: [
    { duration: '30s', target: 1 },
    { duration: '2m', target: 25 },
    { duration: '2m', target: 50 },
    { duration: '30s', target: 50 },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_failed: [{ threshold: 'rate<0.05', abortOnFail: true, delayAbortEval: '60s' }],
    'http_req_duration{name:catalog}': ['p(95)<2000'],
    'http_req_duration{name:live_cities}': ['p(95)<2000'],
    'http_req_duration{name:top_rated}': ['p(95)<2000'],
    'http_req_duration{name:search}': ['p(95)<2000'],
    'http_req_duration{name:bookings}': ['p(95)<2000'],
  },
};

function headers(auth) {
  return {
    apikey: ANON,
    Authorization: `Bearer ${auth || ANON}`,
    'Content-Type': 'application/json',
  };
}

function rpc(name, body, tag, auth) {
  return http.post(`${BASE}/rest/v1/rpc/${name}`, JSON.stringify(body), {
    headers: headers(auth),
    tags: { name: tag },
    timeout: '30s',
  });
}

export function setup() {
  if (!BASE || !ANON) fail('SUPABASE_URL and SUPABASE_ANON_KEY are required');
  const res = http.post(`${BASE}/rest/v1/rpc/get_catalog`, JSON.stringify({ p_city: null }), {
    headers: headers(null),
  });
  if (res.status !== 200) fail(`get_catalog setup failed: ${res.status}`);
  const rows = res.json() || [];
  const leaf = rows.find((r) => r.slug && r.archetype) || rows[0];
  if (!leaf) fail('catalogue empty; cannot pick a category slug');
  return { slug: leaf.slug };
}

export default function (data) {
  const catalog = rpc('get_catalog', { p_city: null }, 'catalog');
  check(catalog, { 'catalog 200': (r) => r.status === 200 });
  sleep(1);

  const cities = rpc('list_live_cities', {}, 'live_cities');
  check(cities, { 'live_cities 200': (r) => r.status === 200 });
  sleep(1);

  const top = rpc('list_top_rated_public', { p_city: null, p_limit: 10 }, 'top_rated');
  check(top, { 'top_rated 200': (r) => r.status === 200 });
  sleep(1);

  const search = rpc(
    'search_providers',
    { p_category_slug: data.slug, p_sort: 'recommended', p_limit: 50, p_online_only: false },
    'search',
  );
  check(search, { 'search 200': (r) => r.status === 200 });
  sleep(1);

  if (JWT && UID) {
    const bookings = http.get(
      `${BASE}/rest/v1/bookings?select=${encodeURIComponent(BOOKING_SELECT)}&customer_id=eq.${UID}&order=created_at.desc`,
      { headers: headers(JWT), tags: { name: 'bookings' }, timeout: '30s' },
    );
    check(bookings, { 'bookings 200': (r) => r.status === 200 });
    sleep(1);
  }
}

function pick(metric, stat) {
  const m = metric && metric.values;
  return m && m[stat] !== undefined ? Math.round(m[stat] * 10) / 10 : null;
}

export function handleSummary(data) {
  const tags = ['catalog', 'live_cities', 'top_rated', 'search', 'bookings'];
  const perTag = {};
  for (const t of tags) {
    const d = data.metrics[`http_req_duration{name:${t}}`];
    const f = data.metrics[`http_req_failed{name:${t}}`];
    perTag[t] = {
      count: d ? d.values.count : 0,
      p50_ms: pick(d, 'med'),
      p95_ms: pick(d, 'p(95)'),
      max_ms: pick(d, 'max'),
      fail_rate: f ? Math.round(f.values.rate * 10000) / 100 : null,
    };
  }
  const overall = {
    http_reqs: data.metrics.http_reqs ? data.metrics.http_reqs.values.count : 0,
    rps: data.metrics.http_reqs ? Math.round(data.metrics.http_reqs.values.rate * 10) / 10 : 0,
    fail_rate_pct: data.metrics.http_req_failed
      ? Math.round(data.metrics.http_req_failed.values.rate * 10000) / 100
      : null,
    p95_ms_all: pick(data.metrics.http_req_duration, 'p(95)'),
    max_vus: data.metrics.vus_max ? data.metrics.vus_max.values.max : 0,
    authenticated: Boolean(JWT && UID),
  };
  const out = { overall, perTag };
  const text = JSON.stringify(out, null, 2);
  return {
    'perf-results/k6-summary.json': JSON.stringify(data, null, 2),
    'perf-results/k6-tags.json': text,
    stdout: `\n=== k6 overall ===\n${JSON.stringify(overall)}\n=== per endpoint ===\n${text}\n`,
  };
}
