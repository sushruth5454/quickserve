import { randomUUID } from 'node:crypto';
import { createHarness } from './harness.mjs';
import { as, db } from './r1-test-harness.mjs';

const fixtures = [];
const h = createHarness({
  cleanup: async () => {
    for (const fixture of fixtures.splice(0)) {
      await db.query('delete from public.bookings where id = $1::uuid', [fixture.booking]).catch(() => {});
      await db.query('delete from public.providers where id = $1::uuid', [fixture.provider]).catch(() => {});
      await db.query('delete from public.category_cities where category_id = $1::uuid', [fixture.category]).catch(() => {});
      await db.query('delete from public.categories where id = $1::uuid', [fixture.category]).catch(() => {});
      await db.query('delete from public.addresses where id = $1::uuid', [fixture.address]).catch(() => {});
      await db.query('delete from auth.users where id = any($1::uuid[])', [fixture.users]).catch(() => {});
    }
  },
});

const check = (condition, label, actual) => h.ok(condition, `${label}; actual=${JSON.stringify(actual)}`);
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const fails = async (fn) => {
  try {
    await fn();
    return null;
  } catch (error) {
    return error?.message ?? String(error);
  }
};

async function makeUser(label) {
  const id = randomUUID();
  const phone = `+1555${randomUUID().replace(/\D/g, '').slice(0, 10)}`;
  await db.query(
    'insert into auth.users (id, phone, raw_user_meta_data) values ($1::uuid, $2::text, $3::jsonb)',
    [id, phone, JSON.stringify({ full_name: `SV13 ${label}` })],
  );
  return id;
}

async function makeFixture(label, status, totalAmount = 1000) {
  const customer = await makeUser(`${label}-customer`);
  const provider = await makeUser(`${label}-provider`);
  const city = `SV13 ${label} ${randomUUID()}`;
  await db.query(`
    insert into public.providers (
      id, city, base_location, kyc_status, submitted_at, admin_review_status,
      is_online, paused, suspended
    ) values (
      $1::uuid, $2::text, extensions.st_setsrid(extensions.st_makepoint(80.60, 16.50), 4326),
      'verified', now(), 'approved', true, false, false
    )
  `, [provider, city]);
  const category = (await one(`
    insert into public.categories (
      slug, name, pricing_mode, active, archetype, intake_schema, config_version,
      max_lead_days, min_lead_hours, requires_docs, deliverable_acceptance_hours
    ) values (
      $1::text, $2::text, 'quote', true, 'inspect_quote',
      '{}'::jsonb, 1::int, 365::int, 1::int, '{}'::text[], 72::int
    ) returning id
  `, [`sv13-${randomUUID().replace(/-/g, '')}`, `SV13 ${label}`])).id;
  await db.query(`
    insert into public.category_cities (category_id, city, live, launched_at)
    values ($1::uuid, $2::text, true, '2026-01-01T00:00:00Z'::timestamptz)
  `, [category, city]);
  const service = (await one(`
    insert into public.provider_services (provider_id, category_id, visit_fee, labour_rate, active)
    values ($1::uuid, $2::uuid, 0::int, 1000::int, true) returning id
  `, [provider, category])).id;
  const address = (await one(`
    insert into public.addresses (user_id, label, line1, city, lat, lng)
    values ($1::uuid, 'Home', $2::text, $3::text, 16.50::double precision, 80.60::double precision)
    returning id
  `, [customer, `SV13 ${label} Road`, city])).id;
  const scheduledAt = '2027-04-15T04:30:00.000Z';
  const booking = (await one(`
    insert into public.bookings (
      customer_id, provider_id, category_id, provider_service_id, address_id,
      description, scheduled_at, service_window, status, visit_fee, platform_fee,
      total_amount, archetype, booking_origin, delivery_status, delivery_due_at
    ) values (
      $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid,
      'SV13 review eligibility fixture', $6::timestamptz,
      tstzrange($6::timestamptz, $6::timestamptz + interval '2 hours', '[)'),
      $7::public.booking_status, 0::int, 0::int, $8::int, 'inspect_quote',
      'marketplace', 'not_applicable', null
    ) returning id
  `, [customer, provider, category, service, address, scheduledAt, status, totalAmount])).id;
  await db.query(`
    insert into public.booking_secrets (booking_id, start_otp, end_otp)
    values ($1::uuid, '123456'::text, '654321'::text)
  `, [booking]);
  const fixture = { customer, provider, category, service, address, booking, users: [customer, provider] };
  fixtures.push(fixture);
  return fixture;
}

async function addPaidTotal(fixture) {
  await db.query(`
    insert into public.payments (booking_id, purpose, amount, status, paid_at)
    values ($1::uuid, 'balance'::public.payment_purpose, 1000::int, 'paid'::public.payment_status, now())
  `, [fixture.booking]);
}

async function readState(userId, bookingId) {
  return (await as(userId, 'authenticated',
    'select public.get_service_booking_ui_state($1::uuid) as state',
    [bookingId]))[0].state;
}

await h.scenario('SV-REVIEW-01 paid completed and closed bookings follow the server predicate', async () => {
  const completed = await makeFixture('completed', 'completed');
  const closed = await makeFixture('closed', 'closed');
  await addPaidTotal(completed);
  await addPaidTotal(closed);

  const completedState = await readState(completed.customer, completed.booking);
  const closedState = await readState(closed.customer, closed.booking);
  check(completedState.can_review === true && completedState.review_id === null
    && completedState.review_reason === null,
  'paid completed booking is reviewable by its customer', completedState);
  check(closedState.can_review === true && closedState.review_id === null
    && closedState.review_reason === null,
  'paid closed booking remains reviewable by its customer', closedState);
});

await h.scenario('SV-REVIEW-02 unpaid and null-total bookings remain read-only', async () => {
  const unpaid = await makeFixture('unpaid', 'completed');
  const nullTotal = await makeFixture('null-total', 'completed');
  await db.query('update public.bookings set total_amount = null where id = $1::uuid', [nullTotal.booking]);

  const unpaidState = await readState(unpaid.customer, unpaid.booking);
  const nullTotalState = await readState(nullTotal.customer, nullTotal.booking);
  const unpaidSubmit = await fails(() => as(unpaid.customer, 'authenticated',
    'select public.submit_review($1::uuid, 5::int)',
    [unpaid.booking]));
  const nullTotalSubmit = await fails(() => as(nullTotal.customer, 'authenticated',
    'select public.submit_review($1::uuid, 5::int)',
    [nullTotal.booking]));
  const reviewRows = await one(
    'select count(*)::int as count from public.reviews where booking_id = any($1::uuid[])',
    [[unpaid.booking, nullTotal.booking]],
  );

  check(unpaidState.can_review === false && unpaidState.review_reason === 'booking_not_paid_in_app',
    'unpaid booking read model denies review with the server reason', unpaidState);
  check(nullTotalState.can_review === false && nullTotalState.review_reason === 'booking_not_paid_in_app',
    'null-total booking read model denies review with the server reason', nullTotalState);
  check(/only jobs paid in the app can be reviewed/i.test(unpaidSubmit ?? '')
    && /only jobs paid in the app can be reviewed/i.test(nullTotalSubmit ?? '')
    && reviewRows.count === 0,
  'submit_review rejects both unpaid cases without creating a review', { unpaidSubmit, nullTotalSubmit, reviewRows });
});

await h.scenario('SV-REVIEW-03 existing review and non-customer actors cannot submit duplicates', async () => {
  const fixture = await makeFixture('unique-role', 'completed');
  await addPaidTotal(fixture);
  const submitted = await as(fixture.customer, 'authenticated',
    'select public.submit_review($1::uuid, 5::int) as review_id',
    [fixture.booking]);
  const customerState = await readState(fixture.customer, fixture.booking);
  const providerState = await readState(fixture.provider, fixture.booking);
  const duplicateSubmit = await fails(() => as(fixture.customer, 'authenticated',
    'select public.submit_review($1::uuid, 4::int)',
    [fixture.booking]));
  const providerSubmit = await fails(() => as(fixture.provider, 'authenticated',
    'select public.submit_review($1::uuid, 5::int)',
    [fixture.booking]));
  const reviewRows = await one(
    'select count(*)::int as count from public.reviews where booking_id = $1::uuid',
    [fixture.booking],
  );

  check(customerState.can_review === false && customerState.review_id === submitted[0].review_id
    && customerState.review_reason === 'already_reviewed',
  'customer readback exposes the existing review and removes the submit action', customerState);
  check(providerState.viewer_role === 'provider_owner' && providerState.can_review === false
    && providerState.review_id === null && providerState.review_reason === 'customer_required',
  'provider readback does not expose customer review capability or review id', providerState);
  check(/already reviewed/i.test(duplicateSubmit ?? '') && /only the customer can review/i.test(providerSubmit ?? '')
    && reviewRows.count === 1,
  'locked submit contract rejects duplicate and non-customer attempts with one review row',
  { duplicateSubmit, providerSubmit, reviewRows });
});

h.finish();
