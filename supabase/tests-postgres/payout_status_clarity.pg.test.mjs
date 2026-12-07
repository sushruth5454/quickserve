import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Migration 0182: get_my_payout_statuses derives one read-only state per payout.
// Every scenario runs in its own transaction and is rolled back, so the shared database is left unchanged.

const RAIL_ON = { enabled: true, route_enabled: true, checked_at: '2026-12-07T13:00:00Z' };
const RAIL_OFF = { enabled: false, route_enabled: false, checked_at: '2026-12-07T13:00:00Z' };

const hours = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
const minutes = (m) => new Date(Date.now() + m * 60_000).toISOString();
const sameInstant = (value, expected) => new Date(value).getTime() === new Date(expected).getTime();

async function makeUser(client) {
  const id = randomUUID();
  const digits = randomUUID().replace(/\D/g, '').slice(0, 10);
  await client.query(
    `insert into auth.users (id, phone, raw_user_meta_data) values ($1::uuid, $2::text, '{}'::jsonb)`,
    [id, `+1557${digits}`],
  );
  return id;
}

async function setRailStatus(client, value) {
  if (value === null) {
    await client.query(`delete from public.app_config where key = 'payout_rail_status'`);
    return;
  }
  await client.query(`
    insert into public.app_config (key, value) values ('payout_rail_status', $1::jsonb)
    on conflict (key) do update set value = excluded.value, updated_at = now()
  `, [JSON.stringify(value)]);
}

async function asUser(client, uid, sql, params) {
  await client.query(`select set_config('request.jwt.claim.sub', $1::text, false)`, [uid]);
  await client.query('set role authenticated');
  try {
    return (await client.query(sql, params)).rows;
  } finally {
    await client.query('reset role');
  }
}

async function statuses(client, uid, payoutIds) {
  return asUser(client, uid, 'select * from public.get_my_payout_statuses($1::uuid[])', [payoutIds]);
}

// Runs one scenario in a transaction with triggers suppressed (fixtures skip FK and trigger side effects) and rolls it back.
async function inTransaction(client, callback) {
  await client.query('begin');
  try {
    await client.query('set session_replication_role = replica');
    await callback();
  } finally {
    await client.query('reset session_replication_role').catch(() => undefined);
    await client.query('rollback');
  }
}

function fixtures(client) {
  const state = { providerId: null, otherId: null, paymentId: randomUUID() };

  async function seedBase() {
    state.providerId = await makeUser(client);
    state.otherId = await makeUser(client);
    await client.query(`
      insert into public.payments (id, booking_id, purpose, amount, status, razorpay_payment_id, paid_at)
      values ($1::uuid, $2::uuid, 'balance', 242900, 'paid', $3::text, now())
    `, [state.paymentId, randomUUID(), `pso-${randomUUID()}`]);
    await client.query(`
      insert into public.providers (id, city, kyc_status, razorpay_account_id)
      values ($1::uuid, 'PSO test city', 'verified', $2::text)
    `, [state.providerId, `acc_pso_${randomUUID()}`]);
  }

  async function seedPayout(fields) {
    const row = (await client.query(`
      insert into public.payouts (booking_id, provider_id, gross, commission, gst_on_commission, amount,
                                  status, release_after, transferred_at)
      values ($1::uuid, $2::uuid, 240000, 10000, 1800, 228200, $3::public.payout_status,
              $4::timestamptz, $5::timestamptz)
      returning id
    `, [randomUUID(), state.providerId, fields.status ?? 'pending', fields.releaseAfter, fields.transferredAt ?? null])).rows[0];
    return row.id;
  }

  async function seedTransfer(payoutId, fields = {}) {
    const f = {
      status: 'pending', attempts: 0, lastError: null, releaseAfter: hours(-1), nextAttemptAt: null,
      rail: 'payouts', processingStartedAt: null, transferredAt: null, utr: null,
      reversedAmount: 0, recoveredAmount: 0, amount: 228200, ...fields,
    };
    await client.query(`
      insert into public.payout_transfers (payout_id, source_payment_id, amount, status, attempts, last_error,
                                           release_after, next_attempt_at, rail, processing_started_at,
                                           transferred_at, utr, reversed_amount, recovered_amount)
      values ($1::uuid, $2::uuid, $3::int, $4::public.transfer_status, $5::int, $6::text, $7::timestamptz,
              $8::timestamptz, $9::text, $10::timestamptz, $11::timestamptz, $12::text, $13::int, $14::int)
    `, [payoutId, state.paymentId, f.amount, f.status, f.attempts, f.lastError, f.releaseAfter, f.nextAttemptAt,
      f.rail, f.processingStartedAt, f.transferredAt, f.utr, f.reversedAmount, f.recoveredAmount]);
  }

  return { state, seedBase, seedPayout, seedTransfer };
}

export async function run({ withClient }) {
  await withClient(async (client) => {
    await inTransaction(client, async () => {
      const { state, seedBase, seedPayout, seedTransfer } = fixtures(client);
      await seedBase();
      await setRailStatus(client, RAIL_ON);

      // Each case is one payout; the RPC must return exactly that state.
      const onHoldAt = hours(24);
      const onHold = await seedPayout({ releaseAfter: onHoldAt });
      await seedTransfer(onHold, { releaseAfter: onHoldAt });

      const needsAccount = await seedPayout({ releaseAfter: hours(-1) });
      await seedTransfer(needsAccount);

      const retryAt = minutes(10);
      const retrying = await seedPayout({ releaseAfter: hours(-1) });
      await seedTransfer(retrying, { rail: 'route', attempts: 2, lastError: 'gateway timeout', nextAttemptAt: retryAt });

      const processingAt = minutes(-2);
      const processing = await seedPayout({ releaseAfter: hours(-1) });
      await seedTransfer(processing, { status: 'processing', processingStartedAt: processingAt });

      const transferredAt = hours(-1);
      const transferred = await seedPayout({ status: 'transferred', releaseAfter: hours(-2), transferredAt });
      await seedTransfer(transferred, { status: 'transferred', transferredAt, utr: 'UTR-PSO-1' });

      const failed = await seedPayout({ status: 'failed', releaseAfter: hours(-1) });

      const reversed = await seedPayout({ status: 'reversed', releaseAfter: hours(-2), transferredAt });
      await seedTransfer(reversed, { status: 'reversed', reversedAmount: 228200, transferredAt });

      const frozen = await seedPayout({ status: 'frozen', releaseAfter: hours(-1) });

      const all = [onHold, needsAccount, retrying, processing, transferred, failed, reversed, frozen];
      const rows = await statuses(client, state.providerId, all);
      const byId = new Map(rows.map((row) => [row.payout_id, row]));
      assert.equal(rows.length, all.length, 'one status row per payout');

      assert.equal(byId.get(onHold).payout_state, 'on_hold');
      assert.ok(sameInstant(byId.get(onHold).hold_until, onHoldAt), 'hold_until is the later of payout and transfer release');

      assert.equal(byId.get(needsAccount).payout_state, 'needs_account');

      assert.equal(byId.get(retrying).payout_state, 'retrying');
      assert.equal(byId.get(retrying).failed_attempts, 2);
      assert.ok(sameInstant(byId.get(retrying).state_at, retryAt), 'retrying carries the next attempt time');

      assert.equal(byId.get(processing).payout_state, 'processing');
      assert.ok(sameInstant(byId.get(processing).state_at, processingAt), 'processing carries the attempt start');

      const transferredRow = byId.get(transferred);
      assert.equal(transferredRow.payout_state, 'transferred');
      assert.equal(transferredRow.transferred_amount, 228200);
      assert.equal(transferredRow.utr, 'UTR-PSO-1');
      assert.ok(sameInstant(transferredRow.state_at, transferredAt), 'transferred carries the transfer date');

      assert.equal(byId.get(failed).payout_state, 'failed');

      assert.equal(byId.get(reversed).payout_state, 'reversed');
      assert.equal(byId.get(reversed).reversed_amount, 228200);

      assert.equal(byId.get(frozen).payout_state, 'dispute_hold');

      // Caller isolation: another user sees none of this provider's payouts.
      assert.deepEqual(await statuses(client, state.otherId, all), [], 'another user gets no rows');
    });

    await inTransaction(client, async () => {
      const { state, seedBase, seedPayout, seedTransfer } = fixtures(client);
      await seedBase();

      // An explicit "disabled" rail stays "not enabled" even after a transfer has succeeded elsewhere.
      await setRailStatus(client, RAIL_OFF);
      const priorSuccess = await seedPayout({ status: 'transferred', releaseAfter: hours(-3), transferredAt: hours(-3) });
      await seedTransfer(priorSuccess, { status: 'transferred', transferredAt: hours(-3) });

      const retryAt = minutes(5);
      const railOff = await seedPayout({ releaseAfter: hours(-1) });
      await seedTransfer(railOff, { rail: 'route', attempts: 1, nextAttemptAt: retryAt });

      const railOffFirst = await seedPayout({ releaseAfter: hours(-1) });
      await seedTransfer(railOffFirst, { rail: 'route' });

      const rows = await statuses(client, state.providerId, [railOff, railOffFirst]);
      const byId = new Map(rows.map((row) => [row.payout_id, row]));
      assert.equal(byId.get(railOff).payout_state, 'rail_not_enabled');
      assert.equal(byId.get(railOff).failed_attempts, 1);
      assert.ok(sameInstant(byId.get(railOff).state_at, retryAt), 'rail-off state carries the next attempt time');
      assert.equal(byId.get(railOffFirst).payout_state, 'rail_not_enabled');
      assert.equal(byId.get(railOffFirst).state_at, null);
    });

    await inTransaction(client, async () => {
      const { state, seedBase, seedPayout, seedTransfer } = fixtures(client);
      await seedBase();

      // A malformed or missing status row with no transfer ever succeeded reads as not enabled.
      await client.query(`update public.payout_transfers set transferred_at = null where transferred_at is not null`);
      await setRailStatus(client, { enabled: 'yes', route_enabled: 'maybe' });
      const malformed = await seedPayout({ releaseAfter: hours(-1) });
      await seedTransfer(malformed, { rail: 'route' });

      await setRailStatus(client, null);
      const missing = await seedPayout({ releaseAfter: hours(-1) });
      await seedTransfer(missing, { rail: 'route' });

      const rows = await statuses(client, state.providerId, [malformed, missing]);
      for (const row of rows) {
        assert.equal(row.payout_state, 'rail_not_enabled', 'unknown rail with no success is not enabled');
      }
    });

    await inTransaction(client, async () => {
      const { state, seedBase, seedPayout, seedTransfer } = fixtures(client);
      await seedBase();

      // Unknown rail after a transfer has succeeded means the executor has not reported yet: treat as processing.
      await setRailStatus(client, null);
      const success = await seedPayout({ status: 'transferred', releaseAfter: hours(-3), transferredAt: hours(-3) });
      await seedTransfer(success, { status: 'transferred', transferredAt: hours(-3) });

      const pending = await seedPayout({ releaseAfter: hours(-1) });
      await seedTransfer(pending, { rail: 'route' });

      const [row] = await statuses(client, state.providerId, [pending]);
      assert.equal(row.payout_state, 'processing');
    });

    await inTransaction(client, async () => {
      const { state, seedBase } = fixtures(client);
      await seedBase();
      await setRailStatus(client, RAIL_ON);

      // Input guards: a raised error aborts the transaction, so each guard is isolated in a savepoint.
      await client.query('savepoint pso_guard_ids');
      await client.query(`select set_config('request.jwt.claim.sub', $1::text, false)`, [state.providerId]);
      await client.query('set role authenticated');
      await assert.rejects(
        () => client.query('select * from public.get_my_payout_statuses($1::uuid[])',
          [Array.from({ length: 501 }, () => randomUUID())]),
        (error) => /invalid payout list/.test(error.message),
        'more than 500 ids is rejected',
      );
      await client.query('rollback to savepoint pso_guard_ids');

      await client.query('savepoint pso_guard_anon');
      await client.query(`select set_config('request.jwt.claim.sub', '', false)`);
      await client.query('set role authenticated');
      await assert.rejects(
        () => client.query('select * from public.get_my_payout_statuses($1::uuid[])', [[randomUUID()]]),
        (error) => /sign in required/.test(error.message),
        'anonymous callers are rejected',
      );
      await client.query('rollback to savepoint pso_guard_anon');
    });
  });
}
