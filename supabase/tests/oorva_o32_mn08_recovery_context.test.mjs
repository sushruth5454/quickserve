import { randomUUID } from 'node:crypto';
import { createHarness } from './harness.mjs';
import { as, db } from './r1-test-harness.mjs';

const { ok, scenario, finish } = createHarness();
const check = (condition, label, actual) =>
  ok(condition, `${label}; actual=${JSON.stringify(actual)}`);
const one = async (query, params = []) => (await db.query(query, params)).rows[0];
const errorMessage = async (fn) => {
  try { await fn(); return null; } catch (error) { return error.message; }
};

let nextPhone = 1;
let nextBookingDay = 1;

async function createFixture() {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
  const customer = randomUUID();
  const provider = randomUUID();
  const admin = randomUUID();
  const other = randomUUID();
  const city = `Recovery ${suffix}`;
  const category = randomUUID();
  const service = randomUUID();
  const servicePackage = randomUUID();
  const address = randomUUID();
  const phone = () => `+1555${String(nextPhone++).padStart(10, '0')}`;

  await db.query(`
    insert into auth.users (id, phone, raw_user_meta_data)
    values ($1::uuid, $2::text, '{}'::jsonb),
           ($3::uuid, $4::text, '{}'::jsonb),
           ($5::uuid, $6::text, '{}'::jsonb),
           ($7::uuid, $8::text, '{}'::jsonb)
  `, [customer, phone(), provider, phone(), admin, phone(), other, phone()]);
  await db.query(`insert into public.admins (user_id) values ($1::uuid)`, [admin]);
  await db.query(`
    insert into public.providers (
      id, city, base_location, kyc_status, submitted_at, admin_review_status,
      is_online, paused, suspended, razorpay_account_id, jobs_completed
    ) values (
      $1::uuid, $2::text, extensions.st_setsrid(extensions.st_makepoint(80.6, 16.5), 4326),
      'verified', now(), 'approved', true, false, false, $3::text, 0
    )
  `, [provider, city, `acc_recovery_${suffix}`]);
  await db.query(`
    insert into public.categories (
      id, slug, name, pricing_mode, active, archetype, intake_schema, config_version,
      max_lead_days, recurrence_allowed, allowed_frequencies, recurring_discount_bp
    ) values (
      $1::uuid, $2::text, $3::text, 'quote', true, 'time_based', '{}'::jsonb, 1,
      365, true, array['daily','alternate_days','weekly','monthly','custom']::text[], 0
    )
  `, [category, `recovery-${suffix}`, `Recovery service ${suffix}`]);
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
      $1::uuid, $2::uuid, 'Recovery fixture pack', '', 'fixed', 20000, 20000, 20000,
      'session', 2, 2, 60, true
    )
  `, [servicePackage, service]);
  await db.query(`
    insert into public.addresses (id, user_id, label, line1, city, lat, lng)
    values ($1::uuid, $2::uuid, 'Home', '1 Recovery Test Road', $3::text, 16.5, 80.6)
  `, [address, customer, city]);

  return { customer, provider, admin, other, category, service, servicePackage, address, city };
}

async function createBooking(fixture) {
  const bookingId = randomUUID();
  const scheduledAt = new Date(Date.now() + (45 + nextBookingDay++) * 24 * 60 * 60 * 1000);
  scheduledAt.setUTCHours(10, 0, 0, 0);
  const slot = scheduledAt.toISOString();
  await db.query(`
    insert into public.bookings (
      id, customer_id, provider_id, category_id, provider_service_id, address_id,
      description, scheduled_at, service_window, status, visit_fee, platform_fee,
      total_amount, archetype, exclusive, session_duration_min, service_package_id,
      commission_bp_snapshot
    ) values (
      $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid,
      'MN08 recovery context fixture', $7::timestamptz,
      tstzrange($7::timestamptz, $7::timestamptz + interval '1 hour', '[)'),
      'requested', 0, 0, 20000, 'time_based', true, 60, $8::uuid, 1000
    )
  `, [
    bookingId, fixture.customer, fixture.provider, fixture.category, fixture.service,
    fixture.address, slot, fixture.servicePackage,
  ]);
  return bookingId;
}

async function createPaidPayment(bookingId) {
  return (await one(`
    insert into public.payments (
      booking_id, purpose, amount, status, funding_source, razorpay_payment_id, paid_at
    ) values (
      $1::uuid, 'balance', 20000, 'paid', 'customer', $2::text, now()
    ) returning id
  `, [bookingId, `pay_recovery_${randomUUID()}`])).id;
}

async function createPayout(fixture, bookingId, amount, status) {
  return (await one(`
    insert into public.payouts (
      booking_id, provider_id, gross, commission, gst_on_commission, amount,
      status, release_after, transferred_at
    ) values (
      $1::uuid, $2::uuid, $3::int, 1000, 180, $4::int,
      $5::public.payout_status,
      case
        when $5::public.payout_status = 'transferred' then now() - interval '1 day'
        else now() + interval '1 day'
      end,
      case when $5::public.payout_status = 'transferred' then now() else null end
    ) returning id
  `, [bookingId, fixture.provider, amount + 1180, amount, status])).id;
}

async function createTransfer(payoutId, paymentId, amount, status, gatewayStatus) {
  return (await one(`
    insert into public.payout_transfers (
      payout_id, source_payment_id, amount, status, attempts, rail, gateway_status,
      recovered_amount, transferred_at
    ) values (
      $1::uuid, $2::uuid, $3::int, $4::public.transfer_status, 1, 'route',
      $5::text, 0,
      case when $4::public.transfer_status = 'transferred' then now() else null end
    ) returning id
  `, [payoutId, paymentId, amount, status, gatewayStatus])).id;
}

async function createReceivable(fixture, bookingId, amount, recovered, status) {
  return (await one(`
    insert into public.provider_receivables (
      provider_id, booking_id, amount, recovered, reason, status, created_by
    ) values (
      $1::uuid, $2::uuid, $3::int, $4::int, 'MN08 recovery context test',
      $5::text, $6::uuid
    ) returning id
  `, [fixture.provider, bookingId, amount, recovered, status, fixture.admin])).id;
}

async function createRecovery(receivableId, transferId, amount, at) {
  return (await one(`
    insert into public.provider_receivable_recoveries (
      receivable_id, payout_transfer_id, amount, at
    ) values ($1::uuid, $2::uuid, $3::int, $4::timestamptz)
    returning id
  `, [receivableId, transferId, amount, at])).id;
}

await scenario('MN-ADMIN-RECEIVABLE-RECOVERY-CONTEXT', async () => {
  const fixture = await createFixture();
  const bookingA = await createBooking(fixture);
  const bookingB = await createBooking(fixture);
  const paymentA = await createPaidPayment(bookingA);
  const paymentB = await createPaidPayment(bookingB);
  const payoutA = await createPayout(fixture, bookingA, 10000, 'transferred');
  const payoutB = await createPayout(fixture, bookingB, 12000, 'pending');
  const transferA = await createTransfer(payoutA, paymentA, 10000, 'transferred', 'processed');
  const transferB = await createTransfer(payoutB, paymentB, 12000, 'processing', 'queued');
  const reversalId = (await one(`
    insert into public.payout_transfer_reversals (
      payout_transfer_id, recovery_key, amount, rail, status, attempts
    ) values ($1::uuid, $2::text, 700, 'route', 'reversed', 1)
    returning id
  `, [transferA, `mn08-recovery:${transferA}`])).id;

  const receivableA = await createReceivable(fixture, bookingA, 4000, 1500, 'open');
  const receivableAWithoutRows = await createReceivable(fixture, bookingA, 900, 0, 'open');
  const receivableB = await createReceivable(fixture, bookingB, 700, 200, 'open');
  const unassignedReceivable = await createReceivable(fixture, null, 300, 100, 'open');
  const recoveryA1At = '2026-10-01T10:00:00Z';
  const recoveryA2At = '2026-10-02T10:00:00Z';
  const recoveryBAt = '2026-10-03T10:00:00Z';
  const recoveryUnassignedAt = '2026-10-04T10:00:00Z';
  const recoveryA1 = await createRecovery(receivableA, transferA, 1000, recoveryA1At);
  const recoveryA2 = await createRecovery(receivableA, transferB, 500, recoveryA2At);
  const recoveryB = await createRecovery(receivableB, transferB, 200, recoveryBAt);
  const recoveryUnassigned = await createRecovery(unassignedReceivable, transferB, 100, recoveryUnassignedAt);
  await db.query(`
    update public.payout_transfers
       set recovered_amount = case
         when id = $1::uuid then 1000
         when id = $2::uuid then 800
       end
     where id in ($1::uuid, $2::uuid)
  `, [transferA, transferB]);

  const before = await one(`
    select jsonb_build_object(
      'payouts', (
        select jsonb_agg(jsonb_build_object('id', id, 'amount', amount, 'status', status) order by id)
          from public.payouts where id in ($1::uuid, $2::uuid)
      ),
      'transfers', (
        select jsonb_agg(jsonb_build_object('id', id, 'amount', amount, 'recovered_amount', recovered_amount, 'status', status) order by id)
          from public.payout_transfers where id in ($3::uuid, $4::uuid)
      ),
      'reversal', (
        select jsonb_build_object('id', id, 'amount', amount, 'status', status)
          from public.payout_transfer_reversals where id = $5::uuid
      ),
      'receivables', (
        select jsonb_agg(jsonb_build_object('id', id, 'amount', amount, 'recovered', recovered, 'status', status) order by id)
          from public.provider_receivables where id in ($6::uuid, $7::uuid, $8::uuid, $9::uuid)
      ),
      'recoveryRows', (
        select jsonb_agg(jsonb_build_object('id', id, 'receivable_id', receivable_id,
          'payout_transfer_id', payout_transfer_id, 'amount', amount, 'at', at) order by id)
          from public.provider_receivable_recoveries
         where id in ($10::bigint, $11::bigint, $12::bigint, $13::bigint)
      )
    ) as value
  `, [
    payoutA, payoutB, transferA, transferB, reversalId,
    receivableA, receivableAWithoutRows, receivableB, unassignedReceivable,
    recoveryA1, recoveryA2, recoveryB, recoveryUnassigned,
  ]);
  const details = (await as(
    fixture.admin,
    'authenticated',
    `select public.admin_get_booking($1::uuid) as value`,
    [bookingA],
  ))[0].value;
  const detailsB = (await as(
    fixture.admin,
    'authenticated',
    `select public.admin_get_booking($1::uuid) as value`,
    [bookingB],
  ))[0].value;
  const receivables = Object.fromEntries(details.receivables.map((receivable) => [receivable.id, receivable]));
  const receivablesB = Object.fromEntries(detailsB.receivables.map((receivable) => [receivable.id, receivable]));
  const rowsA = receivables[receivableA]?.recoveries ?? [];
  const recoveryA1Row = rowsA.find((recovery) => String(recovery.id) === String(recoveryA1));
  const recoveryA2Row = rowsA.find((recovery) => String(recovery.id) === String(recoveryA2));
  const recoveryBRow = receivablesB[receivableB]?.recoveries?.find(
    (recovery) => String(recovery.id) === String(recoveryB),
  );
  const actual = {
    keys: Object.keys(details).sort(),
    payoutA: details.payouts.find((payout) => payout.id === payoutA),
    reversal: details.reversals.find((reversal) => reversal.id === reversalId),
    receivableA: receivables[receivableA],
    recoveryA1Row,
    recoveryA2Row,
    recoveryBRow,
    noRecoveryRows: receivables[receivableAWithoutRows],
    unrelatedReceivablePresent: receivables[receivableB] != null,
    unassignedReceivablePresent: receivables[unassignedReceivable] != null,
  };
  check(
    details.booking?.id === bookingA
      && details.payouts.some((payout) => payout.id === payoutA && payout.amount === 10000)
      && details.transfers.some((transfer) => transfer.id === transferA && transfer.payout_id === payoutA)
      && details.reversals.some((reversal) =>
        reversal.id === reversalId && reversal.payout_transfer_id === transferA
          && reversal.amount === 700 && reversal.status === 'reversed')
      && details.payouts.length === 1
      && detailsB.payouts.some((payout) => payout.id === payoutB)
      && receivables[receivableA]?.amount === 4000
      && receivables[receivableA]?.recovered === 1500
      && receivables[receivableA]?.status === 'open'
      && recoveryA1Row?.receivable_id === receivableA
      && recoveryA1Row?.payout_transfer_id === transferA
      && recoveryA1Row?.payout_id === payoutA
      && recoveryA1Row?.amount === 1000
      && Date.parse(recoveryA1Row?.at) === Date.parse(recoveryA1At)
      && recoveryA1Row?.payout_status === 'transferred'
      && recoveryA1Row?.transfer_status === 'transferred'
      && recoveryA2Row?.receivable_id === receivableA
      && recoveryA2Row?.payout_transfer_id === transferB
      && recoveryA2Row?.payout_id === payoutB
      && recoveryA2Row?.amount === 500
      && Date.parse(recoveryA2Row?.at) === Date.parse(recoveryA2At)
      && recoveryA2Row?.payout_status === 'pending'
      && recoveryA2Row?.transfer_status === 'processing'
      && !('status' in (recoveryA2Row ?? {}))
      && !('gateway_status' in (recoveryA2Row ?? {}))
      && !('payout_booking_id' in (recoveryA2Row ?? {}))
      && rowsA.length === 2
      && !details.payments.some((payment) => payment.id === paymentB)
      && !details.payouts.some((payout) => payout.id === payoutB)
      && !details.transfers.some((transfer) => transfer.id === transferB)
      && receivables[receivableAWithoutRows]?.recoveries?.length === 0
      && receivables[receivableAWithoutRows]?.recovered === 0
      && !receivables[receivableB]
      && !receivables[unassignedReceivable]
      && !receivablesB[receivableA]
      && !receivablesB[unassignedReceivable]
      && recoveryBRow?.receivable_id === receivableB
      && recoveryBRow?.payout_transfer_id === transferB
      && recoveryBRow?.payout_id === payoutB
      && recoveryBRow?.amount === 200
      && Date.parse(recoveryBRow?.at) === Date.parse(recoveryBAt)
      && recoveryBRow?.payout_status === 'pending'
      && recoveryBRow?.transfer_status === 'processing',
    'booking recovery context follows stored recovery, receivable, transfer and payout links only',
    actual,
  );
  const after = await one(`
    select jsonb_build_object(
      'payouts', (
        select jsonb_agg(jsonb_build_object('id', id, 'amount', amount, 'status', status) order by id)
          from public.payouts where id in ($1::uuid, $2::uuid)
      ),
      'transfers', (
        select jsonb_agg(jsonb_build_object('id', id, 'amount', amount, 'recovered_amount', recovered_amount, 'status', status) order by id)
          from public.payout_transfers where id in ($3::uuid, $4::uuid)
      ),
      'reversal', (
        select jsonb_build_object('id', id, 'amount', amount, 'status', status)
          from public.payout_transfer_reversals where id = $5::uuid
      ),
      'receivables', (
        select jsonb_agg(jsonb_build_object('id', id, 'amount', amount, 'recovered', recovered, 'status', status) order by id)
          from public.provider_receivables where id in ($6::uuid, $7::uuid, $8::uuid, $9::uuid)
      ),
      'recoveryRows', (
        select jsonb_agg(jsonb_build_object('id', id, 'receivable_id', receivable_id,
          'payout_transfer_id', payout_transfer_id, 'amount', amount, 'at', at) order by id)
          from public.provider_receivable_recoveries
         where id in ($10::bigint, $11::bigint, $12::bigint, $13::bigint)
      )
    ) as value
  `, [
    payoutA, payoutB, transferA, transferB, reversalId,
    receivableA, receivableAWithoutRows, receivableB, unassignedReceivable,
    recoveryA1, recoveryA2, recoveryB, recoveryUnassigned,
  ]);
  check(
    JSON.stringify(before.value) === JSON.stringify(after.value)
      && details.payouts.find((payout) => payout.id === payoutA)?.amount === before.value.payouts.find((payout) => payout.id === payoutA).amount
      && details.reversals.find((reversal) => reversal.id === reversalId)?.amount === before.value.reversal.amount,
    'admin detail read preserves stored payout, transfer, reversal and receivable amounts and states',
    { before: before.value, after: after.value, payoutDetail: actual.payoutA, reversalDetail: actual.reversal },
  );

  const unauthorized = await errorMessage(() => as(
    fixture.other,
    'authenticated',
    `select public.admin_get_booking($1::uuid)`,
    [bookingA],
  ));
  const anonymous = await errorMessage(() => as(
    null,
    'anon',
    `select public.admin_get_booking($1::uuid)`,
    [bookingA],
  ));
  const unknownBooking = await errorMessage(() => as(
    fixture.admin,
    'authenticated',
    `select public.admin_get_booking($1::uuid)`,
    [randomUUID()],
  ));
  const noReceivableBooking = await createBooking(fixture);
  const noReceivableDetails = (await as(
    fixture.admin,
    'authenticated',
    `select public.admin_get_booking($1::uuid) as value`,
    [noReceivableBooking],
  ))[0].value;
  const hasExistingKeys = [
    'booking', 'category', 'customer', 'provider', 'address', 'events',
    'payments', 'refunds', 'payouts', 'transfers', 'reversals', 'receivables',
  ].every((key) => Object.hasOwn(details, key));
  check(
    /admin only/i.test(unauthorized ?? '')
      && anonymous != null
      && /booking not found/i.test(unknownBooking ?? '')
      && hasExistingKeys
      && Array.isArray(noReceivableDetails.receivables)
      && noReceivableDetails.receivables.length === 0,
    'existing admin authorization and response keys remain; bookings without recovery rows stay empty',
    {
      unauthorized,
      anonymous,
      unknownBooking,
      keys: Object.keys(details).sort(),
      noReceivableRows: noReceivableDetails.receivables,
    },
  );
});

finish();
