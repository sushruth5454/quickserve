import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHarness } from './harness.mjs';
import { as, db } from './r1-test-harness.mjs';

const originalProposalConfig = (await db.query(
  "select value from public.app_config where key = 'proposal'",
)).rows[0].value;
const originalArchetypeFlags = (await db.query(
  "select value from public.app_config where key = 'archetype_flags'",
)).rows[0].value;
const h = createHarness({
  cleanup: async () => {
    await db.query(
      'update public.app_config set value = $1::jsonb where key = $2::text',
      [JSON.stringify(originalProposalConfig), 'proposal'],
    );
    await db.query(
      'update public.app_config set value = $1::jsonb where key = $2::text',
      [JSON.stringify(originalArchetypeFlags), 'archetype_flags'],
    );
  },
});
const check = (condition, label, actual) => h.ok(condition, `${label}; actual=${JSON.stringify(actual)}`);
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const fails = async (fn) => {
  try { await fn(); return null; } catch (error) { return error?.message ?? String(error); }
};
const canonical = (value) => Array.isArray(value)
  ? value.map(canonical)
  : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]))
    : value;
const sameJson = (left, right) => JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
const appDir = path.dirname(fileURLToPath(import.meta.url));
const migrationPath = path.join(appDir, '..', 'migrations', '0144_o22_delivery_oorva.sql');

async function makeUser(label) {
  const id = randomUUID();
  const phone = `+1555${randomUUID().replace(/\D/g, '').slice(0, 10)}`;
  await db.query(`
    insert into auth.users (id, phone, raw_user_meta_data)
    values ($1::uuid, $2::text, '{}'::jsonb)
  `, [id, phone]);
  await db.query(
    'update public.profiles set full_name = $2::text where id = $1::uuid',
    [id, `O22 delivery ${label}`],
  );
  return id;
}

async function makeFixture(label, archetype = 'proposal') {
  const customer = await makeUser(`${label}-customer`);
  const provider = await makeUser(`${label}-provider`);
  const city = `O22 delivery ${label} City`;
  await db.query(`
    insert into public.providers (
      id, city, base_location, kyc_status, submitted_at, admin_review_status,
      is_online, paused, suspended
    ) values (
      $1::uuid, $2::text, extensions.st_setsrid(extensions.st_makepoint(80.60, 16.50), 4326),
      'verified', now(), 'approved', true, false, false
    )
  `, [provider, city]);
  const categoryId = (await one(`
    insert into public.categories (
      slug, name, pricing_mode, active, archetype, intake_schema, config_version,
      max_lead_days, min_lead_hours, requires_docs, deliverable_acceptance_hours
    ) values (
      $1::text, $2::text, 'quote', true, $3::text,
      '{"type":"object","properties":{"details":{"type":"string","minLength":2}},"required":["details"]}'::jsonb,
      1::int, 365::int, 1::int, '{}'::text[], 48::int
    ) returning id
  `, [`o22-delivery-${randomUUID().replace(/-/g, '')}`, `O22 delivery ${label}`, archetype])).id;
  await db.query(`
    insert into public.category_cities (category_id, city, live, launched_at)
    values ($1::uuid, $2::text, true, '2026-01-01T00:00:00Z'::timestamptz)
  `, [categoryId, city]);
  const serviceId = (await one(`
    insert into public.provider_services (provider_id, category_id, visit_fee, labour_rate, active)
    values ($1::uuid, $2::uuid, 0::int, 0::int, true) returning id
  `, [provider, categoryId])).id;
  const addressId = (await one(`
    insert into public.addresses (user_id, label, line1, city, lat, lng)
    values ($1::uuid, 'Venue', $2::text, $3::text, 16.50::double precision, 80.60::double precision)
    returning id
  `, [customer, `O22 ${label} Road`, city])).id;
  return { customer, provider, city, categoryId, serviceId, addressId, archetype };
}

function eventStart(day) {
  return new Date(`2027-04-${String(day).padStart(2, '0')}T10:00:00+05:30`);
}

async function createRequest(fixture, day) {
  const start = eventStart(day);
  const end = new Date(start.getTime() + 4 * 60 * 60 * 1000);
  const requestId = (await one(`
    insert into public.service_requests (
      customer_id, category_id, city, area, event_start, event_end, intake,
      budget_min, budget_max, status, expires_at
    ) values (
      $1::uuid, $2::uuid, $3::text, 'Creator area'::text, $4::timestamptz, $5::timestamptz,
      $6::jsonb, 50000::int, 200000::int, 'open'::text, $7::timestamptz
    ) returning id
  `, [
    fixture.customer, fixture.categoryId, fixture.city, start.toISOString(), end.toISOString(),
    JSON.stringify({ brief: 'A clear creator brief', details: 'Final edit for the event' }),
    new Date(end.getTime() + 24 * 60 * 60 * 1000).toISOString(),
  ])).id;
  await db.query(`
    insert into public.request_private (request_id, address_id, venue_text)
    values ($1::uuid, $2::uuid, 'O22 venue'::text)
  `, [requestId, fixture.addressId]);
  return requestId;
}

async function sendProposal(fixture, requestId, deliverables, day) {
  const start = eventStart(day);
  const validUntil = new Date(start.getTime() - 24 * 60 * 60 * 1000);
  const proposalId = (await one(`
    insert into public.proposals (
      request_id, provider_id, provider_service_id, version, status, total,
      valid_until, note, deliverables
    ) values (
      $1::uuid, $2::uuid, $3::uuid, 1::int, 'sent'::text, 100000::int,
      $4::timestamptz, 'O22 delivery proposal'::text, $5::jsonb
    ) returning id
  `, [requestId, fixture.provider, fixture.serviceId, validUntil.toISOString(), JSON.stringify(deliverables)])).id;
  await db.query(`
    insert into public.proposal_items (proposal_id, seq, kind, title, qty, unit, unit_price)
    values ($1::uuid, 1::int, 'package'::public.quote_item_kind,
            'O22 fixed creator scope'::text, 1::numeric, 'job'::text, 100000::int)
  `, [proposalId]);
  const dueRule = deliverables.some((item) => item.type.trim() !== '' && item.type !== 'revisions')
    ? 'on_delivery' : 'on_completion';
  await db.query(`
    insert into public.proposal_schedule (proposal_id, seq, label, amount, due_rule)
    values
      ($1::uuid, 1::int, 'Booking advance'::text, 25000::int, 'at_booking'::text),
      ($1::uuid, 2::int, $2::text, 75000::int, $3::text)
  `, [proposalId, dueRule === 'on_delivery' ? 'Delivery balance' : 'Completion balance', dueRule]);
  return proposalId;
}

async function makeBooking(fixture, {
  status = 'completion_requested',
  deliveryStatus = 'not_applicable',
  deliverySnapshot = [],
  deliveryLinks = [],
  submittedAt = null,
  completionRequestedAt = '2027-01-01T00:00:00Z',
  completedAt = null,
  totalAmount = 100000,
  day = 20,
} = {}) {
  return (await one(`
    insert into public.bookings (
      customer_id, provider_id, category_id, provider_service_id, address_id,
      description, scheduled_at, service_window, status, visit_fee, platform_fee, total_amount,
      archetype, delivery_status, delivery_snapshot, delivery_links,
      delivery_submitted_at, completion_requested_at, completed_at
    ) values (
      $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid,
      'O22 delivery fixture', $6::timestamptz, tstzrange($6::timestamptz, $7::timestamptz, '[)'),
      $8::public.booking_status, 0::int, 0::int, $9::int,
      $10::text, $11::text, $12::jsonb, $13::jsonb,
      $14::timestamptz, $15::timestamptz, $16::timestamptz
    ) returning id
  `, [
    fixture.customer, fixture.provider, fixture.categoryId, fixture.serviceId, fixture.addressId,
    eventStart(day).toISOString(), new Date(eventStart(day).getTime() + 2 * 60 * 60 * 1000).toISOString(),
    status, totalAmount, fixture.archetype, deliveryStatus,
    JSON.stringify(deliverySnapshot), JSON.stringify(deliveryLinks), submittedAt,
    completionRequestedAt, completedAt,
  ])).id;
}

async function addApprovedQuote(bookingId, total = 100000) {
  const quoteId = (await one(`
    insert into public.quotes (
      booking_id, version, status, is_change_order, subtotal_other, subtotal_commissionable, total, note
    ) values (
      $1::uuid, 1::int, 'approved_pending_payment', false, $2::int, $2::int, $2::int, 'O22 test quote'
    ) returning id
  `, [bookingId, total])).id;
  await db.query(
    'update public.bookings set approved_quote_id = $1::uuid where id = $2::uuid',
    [quoteId, bookingId],
  );
  return quoteId;
}

async function addDemoPayment(bookingId, quoteId, amount = 100000) {
  await db.query(`
    insert into public.payments (
      booking_id, quote_id, purpose, amount, status, razorpay_payment_id, paid_at
    ) values (
      $1::uuid, $2::uuid, 'balance'::public.payment_purpose, $3::int, 'paid'::public.payment_status,
      $4::text, now()
    )
  `, [bookingId, quoteId, amount, `pay_demo_${randomUUID().replace(/-/g, '')}`]);
}

async function addSessionPayment(bookingId) {
  const scheduleId = (await one(`
    insert into public.payment_schedule (
      booking_id, seq, obligation_type, label, amount, due_rule, status, purpose, obligation_kind
    ) values (
      $1::uuid, 1::int, 'service'::text, 'Session service'::text, 100000::int,
      'at_booking'::text, 'paid'::text, 'session'::text, 'service'::text
    ) returning id
  `, [bookingId])).id;
  await db.query(`
    insert into public.payments (
      booking_id, schedule_id, purpose, amount, status, razorpay_payment_id, paid_at
    ) values (
      $1::uuid, $2::uuid, 'session'::public.payment_purpose, 100000::int,
      'paid'::public.payment_status, $3::text, '2026-10-01T00:00:00Z'::timestamptz
    )
  `, [bookingId, scheduleId, `pay_demo_o22_session_${randomUUID().replace(/-/g, '')}`]);
}

async function addEndOtp(bookingId, endOtp = '654321') {
  await db.query(`
    insert into public.booking_secrets (booking_id, start_otp, end_otp, end_attempts)
    values ($1::uuid, '123456', $2::text, 0::int)
  `, [bookingId, endOtp]);
}

async function seedLegacyBooking(label, options) {
  const fixture = await makeFixture(label);
  const bookingId = await makeBooking(fixture, options);
  return { ...fixture, bookingId };
}

await h.scenario('SV-PROPOSAL-NODELIVERY-01 acceptance-treats-revisions-only-metadata-as-no-delivery-and-keeps-fee-guards', async () => {
  const fixture = await makeFixture('accept-revisions');
  const requestId = await createRequest(fixture, 10);
  const deliverables = [{ type: 'revisions', qty: 2, spec: 'Revision rounds' }];
  const proposalId = await sendProposal(fixture, requestId, deliverables, 10);
  const proposalBefore = await one(`
    select deliverables, pricing_snapshot, payment_snapshot, total
      from public.proposals where id = $1::uuid
  `, [proposalId]);
  const mismatch = await fails(() => as(fixture.customer, 'authenticated', `
    select public.accept_proposal($1::uuid, $2::uuid, $3::int, $4::int)
  `, [proposalId, fixture.addressId, 1, 25000]));
  const beforeAcceptCount = await one(
    'select count(*)::int as count from public.bookings where proposal_id = $1::uuid',
    [proposalId],
  );
  const bookingId = (await as(fixture.customer, 'authenticated', `
    select public.accept_proposal($1::uuid, $2::uuid) as id
  `, [proposalId, fixture.addressId]))[0].id;
  const booking = await one(`
    select delivery_status, delivery_snapshot, pricing_snapshot, payment_template_snapshot,
           total_amount, platform_fee, revisions_allowed, revisions_used
      from public.bookings where id = $1::uuid
  `, [bookingId]);
  const obligations = (await db.query(`
    select label, amount, due_rule, due_at, status, purpose, obligation_kind
      from public.payment_schedule where booking_id = $1::uuid order by seq
  `, [bookingId])).rows;
  check(/fee preview changed/i.test(mismatch ?? '') && beforeAcceptCount.count === 0,
    'a stale client fee preview is rejected before booking creation', { mismatch, beforeAcceptCount });
  check(booking.delivery_status === 'not_applicable'
    && sameJson(booking.delivery_snapshot, proposalBefore.deliverables)
    && sameJson(booking.pricing_snapshot, proposalBefore.pricing_snapshot)
    && sameJson(booking.payment_template_snapshot, proposalBefore.payment_snapshot)
    && booking.total_amount === proposalBefore.total + booking.platform_fee
    && booking.revisions_allowed === 2 && booking.revisions_used === 0
    && obligations.some((row) => row.due_rule === 'on_completion' && row.amount === 75000
      && row.status === 'upcoming' && row.due_at === null)
    && obligations.some((row) => row.obligation_kind === 'platform_fee' && row.amount === booking.platform_fee),
  'revisions-only acceptance preserves snapshots, revision terms, amounts, and fee obligations without delivery gating',
  { booking, proposalBefore, obligations });

  await db.query('update public.bookings set status = $1::public.booking_status where id = $2::uuid',
    ['in_progress', bookingId]);
  const wrongActor = await fails(() => as(fixture.customer, 'authenticated',
    'select public.request_completion($1::uuid)', [bookingId]));
  await as(fixture.provider, 'authenticated', 'select public.request_completion($1::uuid)', [bookingId]);
  const completionObligation = await one(`
    select id, status, amount, due_at, reminded_at, due_rule
      from public.payment_schedule where booking_id = $1::uuid and due_rule = 'on_completion'
  `, [bookingId]);
  const dueNotice = await one(`
    select kind, user_id, collapse_key, data
      from public.notifications where booking_id = $1::uuid and kind = 'milestone_due'
  `, [bookingId]);
  const completionState = await one(`
    select status::text as status, delivery_status, delivery_snapshot, total_amount, platform_fee
      from public.bookings where id = $1::uuid
  `, [bookingId]);
  check(/only the provider/i.test(wrongActor ?? '')
    && completionState.status === 'completion_requested'
    && completionState.delivery_status === 'not_applicable'
    && sameJson(completionState.delivery_snapshot, proposalBefore.deliverables)
    && completionState.total_amount === booking.total_amount
    && completionState.platform_fee === booking.platform_fee
    && completionObligation.status === 'due' && completionObligation.amount === 75000
    && completionObligation.due_rule === 'on_completion'
    && completionObligation.due_at !== null && completionObligation.reminded_at !== null
    && dueNotice.kind === 'milestone_due' && dueNotice.user_id === fixture.customer
    && dueNotice.data.schedule_id === completionObligation.id,
  'revisions-only work can request generic completion, due the existing on_completion milestone, and notify only the customer',
  { wrongActor, completionState, completionObligation, dueNotice });
});

await h.scenario('SV-PROPOSAL-DELIVERY-02 acceptance-keeps-real-deliverables-in-the-delivery-flow', async () => {
  const fixture = await makeFixture('accept-real-delivery');
  const requestId = await createRequest(fixture, 12);
  const deliverables = [
    { type: 'edited_reel', qty: 1, spec: 'Final edit' },
    { type: 'revisions', qty: 2, spec: 'Revision rounds' },
  ];
  const proposalId = await sendProposal(fixture, requestId, deliverables, 12);
  const bookingId = (await as(fixture.customer, 'authenticated', `
    select public.accept_proposal($1::uuid, $2::uuid) as id
  `, [proposalId, fixture.addressId]))[0].id;
  const accepted = await one(`
    select delivery_status, delivery_snapshot, revisions_allowed, revisions_used
      from public.bookings where id = $1::uuid
  `, [bookingId]);
  await db.query(
    "update public.bookings set status = 'in_progress' where id = $1::uuid",
    [bookingId],
  );
  await db.query(`
    update public.payment_schedule set status = 'paid'
     where booking_id = $1::uuid and due_rule = 'at_booking'
  `, [bookingId]);
  const genericRequestError = await fails(() => as(fixture.provider, 'authenticated',
    'select public.request_completion($1::uuid)', [bookingId]));
  const wrongRole = await fails(() => as(fixture.customer, 'authenticated',
    'select public.begin_delivery($1::uuid)', [bookingId]));
  await as(fixture.provider, 'authenticated',
    'select public.begin_delivery($1::uuid)', [bookingId]);
  const submittedLinks = [{ title: 'Final edit', url: 'https://example.test/final-edit' }];
  await as(fixture.provider, 'authenticated', `
    select public.submit_delivery($1::uuid, $2::jsonb)
  `, [bookingId, JSON.stringify(submittedLinks)]);
  const submitted = await one(`
    select status::text as status, delivery_status, delivery_links, delivery_submitted_at,
           revisions_allowed, revisions_used
      from public.bookings where id = $1::uuid
  `, [bookingId]);
  const earlyAcceptanceError = await fails(() => as(fixture.customer, 'authenticated',
    'select public.accept_delivery($1::uuid)', [bookingId]));
  const quoteId = (await one(
    'select approved_quote_id from public.bookings where id = $1::uuid',
    [bookingId],
  )).approved_quote_id;
  await addDemoPayment(bookingId, quoteId);
  await db.query(`
    update public.payment_schedule
       set status = 'paid', paid_at = now()
     where booking_id = $1::uuid
  `, [bookingId]);
  await as(fixture.customer, 'authenticated',
    'select public.accept_delivery($1::uuid)', [bookingId]);
  const completed = await one(`
    select status::text as status, delivery_status, delivery_accepted_at, completed_at,
           delivery_links, revisions_allowed, revisions_used
      from public.bookings where id = $1::uuid
  `, [bookingId]);
  check(accepted.delivery_status === 'pending' && sameJson(accepted.delivery_snapshot, deliverables)
    && accepted.revisions_allowed === 2 && accepted.revisions_used === 0
    && /submit deliverables instead/i.test(genericRequestError ?? '')
    && /only the provider/i.test(wrongRole ?? '')
    && submitted.status === 'completion_requested' && submitted.delivery_status === 'submitted'
    && sameJson(submitted.delivery_links, submittedLinks) && submitted.delivery_submitted_at !== null
    && submitted.revisions_allowed === 2 && submitted.revisions_used === 0
    && /all milestones must be paid/i.test(earlyAcceptanceError ?? '')
    && completed.status === 'completed' && completed.delivery_status === 'accepted'
    && completed.delivery_accepted_at !== null && completed.completed_at !== null
    && sameJson(completed.delivery_links, submittedLinks)
    && completed.revisions_allowed === 2 && completed.revisions_used === 0,
  'real work follows delivery submission/review, all-paid acceptance, and preserves revision counters',
  { accepted, genericRequestError, wrongRole, submitted, earlyAcceptanceError, completed });
});

await h.scenario('SV-PROPOSAL-LEGACY-03 legacy-correction-is-narrow-preserves-snapshots-and-is-idempotent', async () => {
  const revisionsOnly = [{ type: 'revisions', qty: 2, spec: 'Revision rounds' }];
  const paddedRevisionsOnly = [{ type: ' revisions ', qty: 2, spec: 'Revision rounds' }];
  const tabPaddedRevisionsOnly = [{ type: '\trevisions\t', qty: 2, spec: 'Revision rounds' }];
  const mixed = [
    { type: 'edited_reel', qty: 1, spec: 'Final edit' },
    { type: 'revisions', qty: 2, spec: 'Revision rounds' },
  ];
  const confirmed = await seedLegacyBooking('legacy-confirmed', {
    status: 'confirmed', deliveryStatus: 'pending', deliverySnapshot: revisionsOnly, day: 14,
  });
  const inProgress = await seedLegacyBooking('legacy-in-progress', {
    status: 'in_progress', deliveryStatus: 'pending', deliverySnapshot: revisionsOnly, day: 15,
  });
  const deliveryPending = await seedLegacyBooking('legacy-delivery-pending', {
    status: 'delivery_pending', deliveryStatus: 'pending', deliverySnapshot: revisionsOnly, day: 16,
  });
  const submitted = await seedLegacyBooking('legacy-submitted', {
    status: 'completion_requested', deliveryStatus: 'submitted', deliverySnapshot: revisionsOnly,
    deliveryLinks: [{ title: 'Submitted edit', url: 'https://example.test/submitted-edit' }],
    submittedAt: '2027-04-01T00:00:00Z', day: 17,
  });
  await db.query(`
    insert into public.payment_schedule (
      booking_id, seq, obligation_type, label, amount, due_rule, due_at, status, purpose, obligation_kind, reminded_at
    ) values (
      $1::uuid, 1::int, 'service'::text, 'Completion balance', 75000::int, 'on_completion', null,
      'upcoming', 'final'::text, 'service'::text, null
    )
  `, [submitted.bookingId]);
  const realWork = await seedLegacyBooking('legacy-real-work', {
    status: 'confirmed', deliveryStatus: 'pending', deliverySnapshot: mixed, day: 18,
  });
  const submittedRealWork = await seedLegacyBooking('legacy-submitted-real-work', {
    status: 'completion_requested', deliveryStatus: 'submitted', deliverySnapshot: mixed,
    deliveryLinks: [{ title: 'Submitted edit', url: 'https://example.test/real-edit' }],
    submittedAt: '2027-04-01T00:00:00Z', day: 19,
  });
  await db.query(`
    insert into public.payment_schedule (
      booking_id, seq, obligation_type, label, amount, due_rule, due_at, status, purpose, obligation_kind, reminded_at
    ) values (
      $1::uuid, 1::int, 'service'::text, 'Completion balance', 75000::int, 'on_completion', null,
      'upcoming', 'final'::text, 'service'::text, null
    )
  `, [submittedRealWork.bookingId]);
  const ended = await seedLegacyBooking('legacy-ended', {
    status: 'completed', deliveryStatus: 'pending', deliverySnapshot: revisionsOnly,
    completedAt: '2027-04-01T00:00:00Z', day: 20,
  });
  const disputed = await seedLegacyBooking('legacy-disputed', {
    status: 'disputed', deliveryStatus: 'pending', deliverySnapshot: revisionsOnly, day: 21,
  });
  const cancelled = await seedLegacyBooking('legacy-cancelled', {
    status: 'cancelled', deliveryStatus: 'pending', deliverySnapshot: revisionsOnly, day: 22,
  });
  const paddedActive = await seedLegacyBooking('legacy-padded-active', {
    status: 'confirmed', deliveryStatus: 'pending', deliverySnapshot: paddedRevisionsOnly, day: 23,
  });
  const paddedDeliveryPending = await seedLegacyBooking('legacy-padded-delivery-pending', {
    status: 'delivery_pending', deliveryStatus: 'pending', deliverySnapshot: paddedRevisionsOnly, day: 24,
  });
  const paddedSubmitted = await seedLegacyBooking('legacy-padded-submitted', {
    status: 'completion_requested', deliveryStatus: 'submitted', deliverySnapshot: paddedRevisionsOnly,
    deliveryLinks: [{ title: 'Submitted edit', url: 'https://example.test/padded-submitted-edit' }],
    submittedAt: '2027-04-01T00:00:00Z', day: 25,
  });
  await db.query(`
    insert into public.payment_schedule (
      booking_id, seq, obligation_type, label, amount, due_rule, due_at, status, purpose, obligation_kind, reminded_at
    ) values (
      $1::uuid, 1::int, 'service'::text, 'Completion balance', 75000::int, 'on_completion', null,
      'upcoming', 'final'::text, 'service'::text, null
    )
  `, [paddedSubmitted.bookingId]);
  const tabPaddedActive = await seedLegacyBooking('legacy-tab-padded-active', {
    status: 'confirmed', deliveryStatus: 'pending', deliverySnapshot: tabPaddedRevisionsOnly, day: 26,
  });
  const tabPaddedDeliveryPending = await seedLegacyBooking('legacy-tab-padded-delivery-pending', {
    status: 'delivery_pending', deliveryStatus: 'pending', deliverySnapshot: tabPaddedRevisionsOnly, day: 27,
  });
  const tabPaddedSubmitted = await seedLegacyBooking('legacy-tab-padded-submitted', {
    status: 'completion_requested', deliveryStatus: 'submitted', deliverySnapshot: tabPaddedRevisionsOnly,
    deliveryLinks: [{ title: 'Submitted edit', url: 'https://example.test/tab-padded-submitted-edit' }],
    submittedAt: '2027-04-01T00:00:00Z', day: 28,
  });
  await db.query(`
    insert into public.payment_schedule (
      booking_id, seq, obligation_type, label, amount, due_rule, due_at, status, purpose, obligation_kind, reminded_at
    ) values (
      $1::uuid, 1::int, 'service'::text, 'Completion balance', 75000::int, 'on_completion', null,
      'upcoming', 'final'::text, 'service'::text, null
    )
  `, [tabPaddedSubmitted.bookingId]);
  const before = {};
  for (const row of [
    confirmed, inProgress, deliveryPending, submitted, realWork, submittedRealWork, ended, disputed, cancelled,
    paddedActive, paddedDeliveryPending, paddedSubmitted,
    tabPaddedActive, tabPaddedDeliveryPending, tabPaddedSubmitted,
  ]) {
    before[row.bookingId] = await one(`
      select delivery_snapshot, delivery_links, total_amount, platform_fee
        from public.bookings where id = $1::uuid
    `, [row.bookingId]);
  }

  await db.exec(fs.readFileSync(migrationPath, 'utf8'));

  const correctedConfirmed = await one(`
    select status::text as status, delivery_status, delivery_snapshot, delivery_links,
           total_amount, platform_fee
      from public.bookings where id = $1::uuid
  `, [confirmed.bookingId]);
  const correctedInProgress = await one(`
    select status::text as status, delivery_status from public.bookings where id = $1::uuid
  `, [inProgress.bookingId]);
  const correctedDeliveryPending = await one(`
    select status::text as status, delivery_status, delivery_snapshot, delivery_links,
           total_amount, platform_fee
      from public.bookings where id = $1::uuid
  `, [deliveryPending.bookingId]);
  const correctedSubmitted = await one(`
    select status::text as status, delivery_status, delivery_snapshot, delivery_links,
           delivery_submitted_at, delivery_accepted_at, total_amount, platform_fee
      from public.bookings where id = $1::uuid
  `, [submitted.bookingId]);
  const paddedActiveState = await one(`
    select status::text as status, delivery_status, delivery_snapshot
      from public.bookings where id = $1::uuid
  `, [paddedActive.bookingId]);
  const paddedDeliveryPendingState = await one(`
    select status::text as status, delivery_status, delivery_snapshot
      from public.bookings where id = $1::uuid
  `, [paddedDeliveryPending.bookingId]);
  const paddedSubmittedState = await one(`
    select status::text as status, delivery_status, delivery_snapshot, delivery_links
      from public.bookings where id = $1::uuid
  `, [paddedSubmitted.bookingId]);
  const paddedObligation = await one(`
    select id, status, amount, due_rule from public.payment_schedule where booking_id = $1::uuid
  `, [paddedSubmitted.bookingId]);
  const paddedNotification = await one(`
    select kind, user_id, collapse_key, data
      from public.notifications where booking_id = $1::uuid
  `, [paddedSubmitted.bookingId]);
  const tabPaddedActiveState = await one(`
    select status::text as status, delivery_status, delivery_snapshot
      from public.bookings where id = $1::uuid
  `, [tabPaddedActive.bookingId]);
  const tabPaddedDeliveryPendingState = await one(`
    select status::text as status, delivery_status, delivery_snapshot
      from public.bookings where id = $1::uuid
  `, [tabPaddedDeliveryPending.bookingId]);
  const tabPaddedSubmittedState = await one(`
    select status::text as status, delivery_status, delivery_snapshot, delivery_links
      from public.bookings where id = $1::uuid
  `, [tabPaddedSubmitted.bookingId]);
  const tabPaddedObligation = await one(`
    select id, status, amount, due_rule from public.payment_schedule where booking_id = $1::uuid
  `, [tabPaddedSubmitted.bookingId]);
  const tabPaddedNotification = await one(`
    select kind, user_id, collapse_key, data
      from public.notifications where booking_id = $1::uuid
  `, [tabPaddedSubmitted.bookingId]);
  const obligation = await one(`
    select id, status, due_at, reminded_at, amount, due_rule
      from public.payment_schedule where booking_id = $1::uuid
  `, [submitted.bookingId]);
  const notification = await one(`
    select kind, user_id, booking_id, data, collapse_key, status, count
      from public.notifications where booking_id = $1::uuid
  `, [submitted.bookingId]);
  const correctionEvents = (await db.query(`
    select from_status::text as from_status, to_status::text as to_status, note
      from public.booking_events
     where booking_id = any($1::uuid[])
       and note like 'O22-DELIVERY legacy correction%'
     order by booking_id, id
  `, [[confirmed.bookingId, inProgress.bookingId, deliveryPending.bookingId, submitted.bookingId,
    paddedActive.bookingId, paddedDeliveryPending.bookingId, paddedSubmitted.bookingId,
    tabPaddedActive.bookingId, tabPaddedDeliveryPending.bookingId, tabPaddedSubmitted.bookingId]])).rows;

  await db.exec(fs.readFileSync(migrationPath, 'utf8'));
  const repeatedEvents = (await db.query(`
    select count(*)::int as count from public.booking_events
     where booking_id = any($1::uuid[])
       and note like 'O22-DELIVERY legacy correction%'
  `, [[confirmed.bookingId, inProgress.bookingId, deliveryPending.bookingId, submitted.bookingId,
    paddedActive.bookingId, paddedDeliveryPending.bookingId, paddedSubmitted.bookingId,
    tabPaddedActive.bookingId, tabPaddedDeliveryPending.bookingId, tabPaddedSubmitted.bookingId]])).rows[0].count;
  const repeatedNotifications = (await db.query(
    'select count(*)::int as count from public.notifications where booking_id = $1::uuid',
    [submitted.bookingId],
  )).rows[0].count;
  const repeatedTabNotifications = (await db.query(
    'select count(*)::int as count from public.notifications where booking_id = $1::uuid',
    [tabPaddedSubmitted.bookingId],
  )).rows[0].count;
  const excluded = [];
  for (const row of [realWork, submittedRealWork, ended, disputed, cancelled]) {
    excluded.push(await one(`
      select status::text as status, delivery_status, delivery_snapshot, delivery_links,
             total_amount, platform_fee
        from public.bookings where id = $1::uuid
    `, [row.bookingId]));
  }
  const expectedExcluded = [realWork, submittedRealWork, ended, disputed, cancelled].map((row) => ({
    status: row === ended ? 'completed'
      : row === disputed ? 'disputed'
        : row === cancelled ? 'cancelled'
          : row === submittedRealWork ? 'completion_requested' : 'confirmed',
    delivery_status: row === submittedRealWork ? 'submitted' : 'pending',
    delivery_snapshot: before[row.bookingId].delivery_snapshot,
    delivery_links: row === submittedRealWork
      ? [{ title: 'Submitted edit', url: 'https://example.test/real-edit' }]
      : [],
    total_amount: before[row.bookingId].total_amount,
    platform_fee: before[row.bookingId].platform_fee,
  }));
  check(correctedConfirmed.status === 'confirmed' && correctedConfirmed.delivery_status === 'not_applicable'
    && sameJson(correctedConfirmed.delivery_snapshot, before[confirmed.bookingId].delivery_snapshot)
    && sameJson(correctedConfirmed.delivery_links, before[confirmed.bookingId].delivery_links)
    && correctedConfirmed.total_amount === before[confirmed.bookingId].total_amount
    && correctedConfirmed.platform_fee === before[confirmed.bookingId].platform_fee
    && correctedInProgress.status === 'in_progress' && correctedInProgress.delivery_status === 'not_applicable'
    && correctedDeliveryPending.status === 'in_progress' && correctedDeliveryPending.delivery_status === 'not_applicable'
    && sameJson(correctedDeliveryPending.delivery_snapshot, before[deliveryPending.bookingId].delivery_snapshot)
    && sameJson(correctedDeliveryPending.delivery_links, before[deliveryPending.bookingId].delivery_links)
    && correctedDeliveryPending.total_amount === before[deliveryPending.bookingId].total_amount
    && correctedDeliveryPending.platform_fee === before[deliveryPending.bookingId].platform_fee,
  'only active revisions-only rows are normalized and delivery-pending rows record the status correction',
  { correctedConfirmed, correctedInProgress, correctedDeliveryPending, correctionEvents });
  check(correctedSubmitted.status === 'completion_requested' && correctedSubmitted.delivery_status === 'submitted'
    && sameJson(correctedSubmitted.delivery_snapshot, before[submitted.bookingId].delivery_snapshot)
    && sameJson(correctedSubmitted.delivery_links, before[submitted.bookingId].delivery_links)
    && correctedSubmitted.delivery_submitted_at !== null && correctedSubmitted.delivery_accepted_at === null
    && correctedSubmitted.total_amount === before[submitted.bookingId].total_amount
    && correctedSubmitted.platform_fee === before[submitted.bookingId].platform_fee
    && obligation.status === 'due' && obligation.due_rule === 'on_completion'
    && obligation.amount === 75000 && obligation.due_at !== null && obligation.reminded_at !== null
    && new Date(obligation.due_at).getTime() === new Date(obligation.reminded_at).getTime()
    && notification.kind === 'milestone_due' && notification.user_id === submitted.customer
    && notification.data.schedule_id === obligation.id
    && notification.collapse_key === `o22-delivery:${submitted.bookingId}:${obligation.id}`
    && notification.count === 1
    && correctionEvents.length === 10
    && correctionEvents.some((event) => event.from_status === 'delivery_pending'
      && event.to_status === 'in_progress')
    && repeatedEvents === correctionEvents.length && repeatedNotifications === 1,
  'submitted review state and links remain unchanged while existing completion obligations are due and notified once',
  { correctedSubmitted, obligation, notification, correctionEvents, repeatedEvents, repeatedNotifications });
  check(paddedActiveState.status === 'confirmed' && paddedActiveState.delivery_status === 'not_applicable'
    && sameJson(paddedActiveState.delivery_snapshot, paddedRevisionsOnly)
    && paddedDeliveryPendingState.status === 'in_progress'
    && paddedDeliveryPendingState.delivery_status === 'not_applicable'
    && sameJson(paddedDeliveryPendingState.delivery_snapshot, paddedRevisionsOnly)
    && paddedSubmittedState.status === 'completion_requested' && paddedSubmittedState.delivery_status === 'submitted'
    && sameJson(paddedSubmittedState.delivery_snapshot, paddedRevisionsOnly)
    && sameJson(paddedSubmittedState.delivery_links,
      [{ title: 'Submitted edit', url: 'https://example.test/padded-submitted-edit' }])
    && paddedObligation.status === 'due' && paddedObligation.due_rule === 'on_completion'
    && paddedObligation.amount === 75000 && paddedNotification.kind === 'milestone_due'
    && paddedNotification.user_id === paddedSubmitted.customer
    && paddedNotification.data.schedule_id === paddedObligation.id
    && tabPaddedActiveState.status === 'confirmed' && tabPaddedActiveState.delivery_status === 'not_applicable'
    && sameJson(tabPaddedActiveState.delivery_snapshot, tabPaddedRevisionsOnly)
    && tabPaddedDeliveryPendingState.status === 'in_progress'
    && tabPaddedDeliveryPendingState.delivery_status === 'not_applicable'
    && sameJson(tabPaddedDeliveryPendingState.delivery_snapshot, tabPaddedRevisionsOnly)
    && tabPaddedSubmittedState.status === 'completion_requested'
    && tabPaddedSubmittedState.delivery_status === 'submitted'
    && sameJson(tabPaddedSubmittedState.delivery_snapshot, tabPaddedRevisionsOnly)
    && sameJson(tabPaddedSubmittedState.delivery_links,
      [{ title: 'Submitted edit', url: 'https://example.test/tab-padded-submitted-edit' }])
    && tabPaddedObligation.status === 'due' && tabPaddedObligation.due_rule === 'on_completion'
    && tabPaddedObligation.amount === 75000 && tabPaddedNotification.kind === 'milestone_due'
    && tabPaddedNotification.user_id === tabPaddedSubmitted.customer
    && tabPaddedNotification.data.schedule_id === tabPaddedObligation.id
    && repeatedTabNotifications === 1,
  'space- and tab-padded revisions are recognized by all three bounded correction branches',
  { paddedActiveState, paddedDeliveryPendingState, paddedSubmittedState, paddedObligation, paddedNotification,
    tabPaddedActiveState, tabPaddedDeliveryPendingState, tabPaddedSubmittedState, tabPaddedObligation,
    tabPaddedNotification, repeatedTabNotifications });
  check(excluded.every((row, index) => row.status === expectedExcluded[index].status
    && row.delivery_status === expectedExcluded[index].delivery_status
    && sameJson(row.delivery_snapshot, expectedExcluded[index].delivery_snapshot)
    && sameJson(row.delivery_links, expectedExcluded[index].delivery_links)
    && row.total_amount === expectedExcluded[index].total_amount
    && row.platform_fee === expectedExcluded[index].platform_fee),
  'real non-revision work and completed rows are excluded from the legacy correction', { excluded, expectedExcluded });
});

await h.scenario('SV-DELIVERY-BYPASS-01 generic-completion-cannot-bypass-submitted-proposal-delivery', async () => {
  const fixture = await makeFixture('generic-delivery-guard');
  const bookingId = await makeBooking(fixture, {
    deliveryStatus: 'submitted',
    deliverySnapshot: [
      { type: 'edited_reel', qty: 1, spec: 'Final edit' },
      { type: 'revisions', qty: 2, spec: 'Revision rounds' },
    ],
    deliveryLinks: [{ title: 'Submitted edit', url: 'https://example.test/submitted-edit' }],
    submittedAt: '2027-04-01T00:00:00Z',
  });
  await db.query(`
    insert into public.payment_schedule (
      booking_id, seq, obligation_type, label, amount, due_rule, status, purpose, obligation_kind
    ) values (
      $1::uuid, 1::int, 'service'::text, 'Delivery balance', 100000::int, 'on_delivery', 'paid', 'final'::text, 'service'::text
    )
  `, [bookingId]);
  await addEndOtp(bookingId);
  const confirmError = await fails(() => as(fixture.customer, 'authenticated',
    'select public.confirm_completion($1::uuid)', [bookingId]));
  const completeError = await fails(() => as(fixture.provider, 'authenticated',
    'select public.complete_booking($1::uuid, $2::text)', [bookingId, '654321']));
  const actual = await one(`
    select b.status::text as status, b.delivery_status, b.delivery_links,
           b.delivery_submitted_at, s.end_attempts
      from public.bookings b
      join public.booking_secrets s on s.booking_id = b.id
     where b.id = $1::uuid
  `, [bookingId]);
  check(/accept submitted delivery/i.test(confirmError ?? '')
    && /accept submitted delivery/i.test(completeError ?? '')
    && actual.status === 'completion_requested' && actual.delivery_status === 'submitted'
    && actual.delivery_submitted_at !== null && actual.end_attempts === 0
    && sameJson(actual.delivery_links, [{ title: 'Submitted edit', url: 'https://example.test/submitted-edit' }]),
  'raw generic completion and a valid legacy OTP cannot complete submitted delivery or alter review state',
  { confirmError, completeError, actual });
});

await h.scenario('no-delivery-proposals-still-require-all-paid-and-complete-normally', async () => {
  const unpaidFixture = await makeFixture('generic-unpaid');
  const unpaidBooking = await makeBooking(unpaidFixture);
  await db.query(`
    insert into public.payment_schedule (booking_id, seq, obligation_type, label, amount, due_rule, status, purpose, obligation_kind)
    values ($1::uuid, 1::int, 'service'::text, 'Completion balance', 75000::int, 'on_completion', 'due', 'final'::text, 'service'::text)
  `, [unpaidBooking]);
  await addEndOtp(unpaidBooking);
  const unpaidError = await fails(() => as(unpaidFixture.customer, 'authenticated',
    'select public.confirm_completion($1::uuid)', [unpaidBooking]));
  const unpaidOtpError = await fails(() => as(unpaidFixture.provider, 'authenticated',
    'select public.complete_booking($1::uuid, $2::text)', [unpaidBooking, '654321']));
  const unpaidState = await one(`
    select status::text as status, delivery_status from public.bookings where id = $1::uuid
  `, [unpaidBooking]);

  const paidFixture = await makeFixture('generic-paid');
  const paidBooking = await makeBooking(paidFixture);
  const quoteId = await addApprovedQuote(paidBooking);
  await addDemoPayment(paidBooking, quoteId);
  await as(paidFixture.customer, 'authenticated',
    'select public.confirm_completion($1::uuid)', [paidBooking]);
  const paidState = await one(`
    select b.status::text as status, b.delivery_status, b.completed_at,
           extract(epoch from (p.release_after - b.completed_at))::int as release_seconds
      from public.bookings b
      join public.payouts p on p.booking_id = b.id
     where b.id = $1::uuid
  `, [paidBooking]);
  check(/all milestones must be paid/i.test(unpaidError ?? '')
    && /all milestones must be paid/i.test(unpaidOtpError ?? '')
    && unpaidState.status === 'completion_requested' && unpaidState.delivery_status === 'not_applicable',
  'both generic no-delivery routes preserve the all-paid guard', { unpaidError, unpaidOtpError, unpaidState });
  check(paidState.status === 'completed' && paidState.delivery_status === 'not_applicable'
    && paidState.completed_at !== null && paidState.release_seconds === 86400,
  'a paid no-delivery proposal still completes with the standard 24-hour release window', paidState);
});

await h.scenario('complete-booking-retains-the-five-attempt-otp-lockout', async () => {
  const fixture = await makeFixture('otp-lockout');
  const bookingId = await makeBooking(fixture);
  await addEndOtp(bookingId, '654321');
  const attempts = [];
  for (let index = 0; index < 5; index++) {
    attempts.push((await as(fixture.provider, 'authenticated', `
      select public.complete_booking($1::uuid, $2::text) as result
    `, [bookingId, '000000']))[0].result);
  }
  const locked = (await as(fixture.provider, 'authenticated', `
    select public.complete_booking($1::uuid, $2::text) as result
  `, [bookingId, '654321']))[0].result;
  const actual = await one(`
    select b.status::text as status, s.end_attempts
      from public.bookings b join public.booking_secrets s on s.booking_id = b.id
     where b.id = $1::uuid
  `, [bookingId]);
  check(attempts.every((result) => result.error === 'invalid_otp')
    && locked.error === 'locked' && locked.attempts_left === 0
    && actual.status === 'completion_requested' && actual.end_attempts === 5,
  'generic completion retains the five-attempt end-OTP lockout', { attempts, locked, actual });
});

await h.scenario('SV-DELIVERY-BYPASS-03 time-based-generic-completion-is-rejected-and-session-route-remains-separate', async () => {
  const fixture = await makeFixture('time-based-guard', 'time_based');
  await db.query(`
    update public.app_config
       set value = value || jsonb_build_object('time_based', true)
     where key = 'archetype_flags'
  `);
  const bookingId = await makeBooking(fixture, { deliveryStatus: 'not_applicable' });
  await db.query(
    'update public.app_config set value = $1::jsonb where key = $2::text',
    [JSON.stringify(originalArchetypeFlags), 'archetype_flags'],
  );
  await addEndOtp(bookingId);
  await addSessionPayment(bookingId);
  const confirmError = await fails(() => as(fixture.customer, 'authenticated',
    'select public.confirm_completion($1::uuid)', [bookingId]));
  const completeError = await fails(() => as(fixture.provider, 'authenticated',
    'select public.complete_booking($1::uuid, $2::text)', [bookingId, '654321']));
  const featureOff = await one(`
    select coalesce((value ->> 'time_based')::boolean, false) as enabled
      from public.app_config where key = 'archetype_flags'
  `);
  await as(fixture.customer, 'authenticated',
    'select public.confirm_session_completion($1::uuid)', [bookingId]);
  const actual = await one(`
    select b.status::text as status, b.completed_at, s.end_attempts,
           count(p.id)::int as payout_count
      from public.bookings b
      join public.booking_secrets s on s.booking_id = b.id
      left join public.payouts p on p.booking_id = b.id
     where b.id = $1::uuid
     group by b.id, s.end_attempts
  `, [bookingId]);
  check(/time-based bookings must use session completion/i.test(confirmError ?? '')
    && /time-based bookings must use session completion/i.test(completeError ?? '')
    && featureOff.enabled === false
    && actual.status === 'completed' && actual.completed_at !== null
    && actual.end_attempts === 0 && actual.payout_count === 1,
  'generic paths reject time-based work while its session-specific completion succeeds with the feature off',
  { confirmError, completeError, featureOff, actual });
});

await h.scenario('SV-DELIVERY-BYPASS-02 accept-delivery-keeps-accepted-state-before-configured-finalization', async () => {
  await db.query(`
    update public.app_config
       set value = value || jsonb_build_object('dispute_hours', 42::int)
     where key = 'proposal'
  `);
  const fixture = await makeFixture('accept-delivery');
  const bookingId = await makeBooking(fixture, {
    deliveryStatus: 'submitted',
    deliverySnapshot: [{ type: 'edited_reel', qty: 1, spec: 'Final edit' }],
    deliveryLinks: [{ title: 'Submitted edit', url: 'https://example.test/accepted-edit' }],
    submittedAt: '2027-04-01T00:00:00Z',
  });
  const quoteId = await addApprovedQuote(bookingId);
  await addDemoPayment(bookingId, quoteId);
  await as(fixture.customer, 'authenticated', 'select public.accept_delivery($1::uuid)', [bookingId]);
  const actual = await one(`
    select b.status::text as status, b.delivery_status, b.delivery_accepted_at, b.completed_at,
           extract(epoch from (p.release_after - b.completed_at))::int as release_seconds
      from public.bookings b join public.payouts p on p.booking_id = b.id
     where b.id = $1::uuid
  `, [bookingId]);
  check(actual.status === 'completed' && actual.delivery_status === 'accepted'
    && actual.delivery_accepted_at !== null && actual.delivery_accepted_at <= actual.completed_at
    && actual.release_seconds === 151200,
  'accept_delivery sets accepted state before finalization and preserves the configured 42-hour window', actual);
});

await h.scenario('fixed-and-inspect-generic-completion-remain-available', async () => {
  const outcomes = [];
  for (const archetype of ['fixed', 'inspect_quote']) {
    const fixture = await makeFixture(`generic-${archetype}`, archetype);
    const bookingId = await makeBooking(fixture, { deliveryStatus: 'not_applicable' });
    const quoteId = await addApprovedQuote(bookingId);
    await addDemoPayment(bookingId, quoteId);
    await as(fixture.customer, 'authenticated',
      'select public.confirm_completion($1::uuid)', [bookingId]);
    outcomes.push(await one(`
      select status::text as status, archetype from public.bookings where id = $1::uuid
    `, [bookingId]));
  }
  check(outcomes.length === 2 && outcomes.every((row) => row.status === 'completed')
    && outcomes.some((row) => row.archetype === 'fixed')
    && outcomes.some((row) => row.archetype === 'inspect_quote'),
  'generic completion remains available for fixed and inspect bookings', outcomes);
});

await h.scenario('system-auto-confirm-still-accepts-submitted-delivery', async () => {
  await db.query(`
    update public.app_config
       set value = value || jsonb_build_object('dispute_hours', 48::int)
     where key = 'proposal'
  `);
  const fixture = await makeFixture('system-auto-confirm');
  await db.query('update public.categories set deliverable_acceptance_hours = 1 where id = $1::uuid', [fixture.categoryId]);
  const bookingId = await makeBooking(fixture, {
    deliveryStatus: 'submitted',
    deliverySnapshot: [{ type: 'edited_reel', qty: 1, spec: 'Final edit' }],
    deliveryLinks: [{ title: 'Submitted edit', url: 'https://example.test/auto-accepted-edit' }],
    submittedAt: '2027-04-01T00:00:00Z',
    completionRequestedAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
  });
  const quoteId = await addApprovedQuote(bookingId);
  await addDemoPayment(bookingId, quoteId);
  const count = (await as(null, 'service_role',
    'select public.auto_confirm_completions() as count'))[0].count;
  const actual = await one(`
    select b.status::text as status, b.delivery_status, b.delivery_accepted_at, b.completed_at,
           extract(epoch from (p.release_after - b.completed_at))::int as release_seconds
      from public.bookings b join public.payouts p on p.booking_id = b.id
     where b.id = $1::uuid
  `, [bookingId]);
  check(count === 1 && actual.status === 'completed' && actual.delivery_status === 'accepted'
    && actual.delivery_accepted_at !== null && actual.release_seconds === 172800,
  'system auto-confirm retains delivery acceptance and the configured dispute window', { count, actual });
});

h.finish();
