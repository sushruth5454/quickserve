import { randomUUID } from 'node:crypto';
import { createHarness } from './harness.mjs';
import { as, db } from './r1-test-harness.mjs';

const { ok, scenario, finish } = createHarness();
const one = async (query, params = []) => (await db.query(query, params)).rows[0];
const check = (condition, label, actual) =>
  ok(condition, `${label}; actual=${JSON.stringify(actual)}`);

async function createActors(seed) {
  const customer = randomUUID();
  const provider = randomUUID();
  const admin = randomUUID();
  const category = randomUUID();
  const service = randomUUID();
  const servicePackage = randomUUID();
  const address = randomUUID();
  const city = `O32 payout test ${seed}`;
  const phone = `+1555${String(seed).padStart(10, '0')}`;

  await db.query(`
    insert into auth.users (id, phone, raw_user_meta_data)
    values ($1::uuid, $2::text, '{}'::jsonb),
           ($3::uuid, $4::text, '{}'::jsonb),
           ($5::uuid, $6::text, '{}'::jsonb)
  `, [customer, `${phone}1`, provider, `${phone}2`, admin, `${phone}3`]);
  await db.query(`
    insert into public.profiles (id, full_name)
    values ($1::uuid, 'O32 customer'), ($2::uuid, 'O32 provider'), ($3::uuid, 'O32 admin')
    on conflict (id) do nothing
  `, [customer, provider, admin]);
  await db.query('insert into public.admins (user_id) values ($1::uuid)', [admin]);
  await db.query(`
    insert into public.providers (
      id, city, base_location, kyc_status, submitted_at, admin_review_status,
      is_online, paused, suspended, jobs_completed, razorpay_account_id
    ) values (
      $1::uuid, $2::text, extensions.st_setsrid(extensions.st_makepoint(80.6, 16.5), 4326),
      'verified', now(), 'approved', true, false, false, 0, $3::text
    )
  `, [provider, city, `acc_o32_${seed}`]);
  await db.query(`
    insert into public.categories (
      id, slug, name, pricing_mode, active, archetype, intake_schema, config_version,
      max_lead_days, recurrence_allowed, allowed_frequencies, recurring_discount_bp
    ) values (
      $1::uuid, $2::text, 'O32 payout test', 'quote', true, 'time_based', '{}'::jsonb, 1,
      365, true, array['daily','alternate_days','weekly','monthly','custom']::text[], 0
    )
  `, [category, `o32-payout-${seed}`]);
  await db.query(`
    insert into public.category_cities (category_id, city, live, launched_at)
    values ($1::uuid, $2::text, true, now())
  `, [category, city]);
  await db.query(`
    insert into public.app_config (key, value)
    values ('archetype_flags', '{"time_based":true}'::jsonb)
    on conflict (key) do update
      set value = public.app_config.value || excluded.value
  `);
  await db.query(`
    insert into public.provider_services (id, provider_id, category_id, visit_fee, labour_rate, active)
    values ($1::uuid, $2::uuid, $3::uuid, 0, 10000, true)
  `, [service, provider, category]);
  await db.query(`
    insert into public.service_packages (
      id, provider_service_id, title, description, price_type, price, price_min, price_max,
      unit, qty_min, qty_max, duration_min, active
    ) values (
      $1::uuid, $2::uuid, 'O32 session', '', 'fixed', 20000, 20000, 20000,
      'session', 1, 1, 60, true
    )
  `, [servicePackage, service]);
  await db.query(`
    insert into public.addresses (id, user_id, label, line1, city, lat, lng)
    values ($1::uuid, $2::uuid, 'Home', '1 O32 test road', $3::text, 16.5, 80.6)
  `, [address, customer, city]);

  return { customer, provider, admin, category, service, servicePackage, address };
}

async function createPayoutFixture(seed, {
  bookingStatus = 'disputed',
  transferStatus = 'transferred',
  gatewayStatus = null,
} = {}) {
  const actors = await createActors(seed);
  const booking = randomUUID();
  const payment = randomUUID();
  const payout = randomUUID();
  const transfer = randomUUID();
  const slot = new Date(Date.UTC(2027, 2, seed + 1, 10)).toISOString();
  const releaseAfter = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  await db.query(`
    insert into public.bookings (
      id, customer_id, provider_id, category_id, provider_service_id, address_id,
      description, scheduled_at, service_window, status, visit_fee, platform_fee,
      total_amount, archetype, exclusive, session_duration_min, service_package_id,
      commission_bp_snapshot
    ) values (
      $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid,
      'O32 payout truth fixture', $7::timestamptz,
      tstzrange($7::timestamptz, $7::timestamptz + interval '1 hour', '[)'),
      $8::public.booking_status, 0, 0, 20000, 'time_based', true, 60, $9::uuid, 1180
    )
  `, [
    booking, actors.customer, actors.provider, actors.category, actors.service,
    actors.address, slot, bookingStatus, actors.servicePackage,
  ]);
  await db.query(`
    insert into public.payments (
      id, booking_id, purpose, amount, status, razorpay_payment_id, paid_at
    ) values (
      $1::uuid, $2::uuid, 'session', 20000, 'paid', $3::text, $4::timestamptz
    )
  `, [payment, booking, `gateway-o32-${seed}`, slot]);
  await db.query(`
    insert into public.payouts (
      id, booking_id, provider_id, gross, commission, gst_on_commission,
      amount, status, release_after, transferred_at
    ) values (
      $1::uuid, $2::uuid, $3::uuid, 10000, 1000, 180,
      8820, 'pending', $4::timestamptz, null
    )
  `, [payout, booking, actors.provider, releaseAfter]);
  await db.query(`
    insert into public.payout_transfers (
      id, payout_id, source_payment_id, amount, status, rail, gateway_status,
      razorpay_transfer_id, transferred_at, release_after
    ) values (
      $1::uuid, $2::uuid, $3::uuid, 8820, $4::public.transfer_status,
      'route', $5::text, $8::text,
      case when $4::public.transfer_status = 'transferred' then $6::timestamptz else null end,
      $7::timestamptz
    )
  `, [transfer, payout, payment, transferStatus, gatewayStatus, slot, releaseAfter, `trf-o32-fixture-${seed}`]);

  return { ...actors, booking, payment, payout, transfer };
}

async function assertRecordedNotification(fixture, externalTransferId) {
  const notification = await one(`
    select kind, title, body, data, collapse_key
      from public.notifications
     where user_id = $1::uuid
       and collapse_key = $2::text
  `, [fixture.provider, `payout-sent:${fixture.payout}`]);
  const state = await one(`
    select b.status::text as booking_status,
           p.amount as payout_amount,
           p.status::text as payout_status,
           t.amount as transfer_amount,
           t.status::text as transfer_status,
           t.razorpay_transfer_id,
           t.recovered_amount
      from public.bookings b
      join public.payouts p on p.booking_id = b.id
      join public.payout_transfers t on t.payout_id = p.id
     where b.id = $1::uuid
  `, [fixture.booking]);
  const expectedBody = '₹88.20 was recorded for transfer or offset. Bank confirmation is not available here.';

  check(notification?.kind === 'payout_sent'
    && notification.title === 'Transfer recorded'
    && notification.body === expectedBody
    && notification.data.url === '/earnings'
    && notification.data.booking_id === fixture.booking
    && notification.data.payout_id === fixture.payout
    && notification.data.transfer_id === fixture.transfer
    && notification.data.amount_paise === 8820
    && notification.collapse_key === `payout-sent:${fixture.payout}`,
  'payout notification keeps its contract and distinguishes a recorded transfer from bank confirmation',
  { notification, externalTransferId });
  check(state.booking_status === 'closed'
    && state.payout_amount === 8820
    && state.payout_status === 'transferred'
    && state.transfer_amount === 8820
    && state.transfer_status === 'transferred'
    && state.razorpay_transfer_id === externalTransferId,
  'complete_transfer retains its existing state and booking-close behavior',
  state);
}

async function completeQueuedReversal(fixture) {
  const [claimed] = await as(null, 'service_role', `
    select reversal_id
      from public.claim_due_transfer_reversals(20)
     where booking_id = $1::uuid
  `, [fixture.booking]);
  if (!claimed) throw new Error('expected resolve_dispute to queue a claimable transfer reversal');
  await as(null, 'service_role', `
    select public.complete_transfer_reversal($1::uuid, $2::text)
  `, [claimed.reversal_id, `reversal-o32-${fixture.booking}`]);
}

async function readStatement(fixture) {
  const [statement] = await as(fixture.provider, 'authenticated', `
    select gross, commission, gst_on_commission, reversed_amount, net, status::text as status
      from public.get_provider_statement($1::date, $2::date)
     where payout_id = $3::uuid
  `, ['2000-01-01', '2999-12-31', fixture.payout]);
  return statement;
}

await scenario('MN-PAYOUT-QUEUED-NOT-BANK', async () => {
  await db.query('update public.feature_flags set enabled = false');
  const fixture = await createPayoutFixture(31, {
    bookingStatus: 'completed',
    transferStatus: 'processing',
    gatewayStatus: 'queued',
  });
  await as(null, 'service_role', `
    select public.complete_transfer($1::uuid, $2::text)
  `, [fixture.transfer, 'trf-queued-o32-31']);
  await assertRecordedNotification(fixture, 'trf-queued-o32-31');
  const transfer = await one(`
    select rail, gateway_status
      from public.payout_transfers
     where id = $1::uuid
  `, [fixture.transfer]);
  check(transfer.rail === 'route' && transfer.gateway_status === 'queued',
    'queued gateway context remains available without asserting bank settlement',
    transfer);
  const flags = await one(`
    select count(*) filter (where enabled)::int as enabled
      from public.feature_flags
  `);
  check(flags.enabled === 0, 'MN-OFF-SAFETY: recorded-transfer copy works with all feature flags off', flags);
});

await scenario('MN-PAYOUT-NETTED-NOT-BANK', async () => {
  const fixture = await createPayoutFixture(32, {
    bookingStatus: 'completed',
    transferStatus: 'pending',
  });
  const receivable = await one(`
    insert into public.provider_receivables (provider_id, booking_id, amount, reason)
    values ($1::uuid, $2::uuid, 8820, 'O32 fully netted payout test')
    returning id
  `, [fixture.provider, fixture.booking]);
  const claimed = await as(null, 'service_role', `
    select * from public.claim_due_transfers(20)
  `);
  await assertRecordedNotification(fixture, `netted_${fixture.transfer}`);
  const recovery = await one(`
    select t.recovered_amount, t.razorpay_transfer_id,
           coalesce(sum(r.amount), 0)::int as recovered
      from public.payout_transfers t
      left join public.provider_receivable_recoveries r on r.payout_transfer_id = t.id
     where t.id = $1::uuid
     group by t.id
  `, [fixture.transfer]);
  check(claimed.length === 0
    && recovery.recovered_amount === 8820
    && recovery.recovered === 8820
    && 8820 - recovery.recovered_amount === 0
    && recovery.razorpay_transfer_id === `netted_${fixture.transfer}`,
  'fully netted claim dispatches zero paise and completes through a netted_ reference',
  {
    receivable: receivable.id,
    claimed,
    recovery,
    netDispatchPaise: 8820 - recovery.recovered_amount,
  });
});

await scenario('MN-STATEMENT-NET-CURRENT', async () => {
  const fixture = await createPayoutFixture(33);
  await as(fixture.admin, 'authenticated', `
    select public.resolve_dispute(
      $1::uuid, 'partial_refund'::public.dispute_outcome, 1000, 'O32 partial statement fixture'
    )
  `, [fixture.booking]);
  await completeQueuedReversal(fixture);
  await db.query(`
    update public.feature_flags
       set enabled = true
     where key = 'provider_earnings_statement'
  `);
  const statement = await readStatement(fixture);
  check(statement?.net === 7820
    && statement.reversed_amount === 1000
    && statement.status === 'partially_reversed',
  'resolve_dispute and complete_transfer_reversal expose current 7,820 paise and separate 1,000-paise history',
  statement);
});

await scenario('MN-STATEMENT-FULL-REVERSAL', async () => {
  const fixture = await createPayoutFixture(34);
  await as(fixture.admin, 'authenticated', `
    select public.resolve_dispute(
      $1::uuid, 'full_refund'::public.dispute_outcome, null, 'O32 full statement fixture'
    )
  `, [fixture.booking]);
  await completeQueuedReversal(fixture);
  const statement = await readStatement(fixture);
  check(statement?.net === 0
    && statement.reversed_amount === 8820
    && statement.status === 'reversed',
  'full dispute resolution and completed transfer reversal retain current zero and separate historical reversal',
  statement);
});

await db.query('update public.feature_flags set enabled = false');
finish();
