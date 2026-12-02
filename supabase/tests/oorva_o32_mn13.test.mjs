import { randomUUID } from 'node:crypto';
import { createHarness } from './harness.mjs';
import { as, db } from './r1-test-harness.mjs';

const { ok, scenario, finish } = createHarness();
const check = (condition, label, actual) =>
  ok(condition, `[MN-COIN-FEES-AUTH-OFF] ${label}; actual=${JSON.stringify(actual)}`);
const one = async (query, params = []) => (await db.query(query, params)).rows[0];
const errorFor = async (uid, query, params = []) => {
  try {
    await as(uid, 'authenticated', query, params);
    return '';
  } catch (error) {
    return error.message;
  }
};

async function createFixture() {
  const customer = randomUUID();
  const provider = randomUUID();
  const admin = randomUUID();
  const nonAdmin = randomUUID();
  const city = `MN13 City ${randomUUID().slice(0, 8)}`;
  const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
  const phones = [customer, provider, admin, nonAdmin].map((_, index) =>
    `+1555${String(index + 1).padStart(10, '0')}`);
  await db.query(`
    insert into auth.users (id, phone, raw_user_meta_data)
    values ($1::uuid, $5::text, '{}'::jsonb), ($2::uuid, $6::text, '{}'::jsonb),
           ($3::uuid, $7::text, '{}'::jsonb), ($4::uuid, $8::text, '{}'::jsonb)
  `, [customer, provider, admin, nonAdmin, ...phones]);
  await db.query(`insert into public.admins (user_id) values ($1::uuid)`, [admin]);
  await db.query(`
    insert into public.providers (
      id, city, base_location, kyc_status, submitted_at, admin_review_status,
      is_online, paused, suspended, created_at
    ) values (
      $1::uuid, $2::text, extensions.st_setsrid(extensions.st_makepoint(80.60, 16.50), 4326),
      'verified', now(), 'approved', true, false, false, '2026-01-01T00:00:00Z'::timestamptz
    )
  `, [provider, city]);
  const categoryId = (await one(`
    insert into public.categories (
      slug, name, pricing_mode, active, archetype, cancellation_policy, location_modes,
      min_lead_hours, max_lead_days, restricted, requires_docs
    ) values (
      $1::text, $2::text, 'quote', true, 'inspect_quote', 'standard_visit',
      array['at_customer']::text[], 0, 365, false, '{}'::text[]
    ) returning id
  `, [`mn13-${suffix}`, `MN13 Service ${suffix}`])).id;
  await db.query(`
    insert into public.category_cities (category_id, city, live, launched_at)
    values ($1::uuid, $2::text, true, now())
  `, [categoryId, city]);
  await db.query(`
    update public.app_config
       set value = coalesce(value, '{}'::jsonb) || '{"inspect_quote":true}'::jsonb
     where key = 'archetype_flags'
  `);
  const serviceId = (await one(`
    insert into public.provider_services (provider_id, category_id, visit_fee, labour_rate, active)
    values ($1::uuid, $2::uuid, 19900, 60000, true) returning id
  `, [provider, categoryId])).id;
  const addressId = (await one(`
    insert into public.addresses (user_id, label, line1, city, lat, lng)
    values ($1::uuid, 'Home', 'MN13 test address', $2::text, 16.50, 80.60) returning id
  `, [customer, city])).id;
  return { customer, provider, admin, nonAdmin, city, categoryId, serviceId, addressId };
}

async function createFeeSnapshot(fixture) {
  return (await one(`
    insert into public.bookings (
      customer_id, provider_id, category_id, provider_service_id, address_id,
      description, scheduled_at, service_window, status, visit_fee, platform_fee,
      total_amount, archetype, exclusive, session_duration_min
    ) values (
      $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid,
      'MN13 fee snapshot', '2032-02-03T10:00:00Z'::timestamptz,
      tstzrange('2032-02-03T10:00:00Z'::timestamptz, '2032-02-03T11:00:00Z'::timestamptz, '[)'),
      'requested', 19900, 2900, 22800, 'inspect_quote', true, 60
    ) returning id
  `, [
    fixture.customer, fixture.provider, fixture.categoryId, fixture.serviceId, fixture.addressId,
  ])).id;
}

await scenario('MN-COIN-FEES-AUTH-OFF preserves server money protections and stored fee snapshots', async () => {
  const fixture = await createFixture();

  const unauthorizedCalls = [
    ['coins read', 'select public.admin_get_coins_config()'],
    ['coins write', 'select public.admin_set_coins_config($1::jsonb)', ['{}']],
    ['commission read', 'select public.admin_get_commission_config()'],
    ['commission write', 'select public.admin_set_commission($1::jsonb)', ['{}']],
    ['category override read', 'select public.admin_list_commission_categories()'],
    ['category override write', 'select public.admin_set_category_commission($1::uuid, $2::int)', [fixture.categoryId, 1200]],
    ['fees read', 'select public.admin_get_platform_fees()'],
    ['fees write', 'select public.admin_set_platform_fees($1::jsonb)', ['{}']],
  ];
  const denied = [];
  for (const [label, query, params = []] of unauthorizedCalls) {
    const error = await errorFor(fixture.nonAdmin, query, params);
    denied.push({ label, denied: /admin only/i.test(error) });
  }
  check(denied.every((item) => item.denied), 'non-admin config RPC reads and writes remain denied', denied);

  const coinUpdate = {
    coin_paise: 100,
    earn_rate_bp: 100,
    per_txn_cap_paise: null,
    first_txn_bonus_paise: 1000,
    monthly_cap_paise: 100000,
    redeem_cap_bp: 1000,
    expiry_months: 6,
    pilot_budget_paise: null,
  };
  const savedCoins = (await as(fixture.admin, 'authenticated', `
    select public.admin_set_coins_config($1::jsonb) as config
  `, [JSON.stringify(coinUpdate)]))[0].config;
  check(savedCoins.coin_paise === 100
    && savedCoins.per_txn_cap_paise === null
    && savedCoins.pilot_budget_paise === null,
  'coin denomination and nullable cap/budget values retain their server meanings', savedCoins);
  const invalidCoin = await errorFor(fixture.admin, `
    select public.admin_set_coins_config($1::jsonb)
  `, [JSON.stringify({ ...coinUpdate, coin_paise: 2 })]);
  check(/coin_paise|denomination/i.test(invalidCoin), 'server still rejects unsupported coin denominations', invalidCoin);

  const currentCommission = (await as(fixture.admin, 'authenticated', `
    select public.admin_get_commission_config() as config
  `))[0].config;
  const { fixed, proposal, ...legacyConfig } = currentCommission;
  const legacySave = (await as(fixture.admin, 'authenticated', `
    select public.admin_set_commission($1::jsonb) as config
  `, [JSON.stringify(legacyConfig)]))[0].config;
  check(JSON.stringify(legacySave.fixed) === JSON.stringify(fixed)
    && JSON.stringify(legacySave.proposal) === JSON.stringify(proposal),
  'legacy commission payload omission preserves stored fixed tiers and proposal terms', {
    before: { fixed, proposal },
    after: { fixed: legacySave.fixed, proposal: legacySave.proposal },
  });

  const originalBooking = await createFeeSnapshot(fixture);
  const updatedFees = {
    inspect_quote: 3500,
    time_based_session: 3600,
    pack: 5900,
    proposal: { bp: 125, min: 10000, max: 55000 },
  };
  await as(fixture.admin, 'authenticated', `
    select public.admin_set_platform_fees($1::jsonb)
  `, [JSON.stringify(updatedFees)]);
  const invalidFeeBounds = await errorFor(fixture.admin, `
    select public.admin_set_platform_fees($1::jsonb)
  `, [JSON.stringify({
    ...updatedFees,
    proposal: { ...updatedFees.proposal, min: 60000, max: 55000 },
  })]);
  check(/platform fee values are out of range/i.test(invalidFeeBounds),
    'server still rejects proposal minimum above maximum', invalidFeeBounds);
  const savedFee = await one(`
    select platform_fee from public.bookings where id = $1::uuid
  `, [originalBooking]);
  const updatedFeeConfig = (await db.query(`
    select value from public.app_config where key = 'platform_fees'
  `)).rows[0].value;
  check(Number(savedFee.platform_fee) === 2900
    && Number(updatedFeeConfig.inspect_quote) === 3500,
  'updating current fee settings leaves the existing booking fee snapshot unchanged', {
    savedFeePaise: Number(savedFee.platform_fee),
    currentFeePaise: Number(updatedFeeConfig.inspect_quote),
  });

  await as(fixture.admin, 'authenticated', `
    select public.admin_set_feature($1::text, false::boolean)
  `, ['platform_fee_settings']);
  const disabledRead = await errorFor(fixture.admin, 'select public.admin_get_platform_fees()');
  const disabledWrite = await errorFor(fixture.admin, `
    select public.admin_set_platform_fees($1::jsonb)
  `, [JSON.stringify(updatedFees)]);
  const currentFees = (await db.query(`
    select value from public.app_config where key = 'platform_fees'
  `)).rows[0].value;
  check(/platform fee settings are turned off/i.test(disabledRead)
    && /platform fee settings are turned off/i.test(disabledWrite)
    && Number(currentFees.inspect_quote) === 3500
    && Number(savedFee.platform_fee) === 2900,
  'fee-settings OFF blocks admin controls while retaining current fee settings and old snapshots', {
    disabledRead,
    disabledWrite,
    currentFees,
    savedFeePaise: Number(savedFee.platform_fee),
  });
});

finish();
