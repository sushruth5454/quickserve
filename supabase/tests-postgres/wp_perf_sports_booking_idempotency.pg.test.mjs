import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

async function setCustomer(client, uid) {
  await client.query(
    `select set_config('request.jwt.claim.sub', $1::text, false)`,
    [uid],
  );
  await client.query('set role authenticated');
}

async function resetRole(client) {
  await client.query('reset role').catch(() => undefined);
}

async function startsAt(client) {
  return (await client.query(`
    select ((now() at time zone 'Asia/Kolkata')::date + 3 + time '10:00')
           at time zone 'Asia/Kolkata' as starts_at
  `)).rows[0].starts_at;
}

async function createFixture(client) {
  const ownerId = randomUUID();
  const customerId = randomUUID();
  await client.query(
    `insert into auth.users (id) select users.user_id from unnest($1::uuid[]) as users(user_id)`,
    [[ownerId, customerId]],
  );
  const activityId = (await client.query(`
    select a.id from public.sports_activities as a where a.slug = 'badminton'::text
  `)).rows[0]?.id;
  assert.ok(activityId, 'sports activity fixture missing: badminton');
  const venueId = (await client.query(`
    insert into public.sports_venues (
      owner_id, name, description, address_line, city, area, lat, lng,
      status, payment_modes, cancellation_rules
    ) values (
      $1::uuid, $2::text, 'WP-PERF idempotency race venue'::text, 'WP-PERF test street'::text,
      'Sangareddy'::text, 'Center'::text, 16.5::double precision, 80.6::double precision,
      'verified'::text, array['pay_at_venue']::text[], '{}'::jsonb
    )
    returning id
  `, [ownerId, `WP-PERF idempotency ${randomUUID()}`])).rows[0].id;
  await client.query(`
    insert into public.sports_hours (venue_id, weekday, opens, closes)
    select $1::uuid, day::smallint, time '08:00', time '20:00'
      from generate_series(0, 6) as day
  `, [venueId]);
  const suffix = randomUUID().replaceAll('-', '');
  await client.query(`
    insert into public.provider_payout_accounts
      (provider_id, rail, activation_status, razorpay_account_id, fund_account_id)
    values ($1::uuid, 'payouts'::text, 'activated'::text, $2::text, $3::text)
  `, [ownerId, `acc_${suffix}`, `fa_${suffix}`]);
  const resourceId = (await client.query(`
    insert into public.sports_resources (
      venue_id, activity_id, name, slot_minutes, active, booking_mode, capacity
    ) values ($1::uuid, $2::uuid, 'WP-PERF single court'::text,
      60::int, true, 'instant'::text, 1::int)
    returning id
  `, [venueId, activityId])).rows[0].id;
  await client.query(`
    insert into public.sports_price_rules (resource_id, weekday, starts, ends, price_paise)
    values ($1::uuid, null::smallint, time '08:00', time '20:00', 20000::int)
  `, [resourceId]);
  return { ownerId, customerId, venueId, resourceId, userIds: [ownerId, customerId] };
}

async function enableSportsFlags(client) {
  const keys = ['sports', 'sports_instant_booking'];
  const before = (await client.query(`
    select f.key, f.enabled from public.feature_flags as f where f.key = any($1::text[])
  `, [keys])).rows;
  await client.query(`
    update public.feature_flags as f set enabled = true where f.key = any($1::text[])
  `, [keys]);
  return before;
}

async function restoreSportsFlags(client, before) {
  for (const flag of before) {
    await client.query(
      `update public.feature_flags as f set enabled = $2::boolean where f.key = $1::text`,
      [flag.key, flag.enabled],
    );
  }
}

async function cleanupFixture(client, fixture) {
  await client.query('begin');
  try {
    await client.query(`
      delete from public.notifications as n
       where n.data ->> 'sports_booking_id' in (
         select b.id::text from public.sports_bookings as b
          where b.resource_id = $1::uuid
       )
    `, [fixture.resourceId]);
    await client.query(
      `delete from public.sports_bookings as b where b.resource_id = $1::uuid`,
      [fixture.resourceId],
    );
    await client.query(
      `delete from public.sports_price_rules as r where r.resource_id = $1::uuid`,
      [fixture.resourceId],
    );
    await client.query(
      `delete from public.sports_resources as r where r.id = $1::uuid`,
      [fixture.resourceId],
    );
    await client.query(
      `delete from public.sports_hours as h where h.venue_id = $1::uuid`,
      [fixture.venueId],
    );
    await client.query(
      `delete from public.provider_payout_accounts as p where p.provider_id = $1::uuid`,
      [fixture.ownerId],
    );
    await client.query(
      `delete from public.sports_venues as v where v.id = $1::uuid`,
      [fixture.venueId],
    );
    await client.query(`delete from auth.users as u where u.id = any($1::uuid[])`, [fixture.userIds]);
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  }
}

async function waitForVenueLockWait(observer, blockedPid, blockerPid, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let actual = null;
  while (Date.now() < deadline) {
    await observer.query('select pg_stat_clear_snapshot()');
    actual = (await observer.query(`
      select wait_event_type, query, pg_blocking_pids(pid) as blocking_pids
        from pg_stat_activity
       where pid = $1::int
    `, [blockedPid])).rows[0] ?? null;
    if (actual?.wait_event_type === 'Lock'
        && (actual.blocking_pids ?? []).map(Number).includes(Number(blockerPid))
        && /book_sports_slot/i.test(actual.query ?? '')) return actual;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return actual;
}

function capture(promise) {
  return promise.then(
    (result) => ({ ok: true, rows: result.rows }),
    (error) => ({ ok: false, message: error?.message ?? String(error) }),
  );
}

async function runSameKeyRace(context) {
  const fixture = await context.withClient(createFixture);
  const idempotencyKey = `wp-perf-${randomUUID()}`;
  const otherKey = `wp-perf-${randomUUID()}`;
  const flagsBefore = await context.withClient(enableSportsFlags);
  try {
    const start = await context.withClient((client) => startsAt(client));
    const bookingArgs = [fixture.resourceId, start, 1, 1, 'pay_at_venue', 'WP-PERF race', idempotencyKey];
    const bookSql = `
      select public.book_sports_slot($1::uuid, $2::timestamptz, $3::int, $4::int,
                                     $5::text, $6::text, $7::text) as result
    `;

    await context.withTwoClients(async (first, second) => {
      const firstPid = Number((await first.query('select pg_backend_pid() as pid')).rows[0].pid);
      const secondPid = Number((await second.query('select pg_backend_pid() as pid')).rows[0].pid);
      assert.notEqual(firstPid, secondPid, 'race requires two independent backends');
      await first.query(`set statement_timeout = '15000ms'`);
      await second.query(`set statement_timeout = '15000ms'`);

      let firstOpen = false;
      let secondPromise;
      try {
        await first.query('begin');
        firstOpen = true;
        await setCustomer(first, fixture.customerId);
        const firstBooking = await first.query(bookSql, bookingArgs);
        await resetRole(first);

        await setCustomer(second, fixture.customerId);
        secondPromise = capture(second.query(bookSql, bookingArgs));
        const blocked = await waitForVenueLockWait(first, secondPid, firstPid);
        assert.equal(blocked?.wait_event_type, 'Lock',
          `same-key retry must queue on the venue lock held by the first booking: ${JSON.stringify({ blocked })}`);

        await first.query('commit');
        firstOpen = false;
        const replay = await secondPromise;
        await resetRole(second);

        const firstResult = firstBooking.rows[0].result;
        assert.equal(replay.ok, true,
          `same-key retry must replay the committed booking, not fail the capacity check: ${JSON.stringify(replay)}`);
        assert.equal(replay.rows[0].result.booking_id, firstResult.booking_id,
          'same-key retry must return the committed booking id');

        const stored = (await first.query(`
          select count(*)::int as n from public.sports_bookings
           where resource_id = $1::uuid and idempotency_key = $2::text
        `, [fixture.resourceId, idempotencyKey])).rows[0].n;
        assert.equal(stored, 1, 'one booking row must exist for the idempotency key');

        await setCustomer(first, fixture.customerId);
        const other = await capture(first.query(bookSql, [
          fixture.resourceId, start, 1, 1, 'pay_at_venue', 'WP-PERF other key', otherKey,
        ]));
        await resetRole(first);
        assert.equal(other.ok, false, 'a different key must still be rejected for a held slot');
        assert.match(other.message, /slot is no longer available/);
      } finally {
        if (firstOpen) await first.query('rollback').catch(() => undefined);
        if (secondPromise) await secondPromise;
        await resetRole(first);
        await resetRole(second);
      }
    });
  } finally {
    await context.withClient(async (client) => {
      await restoreSportsFlags(client, flagsBefore);
      await cleanupFixture(client, fixture);
    });
  }
}

export async function run(context) {
  await runSameKeyRace(context);
}
