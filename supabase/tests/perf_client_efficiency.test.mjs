import { createHarness } from './harness.mjs';
import { db, as } from './r1-test-harness.mjs';

const { ok, scenario, finish } = createHarness();

const PROVIDER = '20000000-0000-0000-0000-000000000001';
const CATEGORY = '20000000-0000-0000-0000-000000000002';
const SERVICE = '20000000-0000-0000-0000-000000000003';
const ADDRESS = '20000000-0000-0000-0000-000000000004';
const CUSTOMER_A = '10000000-0000-0000-0000-00000000000a';
const CUSTOMER_B = '10000000-0000-0000-0000-00000000000b';
const CUSTOMER_C = '10000000-0000-0000-0000-00000000000c';
const CUSTOMER_D = '10000000-0000-0000-0000-00000000000d';
const CUSTOMER_E = '10000000-0000-0000-0000-00000000000e';

// Foreign keys are not under test; replica mode skips them and triggers.
await db.exec('set session_replication_role = replica');

async function seed(customer, status, minutesAgo) {
  const { rows } = await db.query(
    `insert into public.bookings (customer_id, provider_id, category_id, provider_service_id, address_id,
       visit_fee, platform_fee, status, archetype, category_config_version, location_mode, booking_origin,
       pricing_snapshot, payment_template_snapshot, cancellation_snapshot, platform_fee_rule_snapshot,
       delivery_status, delivery_snapshot, created_at, updated_at)
     values ($1, $2, $3, $4, $5, 0, 0, $6::public.booking_status, 'inspect_quote', 1, 'at_customer', 'marketplace',
       '{"key":"perf","pricing_mode":"quote","visit_fee_paise":0}'::jsonb,
       '{"key":"visit_then_balance","version":1}'::jsonb,
       '{"key":"standard_visit","version":1,"legacy":true}'::jsonb,
       '{"key":"legacy_flat","amount_paise":0}'::jsonb,
       'not_applicable', '[]'::jsonb,
       now() - make_interval(mins => $7::int), now())
     returning id`,
    [customer, PROVIDER, CATEGORY, SERVICE, ADDRESS, status, minutesAgo],
  );
  return rows[0].id;
}

await scenario('switch perf_client_efficiency is registered and ON', async () => {
  const { rows } = await db.query(`select enabled from public.feature_flags where key = 'perf_client_efficiency'`);
  ok(rows.length === 1 && rows[0].enabled === true, `switch row exists and is enabled; rows=${JSON.stringify(rows)}`);
});

await scenario('RPC returns only the caller rows', async () => {
  const aIds = [await seed(CUSTOMER_A, 'completed', 1), await seed(CUSTOMER_A, 'requested', 2), await seed(CUSTOMER_A, 'cancelled', 3)];
  await seed(CUSTOMER_B, 'requested', 1);
  await seed(CUSTOMER_B, 'requested', 2);

  const rows = await as(CUSTOMER_A, 'authenticated', 'select id from public.list_my_bookings_page()');
  const got = rows.map((row) => row.id).sort();
  ok(got.length === aIds.length && got.every((id) => aIds.includes(id)),
    `caller A sees exactly its ${aIds.length} bookings; got=${got.length}`);
});

await scenario('active-only returns the Home active booking first, skipping pending_payment and terminal rows', async () => {
  await seed(CUSTOMER_C, 'completed', 1);
  await seed(CUSTOMER_C, 'pending_payment', 2);
  const requested = await seed(CUSTOMER_C, 'requested', 5);
  const disputed = await seed(CUSTOMER_C, 'disputed', 10);
  await seed(CUSTOMER_C, 'cancelled', 3);

  const active = await as(CUSTOMER_C, 'authenticated',
    'select id, status from public.list_my_bookings_page(true, null, null, 20)');
  ok(active.length === 2 && active[0].id === requested && active[1].id === disputed,
    `active rows are [requested, disputed] newest first; got=${JSON.stringify(active)}`);

  const home = await as(CUSTOMER_C, 'authenticated',
    'select id from public.list_my_bookings_page(true, null, null, 1)');
  ok(home.length === 1 && home[0].id === requested, `limit 1 returns the newest active booking; got=${JSON.stringify(home)}`);
});

await scenario('keyset paging returns every row once, in order, across pages', async () => {
  const seeded = [];
  for (let minutes = 1; minutes <= 45; minutes += 1) {
    seeded.push(await seed(CUSTOMER_D, 'completed', minutes));
  }

  const paged = [];
  let cursorAt = null;
  let cursorId = null;
  for (let page = 0; page < 10; page += 1) {
    const rows = await as(CUSTOMER_D, 'authenticated',
      `select id, created_at::text as cat from public.list_my_bookings_page(false, $1::timestamptz, $2::uuid, 20)`,
      [cursorAt, cursorId]);
    if (rows.length === 0) break;
    paged.push(...rows.map((row) => row.id));
    cursorAt = rows[rows.length - 1].cat;
    cursorId = rows[rows.length - 1].id;
  }
  ok(paged.length === 45 && new Set(paged).size === 45, `45 unique rows across pages; got=${paged.length}`);
  ok(JSON.stringify(paged) === JSON.stringify(seeded), 'page order matches created_at desc with no gaps');

  const clamped = await as(CUSTOMER_D, 'authenticated', 'select id from public.list_my_bookings_page(false, null, null, 0)');
  ok(clamped.length === 1, `limit 0 is clamped to 1; got=${clamped.length}`);
});

await scenario('keyset paging is stable across rows that share created_at', async () => {
  const tied = [];
  for (let i = 0; i < 3; i += 1) {
    const { rows } = await db.query(
      `insert into public.bookings (customer_id, provider_id, category_id, provider_service_id, address_id,
         visit_fee, platform_fee, status, archetype, category_config_version, location_mode, booking_origin,
         pricing_snapshot, payment_template_snapshot, cancellation_snapshot, platform_fee_rule_snapshot,
         delivery_status, delivery_snapshot, created_at, updated_at)
       values ($1, $2, $3, $4, $5, 0, 0, 'completed', 'inspect_quote', 1, 'at_customer', 'marketplace',
         '{"key":"perf","pricing_mode":"quote","visit_fee_paise":0}'::jsonb,
         '{"key":"visit_then_balance","version":1}'::jsonb,
         '{"key":"standard_visit","version":1,"legacy":true}'::jsonb,
         '{"key":"legacy_flat","amount_paise":0}'::jsonb,
         'not_applicable', '[]'::jsonb, '2025-01-01T00:00:00Z', now()) returning id`,
      [CUSTOMER_E, PROVIDER, CATEGORY, SERVICE, ADDRESS],
    );
    tied.push(rows[0].id);
  }

  const paged = [];
  let cursorAt = null;
  let cursorId = null;
  for (let page = 0; page < 5; page += 1) {
    const rows = await as(CUSTOMER_E, 'authenticated',
      `select id, created_at::text as cat from public.list_my_bookings_page(false, $1::timestamptz, $2::uuid, 1)`,
      [cursorAt, cursorId]);
    if (rows.length === 0) break;
    paged.push(...rows.map((row) => row.id));
    cursorAt = rows[0].cat;
    cursorId = rows[0].id;
  }
  ok(paged.length === 3 && new Set(paged).size === 3 && tied.every((id) => paged.includes(id)),
    `three rows with equal created_at are each returned once; got=${paged.length}`);
});

await db.exec('set session_replication_role = origin');
finish();
