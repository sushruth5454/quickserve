import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

async function one(client, sql, params = []) {
  return (await client.query(sql, params)).rows[0];
}

async function createFixture(client) {
  const customer = randomUUID();
  const provider = randomUUID();
  const phone1 = `+1555${randomUUID().replace(/\D/g, '').slice(0, 10)}`;
  const phone2 = `+1555${randomUUID().replace(/\D/g, '').slice(0, 10)}`;
  const city = `O16 private PG ${randomUUID()}`;
  const label = `o16cap${randomUUID().replace(/-/g, '')}`;
  await client.query(`
    update app_config
       set value = coalesce(value, '{}'::jsonb) || '{"inspect_quote":true}'::jsonb
     where key = 'archetype_flags'
  `);
  const link = `o16-link-${randomUUID()}`;
  const capture = `o16-capture-${randomUUID()}`;
  await client.query(`
    insert into auth.users (id, phone, raw_user_meta_data)
    values ($1::uuid, $2::text, '{}'::jsonb), ($3::uuid, $4::text, '{}'::jsonb)
  `, [customer, phone1, provider, phone2]);
  await client.query(`
    insert into providers (
      id, city, base_location, kyc_status, submitted_at, admin_review_status,
      is_online, paused, suspended
    ) values (
      $1::uuid, $2::text, extensions.st_setsrid(extensions.st_makepoint(80.60, 16.50), 4326),
      'verified', now(), 'approved', true, false, false
    )
  `, [provider, city]);
  const category = (await one(client, `
    insert into categories (
      slug, name, pricing_mode, active, archetype, intake_schema, config_version,
      max_lead_days, min_lead_hours, requires_docs, deliverable_acceptance_hours
    ) values (
      $1::text, $2::text, 'quote', true, 'inspect_quote',
      '{}'::jsonb, 1::int, 365::int, 1::int, '{}'::text[], 72::int
    ) returning id
  `, [label, `O16 PG ${label}`])).id;
  await client.query(`
    insert into category_cities (category_id, city, live, launched_at)
    values ($1::uuid, $2::text, true, '2026-01-01T00:00:00Z'::timestamptz)
  `, [category, city]);
  const service = (await one(client, `
    insert into provider_services (provider_id, category_id, visit_fee, labour_rate, active)
    values ($1::uuid, $2::uuid, 0::int, 1000::int, true) returning id
  `, [provider, category])).id;
  const address = (await one(client, `
    insert into addresses (user_id, label, line1, city, lat, lng)
    values ($1::uuid, 'Home', 'O16 PG road', $2::text, 16.50::double precision, 80.60::double precision)
    returning id
  `, [customer, city])).id;
  const booking = (await one(client, `
    insert into bookings (
      customer_id, provider_id, category_id, provider_service_id, address_id,
      description, scheduled_at, service_window, status, visit_fee, platform_fee, total_amount, archetype,
      booking_origin, delivery_status, updated_at
    ) values (
      $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid,
      'O16 lock-order fixture', '2027-04-15T04:30:00Z'::timestamptz,
      tstzrange('2027-04-15T04:30:00Z'::timestamptz, '2027-04-15T06:30:00Z'::timestamptz, '[)'),
      'awaiting_payment'::public.booking_status,
      0::int, 0::int, 1000::int, 'inspect_quote', 'marketplace',
      'not_applicable', now() - interval '72 hours'
    ) returning id
  `, [customer, provider, category, service, address])).id;
  const quote = (await one(client, `
    insert into quotes (booking_id, version, status, is_change_order, total)
    values ($1::uuid, 1::int, 'approved_pending_payment', false, 1000::int)
    returning id
  `, [booking])).id;
  await client.query('update bookings set approved_quote_id = $1::uuid where id = $2::uuid',
    [quote, booking]);
  const payment = (await one(client, `
    insert into payments (booking_id, quote_id, purpose, amount, status, razorpay_link_id)
    values ($1::uuid, $2::uuid, 'balance'::public.payment_purpose, 1000::int,
            'created'::public.payment_status, $3::text)
    returning id
  `, [booking, quote, link])).id;
  return { customer, provider, category, service, address, booking, quote, payment, link, capture,
    users: [customer, provider] };
}

async function cleanupFixture(client, fixture, safetyConfig, archetypeFlags) {
  await client.query('delete from payment_receipts where booking_id = $1::uuid', [fixture.booking]);
  await client.query('delete from bookings where id = $1::uuid', [fixture.booking]);
  await client.query('delete from providers where id = $1::uuid', [fixture.provider]);
  await client.query('delete from category_cities where category_id = $1::uuid', [fixture.category]);
  await client.query('delete from categories where id = $1::uuid', [fixture.category]);
  await client.query('delete from addresses where user_id = $1::uuid', [fixture.customer]);
  await client.query('delete from auth.users where id = any($1::uuid[])', [fixture.users]);
  if (safetyConfig) {
    await client.query(
      'update app_config set value = $1::jsonb where key = $2::text',
      [JSON.stringify(safetyConfig), 'home_booking_safety'],
    );
  }
  if (archetypeFlags) {
    await client.query(
      'update app_config set value = $1::jsonb where key = $2::text',
      [JSON.stringify(archetypeFlags), 'archetype_flags'],
    );
  }
}

async function waitForRecorderBarrier(observer, pid, blockerPid, operation, fixture, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let activity = null;
  while (Date.now() < deadline) {
    await observer.query('select pg_stat_clear_snapshot()');
    activity = (await observer.query(`
      select wait_event_type, wait_event, query, pg_blocking_pids(pid) blocking_pids
        from pg_stat_activity where pid = $1::int
    `, [pid])).rows[0] ?? null;
    if (
      activity?.wait_event_type === 'Lock'
      && activity.blocking_pids.map(Number).includes(Number(blockerPid))
      && String(activity.query).includes('record_payment_paid')
    ) {
      return activity;
    }
    if (operation.settled) {
      throw new Error(`payment recorder completed before the booking lock barrier: ${JSON.stringify({
        activity, operation: operation.value, fixture,
      })}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`payment recorder did not reach the booking lock barrier: ${JSON.stringify({
    activity, operation: operation.value, fixture,
  })}`);
}

export async function run(context) {
  const safetyConfig = await context.withClient(async (client) => (
    (await client.query("select value from app_config where key = 'home_booking_safety'")).rows[0]?.value ?? null
  ));
  const archetypeFlags = await context.withClient(async (client) => (
    (await client.query("select value from app_config where key = 'archetype_flags'")).rows[0]?.value ?? null
  ));
  const fixture = await context.withClient((client) => createFixture(client));
  try {
    await context.withClient((client) => client.query(`
      update app_config
         set value = '{"stalled_timeout_hours":24,"no_show_grace_minutes":30}'::jsonb
       where key = 'home_booking_safety'
    `));
    await context.withTwoClients(async (expiry, webhook) => {
      const expiryPid = Number((await expiry.query('select pg_backend_pid() pid')).rows[0].pid);
      const webhookPid = Number((await webhook.query('select pg_backend_pid() pid')).rows[0].pid);
      assert.notEqual(expiryPid, webhookPid,
        `lock barrier requires independent PostgreSQL backends: ${JSON.stringify({ expiryPid, webhookPid, fixture })}`);
      await expiry.query(`set statement_timeout = '15000ms'`);
      await webhook.query(`set statement_timeout = '15000ms'`);
      await expiry.query('begin');
      await webhook.query('begin');
      let expiryTransactionOpen = true;
      let webhookTransactionOpen = true;
      let operation = { settled: false, value: null };
      let operationPromise;
      try {
        await expiry.query('select id from bookings where id = $1::uuid for update', [fixture.booking]);
        await webhook.query('select id from payments where id = $1::uuid for update', [fixture.payment]);
        operationPromise = webhook.query(
          'select public.record_payment_paid($1::text, $2::text, $3::int) as result',
          [fixture.link, fixture.capture, 1000],
        ).then(
          (result) => {
            Object.assign(operation, { settled: true, value: { rows: result.rows } });
            return operation;
          },
          (error) => {
            Object.assign(operation, {
              settled: true,
              value: { code: error?.code ?? null, message: error?.message ?? String(error) },
            });
            return operation;
          },
        );
        const barrier = await waitForRecorderBarrier(expiry, webhookPid, expiryPid, operation, fixture);
        const expiredCount = (await expiry.query('select public.expire_stalled_bookings() as count')).rows[0].count;
        const closed = (await expiry.query(`
          select status::text as status from bookings where id = $1::uuid
        `, [fixture.booking])).rows[0];
        assert.equal(expiredCount, 1,
          `expiry should close only its locked stale booking: ${JSON.stringify({ expiredCount, barrier, fixture })}`);
        assert.equal(closed.status, 'closed_no_work',
          `expiry should close the stale booking while payment row is held: ${JSON.stringify({ closed, barrier, fixture })}`);
        await expiry.query('commit');
        expiryTransactionOpen = false;
        const recorder = await operationPromise;
        await webhook.query('commit');
        webhookTransactionOpen = false;
        const outcome = recorder.value.rows?.[0]?.result ?? null;
        const finalState = await one(expiry, `
          select b.status::text as booking_status, q.status::text as quote_status,
                 p.status::text as payment_status, p.razorpay_payment_id,
                 exists (select 1 from refunds r where r.payment_id = p.id) as refund_queued
            from bookings b
            join quotes q on q.id = $2::uuid
            join payments p on p.id = $3::uuid
           where b.id = $1::uuid
        `, [fixture.booking, fixture.quote, fixture.payment]);
        const details = JSON.stringify({ expiryPid, webhookPid, barrier, expiredCount, recorder: recorder.value, outcome, finalState });
        assert.deepEqual(recorder.value.code, undefined,
          `late payment recorder should finish without deadlock/error: ${details}`);
        assert.equal(outcome?.refund, true,
          `late balance capture should enter the refund path: ${details}`);
        assert.equal(finalState.booking_status, 'closed_no_work',
          `late capture must not reopen an ended booking: ${details}`);
        assert.equal(finalState.quote_status, 'superseded',
          `expiry must supersede the exact stale quote: ${details}`);
        assert.equal(finalState.payment_status, 'refund_pending',
          `captured payment must remain recorded and queued for refund: ${details}`);
        assert.equal(finalState.razorpay_payment_id, fixture.capture,
          `captured payment identity must be preserved: ${details}`);
        assert.equal(finalState.refund_queued, true,
          `captured value must be queued for refund: ${details}`);
      } finally {
        if (expiryTransactionOpen) await expiry.query('rollback').catch(() => undefined);
        if (webhookTransactionOpen) await webhook.query('rollback').catch(() => undefined);
      }
    });
  } finally {
    await context.withClient((client) => cleanupFixture(client, fixture, safetyConfig, archetypeFlags));
  }
}
