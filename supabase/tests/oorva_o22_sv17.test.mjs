import { randomUUID } from 'node:crypto';
import { createHarness } from './harness.mjs';
import { as, db } from './r1-test-harness.mjs';

const originalCreatorConfig = (await db.query(
  "select value from public.app_config where key = 'creator'",
)).rows[0].value;
const originalProposalConfig = (await db.query(
  "select value from public.app_config where key = 'proposal'",
)).rows[0].value;
const originalArchetypeFlags = (await db.query(
  "select value from public.app_config where key = 'archetype_flags'",
)).rows[0].value;
const originalDeadlineEnabled = (await db.query(
  "select enabled from public.feature_flags where key = 'creator_delivery_deadline'",
)).rows[0].enabled;
const h = createHarness({
  cleanup: async () => {
    await db.query(
      'update public.app_config set value = $1::jsonb where key = $2::text',
      [JSON.stringify(originalCreatorConfig), 'creator'],
    );
    await db.query(
      'update public.app_config set value = $1::jsonb where key = $2::text',
      [JSON.stringify(originalProposalConfig), 'proposal'],
    );
    await db.query(
      'update public.app_config set value = $1::jsonb where key = $2::text',
      [JSON.stringify(originalArchetypeFlags), 'archetype_flags'],
    );
    await db.query(
      'update public.feature_flags set enabled = $1::boolean where key = $2::text',
      [originalDeadlineEnabled, 'creator_delivery_deadline'],
    );
  },
});
const check = (condition, label, actual) => h.ok(condition, `${label}; actual=${JSON.stringify(actual)}`);
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const fails = async (fn) => {
  try { await fn(); return null; } catch (error) { return error?.message ?? String(error); }
};

async function setProposalEnabled(enabled = true) {
  await db.query(`
    update public.app_config
       set value = value || jsonb_build_object('proposal', $1::boolean)
     where key = $2::text
  `, [enabled, 'archetype_flags']);
  await db.query(
    'update public.feature_flags set enabled = false where key = $1::text',
    ['creator_delivery_deadline'],
  );
}

async function setDefaultRevisions(value) {
  await db.query(`
    update public.app_config
       set value = value || jsonb_build_object('default_revisions', $1::int)
     where key = $2::text
  `, [value, 'creator']);
}

async function setMaxAdvanceBp(value) {
  await db.query(`
    update public.app_config
       set value = value || jsonb_build_object('max_advance_bp', $1::int)
     where key = $2::text
  `, [value, 'proposal']);
}

async function makeUser(label) {
  const id = randomUUID();
  const phone = `+1555${randomUUID().replace(/\D/g, '').slice(0, 10)}`;
  await db.query(`
    insert into auth.users (id, phone, raw_user_meta_data)
    values ($1::uuid, $2::text, '{}'::jsonb)
  `, [id, phone]);
  await db.query(
    'update public.profiles set full_name = $2::text where id = $1::uuid',
    [id, `O22 SV17 ${label}`],
  );
  return id;
}

async function makeFixture(label) {
  const customer = await makeUser(`${label}-customer`);
  const provider = await makeUser(`${label}-provider`);
  const city = `O22 SV17 ${label} ${randomUUID().slice(0, 8)}`;
  await db.query(`
    insert into public.providers (
      id, city, base_location, kyc_status, submitted_at, admin_review_status,
      is_online, paused, suspended
    ) values (
      $1::uuid, $2::text, extensions.st_setsrid(extensions.st_makepoint(80.60, 16.50), 4326),
      'verified', '2026-01-01T00:00:00Z'::timestamptz, 'approved', true, false, false
    )
  `, [provider, city]);
  const categoryId = (await one(`
    insert into public.categories (
      slug, name, pricing_mode, active, archetype, intake_schema, config_version,
      max_lead_days, min_lead_hours, requires_docs
    ) values (
      $1::text, $2::text, 'quote', true, 'proposal',
      '{"type":"object","properties":{"details":{"type":"string","minLength":2}},"required":["details"]}'::jsonb,
      1::int, 365::int, 1::int, '{}'::text[]
    ) returning id
  `, [
    `o22-sv17-${randomUUID().replace(/-/g, '')}`,
    `O22 SV17 ${label}`,
  ])).id;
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
  `, [customer, `O22 SV17 ${label} Road`, city])).id;
  return { customer, provider, city, categoryId, serviceId, addressId };
}

function eventStart(day) {
  return new Date(Date.UTC(2027, 3, day, 4, 30));
}

async function createRequest(fixture, day) {
  const start = eventStart(day);
  const end = new Date(start.getTime() + 4 * 60 * 60 * 1000);
  return (await as(fixture.customer, 'authenticated', `
    select public.create_service_request(
      $1::uuid, $2::text, $3::text, $4::timestamptz, $5::timestamptz, $6::jsonb,
      $7::int, $8::int, $9::uuid, $10::text, $11::uuid,
      $12::double precision, $13::double precision, $14::boolean
    ) as id
  `, [
    fixture.categoryId,
    fixture.city,
    'SV17 service area',
    start.toISOString(),
    end.toISOString(),
    JSON.stringify({ brief: 'A clear creator brief', details: 'Final edit for this event' }),
    50000,
    200000,
    fixture.addressId,
    'SV17 event venue',
    fixture.provider,
    16.50,
    80.60,
    false,
  ]))[0].id;
}

async function sendProposal(fixture, requestId, schedule, deliverables) {
  const validUntil = new Date(eventStart(27).getTime() - 24 * 60 * 60 * 1000);
  return (await as(fixture.provider, 'authenticated', `
    select public.send_proposal(
      $1::uuid, $2::jsonb, $3::jsonb, $4::timestamptz,
      $5::text, $6::jsonb, $7::timestamptz
    ) as id
  `, [
    requestId,
    JSON.stringify([{ kind: 'package', title: 'SV17 fixed scope', qty: 1, unit: 'job', unit_price: 100000 }]),
    JSON.stringify(schedule),
    validUntil.toISOString(),
    'A clear proposal scope',
    JSON.stringify(deliverables),
    null,
  ]))[0].id;
}

async function readSchedule(proposalId) {
  return one(`
    select
      p.total::int as total,
      count(s.id)::int as row_count,
      coalesce(sum(s.amount), 0)::int as schedule_total,
      coalesce(bool_and(s.amount > 0), false) as all_positive,
      jsonb_agg(jsonb_build_object('amount', s.amount, 'due_rule', s.due_rule) order by s.seq)
        filter (where s.id is not null) as rows
    from public.proposals p
    left join public.proposal_schedule s on s.proposal_id = p.id
    where p.id = $1::uuid
    group by p.id
  `, [proposalId]);
}

await h.scenario('config-exposes-safe-revision-bounds-and-rejects-11', async () => {
  const user = await makeUser('config');
  const results = [];
  for (const value of [0, 4, 10]) {
    await setDefaultRevisions(value);
    results.push((await as(user, 'authenticated',
      'select public.get_creator_proposal_config() as config'))[0].config);
  }
  await setDefaultRevisions(11);
  const invalidError = await fails(() => as(user, 'authenticated',
    'select public.get_creator_proposal_config() as config'));
  check(results.every((config, index) =>
    config.default_revisions === [0, 4, 10][index]
      && config.min_revisions === 0
      && config.max_revisions === 10),
  'creator configuration returns the actual safe bounds and accepts defaults 0, 4, and 10', results);
  check(/creator revision configuration is invalid/.test(invalidError ?? ''),
    'an out-of-range administrator revision default fails closed', { invalidError });
});

for (const [revisionCount, day, deliverables, dueRule] of [
  [0, 2, [{ type: 'revisions', qty: 0, spec: 'Revision rounds' }], 'on_completion'],
  [4, 3, [{ type: 'edited_video', qty: 1, spec: 'Final edit' }, { type: 'revisions', qty: 4, spec: 'Revision rounds' }], 'on_delivery'],
  [10, 4, [{ type: 'final_delivery', qty: 1, spec: 'Final files' }, { type: 'revisions', qty: 10, spec: 'Revision rounds' }], 'on_delivery'],
]) {
  await h.scenario(`revision-count-${revisionCount}-is-sendable-with-correct-delivery-rule`, async () => {
    await setProposalEnabled();
    const fixture = await makeFixture(`revision-${revisionCount}`);
    const requestId = await createRequest(fixture, day);
    const proposalId = await sendProposal(fixture, requestId, [
      { label: 'Final payment', amount: 100000, due_rule: dueRule },
    ], deliverables);
    const schedule = await readSchedule(proposalId);
    check(schedule.row_count === 1 && schedule.schedule_total === schedule.total
      && schedule.all_positive && schedule.rows[0].due_rule === dueRule,
    `revision count ${revisionCount} sends with a positive exact-sum schedule`, schedule);
  });
}

await h.scenario('revision-count-11-is-rejected-before-proposal-write', async () => {
  await setProposalEnabled();
  const fixture = await makeFixture('revision-11');
  const requestId = await createRequest(fixture, 5);
  const error = await fails(() => sendProposal(fixture, requestId, [
    { label: 'Final payment', amount: 100000, due_rule: 'on_completion' },
  ], [{ type: 'revisions', qty: 11, spec: 'Revision rounds' }]));
  const count = await one(
    'select count(*)::int as count from public.proposals where request_id = $1::uuid',
    [requestId],
  );
  check(/revision quantity must be between 0 and 10/.test(error ?? '') && count.count === 0,
    'revision 11 is rejected without creating a proposal', { error, count });
});

await h.scenario('zero-advance-cap-uses-one-positive-delivery-row', async () => {
  await setProposalEnabled();
  await setMaxAdvanceBp(0);
  const fixture = await makeFixture('advance-zero');
  const requestId = await createRequest(fixture, 6);
  const proposalId = await sendProposal(fixture, requestId, [
    { label: 'Delivery balance', amount: 100000, due_rule: 'on_delivery' },
  ], [
    { type: 'edited_video', qty: 1, spec: 'Final edit' },
    { type: 'revisions', qty: 0, spec: 'Revision rounds' },
  ]);
  const schedule = await readSchedule(proposalId);
  check(schedule.row_count === 1 && schedule.schedule_total === 100000
    && schedule.total === 100000 && schedule.all_positive
    && schedule.rows[0].due_rule === 'on_delivery',
  'a zero advance omits the zero row and retains the actual delivery due rule', schedule);
});

await h.scenario('full-advance-cap-uses-one-positive-booking-row', async () => {
  await setProposalEnabled();
  await setMaxAdvanceBp(10000);
  const fixture = await makeFixture('advance-full');
  const requestId = await createRequest(fixture, 7);
  const proposalId = await sendProposal(fixture, requestId, [
    { label: 'Booking advance', amount: 100000, due_rule: 'at_booking' },
  ], [{ type: 'revisions', qty: 0, spec: 'Revision rounds' }]);
  const schedule = await readSchedule(proposalId);
  check(schedule.row_count === 1 && schedule.schedule_total === 100000
    && schedule.total === 100000 && schedule.all_positive
    && schedule.rows[0].due_rule === 'at_booking',
  'a full advance omits the zero balance row and sums exactly to total', schedule);
});

await h.scenario('lower-advance-cap-remains-enforced', async () => {
  await setProposalEnabled();
  await setMaxAdvanceBp(2500);
  const fixture = await makeFixture('advance-cap');
  const requestId = await createRequest(fixture, 8);
  const error = await fails(() => sendProposal(fixture, requestId, [
    { label: 'Booking advance', amount: 30000, due_rule: 'at_booking' },
    { label: 'Final payment', amount: 70000, due_rule: 'on_completion' },
  ], []));
  const count = await one(
    'select count(*)::int as count from public.proposals where request_id = $1::uuid',
    [requestId],
  );
  check(/Advance can be at most 25%/.test(error ?? '') && count.count === 0,
    'the existing lower advance cap rejects 30% and leaves no proposal', { error, count });
});

await h.scenario('zero-valued-schedule-rows-are-rejected', async () => {
  await setProposalEnabled();
  const fixture = await makeFixture('zero-row');
  const requestId = await createRequest(fixture, 9);
  const error = await fails(() => sendProposal(fixture, requestId, [
    { label: 'Booking advance', amount: 0, due_rule: 'at_booking' },
    { label: 'Final payment', amount: 100000, due_rule: 'on_completion' },
  ], []));
  check(/milestone amount must be positive/.test(error ?? ''),
    'the server rejects a zero-valued payment schedule row', { error });
});

await h.scenario('schedule-sum-must-equal-proposal-total', async () => {
  await setProposalEnabled();
  const fixture = await makeFixture('sum-mismatch');
  const requestId = await createRequest(fixture, 10);
  const error = await fails(() => sendProposal(fixture, requestId, [
    { label: 'Booking advance', amount: 30000, due_rule: 'at_booking' },
    { label: 'Final payment', amount: 50000, due_rule: 'on_completion' },
  ], []));
  check(/milestones must sum exactly to the proposal total/.test(error ?? ''),
    'the server keeps the exact positive schedule sum requirement', { error });
});

await h.scenario('only-one-revisions-term-is-accepted', async () => {
  await setProposalEnabled();
  const fixture = await makeFixture('duplicate-revisions');
  const requestId = await createRequest(fixture, 11);
  const error = await fails(() => sendProposal(fixture, requestId, [
    { label: 'Final payment', amount: 100000, due_rule: 'on_completion' },
  ], [
    { type: 'revisions', qty: 2, spec: 'Included revisions' },
    { type: 'revisions', qty: 2, spec: 'Additional revisions' },
  ]));
  check(/proposal may include at most one revisions term/.test(error ?? ''),
    'the server rejects duplicate revisions terms', { error });
});

h.finish();
