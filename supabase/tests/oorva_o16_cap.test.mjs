import { randomUUID } from 'node:crypto';
import { createHarness } from './harness.mjs';
import { as, db } from './r1-test-harness.mjs';

const originalSafety = (await db.query(
  "select value from public.app_config where key = 'home_booking_safety'",
)).rows[0]?.value;
const originalStaffFlag = (await db.query(
  "select enabled from public.feature_flags where key = 'merchant_staff'",
)).rows[0]?.enabled;
const originalNoShowFlag = (await db.query(
  "select enabled from public.feature_flags where key = 'home_no_show_reporting'",
)).rows[0]?.enabled;
const originalArchetypeFlags = (await db.query(
  "select value from public.app_config where key = 'archetype_flags'",
)).rows[0]?.value;
const fixtures = [];
const FIXED_START = '2027-04-15T04:30:00.000Z';

const h = createHarness({
  cleanup: async () => {
    for (const fixture of fixtures.splice(0)) {
      await db.query('delete from public.payment_receipts where booking_id = $1::uuid', [fixture.booking]).catch(() => {});
      await db.query('delete from public.bookings where id = $1::uuid', [fixture.booking]).catch(() => {});
      await db.query('delete from public.business_members where owner_id = $1::uuid', [fixture.provider]).catch(() => {});
      await db.query('delete from public.providers where id = $1::uuid', [fixture.provider]).catch(() => {});
      await db.query('delete from public.category_cities where category_id = $1::uuid', [fixture.category]).catch(() => {});
      await db.query('delete from public.categories where id = $1::uuid', [fixture.category]).catch(() => {});
      await db.query('delete from public.addresses where user_id = $1::uuid', [fixture.customer]).catch(() => {});
      await db.query('delete from auth.users where id = any($1::uuid[])', [fixture.users]).catch(() => {});
    }
    if (originalSafety) {
      await db.query('update public.app_config set value = $1::jsonb where key = $2::text',
        [JSON.stringify(originalSafety), 'home_booking_safety']);
    }
    if (originalStaffFlag != null) {
      await db.query('update public.feature_flags set enabled = $1::boolean where key = $2::text',
        [originalStaffFlag, 'merchant_staff']);
    }
    if (originalNoShowFlag != null) {
      await db.query('update public.feature_flags set enabled = $1::boolean where key = $2::text',
        [originalNoShowFlag, 'home_no_show_reporting']);
    }
    if (originalArchetypeFlags) {
      await db.query('update public.app_config set value = $1::jsonb where key = $2::text',
        [JSON.stringify(originalArchetypeFlags), 'archetype_flags']);
    }
  },
});
const check = (condition, label, actual) => h.ok(condition, `${label}; actual=${JSON.stringify(actual)}`);
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const fails = async (fn) => {
  try { await fn(); return null; } catch (error) { return error?.message ?? String(error); }
};

async function readAtGrace(userId, bookingId, minutesAfterScheduled) {
  await db.exec('begin');
  try {
    await db.query(`
      update public.bookings
         set scheduled_at = now() - make_interval(mins => $2::int),
             service_window = tstzrange(
               now() - make_interval(mins => $2::int),
               now() - make_interval(mins => $2::int) + interval '2 hours',
               '[)'
             )
       where id = $1::uuid
    `, [bookingId, minutesAfterScheduled]);
    await db.query(
      "select set_config('request.jwt.claim.sub', $1::text, false)",
      [userId],
    );
    await db.exec('set role authenticated');
    const result = await db.query(
      'select public.get_service_booking_ui_state($1::uuid) as state',
      [bookingId],
    );
    await db.exec('reset role; commit');
    return result.rows;
  } catch (error) {
    await db.exec('reset role; rollback').catch(() => {});
    throw error;
  }
}

async function makeUser(label) {
  const id = randomUUID();
  const phone = `+1555${randomUUID().replace(/\D/g, '').slice(0, 10)}`;
  await db.query(
    'insert into auth.users (id, phone, raw_user_meta_data) values ($1::uuid, $2::text, $3::jsonb)',
    [id, phone, JSON.stringify({ full_name: `O16 CAP ${label}` })],
  );
  return id;
}

async function makeFixture(
  label,
  status,
  scheduledAt = FIXED_START,
  updatedAt = new Date().toISOString(),
) {
  await db.query(`
    update public.app_config
       set value = coalesce(value, '{}'::jsonb) || '{"inspect_quote":true}'::jsonb
     where key = 'archetype_flags'
  `);
  const customer = await makeUser(`${label}-customer`);
  const provider = await makeUser(`${label}-provider`);
  const manager = await makeUser(`${label}-manager`);
  const staff = await makeUser(`${label}-staff`);
  const unrelated = await makeUser(`${label}-unrelated`);
  const city = `O16 ${label} ${randomUUID()}`;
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
  `, [`o16-${randomUUID().replace(/-/g, '')}`, `O16 ${label}`])).id;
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
  `, [customer, `O16 ${label} Road`, city])).id;
  const booking = (await one(`
    insert into public.bookings (
      customer_id, provider_id, category_id, provider_service_id, address_id,
      description, scheduled_at, service_window, status, visit_fee, platform_fee,
      total_amount, archetype, booking_origin, delivery_status, delivery_due_at, updated_at
    ) values (
      $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid,
      'O16 capability fixture', $6::timestamptz,
      tstzrange($6::timestamptz, $6::timestamptz + interval '2 hours', '[)'),
      $7::public.booking_status, 0::int, 0::int, 1000::int, 'inspect_quote',
      'marketplace', 'not_applicable', null, $8::timestamptz
    ) returning id
  `, [customer, provider, category, service, address, scheduledAt, status, updatedAt])).id;
  await db.query(`
    insert into public.booking_secrets (booking_id, start_otp, end_otp)
    values ($1::uuid, '123456'::text, '654321'::text)
  `, [booking]);
  await db.query(`
    insert into public.business_members (owner_id, member_id, role, active) values
      ($1::uuid, $2::uuid, 'manager', true),
      ($1::uuid, $3::uuid, 'staff', true)
  `, [provider, manager, staff]);
  const fixture = { customer, provider, manager, staff, unrelated, category, service, address, booking,
    users: [customer, provider, manager, staff, unrelated] };
  fixtures.push(fixture);
  return fixture;
}

await h.scenario('O16-NOSHOW-BOUNDARY-AUTH-01', async () => {
  const fixture = await makeFixture('no-show', 'accepted');
  await db.query(`
    update public.feature_flags set enabled = true
     where key in ('merchant_staff', 'home_no_show_reporting')
  `);
  await db.query(
    `update public.app_config set value = '{"stalled_timeout_hours":48,"no_show_grace_minutes":30}'::jsonb
      where key = 'home_booking_safety'`,
  );
  const baseline = await one(`
    select status::text as status,
           (select count(*)::int from public.payouts p where p.booking_id = b.id) payouts
      from public.bookings b where b.id = $1::uuid
  `, [fixture.booking]);

  const exact = await readAtGrace(fixture.customer, fixture.booking, 30);
  const beforeBoundary = await readAtGrace(fixture.customer, fixture.booking, 29);
  const afterWindow = await readAtGrace(fixture.customer, fixture.booking, 31);
  const after = await as(fixture.customer, 'authenticated',
    `select public.get_service_booking_ui_state($1::uuid) as state`,
    [fixture.booking]);
  const provider = await as(fixture.provider, 'authenticated',
    `select public.get_service_booking_ui_state($1::uuid) as state`,
    [fixture.booking]);
  const manager = await as(fixture.manager, 'authenticated',
    `select public.get_service_booking_ui_state($1::uuid) as state`,
    [fixture.booking]);
  const staff = await as(fixture.staff, 'authenticated',
    `select public.get_service_booking_ui_state($1::uuid) as state`,
    [fixture.booking]);
  await db.query(
    'update public.app_config set value = $1::jsonb where key = $2::text',
    [JSON.stringify({ stalled_timeout_hours: 48, no_show_grace_minutes: 60 }), 'home_booking_safety'],
  );
  const updatedGrace = await as(fixture.customer, 'authenticated',
    `select public.get_service_booking_ui_state($1::uuid) as state`,
    [fixture.booking]);
  const scheduledAt = await one(
    'select scheduled_at from public.bookings where id = $1::uuid',
    [fixture.booking],
  );
  await db.query('update public.feature_flags set enabled = false where key = $1::text',
    ['home_no_show_reporting']);
  const off = await as(fixture.customer, 'authenticated',
    `select public.get_service_booking_ui_state($1::uuid) as state`,
    [fixture.booking]);
  const unrelated = await fails(() => as(fixture.unrelated, 'authenticated',
    `select public.get_service_booking_ui_state($1::uuid)`, [fixture.booking]));
  const anonymous = await fails(() => as(null, 'authenticated',
    `select public.get_service_booking_ui_state($1::uuid)`, [fixture.booking]));
  const staleMutation = await fails(() => as(fixture.customer, 'authenticated',
    `select public.report_no_show($1::uuid, $2::text)`, [fixture.booking, 'provider']));
  const afterRows = await one(`
    select status::text as status,
           (select count(*)::int from public.payouts p where p.booking_id = b.id) payouts
      from public.bookings b where b.id = $1::uuid
  `, [fixture.booking]);

  check(exact[0].state.can_report_no_show === false,
    'the strict grace boundary does not grant no-show reporting', exact[0].state);
  check(beforeBoundary[0].state.can_report_no_show === false,
    'no-show reporting remains unavailable before the grace boundary', beforeBoundary[0].state);
  check(afterWindow[0].state.can_report_no_show === true,
    'no-show reporting becomes available after the grace boundary', afterWindow[0].state);
  check(after[0].state.can_report_no_show === true && after[0].state.report_party === 'provider',
    'the actual customer can report the provider after the configured grace', after[0].state);
  check(provider[0].state.can_report_no_show === true && provider[0].state.report_party === 'customer',
    'the actual provider receives the inverse absent party', provider[0].state);
  check(manager[0].state.viewer_role === 'manager' && manager[0].state.can_report_no_show === false
    && staff[0].state.viewer_role === 'staff' && staff[0].state.can_report_no_show === false,
  'current business members can read but cannot exercise actual-provider authority',
  { manager: manager[0].state, staff: staff[0].state });
  check(off[0].state.can_report_no_show === false && off[0].state.no_show_reason === 'feature_off',
    'the existing no-show flag disables only the read capability', off[0].state);
  check(updatedGrace[0].state.can_report_no_show === false
    && Math.abs(
      Date.parse(updatedGrace[0].state.no_show_opens_at) - Date.parse(scheduledAt.scheduled_at) - 60 * 60 * 1000,
    ) < 1000,
  'the configured grace is read dynamically rather than copied into the client', {
    state: updatedGrace[0].state,
    scheduledAt: scheduledAt.scheduled_at,
  });
  check(/booking not found/i.test(unrelated ?? '') && /authentication required|not authenticated/i.test(anonymous ?? ''),
    'unrelated and unauthenticated callers are denied', { unrelated, anonymous });
  check(/turned off/i.test(staleMutation ?? ''),
    'the existing mutation remains independently guarded when the flag is off', { staleMutation });
  check(afterRows.status === baseline.status && afterRows.payouts === baseline.payouts,
    'capability reads do not mutate booking or payout state', { baseline, afterRows });
});

await h.scenario('O16-ENDED-BALANCE-CAPTURE-02', async () => {
  const fixture = await makeFixture('late-capture', 'closed_no_work', '2027-04-16T04:30:00.000Z');
  const quote = (await one(`
    insert into public.quotes (booking_id, version, status, is_change_order, total)
    values ($1::uuid, 1::int, 'approved_pending_payment', false, 1000::int)
    returning id
  `, [fixture.booking])).id;
  await db.query('update public.bookings set approved_quote_id = $1::uuid where id = $2::uuid',
    [quote, fixture.booking]);
  const paymentLink = `o16-link-${randomUUID()}`;
  const captureId = `o16-capture-${randomUUID()}`;
  const payment = (await one(`
    insert into public.payments (booking_id, quote_id, purpose, amount, status, razorpay_link_id)
    values ($1::uuid, $2::uuid, 'balance'::public.payment_purpose, 1000::int,
            'created'::public.payment_status, $3::text)
    returning id
  `, [fixture.booking, quote, paymentLink])).id;
  const endedCapabilities = await as(fixture.customer, 'authenticated',
    `select public.get_service_booking_ui_state($1::uuid) as state`,
    [fixture.booking]);

  const result = await one(
    'select public.record_payment_paid($1::text, $2::text, $3::int) as result',
    [paymentLink, captureId, 1000],
  );
  const after = await one(`
    select b.status::text as booking_status, q.status::text as quote_status,
           p.status::text as payment_status, p.razorpay_payment_id,
           exists (select 1 from public.refunds r where r.payment_id = p.id) as refund_queued
      from public.bookings b
      join public.quotes q on q.id = $2::uuid
      join public.payments p on p.id = $3::uuid
     where b.id = $1::uuid
  `, [fixture.booking, quote, payment]);
  check(result.result.refund === true && after.booking_status === 'closed_no_work'
    && endedCapabilities[0].state.can_pay_pending_quote === false
    && endedCapabilities[0].state.payable_quote_id === null
    && after.quote_status === 'approved_pending_payment'
    && after.payment_status === 'refund_pending' && after.razorpay_payment_id === captureId
    && after.refund_queued,
  'late balance capture stays recorded and follows the existing refund path without reopening booking or changing quote history',
  { result, after });
});

await h.scenario('O16-PREPARE-STALE-BOUNDARY-04', async () => {
  const fixture = await makeFixture('prepare-timeout', 'awaiting_payment');
  await db.query(`
    update public.app_config
       set value = '{"stalled_timeout_hours":24,"no_show_grace_minutes":30}'::jsonb
     where key = 'home_booking_safety'
  `);
  const quoteId = (await one(`
    insert into public.quotes (booking_id, version, status, is_change_order, total)
    values ($1::uuid, 1::int, 'approved_pending_payment', false, 1000::int)
    returning id
  `, [fixture.booking])).id;
  await db.query('update public.bookings set approved_quote_id = $1::uuid where id = $2::uuid',
    [quoteId, fixture.booking]);

  await db.exec('begin');
  try {
    await db.query(
      "update public.bookings set updated_at = now() - interval '24 hours' where id = $1::uuid",
      [fixture.booking],
    );
    const exactBoundary = await one(
      'select * from public.prepare_payment($1::uuid, $2::uuid)',
      [fixture.booking, fixture.customer],
    );
    const exactBoundaryState = await one(`
      select b.updated_at, now() as server_now,
             count(p.id)::int as payment_rows,
             coalesce(bool_or(p.short_url is not null or p.razorpay_link_id is not null), false) as has_link
        from public.bookings b
        left join public.payments p on p.booking_id = b.id
       where b.id = $1::uuid
       group by b.id
    `, [fixture.booking]);
    check(exactBoundary.payment_id != null
      && exactBoundary.amount === 1000
      && exactBoundary.purpose === 'balance'
      && exactBoundary.short_url === null
      && exactBoundaryState.payment_rows === 1
      && !exactBoundaryState.has_link
      && Date.parse(exactBoundaryState.server_now) - Date.parse(exactBoundaryState.updated_at) === 24 * 60 * 60 * 1000,
    'prepare_payment remains allowed at the exact configured timeout boundary without returning a link',
    { exactBoundary, exactBoundaryState });

    await db.query(`
      update public.bookings
         set updated_at = now() - interval '24 hours' - interval '1 microsecond'
       where id = $1::uuid
    `, [fixture.booking]);
    const beforeStaleAttempt = await one(`
      select count(*)::int as payment_rows,
             coalesce(bool_or(short_url is not null or razorpay_link_id is not null), false) as has_link
        from public.payments where booking_id = $1::uuid
    `, [fixture.booking]);
    await db.exec('savepoint stale_prepare');
    const staleError = await fails(() => db.query(
      'select * from public.prepare_payment($1::uuid, $2::uuid)',
      [fixture.booking, fixture.customer],
    ));
    await db.exec('rollback to savepoint stale_prepare');
    await db.exec('release savepoint stale_prepare');
    const afterStaleAttempt = await one(`
      select count(*)::int as payment_rows,
             coalesce(bool_or(short_url is not null or razorpay_link_id is not null), false) as has_link
        from public.payments where booking_id = $1::uuid
    `, [fixture.booking]);
    check(/stalled booking payment window has expired/i.test(staleError ?? '')
      && afterStaleAttempt.payment_rows === beforeStaleAttempt.payment_rows
      && afterStaleAttempt.has_link === beforeStaleAttempt.has_link,
    'stale prepare is rejected before creating a payment row or link',
    { staleError, beforeStaleAttempt, afterStaleAttempt });
    await db.exec('commit');
  } catch (error) {
    await db.exec('rollback').catch(() => {});
    throw error;
  }
});

await h.scenario('O16-PREPARE-IN-PROGRESS-05', async () => {
  const staleUpdatedAt = new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString();
  const fixture = await makeFixture('prepare-active-work', 'in_progress', FIXED_START, staleUpdatedAt);
  await db.query(`
    update public.app_config
       set value = '{"stalled_timeout_hours":24,"no_show_grace_minutes":30}'::jsonb
     where key = 'home_booking_safety'
  `);
  const quoteId = (await one(`
    insert into public.quotes (booking_id, version, status, is_change_order, total)
    values ($1::uuid, 1::int, 'approved_pending_payment', false, 1000::int)
    returning id
  `, [fixture.booking])).id;
  await db.query('update public.bookings set approved_quote_id = $1::uuid where id = $2::uuid',
    [quoteId, fixture.booking]);
  const prepared = await one(
    'select * from public.prepare_payment($1::uuid, $2::uuid)',
    [fixture.booking, fixture.customer],
  );
  const rows = await one(
    'select count(*)::int as count from public.payments where booking_id = $1::uuid',
    [fixture.booking],
  );
  check(prepared.payment_id != null && prepared.amount === 1000 && rows.count === 1,
    'in-progress booking payment preparation remains available regardless of booking age',
    { prepared, rows, staleUpdatedAt });
});

await h.scenario('O16-EXPIRY-EXACT-RECORD-ONLY-03', async () => {
  const expiring = await makeFixture(
    'expiry-current', 'awaiting_payment', '2027-04-17T04:30:00.000Z',
    new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
  );
  const alreadyClosed = await makeFixture(
    'expiry-history', 'closed_no_work', '2027-04-18T04:30:00.000Z',
    new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString(),
  );
  await db.query(`
    update public.app_config
       set value = '{"stalled_timeout_hours":24,"no_show_grace_minutes":30}'::jsonb
     where key = 'home_booking_safety'
  `);
  const currentQuote = (await one(`
    insert into public.quotes (booking_id, version, status, is_change_order, total)
    values ($1::uuid, 1::int, 'approved_pending_payment', false, 1000::int) returning id
  `, [expiring.booking])).id;
  const historicalQuote = (await one(`
    insert into public.quotes (booking_id, version, status, is_change_order, total)
    values ($1::uuid, 1::int, 'sent', false, 1000::int) returning id
  `, [alreadyClosed.booking])).id;
  const currentLink = `o16-expire-${randomUUID()}`;
  const oldLink = `o16-old-${randomUUID()}`;
  const currentPayment = (await one(`
    insert into public.payments (booking_id, quote_id, purpose, amount, status, razorpay_link_id)
    values ($1::uuid, $2::uuid, 'balance'::public.payment_purpose, 1000::int,
            'created'::public.payment_status, $3::text) returning id
  `, [expiring.booking, currentQuote, currentLink])).id;
  const oldPayment = (await one(`
    insert into public.payments (booking_id, quote_id, purpose, amount, status, razorpay_link_id)
    values ($1::uuid, $2::uuid, 'balance'::public.payment_purpose, 1000::int,
            'created'::public.payment_status, $3::text) returning id
  `, [alreadyClosed.booking, historicalQuote, oldLink])).id;
  const expiredCount = (await one('select public.expire_stalled_bookings() as count')).count;
  const current = await one(`
    select b.status::text as booking_status, q.status::text as quote_status,
           p.status::text as payment_status, p.cancel_link_pending
      from public.bookings b
      join public.quotes q on q.id = $2::uuid
      join public.payments p on p.id = $3::uuid
     where b.id = $1::uuid
  `, [expiring.booking, currentQuote, currentPayment]);
  const historical = await one(`
    select b.status::text as booking_status, q.status::text as quote_status,
           p.status::text as payment_status, p.cancel_link_pending
      from public.bookings b
      join public.quotes q on q.id = $2::uuid
      join public.payments p on p.id = $3::uuid
     where b.id = $1::uuid
  `, [alreadyClosed.booking, historicalQuote, oldPayment]);
  check(expiredCount === 1 && current.booking_status === 'closed_no_work'
    && current.quote_status === 'superseded'
    && current.payment_status === 'failed' && current.cancel_link_pending,
  'the current stalled booking safely supersedes its quote and retires its unlocked payment link',
  { expiredCount, current });
  check(historical.booking_status === 'closed_no_work' && historical.quote_status === 'sent'
    && historical.payment_status === 'created' && historical.cancel_link_pending === false,
  'expiry does not sweep or repair already-ended historical records', historical);
});

h.finish();
