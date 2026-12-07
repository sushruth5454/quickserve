import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Migration 0182: get_my_payout_statuses derives one read-only state per payout.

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

async function statuses(client, uid, payoutIds) {
  await client.query(`select set_config('request.jwt.claim.sub', $1::text, false)`, [uid]);
  await client.query('set role authenticated');
  try {
    return (await client.query(
      'select * from public.get_my_payout_statuses($1::uuid[])',
      [payoutIds],
    )).rows;
  } finally {
    await client.query('reset role');
  }
}

async function replica(client, callback) {
  await client.query('set session_replication_role = replica');
  try {
    return await callback();
  } finally {
    await client.query('reset session_replication_role');
  }
}

export async function run({ withClient }) {
  const ids = { users: [], payments: [], providers: [], payouts: [], transfers: [] };

  await withClient(async (client) => {
    const providerId = await makeUser(client);
    const otherId = await makeUser(client);
    ids.users.push(providerId, otherId);

    const paymentId = randomUUID();
    await replica(client, async () => {
      await client.query(`
        insert into public.payments (id, booking_id, purpose, amount, status, razorpay_payment_id, paid_at)
        values ($1::uuid, $2::uuid, 'balance', 242900, 'paid', $3::text, now())
      `, [paymentId, randomUUID(), `pso-${randomUUID()}`]);
      ids.payments.push(paymentId);

      await client.query(`
        insert into public.providers (id, city, kyc_status, razorpay_account_id)
        values ($1::uuid, 'PSO test city', 'verified', $2::text)
      `, [providerId, `acc_pso_${randomUUID()}`]);
      ids.providers.push(providerId);
    });

    const seedPayout = (fields) => replica(client, async () => {
      const row = (await client.query(`
        insert into public.payouts (booking_id, provider_id, gross, commission, gst_on_commission, amount,
                                    status, release_after, transferred_at)
        values ($1::uuid, $2::uuid, 240000, 10000, 1800, 228200, $3::public.payout_status,
                $4::timestamptz, $5::timestamptz)
        returning id
      `, [randomUUID(), providerId, fields.status ?? 'pending', fields.releaseAfter, fields.transferredAt ?? null])).rows[0];
      ids.payouts.push(row.id);
      return row.id;
    });

    const seedTransfer = (payoutId, fields = {}) => replica(client, async () => {
      const f = {
        status: 'pending', attempts: 0, lastError: null, releaseAfter: hours(-1), nextAttemptAt: null,
        rail: 'payouts', processingStartedAt: null, transferredAt: null, utr: null,
        reversedAmount: 0, recoveredAmount: 0, amount: 228200, ...fields,
      };
      const row = (await client.query(`
        insert into public.payout_transfers (payout_id, source_payment_id, amount, status, attempts, last_error,
                                             release_after, next_attempt_at, rail, processing_started_at,
                                             transferred_at, utr, reversed_amount, recovered_amount)
        values ($1::uuid, $2::uuid, $3::int, $4::public.transfer_status, $5::int, $6::text, $7::timestamptz,
                $8::timestamptz, $9::text, $10::timestamptz, $11::timestamptz, $12::text, $13::int, $14::int)
        returning id
      `, [payoutId, paymentId, f.amount, f.status, f.attempts, f.lastError, f.releaseAfter, f.nextAttemptAt,
        f.rail, f.processingStartedAt, f.transferredAt, f.utr, f.reversedAmount, f.recoveredAmount])).rows[0];
      ids.transfers.push(row.id);
    });

    try {
      // Each case is one payout; the RPC must return exactly that state.
      const onHoldAt = hours(24);
      const onHold = await seedPayout({ releaseAfter: onHoldAt });
      await seedTransfer(onHold, { releaseAfter: onHoldAt });

      const needsAccount = await seedPayout({ releaseAfter: hours(-1) });
      await seedTransfer(needsAccount);

      const railOffAt = minutes(5);
      const railOff = await seedPayout({ releaseAfter: hours(-1) });
      await seedTransfer(railOff, {
        rail: 'route', attempts: 1, lastError: 'RAZORPAYX_ACCOUNT_NUMBER is not configured', nextAttemptAt: railOffAt,
      });

      const retrying = await seedPayout({ releaseAfter: hours(-1) });
      await seedTransfer(retrying, {
        rail: 'route', attempts: 2, lastError: 'gateway timeout', nextAttemptAt: minutes(10),
      });

      const processingAt = minutes(-2);
      const processing = await seedPayout({ releaseAfter: hours(-1) });
      await seedTransfer(processing, { status: 'processing', processingStartedAt: processingAt });

      const transferredAt = hours(-1);
      const transferred = await seedPayout({ status: 'transferred', releaseAfter: hours(-2), transferredAt });
      await seedTransfer(transferred, { status: 'transferred', transferredAt, utr: 'UTR-PSO-1' });

      const failed = await seedPayout({ status: 'failed', releaseAfter: hours(-1) });

      const reversed = await seedPayout({ status: 'reversed', releaseAfter: hours(-2) });
      await seedTransfer(reversed, { status: 'reversed', reversedAmount: 228200, transferredAt });

      const frozen = await seedPayout({ status: 'frozen', releaseAfter: hours(-1) });

      const all = [onHold, needsAccount, railOff, retrying, processing, transferred, failed, reversed, frozen];
      const rows = await statuses(client, providerId, all);
      const byId = new Map(rows.map((row) => [row.payout_id, row]));
      assert.equal(rows.length, all.length, 'one status row per payout');

      assert.equal(byId.get(onHold).payout_state, 'on_hold');
      assert.ok(sameInstant(byId.get(onHold).hold_until, onHoldAt), 'hold_until is the later of payout and transfer release');

      assert.equal(byId.get(needsAccount).payout_state, 'needs_account');

      assert.equal(byId.get(railOff).payout_state, 'rail_not_enabled');
      assert.equal(byId.get(railOff).failed_attempts, 1);
      assert.ok(sameInstant(byId.get(railOff).state_at, railOffAt), 'rail-off state carries the next attempt time');

      assert.equal(byId.get(retrying).payout_state, 'retrying');
      assert.equal(byId.get(retrying).failed_attempts, 2);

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
      assert.deepEqual(await statuses(client, otherId, all), [], 'another user gets no rows');

      // Input guards; each runs in a savepoint so a raised error does not abort the outer transaction.
      await client.query('savepoint pso_guard_ids');
      await assert.rejects(
        () => statuses(client, providerId, Array.from({ length: 501 }, () => randomUUID())),
        (error) => /invalid payout list/.test(error.message),
        'more than 500 ids is rejected',
      );
      await client.query('rollback to savepoint pso_guard_ids');

      await client.query('savepoint pso_guard_anon');
      await client.query(`select set_config('request.jwt.claim.sub', '', false)`);
      await client.query('set role authenticated');
      try {
        await assert.rejects(
          () => client.query('select * from public.get_my_payout_statuses($1::uuid[])', [all]),
          (error) => /sign in required/.test(error.message),
          'anonymous callers are rejected',
        );
      } finally {
        await client.query('reset role');
        await client.query('rollback to savepoint pso_guard_anon');
      }
    } finally {
      await client.query('reset role').catch(() => undefined);
      await replica(client, async () => {
        await client.query('delete from public.payout_transfers where id = any($1::uuid[])', [ids.transfers]);
        await client.query('delete from public.payouts where id = any($1::uuid[])', [ids.payouts]);
        await client.query('delete from public.providers where id = any($1::uuid[])', [ids.providers]);
        await client.query('delete from public.payments where id = any($1::uuid[])', [ids.payments]);
      });
    }
  });
}
