import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { createHarness } from './harness.mjs';
import { as, db } from './r1-test-harness.mjs';

const { ok, scenario, finish } = createHarness();
const check = (condition, label, actual) =>
  ok(condition, `${label}; actual=${JSON.stringify(actual)}`);
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const fails = async (fn) => {
  try { await fn(); return null; } catch (error) { return error?.message ?? String(error); }
};

const legacyCopy = [
  'QuickServe support replied',
  'Payment milestone due',
  ' is ready to pay in QuickServe.',
  'Seva Coins redeemed on a QuickServe booking',
  'QuickServe platform fee',
];
const oorvaCopy = [
  'Oorva support replied — Your world, closer.',
  'Payment milestone due · Oorva · Your world, closer.',
  ' is ready to pay in Oorva. Your world, closer.',
  'Seva Coins redeemed on an Oorva booking — Your world, closer.',
  'Oorva platform fee — Your world, closer.',
];
const brandKeys = ['oorva_brand', 'oorva_external_brand'];
let nextSlot = 0;

async function futureSlot() {
  const slot = await one(`
    select date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
           + interval '14 days 4 hours 30 minutes'
           + ($1::int * interval '1 day') as start_at
  `, [nextSlot++]);
  return new Date(slot.start_at);
}

async function setFlag(key, enabled) {
  await db.query(
    'update public.feature_flags set enabled = $2::boolean where key = $1::text',
    [key, enabled],
  );
}

async function saveBrandFlags() {
  return (await db.query(`
    select key, enabled, to_jsonb(f) as full_row
      from public.feature_flags f
     where key = any($1::text[])
  `, [brandKeys])).rows;
}

async function restoreBrandFlags(rows) {
  const saved = new Map(rows.map((row) => [row.key, row]));
  for (const key of brandKeys) {
    const row = saved.get(key);
    if (!row) {
      await db.query('delete from public.feature_flags where key = $1::text', [key]);
      continue;
    }
    const exists = await one(
      'select exists(select 1 from public.feature_flags where key = $1::text) as present',
      [key],
    );
    if (exists.present) {
      await setFlag(key, row.enabled);
    } else {
      await db.query(`
        insert into public.feature_flags
        select (jsonb_populate_record(null::public.feature_flags, $1::jsonb)).*
      `, [JSON.stringify(row.full_row)]);
    }
  }
}

async function outboundValues(inputs = legacyCopy) {
  const values = [];
  for (const input of inputs) {
    values.push((await one(
      'select public._outbound_brand($1::text) as value',
      [input],
    )).value);
  }
  return values;
}

async function makeUser(label) {
  const id = randomUUID();
  const digits = randomUUID().replace(/\D/g, '').slice(0, 10).padEnd(10, '0');
  await db.query(`
    insert into auth.users (id, phone, raw_user_meta_data)
    values ($1::uuid, $2::text, $3::jsonb)
  `, [id, `+1555${digits}`, JSON.stringify({ full_name: label })]);
  await db.query(
    'update public.profiles set full_name = $2::text where id = $1::uuid',
    [id, label],
  );
  return id;
}

async function makeFixture(label, archetype = 'proposal') {
  const customer = await makeUser(`${label} customer`);
  const provider = await makeUser(`${label} provider`);
  const outsider = await makeUser(`${label} outsider`);
  const city = `O35 ${label} ${randomUUID()}`;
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
      $1::text, $2::text, 'quote', true, $3::text, '{}'::jsonb, 1::int,
      365::int, 1::int, '{}'::text[], 48::int
    ) returning id
  `, [`o35-${randomUUID().replaceAll('-', '')}`, `O35 ${label}`, archetype])).id;
  await db.query(`
    insert into public.category_cities (category_id, city, live, launched_at)
    values ($1::uuid, $2::text, true, '2026-01-01T00:00:00Z'::timestamptz)
  `, [categoryId, city]);
  const serviceId = (await one(`
    insert into public.provider_services (provider_id, category_id, visit_fee, labour_rate, active)
    values ($1::uuid, $2::uuid, 100000::int, 0::int, true) returning id
  `, [provider, categoryId])).id;
  const addressId = (await one(`
    insert into public.addresses (user_id, label, line1, city, lat, lng)
    values ($1::uuid, 'Venue'::text, $2::text, $3::text, 16.50::double precision, 80.60::double precision)
    returning id
  `, [customer, `O35 ${label} Road`, city])).id;
  return { customer, provider, outsider, city, categoryId, serviceId, addressId, archetype };
}

async function makeBooking(fixture, {
  status = 'in_progress',
  deliveryStatus = 'not_applicable',
  archetype = fixture.archetype,
  visitFee = 100000,
  platformFee = 3000,
  totalAmount = 103000,
} = {}) {
  const start = (await futureSlot()).toISOString();
  return (await one(`
    insert into public.bookings (
      customer_id, provider_id, category_id, provider_service_id, address_id,
      description, scheduled_at, service_window, status, visit_fee, platform_fee, total_amount,
      archetype, delivery_status, delivery_snapshot, delivery_links
    ) values (
      $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid,
      'O35 outbound SQL fixture'::text, $6::timestamptz,
      tstzrange($6::timestamptz, $6::timestamptz + interval '2 hours', '[)'),
      $7::public.booking_status, $8::int, $9::int, $10::int,
      $11::text, $12::text, '[]'::jsonb, '[]'::jsonb
    ) returning id
  `, [
    fixture.customer, fixture.provider, fixture.categoryId, fixture.serviceId, fixture.addressId,
    start, status, visitFee, platformFee, totalAmount, archetype, deliveryStatus,
  ])).id;
}

async function addMilestone(bookingId, dueRule, label = 'QuickServe milestone label') {
  return (await one(`
    insert into public.payment_schedule (
      booking_id, seq, obligation_type, label, amount, due_rule, status, purpose, obligation_kind
    ) values (
      $1::uuid, 1::int, 'service'::text, $2::text, 75000::int, $3::text,
      'upcoming'::text, 'final'::text, 'service'::text
    ) returning id
  `, [bookingId, label, dueRule])).id;
}

async function createRequest(fixture) {
  const start = await futureSlot();
  const end = new Date(start.getTime() + 4 * 60 * 60 * 1000);
  const requestId = (await one(`
    insert into public.service_requests (
      customer_id, category_id, city, area, event_start, event_end, intake,
      budget_min, budget_max, status, expires_at
    ) values (
      $1::uuid, $2::uuid, $3::text, 'O35 area'::text, $4::timestamptz, $5::timestamptz,
      '{"brief":"An O35 request"}'::jsonb, 50000::int, 200000::int, 'open'::text,
      $6::timestamptz
    ) returning id
  `, [
    fixture.customer, fixture.categoryId, fixture.city, start.toISOString(), end.toISOString(),
    new Date(end.getTime() + 24 * 60 * 60 * 1000).toISOString(),
  ])).id;
  await db.query(`
    insert into public.request_private (request_id, address_id, venue_text)
    values ($1::uuid, $2::uuid, 'O35 venue'::text)
  `, [requestId, fixture.addressId]);
  return { requestId, start };
}

async function createProposal(fixture, { requestId, start }) {
  const proposalId = (await one(`
    insert into public.proposals (
      request_id, provider_id, provider_service_id, version, status, total,
      valid_until, note, deliverables
    ) values (
      $1::uuid, $2::uuid, $3::uuid, 1::int, 'sent'::text, 100000::int,
      $4::timestamptz, 'O35 proposal'::text, '[{"type":"revisions","qty":2,"spec":"Two rounds"}]'::jsonb
    ) returning id
  `, [
    requestId, fixture.provider, fixture.serviceId,
    new Date(start.getTime() - 24 * 60 * 60 * 1000).toISOString(),
  ])).id;
  await db.query(`
    insert into public.proposal_items (proposal_id, seq, kind, title, qty, unit, unit_price)
    values (
      $1::uuid, 1::int, 'package'::public.quote_item_kind,
      'O35 fixed scope'::text, 1::numeric, 'job'::text, 100000::int
    )
  `, [proposalId]);
  await db.query(`
    insert into public.proposal_schedule (proposal_id, seq, label, amount, due_rule)
    values
      ($1::uuid, 1::int, 'Booking advance'::text, 25000::int, 'at_booking'::text),
      ($1::uuid, 2::int, 'Completion balance'::text, 75000::int, 'on_completion'::text)
  `, [proposalId]);
  return proposalId;
}

async function makeCoinFixture(label, platformFee = 50000) {
  const fixture = await makeFixture(label, 'inspect_quote');
  const bookingId = await makeBooking(fixture, {
    status: 'accepted',
    deliveryStatus: 'not_applicable',
    archetype: 'inspect_quote',
    visitFee: 100000,
    platformFee,
    totalAmount: 100000 + platformFee,
  });
  const quoteId = (await one(`
    insert into public.quotes (
      booking_id, version, status, is_change_order, subtotal_other,
      subtotal_commissionable, subtotal_labour, total, note
    ) values (
      $1::uuid, 1::int, 'sent'::public.quote_status, false, 100000::int,
      100000::int, 100000::int, 100000::int, 'O35 coin quote'::text
    ) returning id
  `, [bookingId])).id;
  await db.query(`
    insert into public.coin_ledger (user_id, delta, kind, expires_at, ref, reason)
    values ($1::uuid, 20000::int, 'admin'::text, now() + interval '1 year',
            $2::text, 'O35 test balance'::text)
  `, [fixture.customer, `o35sql-seed:${randomUUID()}`]);
  return { ...fixture, bookingId, quoteId };
}

async function redeemCoins(fixture) {
  const { bookingId, quoteId, customer } = fixture;
  const before = await one(`
    select b.visit_fee, b.platform_fee, b.total_amount, q.total as quote_total,
           public._coins_config() as config,
           public._coin_balance($2::uuid) as balance,
           public._coin_platform_cap($1::uuid, q.id) as platform_cap
      from public.bookings b
      join public.quotes q on q.booking_id = b.id
     where b.id = $1::uuid and q.id = $3::uuid
  `, [bookingId, customer, quoteId]);
  const unit = Number(before.config.coin_paise);
  const serviceCap = Math.floor(
    Math.max(before.quote_total, before.visit_fee)
      * Number(before.config.redeem_cap_bp) / 10000,
  );
  const expected = Math.floor(
    Math.min(before.balance, serviceCap, before.platform_cap) / unit,
  ) * unit;
  await db.query(
    'select set_config($1::text, $2::text, false)',
    ['request.jwt.claim.sub', customer],
  );
  const applied = (await db.query(
    'select public._apply_quote_coins($1::uuid, $2::uuid, true::boolean) as amount',
    [bookingId, quoteId],
  )).rows[0].amount;
  await db.query(
    'select set_config($1::text, $2::text, false)',
    ['request.jwt.claim.sub', ''],
  );
  const state = await one(`
    select b.coin_discount, b.total_amount, b.platform_fee,
           q.coin_discount as quote_discount, q.total as quote_total,
           p.amount as coin_payment_amount, p.funding_source,
           l.delta as ledger_delta, l.reason
      from public.bookings b
      join public.quotes q on q.booking_id = b.id
      left join public.payments p
        on p.booking_id = b.id and p.funding_source = 'coins' and p.status = 'paid'
      left join public.coin_ledger l
        on l.booking_id = b.id and l.kind = 'redeem'
     where b.id = $1::uuid and q.id = $2::uuid
  `, [bookingId, quoteId]);
  return { before, expected, applied, state };
}

await scenario('O35SQL outbound helper gates exact copy and fails closed', async () => {
  const original = await saveBrandFlags();
  const arbitrary = 'Customer QuickServe label is not an approved fixed context.';
  try {
    await setFlag('oorva_brand', true);
    await setFlag('oorva_external_brand', true);
    const on = await outboundValues();
    const unknownOn = await outboundValues([arbitrary]);
    const permissions = await one(`
      select has_function_privilege('anon', 'public._outbound_brand(text)', 'EXECUTE') as anon,
             has_function_privilege('authenticated', 'public._outbound_brand(text)', 'EXECUTE') as authenticated,
             has_function_privilege('service_role', 'public._outbound_brand(text)', 'EXECUTE') as service_role
    `);
    check(JSON.stringify(on) === JSON.stringify(oorvaCopy)
      && unknownOn[0] === arbitrary
      && !permissions.anon && !permissions.authenticated && !permissions.service_role,
    'both effective flags select only the five approved fixed strings; unknown text is unchanged and helper is not client-executable',
    { on, unknownOn, permissions });

    await setFlag('oorva_external_brand', false);
    const childOff = await outboundValues();
    await setFlag('oorva_brand', false);
    await setFlag('oorva_external_brand', true);
    const parentOff = await outboundValues();
    check(JSON.stringify(childOff) === JSON.stringify(legacyCopy)
      && JSON.stringify(parentOff) === JSON.stringify(legacyCopy),
    'external OFF and parent OFF retain every exact context-specific legacy value',
    { childOff, parentOff });

    await setFlag('oorva_brand', true);
    const childRow = (await db.query(`
      select to_jsonb(f) as row from public.feature_flags f
       where key = 'oorva_external_brand'::text
    `)).rows[0].row;
    await db.query(
      "delete from public.feature_flags where key = 'oorva_external_brand'::text",
    );
    const missingChild = await outboundValues();
    await db.query(`
      insert into public.feature_flags
      select (jsonb_populate_record(null::public.feature_flags, $1::jsonb)).*
    `, [JSON.stringify(childRow)]);

    const parentRow = (await db.query(`
      select to_jsonb(f) as row from public.feature_flags f
       where key = 'oorva_brand'::text
    `)).rows[0].row;
    await db.query(
      "delete from public.feature_flags where key = 'oorva_brand'::text",
    );
    const missingParent = await outboundValues();
    await db.query(`
      insert into public.feature_flags
      select (jsonb_populate_record(null::public.feature_flags, $1::jsonb)).*
    `, [JSON.stringify(parentRow)]);
    check(JSON.stringify(missingChild) === JSON.stringify(legacyCopy)
      && JSON.stringify(missingParent) === JSON.stringify(legacyCopy),
    'missing external or parent flag rows fail closed without changing legacy strings',
    { missingChild, missingParent });
  } finally {
    await restoreBrandFlags(original);
  }
});

await scenario('O35SQL support reply preserves masking route and dedupe', async () => {
  const original = await saveBrandFlags();
  try {
    await setFlag('oorva_brand', true);
    await setFlag('oorva_external_brand', true);
    const customer = await makeUser('O35 support customer');
    const admin = await makeUser('O35 support admin');
    const outsider = await makeUser('O35 support outsider');
    await db.query('insert into public.admins (user_id) values ($1::uuid)', [admin]);
    const threadId = randomUUID();
    await db.query(`
      insert into public.support_threads (id, user_id, subject, status)
      values ($1::uuid, $2::uuid, 'O35 support thread'::text, 'closed'::text)
    `, [threadId, customer]);
    const body = 'Call 9876543210, email person@example.com, or visit https://example.test/help';
    const unauthorized = await fails(() => as(
      outsider,
      'authenticated',
      'select public.support_send($1::uuid, $2::text)',
      [threadId, 'Unauthorized support reply'],
    ));
    await as(admin, 'authenticated', `
      select public.support_send($1::uuid, $2::text)
    `, [threadId, body]);
    await as(admin, 'authenticated', `
      select public.support_send($1::uuid, $2::text)
    `, [threadId, body]);
    const notification = await one(`
      select id, user_id, title, body, data, collapse_key, count
        from public.notifications
       where user_id = $1::uuid and kind = 'support_reply'::text
    `, [customer]);
    const messageRows = await one(`
      select count(*)::int as count,
             bool_and(body = $2::text and from_admin) as bodies_unchanged
        from public.support_messages where thread_id = $1::uuid
    `, [threadId, body]);
    const afterUnauthorized = await one(`
      select count(*)::int as count
        from public.support_messages where thread_id = $1::uuid
    `, [threadId]);
    const actual = { unauthorized, notification, messageRows, afterUnauthorized };
    check(/conversation not found/i.test(unauthorized ?? '')
      && notification?.user_id === customer
      && notification.title === 'Oorva support replied — Your world, closer.'
      && !/9876543210|person@example\.com|https:\/\//.test(notification.body)
      && notification.data.url === `/support/${threadId}`
      && notification.data.thread_id === threadId
      && notification.collapse_key === `support:${threadId}`
      && notification.count === 2
      && messageRows.count === 2 && messageRows.bodies_unchanged
      && afterUnauthorized.count === 2,
    'admin-only reply keeps private body, masked preview, recipient, route and collapse-key behavior',
    actual);
  } finally {
    await restoreBrandFlags(original);
  }
});

await scenario('O35SQL completion milestone preserves authorization and money', async () => {
  const original = await saveBrandFlags();
  try {
    await setFlag('oorva_brand', true);
    await setFlag('oorva_external_brand', true);
    const fixture = await makeFixture('completion');
    const bookingId = await makeBooking(fixture, {
      status: 'in_progress',
      deliveryStatus: 'not_applicable',
      platformFee: 3000,
      totalAmount: 103000,
    });
    const label = 'QuickServe milestone label';
    const scheduleId = await addMilestone(bookingId, 'on_completion', label);
    const wrongActor = await fails(() => as(
      fixture.customer,
      'authenticated',
      'select public.request_completion($1::uuid)',
      [bookingId],
    ));
    await as(fixture.provider, 'authenticated',
      'select public.request_completion($1::uuid)', [bookingId]);
    const notice = await one(`
      select user_id, title, body, data, collapse_key, count
        from public.notifications
       where booking_id = $1::uuid and kind = 'milestone_due'::text
    `, [bookingId]);
    const state = await one(`
      select b.status::text as status, b.total_amount, b.platform_fee,
             ps.label, ps.amount, ps.status as milestone_status, ps.due_rule,
             ps.due_at, ps.reminded_at
        from public.bookings b
        join public.payment_schedule ps on ps.booking_id = b.id
       where b.id = $1::uuid and ps.id = $2::uuid
    `, [bookingId, scheduleId]);
    const actual = { wrongActor, notice, state };
    check(/only the provider/i.test(wrongActor ?? '')
      && state.status === 'completion_requested'
      && state.label === label && state.amount === 75000
      && state.milestone_status === 'due' && state.due_rule === 'on_completion'
      && state.due_at !== null && state.reminded_at !== null
      && state.total_amount === 103000 && state.platform_fee === 3000
      && notice.user_id === fixture.customer
      && notice.title === 'Payment milestone due · Oorva · Your world, closer.'
      && notice.body === `${label} is ready to pay in Oorva. Your world, closer.`
      && notice.data.booking_id === bookingId && notice.data.schedule_id === scheduleId
      && notice.collapse_key === `milestone:${scheduleId}` && notice.count === 1,
    'provider-only completion keeps the user-authored label intact and queues the same customer milestone with unchanged paise',
    actual);
  } finally {
    await restoreBrandFlags(original);
  }
});

await scenario('O35SQL delivery milestone preserves guards and notifications', async () => {
  const original = await saveBrandFlags();
  try {
    await setFlag('oorva_brand', true);
    await setFlag('oorva_external_brand', true);
    const fixture = await makeFixture('delivery');
    const bookingId = await makeBooking(fixture, {
      status: 'delivery_pending',
      deliveryStatus: 'pending',
      platformFee: 4500,
      totalAmount: 104500,
    });
    const label = 'QuickServe delivery balance';
    const scheduleId = await addMilestone(bookingId, 'on_delivery', label);
    const links = [{ title: 'Final edit', url: 'https://example.test/o35/final-edit' }];
    const wrongActor = await fails(() => as(
      fixture.customer,
      'authenticated',
      'select public.submit_delivery($1::uuid, $2::jsonb)',
      [bookingId, JSON.stringify(links)],
    ));
    await as(fixture.provider, 'authenticated', `
      select public.submit_delivery($1::uuid, $2::jsonb)
    `, [bookingId, JSON.stringify(links)]);
    const notices = (await db.query(`
      select kind, user_id, title, body, data, collapse_key, count
        from public.notifications
       where booking_id = $1::uuid
       order by kind
    `, [bookingId])).rows;
    const dueNotice = notices.find((row) => row.kind === 'milestone_due');
    const submittedNotice = notices.find((row) => row.kind === 'delivery_submitted');
    const state = await one(`
      select b.status::text as status, b.delivery_status, b.delivery_links,
             b.total_amount, b.platform_fee, ps.label, ps.amount, ps.status as milestone_status,
             ps.due_rule, ps.due_at, ps.reminded_at
        from public.bookings b
        join public.payment_schedule ps on ps.booking_id = b.id
       where b.id = $1::uuid and ps.id = $2::uuid
    `, [bookingId, scheduleId]);
    const withUnexpectedKey = state.delivery_links.map((link) => ({
      ...link,
      unexpected: 'extra',
    }));
    const linkComparison = {
      exact: isDeepStrictEqual(state.delivery_links, links),
      rejectsUnexpectedKey: !isDeepStrictEqual(withUnexpectedKey, links),
    };
    const actual = { wrongActor, state, notices, linkComparison };
    check(/only the provider/i.test(wrongActor ?? '')
      && state.status === 'completion_requested' && state.delivery_status === 'submitted'
      && linkComparison.exact && linkComparison.rejectsUnexpectedKey
      && state.total_amount === 104500 && state.platform_fee === 4500
      && state.label === label && state.amount === 75000
      && state.milestone_status === 'due' && state.due_rule === 'on_delivery'
      && state.due_at !== null && state.reminded_at !== null
      && dueNotice.user_id === fixture.customer
      && dueNotice.title === 'Payment milestone due · Oorva · Your world, closer.'
      && dueNotice.body === `${label} is ready to pay in Oorva. Your world, closer.`
      && dueNotice.data.booking_id === bookingId && dueNotice.data.schedule_id === scheduleId
      && dueNotice.collapse_key === `milestone:${scheduleId}` && dueNotice.count === 1
      && submittedNotice.user_id === fixture.customer
      && submittedNotice.title === 'Your deliverables are ready'
      && submittedNotice.body === 'Review the delivery and pay any final milestone to complete the booking.'
      && submittedNotice.data.booking_id === bookingId
      && submittedNotice.collapse_key === `delivery:${bookingId}` && submittedNotice.count === 1,
    'provider-only delivery keeps link, milestone, amount and unbranded delivery notice behavior',
    actual);
  } finally {
    await restoreBrandFlags(original);
  }
});

await scenario('O35SQL coin redemption copy does not change exact paise', async () => {
  const original = await saveBrandFlags();
  const originalCoinFlag = await one(`
    select enabled from public.feature_flags where key = 'coins_redemption'::text
  `);
  try {
    await setFlag('coins_redemption', true);
    await setFlag('oorva_brand', true);
    await setFlag('oorva_external_brand', true);
    const on = await redeemCoins(await makeCoinFixture('coins-on'));
    await setFlag('oorva_brand', false);
    await setFlag('oorva_external_brand', true);
    const parentOff = await redeemCoins(await makeCoinFixture('coins-parent-off'));
    const actual = { on, parentOff };
    check(on.expected > 0
      && on.applied === on.expected && parentOff.applied === parentOff.expected
      && on.applied === parentOff.applied
      && on.state.coin_discount === on.expected
      && on.state.quote_discount === on.expected
      && on.state.coin_payment_amount === on.expected
      && on.state.ledger_delta === -on.expected
      && on.state.reason === 'Seva Coins redeemed on an Oorva booking — Your world, closer.'
      && parentOff.state.reason === 'Seva Coins redeemed on a QuickServe booking'
      && on.state.total_amount === on.before.total_amount
      && on.state.platform_fee === on.before.platform_fee
      && on.state.quote_total === on.before.quote_total,
    'effective cosmetic flags change only the future ledger reason; redemption, quote, payment and booking paise are identical',
    actual);
  } finally {
    if (originalCoinFlag) await setFlag('coins_redemption', originalCoinFlag.enabled);
    await restoreBrandFlags(original);
  }
});

await scenario('O35SQL latest-chain coin platform cap rounds down in exact paise', async () => {
  const original = await saveBrandFlags();
  const originalCoinFlag = await one(`
    select enabled from public.feature_flags where key = 'coins_redemption'::text
  `);
  const originalConfig = await one(`
    select value from public.app_config where key = 'coins'::text
  `);
  try {
    await setFlag('coins_redemption', true);
    await setFlag('oorva_brand', true);
    await setFlag('oorva_external_brand', true);
    await db.query(`
      update public.app_config
         set value = value || '{"coin_paise":10,"redeem_cap_bp":1000}'::jsonb
       where key = 'coins'::text
    `);
    const definitions = await one(`
      select pg_get_functiondef('public._apply_quote_coins(uuid,uuid,boolean)'::regprocedure)
             as coin_function
    `);
    const on = await redeemCoins(await makeCoinFixture('coins-cap-on', 1237));
    await setFlag('oorva_external_brand', false);
    const off = await redeemCoins(await makeCoinFixture('coins-cap-off', 1237));
    const actual = {
      latestChainUsesBrandHelper: definitions.coin_function.includes('public._outbound_brand('),
      on,
      off,
    };
    check(actual.latestChainUsesBrandHelper
      && on.before.balance === 20000 && off.before.balance === 20000
      && on.before.platform_cap === 1237 && off.before.platform_cap === 1237
      && on.expected === 1230 && off.expected === 1230
      && on.applied === 1230 && off.applied === 1230
      && on.state.coin_discount === 1230 && off.state.coin_discount === 1230
      && on.state.quote_discount === 1230 && off.state.quote_discount === 1230
      && on.state.coin_payment_amount === 1230 && off.state.coin_payment_amount === 1230
      && on.state.ledger_delta === -1230 && off.state.ledger_delta === -1230
      && on.state.reason === 'Seva Coins redeemed on an Oorva booking — Your world, closer.'
      && off.state.reason === 'Seva Coins redeemed on a QuickServe booking'
      && on.state.total_amount === 101237 && off.state.total_amount === 101237
      && on.state.platform_fee === 1237 && off.state.platform_fee === 1237,
    '0153 effective coin function keeps the 1237-paise platform cap and rounds both flag states to 1230 paise',
    actual);
  } finally {
    if (originalConfig) {
      await db.query(`
        update public.app_config set value = $1::jsonb where key = 'coins'::text
      `, [JSON.stringify(originalConfig.value)]);
    }
    if (originalCoinFlag) await setFlag('coins_redemption', originalCoinFlag.enabled);
    await restoreBrandFlags(original);
  }
});

await scenario('O35SQL flag lookup error warns and preserves coin redemption', async () => {
  const original = await saveBrandFlags();
  const originalCoinFlag = await one(`
    select enabled from public.feature_flags where key = 'coins_redemption'::text
  `);
  let transactionOpen = false;
  try {
    await setFlag('coins_redemption', true);
    await setFlag('oorva_brand', true);
    await setFlag('oorva_external_brand', true);
    const fixture = await makeCoinFixture('coins-flag-read-error');
    const before = await one(`
      select pg_get_functiondef('public._oorva_feature_enabled(text)'::regprocedure) as definition,
             pg_get_functiondef('public._outbound_brand(text)'::regprocedure) as outbound
    `);
    await db.exec('begin');
    transactionOpen = true;
    await db.exec(`
      create or replace function public._oorva_feature_enabled(p_key text)
      returns boolean language plpgsql stable security definer
      set search_path = pg_catalog, public
      as $$
      begin
        raise exception using errcode = 'XX001', message = 'private flag lookup detail';
      end;
      $$;
    `);
    const direct = (await outboundValues([legacyCopy[3]]))[0];
    const redemption = await redeemCoins(fixture);
    const actual = {
      direct,
      redemption,
      warningIncludesSqlstate: before.outbound.includes('raise warning')
        && before.outbound.includes('SQLSTATE'),
      warningOmitsExceptionText: !/sqlerrm/i.test(before.outbound),
    };
    check(actual.warningIncludesSqlstate && actual.warningOmitsExceptionText
      && direct === legacyCopy[3]
      && redemption.applied > 0 && redemption.applied === redemption.expected
      && redemption.state.coin_discount === redemption.expected
      && redemption.state.coin_payment_amount === redemption.expected
      && redemption.state.ledger_delta === -redemption.expected
      && redemption.state.reason === legacyCopy[3],
    'flag-read failure falls back to legacy reason without preventing the money operation',
    actual);
    await db.exec('rollback');
    transactionOpen = false;
    const after = await one(`
      select pg_get_functiondef('public._oorva_feature_enabled(text)'::regprocedure) as definition
    `);
    check(after.definition === before.definition,
      'isolated flag-read failure injection is rolled back', { restored: after.definition === before.definition });
  } finally {
    if (transactionOpen) await db.exec('rollback');
    if (originalCoinFlag) await setFlag('coins_redemption', originalCoinFlag.enabled);
    await restoreBrandFlags(original);
  }
});

await scenario('O35SQL proposal fee label preserves customer authorization and fee arithmetic', async () => {
  const original = await saveBrandFlags();
  const feeConfig = await one(`
    select value from public.app_config where key = 'platform_fees'::text
  `);
  try {
    await setFlag('oorva_brand', true);
    await setFlag('oorva_external_brand', true);
    await db.query(`
      update public.app_config
         set value = value || '{"proposal":{"bp":1375,"min":500,"max":40000}}'::jsonb
       where key = 'platform_fees'::text
    `);
    const fixture = await makeFixture('proposal');
    const request = await createRequest(fixture);
    const proposalId = await createProposal(fixture, request);
    const timing = await one(`
      select r.event_start, r.event_end, r.expires_at, p.valid_until,
             r.event_start > now() + interval '1 day' as safely_future,
             r.event_start < now() + interval '30 days' as in_horizon,
             p.valid_until > now() + interval '1 day' as valid,
             p.valid_until < r.event_start as expires_before_event
        from public.service_requests r
        join public.proposals p on p.request_id = r.id
       where r.id = $1::uuid and p.id = $2::uuid
    `, [request.requestId, proposalId]);
    const wrongActor = await fails(() => as(
      fixture.provider,
      'authenticated',
      'select public.accept_proposal($1::uuid, $2::uuid)',
      [proposalId, fixture.addressId],
    ));
    const stalePreview = await fails(() => as(
      fixture.customer,
      'authenticated',
      'select public.accept_proposal($1::uuid, $2::uuid, $3::int, $4::int)',
      [proposalId, fixture.addressId, 13751, 25000],
    ));
    const beforeAccept = await one(`
      select count(*)::int as count
        from public.bookings where proposal_id = $1::uuid
    `, [proposalId]);
    const bookingId = (await as(fixture.customer, 'authenticated', `
      select public.accept_proposal($1::uuid, $2::uuid, $3::int, $4::int) as id
    `, [proposalId, fixture.addressId, 13750, 25000]))[0].id;
    const result = await one(`
      select b.total_amount, b.platform_fee, p.total as proposal_total,
             s.label as fee_label, s.amount as fee_amount, s.due_rule,
             s.purpose, s.obligation_kind
        from public.bookings b
        join public.proposals p on p.id = b.proposal_id
        join public.payment_schedule s
          on s.booking_id = b.id and s.obligation_kind = 'platform_fee'::text
       where b.id = $1::uuid
    `, [bookingId]);
    const actual = { timing, wrongActor, stalePreview, beforeAccept, result };
    check(/only the customer/i.test(wrongActor ?? '')
      && /fee preview changed/i.test(stalePreview ?? '') && beforeAccept.count === 0
      && timing.safely_future && timing.in_horizon && timing.valid && timing.expires_before_event
      && result.fee_label === 'Oorva platform fee — Your world, closer.'
      && result.proposal_total === 100000 && result.platform_fee === 13750
      && result.fee_amount === 13750 && result.total_amount === 113750
      && result.due_rule === 'at_booking'
      && result.purpose === 'platform_fee'
      && result.obligation_kind === 'platform_fee',
    'only the customer accepts; the future fee label changes without changing server-computed platform fee or total',
    actual);
  } finally {
    if (feeConfig) {
      await db.query(`
        update public.app_config set value = $1::jsonb where key = 'platform_fees'::text
      `, [JSON.stringify(feeConfig.value)]);
    }
    await restoreBrandFlags(original);
  }
});

finish();
