import { randomUUID } from 'node:crypto';
import { createHarness } from './harness.mjs';
import { as, db } from './r1-test-harness.mjs';

const { ok, scenario, finish } = createHarness();
const check = (condition, label, actual) =>
  ok(condition, `${label}; actual=${JSON.stringify(actual)}`);
const one = async (query, params = []) => (await db.query(query, params)).rows[0];
const service = (query, params = []) => as(null, 'service_role', query, params);
const errorMessage = async (fn) => {
  try { await fn(); return null; } catch (error) { return error.message; }
};

let nextPhone = 1;

async function createFixture() {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
  const customer = randomUUID();
  const provider = randomUUID();
  const manager = randomUUID();
  const staff = randomUUID();
  const admin = randomUUID();
  const city = `MN01 City ${suffix}`;
  const category = randomUUID();
  const serviceId = randomUUID();
  const servicePackage = randomUUID();
  const address = randomUUID();
  const users = [customer, provider, manager, staff, admin];

  await db.query(`
    insert into auth.users (id, phone, raw_user_meta_data)
    values ${users.map((_, index) => `($${index * 2 + 1}::uuid, $${index * 2 + 2}::text, '{}'::jsonb)`).join(',')}
  `, users.flatMap((id) => [id, `+1555${String(nextPhone++).padStart(10, '0')}`]));
  await db.query(`insert into public.admins (user_id) values ($1::uuid)`, [admin]);
  await db.query(`
    insert into public.providers (
      id, city, base_location, kyc_status, submitted_at, admin_review_status,
      is_online, paused, suspended, razorpay_account_id, jobs_completed
    ) values (
      $1::uuid, $2::text, extensions.st_setsrid(extensions.st_makepoint(80.6, 16.5), 4326),
      'verified', now(), 'approved', true, false, false, $3::text, 0
    )
  `, [provider, city, `acc_mn01_${suffix}`]);
  await db.query(`
    insert into public.categories (
      id, slug, name, pricing_mode, active, archetype, intake_schema, config_version,
      max_lead_days, recurrence_allowed, allowed_frequencies, recurring_discount_bp
    ) values (
      $1::uuid, $2::text, $3::text, 'quote', true, 'time_based', '{}'::jsonb, 1,
      365, true, array['daily','alternate_days','weekly','monthly','custom']::text[], 0
    )
  `, [category, `mn01-${suffix}`, `MN01 Service ${suffix}`]);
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
  `, [serviceId, provider, category]);
  await db.query(`
    insert into public.service_packages (
      id, provider_service_id, title, description, price_type, price, price_min, price_max,
      unit, qty_min, qty_max, duration_min, active
    ) values (
      $1::uuid, $2::uuid, 'MN01 package', '', 'fixed', 20000, 20000, 20000,
      'session', 2, 2, 60, true
    )
  `, [servicePackage, serviceId]);
  await db.query(`
    insert into public.addresses (id, user_id, label, line1, city, lat, lng)
    values ($1::uuid, $2::uuid, 'Home', '1 MN01 Test Road', $3::text, 16.5, 80.6)
  `, [address, customer, city]);
  const booking = randomUUID();
  const scheduledAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();
  await db.query(`
    insert into public.bookings (
      id, customer_id, provider_id, category_id, provider_service_id, address_id,
      description, scheduled_at, service_window, status, visit_fee, platform_fee,
      total_amount, archetype, exclusive, session_duration_min, service_package_id,
      commission_bp_snapshot
    ) values (
      $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid,
      'MN01 refund fixture', $7::timestamptz,
      tstzrange($7::timestamptz, $7::timestamptz + interval '1 hour', '[)'),
      'requested', 0, 0, 20000, 'time_based', true, 60, $8::uuid, 1000
    )
  `, [booking, customer, provider, category, serviceId, address, scheduledAt, servicePackage]);

  await db.query(`
    update public.feature_flags set enabled = false where key in ('payment_receipts', 'sports')
  `);
  return { customer, provider, manager, staff, admin, booking };
}

async function createPayment(bookingId, amount, status = 'paid') {
  return (await one(`
    insert into public.payments (
      booking_id, purpose, amount, status, funding_source, razorpay_payment_id, paid_at
    ) values (
      $1::uuid, 'balance', $2::int, $3::public.payment_status, 'customer',
      $4::text, now()
    ) returning id
  `, [bookingId, amount, status, `pay_mn01_${randomUUID().replaceAll('-', '')}`])).id;
}

async function createRefund(paymentId, amount, status = 'processing') {
  return (await one(`
    insert into public.refunds (payment_id, amount, reason, status)
    values ($1::uuid, $2::int, 'MN01 refund test', $3::public.refund_status)
    returning id
  `, [paymentId, amount, status])).id;
}

async function recordSubmission(refundId, gatewayRefundId, gatewayStatus) {
  return service(
    `select public.record_refund_submission($1::uuid, $2::text, $3::text)`,
    [refundId, gatewayRefundId, gatewayStatus],
  );
}

await scenario('MN01-SUBMISSION-IS-NOT-COMPLETION', async () => {
  const fixture = await createFixture();
  const paymentId = await createPayment(fixture.booking, 20000, 'paid');
  const refundId = await createRefund(paymentId, 12500);
  const gatewayRefundId = `rfnd_mn01_${randomUUID().replaceAll('-', '')}`;

  await recordSubmission(refundId, gatewayRefundId, null);
  await recordSubmission(refundId, gatewayRefundId, 'unexpected');
  const actual = await one(`
    select r.status::text as refund_status, r.razorpay_refund_id,
           p.status::text as payment_status, b.status::text as booking_status,
           (select count(*)::int from public.notifications n
             where n.collapse_key = 'refund-completed:' || r.id::text) as completion_notifications
      from public.refunds r
      join public.payments p on p.id = r.payment_id
      join public.bookings b on b.id = p.booking_id
     where r.id = $1::uuid
  `, [refundId]);
  check(
    actual.refund_status === 'processing'
      && actual.razorpay_refund_id === gatewayRefundId
      && actual.payment_status === 'paid'
      && actual.booking_status === 'requested'
      && actual.completion_notifications === 0,
    '12,500-paise submission with no terminal proof retains processing, paid parent and no completion notice',
    actual,
  );
  const mismatch = await errorMessage(() =>
    recordSubmission(refundId, `rfnd_mismatch_${randomUUID()}`, 'processed'));
  const preservedId = await one(
    `select razorpay_refund_id from public.refunds where id = $1::uuid`,
    [refundId],
  );
  check(
    Boolean(mismatch) && preservedId.razorpay_refund_id === gatewayRefundId,
    'a mismatched gateway refund id is rejected without replacing the claimed id',
    { mismatch, preservedId },
  );
});

await scenario('MN01-PROCESSED-REPLAY-IS-IDEMPOTENT', async () => {
  const fixture = await createFixture();
  const paymentId = await createPayment(fixture.booking, 20000, 'refund_processing');
  const refundId = await createRefund(paymentId, 20000);
  const gatewayRefundId = `rfnd_mn01_${randomUUID().replaceAll('-', '')}`;

  await recordSubmission(refundId, gatewayRefundId, 'processed');
  await recordSubmission(refundId, gatewayRefundId, 'processed');
  const actual = await one(`
    select r.status::text as refund_status, p.status::text as payment_status,
           (select count(*)::int from public.financial_events e
             where e.refund_id = r.id and e.kind = 'refund_processed') as processed_events,
           (select count(*)::int from public.notifications n
             where n.collapse_key = 'refund-completed:' || r.id::text
               and n.kind = 'refund_completed') as completion_notifications,
           (select count(*)::int from public.claim_due_refunds(50) c
             where c.refund_id = r.id) as eligible_for_resubmission
      from public.refunds r
      join public.payments p on p.id = r.payment_id
     where r.id = $1::uuid
  `, [refundId]);
  check(
    actual.refund_status === 'refunded'
      && actual.payment_status === 'refunded'
      && actual.processed_events === 1
      && actual.completion_notifications === 1
      && actual.eligible_for_resubmission === 0,
    'a 20,000-paise processed child refunds its payment once and cannot be claimed for another POST',
    actual,
  );
  const flags = await one(`
    select
      (select enabled from public.feature_flags where key = 'payment_receipts') as receipts_enabled,
      (select enabled from public.feature_flags where key = 'sports') as sports_enabled
  `);
  check(
    flags.receipts_enabled === false && flags.sports_enabled === false,
    'processed refund resolution remains independent of payment_receipts and sports flags',
    flags,
  );
});

await scenario('MN01-FAILED-STATUS-IS-NOT-COMPLETION', async () => {
  const fixture = await createFixture();
  const paymentId = await createPayment(fixture.booking, 20000, 'refund_processing');
  const refundId = await createRefund(paymentId, 20000);
  const gatewayRefundId = `rfnd_mn01_${randomUUID().replaceAll('-', '')}`;

  await recordSubmission(refundId, gatewayRefundId, 'failed');
  const actual = await one(`
    select r.status::text as refund_status, r.attempts,
           p.status::text as payment_status,
           (select count(*)::int from public.notifications n
             where n.collapse_key = 'refund-completed:' || r.id::text) as completion_notifications
      from public.refunds r
      join public.payments p on p.id = r.payment_id
     where r.id = $1::uuid
  `, [refundId]);
  check(
    actual.refund_status === 'pending'
      && actual.attempts === 1
      && actual.payment_status === 'refund_pending'
      && actual.completion_notifications === 0,
    'explicit gateway failure is recorded as failed and never emits a completion notification',
    actual,
  );
});

await scenario('MN01-WORKER-RPC-IS-SERVICE-ONLY', async () => {
  const fixture = await createFixture();
  const privileges = await one(`
    select has_function_privilege('service_role', 'public.record_refund_submission(uuid,text,text)', 'execute') as service_execute,
           has_function_privilege('anon', 'public.record_refund_submission(uuid,text,text)', 'execute') as anon_execute,
           has_function_privilege('authenticated', 'public.record_refund_submission(uuid,text,text)', 'execute') as authenticated_execute
  `);
  check(
    privileges.service_execute && !privileges.anon_execute && !privileges.authenticated_execute,
    'only service_role has execute privilege on the worker RPC',
    privileges,
  );

  const clientUsers = [
    ['customer', fixture.customer],
    ['provider', fixture.provider],
    ['manager', fixture.manager],
    ['staff', fixture.staff],
    ['admin', fixture.admin],
  ];
  const denied = [];
  for (const [label, userId] of clientUsers) {
    const error = await errorMessage(() => as(
      userId,
      'authenticated',
      `select public.record_refund_submission($1::uuid, $2::text, $3::text)`,
      [randomUUID(), `rfnd_denied_${label}`, null],
    ));
    denied.push({ label, denied: Boolean(error) });
  }
  check(
    denied.every((entry) => entry.denied),
    'customer, provider, manager, staff and admin sessions cannot call the worker RPC',
    denied,
  );
});

finish();
