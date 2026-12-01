import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHarness } from './harness.mjs';

const { ok, scenario, finish } = createHarness();
const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(here, '..', 'migrations');
const targetMigration = '0148_o32_sv11_oorva.sql';
const migrationFiles = fs.readdirSync(migrationsDir)
  .filter((name) => /^\d{4}[a-z]?_.+\.sql$/.test(name) && Number(name.slice(0, 4)) <= 148)
  .sort((left, right) => left.localeCompare(right, 'en', { numeric: true }));
if (!migrationFiles.includes(targetMigration)) {
  throw new Error(`missing reserved O32-SV11 migration: ${targetMigration}`);
}

const migration = (file) =>
  fs.readFileSync(path.join(migrationsDir, file), 'utf8')
    .replace('create extension if not exists postgis with schema extensions;', '')
    .replaceAll('extensions.geography(Point, 4326)', 'extensions.geography')
    .replaceAll('using gist', 'using btree');

const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`
  create schema if not exists extensions;
  create type extensions.geography as (lng float8, lat float8);
  create type extensions.geometry as (lng float8, lat float8);
  create function extensions.st_makepoint(x float8, y float8) returns extensions.geography language sql immutable as $$ select row(x, y)::extensions.geography $$;
  create function extensions.st_setsrid(g extensions.geography, srid int) returns extensions.geography language sql immutable as $$ select g $$;
  create function extensions.st_distance(a extensions.geography, b extensions.geography) returns float8 language sql immutable as $$ select 1000 $$;
  create function extensions.st_dwithin(a extensions.geography, b extensions.geography, d float8) returns boolean language sql immutable as $$ select true $$;
  create function extensions.geog_to_geom(g extensions.geography) returns extensions.geometry language sql immutable as $$ select row(g.lng, g.lat)::extensions.geometry $$;
  create cast (extensions.geography as extensions.geometry) with function extensions.geog_to_geom(extensions.geography);
  create function extensions.st_x(g extensions.geometry) returns float8 language sql immutable as $$ select g.lng $$;
  create function extensions.st_y(g extensions.geometry) returns float8 language sql immutable as $$ select g.lat $$;
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public, extensions to anon, authenticated, service_role;
  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (
    instance_id uuid, id uuid primary key, aud text, role text, phone text, phone_confirmed_at timestamptz,
    raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}', created_at timestamptz, updated_at timestamptz
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  create schema storage;
  grant usage on schema storage to anon, authenticated, service_role;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant select, insert, delete on storage.objects to authenticated, anon, service_role;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
  $$;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`);

for (const file of migrationFiles) {
  try {
    await db.exec(migration(file));
  } catch (error) {
    throw new Error(`migration ${file} failed: ${error.message}`, { cause: error });
  }
}
await db.exec("set timezone = 'UTC'");

async function one(query, params = []) {
  return (await db.query(query, params)).rows[0];
}

async function as(uid, role, query, params = []) {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claim.sub', $1::text, false)`, [uid ?? '']);
  await db.exec(`set role ${role}`);
  try {
    return (await db.query(query, params)).rows;
  } finally {
    await db.exec('reset role');
  }
}

async function fails(query, params = [], uid, role = 'authenticated') {
  try {
    await as(uid, role, query, params);
    return '';
  } catch (error) {
    return error.message;
  }
}

function uuid(n) {
  return `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
}

function dateOffset(days) {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function setFees(fees) {
  await db.query(`update public.app_config set value=$1::jsonb where key='platform_fees'`, [JSON.stringify(fees)]);
}

async function createFixture(index) {
  const customer = uuid(index * 10 + 1);
  const provider = uuid(index * 10 + 2);
  const city = `O32 fee fixture ${index}`;
  await db.query(`
    insert into auth.users (id, phone, raw_user_meta_data)
    values ($1::uuid, $2::text, '{}'::jsonb), ($3::uuid, $4::text, '{}'::jsonb)
  `, [customer, `+910${index}1`, provider, `+910${index}2`]);
  await db.query(`update profiles set role_provider=true where id=$1::uuid`, [provider]);
  await db.query(`
    insert into providers (
      id, city, base_location, kyc_status, submitted_at, admin_review_status,
      is_online, paused, suspended
    ) values (
      $1::uuid, $2::text, extensions.st_setsrid(extensions.st_makepoint(80.60,16.50),4326),
      'verified', now(), 'approved', true, false, false
    )
  `, [provider, city]);

  const categories = {};
  const services = {};
  for (const archetype of ['inspect_quote', 'time_based', 'fixed']) {
    categories[archetype] = (await one(`
      insert into categories (
        slug, name, pricing_mode, active, archetype, cancellation_policy, location_modes,
        min_lead_hours, max_lead_days, restricted, requires_docs,
        recurrence_allowed, allowed_frequencies, recurring_discount_bp
      ) values (
        $1::text, $2::text, $3::public.pricing_mode, true, $4::text, $5::text,
        array['at_customer']::text[], 0, 365, false, '{}'::text[],
        true, array['daily','alternate_days','weekly','monthly','custom']::text[], 0
      ) returning id
    `, [
      `o32-${index}-${archetype}`,
      `O32 ${archetype} fixture`,
      archetype === 'fixed' ? 'fixed' : 'quote',
      archetype,
      archetype === 'fixed' ? 'fixed_flexible' : 'standard_visit',
    ])).id;
    await db.query(`
      insert into category_cities (category_id, city, live, launched_at)
      values ($1::uuid, $2::text, true, now())
    `, [categories[archetype], city]);
    services[archetype] = (await one(`
      insert into provider_services (provider_id, category_id, visit_fee, labour_rate, active)
      values ($1::uuid, $2::uuid, $3::int, 60000, true) returning id
    `, [provider, categories[archetype], archetype === 'inspect_quote' ? 19900 : 0])).id;
  }
  await db.query(`
    insert into provider_availability (provider_id, weekday, start_time, end_time)
    select $1::uuid, day, time '00:00', time '23:59' from generate_series(0,6) day
  `, [provider]);
  const addressId = (await one(`
    insert into addresses (user_id, label, line1, city, lat, lng)
    values ($1::uuid, 'Home', 'O32 test address', $2::text, 16.50, 80.60) returning id
  `, [customer, city])).id;
  const sessionPackage = (await one(`
    insert into service_packages (
      provider_service_id, title, description, price_type, price, price_min, price_max,
      unit, qty_min, qty_max, duration_min, active
    ) values (
      $1::uuid, 'O32 session pack', '', 'fixed', 60000, 60000, 60000,
      'session', 2, 10, 60, true
    ) returning id
  `, [services.time_based])).id;
  const fixedPackage = (await one(`
    insert into service_packages (
      provider_service_id, title, description, price_type, price, price_min, price_max,
      unit, qty_min, qty_max, duration_min, active
    ) values (
      $1::uuid, 'O32 fixed package', '', 'fixed', 99900, 99900, 99900,
      'job', 1, 1, 60, true
    ) returning id
  `, [services.fixed])).id;
  await db.query(`
    update public.app_config
       set value=value || '{"inspect_quote":true,"time_based":true,"fixed":true}'::jsonb
     where key='archetype_flags'
  `);
  await db.query(`
    update public.feature_flags set enabled=true where key='recurring_bookings'
  `);
  await db.query(`
    update public.feature_flags set enabled=false where key='recurring_plan_acceptance'
  `);
  return { customer, provider, city, services, addressId, sessionPackage, fixedPackage };
}

const fees = {
  inspect_quote: 3571,
  time_based_session: 4632,
  pack: 6789,
  proposal: { bp: 100, min: 9900, max: 49900 },
};
const fixture = await createFixture(14801);
await setFees(fees);
await db.query(`
  update public.app_config
     set value=jsonb_set(value, '{platform_fee_paise}', '4321'::jsonb, true)
   where key='fixed_booking'
`);

await scenario('SV-FEE-SOURCE-01 configuredInspectAndTimeFee', async () => {
  const inspectPreview = (await as(fixture.customer, 'authenticated', `
    select public.get_booking_price_preview($1::uuid, 1) as preview
  `, [fixture.services.inspect_quote]))[0].preview;
  const inspectBookingId = (await as(fixture.customer, 'authenticated', `
    select public.create_booking(
      $1::uuid, 'O32 inspect', 'O32 address', $2::text, 16.50::float8, 80.60::float8,
      $3::timestamptz, '{}'::text[]
    ) as id
  `, [fixture.services.inspect_quote, fixture.city, '2027-02-03T10:00:00+05:30']))[0].id;
  const inspectActual = await one(`select platform_fee from bookings where id=$1::uuid`, [inspectBookingId]);
  const inspectAmounts = {
    preview: Number(inspectPreview.platform_fee),
    actual: Number(inspectActual.platform_fee),
  };
  ok(inspectAmounts.preview === fees.inspect_quote
    && inspectAmounts.actual === fees.inspect_quote
    && inspectAmounts.preview === inspectAmounts.actual,
  `[SV-FEE-SOURCE-01] inspect preview matches create_booking actual amount: ${JSON.stringify(inspectAmounts)}`);

  const timePreview = (await as(fixture.customer, 'authenticated', `
    select public.get_booking_price_preview($1::uuid, 1) as preview
  `, [fixture.services.time_based]))[0].preview;
  const timeBookingId = (await as(null, 'service_role', `
    select public._create_session_booking(
      $1::uuid, $2::uuid, null::uuid, $3::timestamptz, 60::int,
      'O32 time address', $4::text, 16.50::float8, 80.60::float8,
      'O32 time fee', null::uuid, null::uuid, null::int
    ) as id
  `, [
    fixture.customer,
    fixture.services.time_based,
    '2027-02-04T10:00:00+05:30',
    fixture.city,
  ]))[0].id;
  const timeActual = await one(`
    select b.platform_fee, ps.amount as scheduled_fee
      from bookings b
      join payment_schedule ps on ps.booking_id=b.id and ps.obligation_type='platform_fee'
     where b.id=$1::uuid
  `, [timeBookingId]);
  const timeAmounts = {
    preview: Number(timePreview.platform_fee),
    actual: Number(timeActual.platform_fee),
    obligation: Number(timeActual.scheduled_fee),
  };
  ok(timeAmounts.preview === fees.time_based_session
    && timeAmounts.actual === fees.time_based_session
    && timeAmounts.obligation === fees.time_based_session
    && timeAmounts.preview === timeAmounts.actual,
  `[SV-FEE-SOURCE-01] time preview matches created booking and obligation: ${JSON.stringify(timeAmounts)}`);
});

await scenario('packPreviewMatchesWriter and fixed fee source remains unchanged', async () => {
  const packPreview = Number((await as(fixture.customer, 'authenticated', `
    select public.get_session_pack_fee() as fee
  `))[0].fee);
  const packId = (await as(fixture.customer, 'authenticated', `
    select public.purchase_session_pack($1::uuid, 3) as id
  `, [fixture.sessionPackage]))[0].id;
  const packActual = Number((await one(`
    select platform_fee from pack_purchases where id=$1::uuid
  `, [packId])).platform_fee);
  ok(packPreview === fees.pack && packActual === fees.pack && packPreview === packActual,
    `[SV-FEE-SOURCE-01] pack preview matches purchase_session_pack actual amount: ${JSON.stringify({ packPreview, packActual })}`);

  const anonymousPackFee = await fails(
    'select public.get_session_pack_fee()',
    [],
    null,
    'anon',
  );
  ok(!!anonymousPackFee, `pack fee getter rejects anonymous access: ${JSON.stringify({ anonymousPackFee })}`);

  const fixedPreview = (await as(fixture.customer, 'authenticated', `
    select public.get_booking_price_preview($1::uuid, 1) as preview
  `, [fixture.services.fixed]))[0].preview;
  const fixedBookingId = (await as(fixture.customer, 'authenticated', `
    select public.create_fixed_booking(
      $1::uuid, 1::numeric, tstzrange($2::timestamptz, $3::timestamptz, '[)'),
      $4::jsonb, '{}'::jsonb
    ) as id
  `, [
    fixture.fixedPackage,
    '2027-02-05T10:00:00+05:30',
    '2027-02-05T11:00:00+05:30',
    JSON.stringify({
      mode: 'at_customer',
      address_line: 'O32 fixed address',
      city: fixture.city,
      lat: 16.5,
      lng: 80.6,
    }),
  ]))[0].id;
  const fixedActual = Number((await one(`select platform_fee from bookings where id=$1::uuid`, [fixedBookingId])).platform_fee);
  ok(Number(fixedPreview.platform_fee) === 4321 && fixedActual === 4321,
    `fixed preview and writer still use fixed_booking config: ${JSON.stringify({
      preview: Number(fixedPreview.platform_fee),
      actual: fixedActual,
    })}`);
});

await scenario('SV-FEE-SNAPSHOT-02 preserves accepted recurring plan override and booking obligations', async () => {
  const planInput = (startDate) => ({
    provider_service_id: fixture.services.time_based,
    package_id: null,
    archetype: 'time_based',
    frequency: 'daily',
    interval_count: 1,
    weekdays: [],
    month_day: null,
    custom_dates: [],
    start_date: startDate,
    end_date: startDate,
    max_occurrences: 1,
    start_time: '10:00',
    timezone: 'Asia/Kolkata',
    duration_min: 60,
    package_qty: null,
    billing_frequency: 'per_visit',
    address_id: fixture.addressId,
    description: 'O32 fee snapshot',
  });
  const oldInput = planInput(dateOffset(5));
  const oldQuote = (await as(fixture.customer, 'authenticated', `
    select public.quote_recurring_plan($1::jsonb) as quote
  `, [JSON.stringify(oldInput)]))[0].quote;
  const oldPlanId = (await as(fixture.customer, 'authenticated', `
    select public.create_recurring_plan($1::jsonb) as id
  `, [JSON.stringify(oldInput)]))[0].id;
  const oldPlan = await one(`
    select provider_acceptance, platform_fee_paise
      from recurring_schedules where id=$1::uuid
  `, [oldPlanId]);
  const oldBookingId = (await one(`
    select id from bookings where recurring_schedule_id=$1::uuid limit 1
  `, [oldPlanId])).id;
  const oldAmountsBefore = await one(`
    select b.platform_fee, b.total_amount, sum(ps.amount)::int as scheduled_total
      from bookings b join payment_schedule ps on ps.booking_id=b.id
     where b.id=$1::uuid group by b.id
  `, [oldBookingId]);

  const nextFees = { ...fees, time_based_session: 7777, pack: 8888 };
  await setFees(nextFees);
  const oldAmountsAfter = await one(`
    select b.platform_fee, b.total_amount, sum(ps.amount)::int as scheduled_total
      from bookings b join payment_schedule ps on ps.booking_id=b.id
     where b.id=$1::uuid group by b.id
  `, [oldBookingId]);
  const newQuote = (await as(fixture.customer, 'authenticated', `
    select public.quote_recurring_plan($1::jsonb) as quote
  `, [JSON.stringify(planInput(dateOffset(8)))]))[0].quote;
  const overrideBookingId = (await as(null, 'service_role', `
    select public._create_session_booking(
      $1::uuid, $2::uuid, null::uuid, $3::timestamptz, 60::int,
      'O32 recurring address', $4::text, 16.50::float8, 80.60::float8,
      'O32 existing recurring override', null::uuid, $5::uuid, $6::int
    ) as id
  `, [
    fixture.customer,
    fixture.services.time_based,
    `${oldInput.start_date}T14:00:00+05:30`,
    fixture.city,
    oldPlanId,
    Number(oldQuote.per_visit_paise),
  ]))[0].id;
  const overrideActual = Number((await one(`
    select platform_fee from bookings where id=$1::uuid
  `, [overrideBookingId])).platform_fee);
  const newPlanId = (await as(fixture.customer, 'authenticated', `
    select public.create_recurring_plan($1::jsonb) as id
  `, [JSON.stringify(planInput(dateOffset(9)))]))[0].id;
  const newPlanFee = Number((await one(`
    select platform_fee_paise from recurring_schedules where id=$1::uuid
  `, [newPlanId])).platform_fee_paise);

  const oldAmounts = {
    quote: Number(oldQuote.platform_fee_paise),
    accepted: oldPlan.provider_acceptance,
    planFee: Number(oldPlan.platform_fee_paise),
    bookingFeeBefore: Number(oldAmountsBefore.platform_fee),
    bookingFeeAfter: Number(oldAmountsAfter.platform_fee),
    bookingTotalBefore: Number(oldAmountsBefore.total_amount),
    bookingTotalAfter: Number(oldAmountsAfter.total_amount),
    obligationBefore: Number(oldAmountsBefore.scheduled_total),
    obligationAfter: Number(oldAmountsAfter.scheduled_total),
    laterOccurrenceFee: overrideActual,
  };
  ok(oldAmounts.quote === fees.time_based_session
    && oldAmounts.accepted === 'accepted'
    && oldAmounts.planFee === fees.time_based_session
    && oldAmounts.bookingFeeBefore === oldAmounts.bookingFeeAfter
    && oldAmounts.bookingFeeAfter === fees.time_based_session
    && oldAmounts.bookingTotalBefore === oldAmounts.bookingTotalAfter
    && oldAmounts.obligationBefore === oldAmounts.obligationAfter
    && oldAmounts.laterOccurrenceFee === fees.time_based_session,
  `[SV-FEE-SNAPSHOT-02] accepted plan fee, later occurrence override, and booking obligations stay snapshotted: ${JSON.stringify(oldAmounts)}`);
  ok(Number(newQuote.platform_fee_paise) === nextFees.time_based_session
    && newPlanFee === nextFees.time_based_session,
  `[SV-FEE-SNAPSHOT-02] new quote and plan use the current configured fee: ${JSON.stringify({
    quoteFee: Number(newQuote.platform_fee_paise),
    newPlanFee,
  })}`);
});

finish();
