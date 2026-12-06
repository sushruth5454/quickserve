import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

// WP-CX10b / migration 0159: admin pending counts and bounded list paging.

const MIGRATION = new URL('../migrations/0159_cx_admin_counts_paging.sql', import.meta.url);

const iso = (month, day) => `2099-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T00:00:00Z`;

async function makeUser(client) {
  const id = randomUUID();
  const digits = randomUUID().replace(/\D/g, '').slice(0, 10);
  await client.query(
    `insert into auth.users (id, phone, raw_user_meta_data) values ($1::uuid, $2::text, '{}'::jsonb)`,
    [id, `+1556${digits}`],
  );
  return id;
}

async function as(client, uid, sql, params = []) {
  await client.query(`select set_config('request.jwt.claim.sub', $1::text, false)`, [uid]);
  await client.query('set role authenticated');
  try {
    return (await client.query(sql, params)).rows;
  } finally {
    await client.query('reset role');
  }
}

async function value(client, uid, sql, params = []) {
  return (await as(client, uid, sql, params))[0].value;
}

async function denied(client, uid, sql, params, label) {
  await client.query(`select set_config('request.jwt.claim.sub', $1::text, false)`, [uid]);
  await client.query('set role authenticated');
  try {
    await assert.rejects(
      () => client.query(sql, params),
      (error) => error.code === 'P0001' && /admin only/.test(error.message),
      `${label} must reject a non-admin`,
    );
  } finally {
    await client.query('reset role');
  }
}

async function seedMoney(client, ids) {
  const paymentId = randomUUID();
  await client.query(`
    insert into public.payments (id, booking_id, purpose, amount, status, razorpay_payment_id, paid_at)
    values ($1::uuid, $2::uuid, 'balance', 20000, 'paid', $3::text, now())
  `, [paymentId, randomUUID(), `cx10b-${randomUUID()}`]);
  ids.payments.push(paymentId);

  const refunds = {};
  for (const [name, status, day, startedAt] of [
    ['failedOld', 'failed', 1, null],
    ['failedMid', 'failed', 2, null],
    ['failedNew', 'failed', 3, null],
    ['stale', 'processing', 4, '2000-01-01T00:00:00Z'],
  ]) {
    refunds[name] = (await client.query(`
      insert into public.refunds (payment_id, amount, status, attempts, last_error, created_at, processing_started_at)
      values ($1::uuid, 100, $2::public.refund_status, 1, 'cx10b fixture', $3::timestamptz, $4::timestamptz)
      returning id
    `, [paymentId, status, iso(7, day), startedAt])).rows[0].id;
  }
  ids.refunds.push(...Object.values(refunds));

  const payouts = {};
  for (const [name, status, day] of [
    ['failedOld', 'failed', 1],
    ['failedNew', 'failed', 2],
    ['pendingWithError', 'pending', 3],
  ]) {
    payouts[name] = (await client.query(`
      insert into public.payouts (booking_id, provider_id, gross, commission, gst_on_commission, amount, status,
                                  release_after, created_at)
      values ($1::uuid, $2::uuid, 1000, 100, 18, 882, $3::public.payout_status, $4::timestamptz, $4::timestamptz)
      returning id
    `, [randomUUID(), randomUUID(), status, iso(7, day)])).rows[0].id;
  }
  ids.payouts.push(...Object.values(payouts));

  const transfers = {};
  for (const [name, status, day, error, startedAt] of [
    ['failed', 'failed', 2, 'cx10b transfer error', null],
    ['stale', 'processing', 3, null, '2000-01-01T00:00:00Z'],
  ]) {
    transfers[name] = (await client.query(`
      insert into public.payout_transfers (payout_id, source_payment_id, amount, status, attempts, last_error,
                                           created_at, processing_started_at, release_after)
      values ($1::uuid, $2::uuid, 100, $3::public.transfer_status, 1, $4::text, $5::timestamptz, $6::timestamptz,
              $5::timestamptz)
      returning id
    `, [payouts.pendingWithError, paymentId, status, error, iso(7, day), startedAt])).rows[0].id;
  }
  ids.transfers.push(...Object.values(transfers));
  return { refunds, payouts, transfers };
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
  const ids = {
    users: [], documents: [], shops: [], audit: [], rfqs: [],
    payments: [], refunds: [], payouts: [], transfers: [],
  };
  await withClient(async (client) => {
    const adminId = await makeUser(client);
    const otherId = await makeUser(client);
    ids.users.push(adminId, otherId);
    await client.query('insert into public.admins (user_id) values ($1::uuid)', [adminId]);
    try {
      // --- dashboard pending counts -------------------------------------------------------------
      const before = (await value(client, adminId, `select public.admin_dashboard(30) as value`)).totals;
      assert.equal(typeof before.documents_pending, 'number', 'dashboard must expose documents_pending');
      assert.equal(typeof before.shop_approvals_pending, 'number', 'dashboard must expose shop_approvals_pending');
      assert.equal(typeof before.providers_pending, 'number', 'existing totals must stay');

      const city = `CX10B ${randomUUID().slice(0, 8)}`;
      const providerIds = [];
      for (let index = 1; index <= 5; index += 1) {
        const id = await makeUser(client);
        ids.users.push(id);
        providerIds.push(id);
        await client.query(`
          insert into public.providers (id, city, kyc_status, submitted_at, admin_review_status, is_online, paused,
                                        suspended, created_at)
          values ($1::uuid, $2::text, 'verified', $3::timestamptz, 'approved', true, false, false, $3::timestamptz)
        `, [id, city, iso(6, index)]);
      }
      for (const [index, status] of [[1, 'pending'], [2, 'pending'], [3, 'pending'], [4, 'approved']]) {
        ids.documents.push((await client.query(`
          insert into public.provider_documents (provider_id, doc_type, status, file_path, created_at)
          values ($1::uuid, 'fssai', $2::text, $3::text, $4::timestamptz)
          returning id
        `, [providerIds[index - 1], status, `cx10b/${randomUUID()}.pdf`, iso(6, index)])).rows[0].id);
      }
      for (const status of ['submitted', 'under_review', 'draft', 'verified']) {
        const owner = await makeUser(client);
        ids.users.push(owner);
        ids.shops.push((await client.query(`
          insert into public.shops (owner_id, name, status) values ($1::uuid, $2::text, $3::text) returning id
        `, [owner, `CX10B shop ${status}`, status])).rows[0].id);
      }
      const after = (await value(client, adminId, `select public.admin_dashboard(30) as value`)).totals;
      assert.equal(after.documents_pending - before.documents_pending, 3, 'pending documents counted');
      assert.equal(after.shop_approvals_pending - before.shop_approvals_pending, 2, 'submitted and under_review shops counted');
      assert.equal(after.support_open, before.support_open, 'untouched totals do not move');

      // --- people ------------------------------------------------------------------------------
      const people = (limit, offset) => as(client, adminId,
        `select id, created_at from public.admin_list_providers('all', $1::text, $2::int, $3::int)`,
        [city, limit, offset]);
      const legacyPeople = await as(client, adminId, `select id from public.admin_list_providers('all', $1::text)`, [city]);
      const allPeople = await people(null, 0);
      assert.deepEqual(allPeople.map((row) => row.id), legacyPeople.map((row) => row.id), 'null limit equals the two-argument call');
      assert.deepEqual(allPeople.map((row) => row.id), [...providerIds].reverse(), 'people are newest first');
      const peoplePages = [...await people(2, 0), ...await people(2, 2), ...await people(2, 4)];
      assert.deepEqual(peoplePages.map((row) => row.id), allPeople.map((row) => row.id), 'people pages concatenate to the full list');
      assert.equal((await people(2, 4)).length, 1, 'the last people page is short');

      // --- document queue ----------------------------------------------------------------------
      const docs = (limit, offset) => as(client, adminId,
        `select document_id from public.admin_list_document_queue($1::int, $2::int)`, [limit, offset]);
      const legacyDocs = await as(client, adminId, `select document_id from public.admin_list_document_queue($1::int)`, [100]);
      const defaultDocs = await as(client, adminId, `select document_id from public.admin_list_document_queue()`);
      assert.deepEqual(defaultDocs.map((row) => row.document_id), legacyDocs.map((row) => row.document_id), 'default equals limit 100');
      const allDocs = (await docs(500, 0)).map((row) => row.document_id);
      const mine = ids.documents.slice(0, 3);
      assert.deepEqual(allDocs.filter((id) => mine.includes(id)), mine, 'pending documents are oldest first and the approved one is excluded');
      const docPages = [...await docs(2, 0), ...await docs(2, 2), ...await docs(2, 4)].map((row) => row.document_id);
      assert.deepEqual(docPages, allDocs.slice(0, 6), 'document pages are stable and do not overlap');

      // --- audit -------------------------------------------------------------------------------
      const target = randomUUID();
      for (let index = 1; index <= 5; index += 1) {
        ids.audit.push((await client.query(`
          insert into public.admin_audit_log (admin_id, action, target_id, details, at)
          values ($1::uuid, $2::text, $3::uuid, '{}'::jsonb, $4::timestamptz) returning id
        `, [adminId, `cx10b.${index}`, target, iso(5, index)])).rows[0].id);
      }
      const audit = (limit, offset) => value(client, adminId,
        `select public.admin_list_audit($1::uuid, $2::int, $3::int) as value`, [target, limit, offset]);
      const legacyAudit = await value(client, adminId, `select public.admin_list_audit($1::uuid, $2::int) as value`, [target, 100]);
      assert.deepEqual(legacyAudit.map((row) => row.action), ['cx10b.5', 'cx10b.4', 'cx10b.3', 'cx10b.2', 'cx10b.1']);
      const auditPages = [...await audit(2, 0), ...await audit(2, 2), ...await audit(2, 4)];
      assert.deepEqual(auditPages.map((row) => row.action), legacyAudit.map((row) => row.action), 'audit pages concatenate');
      await assert.rejects(() => audit(0, 0), /limit must be between 1 and 500/);
      await assert.rejects(() => audit(501, 0), /limit must be between 1 and 500/);
      await assert.rejects(() => audit(10, -1), /offset must not be negative/);

      // --- RFQs --------------------------------------------------------------------------------
      const rfq = {};
      // Replica mode skips foreign keys and triggers; the RPCs under test only read these rows.
      await replica(client, async () => {
        for (const [name, status, day] of [
          ['openOlder', 'open', 1], ['openNewer', 'open', 2], ['closedOlder', 'closed', 3], ['closedNewer', 'closed', 4],
        ]) {
          rfq[name] = (await client.query(`
            insert into public.rfqs (customer_id, category_id, title, city, area, lat, lng, needed_by, status, expires_at,
                                     created_at)
            values ($1::uuid, $2::uuid, $3::text, 'CX10B', 'Area', 16.5, 80.6, '2099-12-31', $4::text,
                    '2099-12-31T00:00:00Z', $5::timestamptz)
            returning id
          `, [randomUUID(), randomUUID(), `CX10B ${name}`, status, iso(4, day)])).rows[0].id;
        }
      });
      ids.rfqs.push(...Object.values(rfq));
      const rfqPage = async (args) => (await value(client, adminId, `select public.admin_rfq_dashboard(${args}) as value`)).recent_rfqs.map((row) => row.id);
      assert.deepEqual(
        await rfqPage(''),
        [rfq.closedNewer, rfq.closedOlder, rfq.openNewer, rfq.openOlder],
        'no arguments keeps the newest-first top 20',
      );
      assert.deepEqual(
        await rfqPage('4, 0'),
        [rfq.openNewer, rfq.openOlder, rfq.closedNewer, rfq.closedOlder],
        'a page puts open RFQs without quotes first',
      );
      assert.deepEqual(await rfqPage('2, 2'), [rfq.closedNewer, rfq.closedOlder], 'RFQ pages continue where the last ended');
      const dashboard = await value(client, adminId, `select public.admin_rfq_dashboard(2, 0) as value`);
      assert.equal(typeof dashboard.total_rfqs, 'number', 'aggregates are returned with every page');

      // --- stuck money and problem payouts -----------------------------------------------------
      const money = await replica(client, () => seedMoney(client, ids));
      const stuck = (args) => value(client, adminId, `select public.admin_list_stuck_money(${args}) as value`);
      const mineRefunds = new Set(Object.values(money.refunds));
      const mineTransfers = new Set(Object.values(money.transfers));
      const refundIds = (data) => data.refunds.map((row) => row.refund_id).filter((id) => mineRefunds.has(id));
      const transferIds = (data) => data.transfers.map((row) => row.transfer_id).filter((id) => mineTransfers.has(id));
      const legacyStuck = await stuck('');
      assert.deepEqual(
        refundIds(legacyStuck),
        [money.refunds.stale, money.refunds.failedNew, money.refunds.failedMid, money.refunds.failedOld],
        'no arguments keeps newest-first',
      );
      assert.deepEqual(transferIds(legacyStuck), [money.transfers.stale, money.transfers.failed]);
      const pagedStuck = await stuck('500, 0');
      assert.deepEqual(
        refundIds(pagedStuck),
        [money.refunds.failedNew, money.refunds.failedMid, money.refunds.failedOld, money.refunds.stale],
        'a page lists failed refunds before stale processing ones',
      );
      assert.deepEqual(transferIds(pagedStuck), [money.transfers.failed, money.transfers.stale]);
      assert.equal(
        pagedStuck.refunds.length, legacyStuck.refunds.length,
        'a page large enough to hold everything returns the same rows as no arguments',
      );
      const stuckPages = [...(await stuck('2, 0')).refunds, ...(await stuck('2, 2')).refunds, ...(await stuck('2, 4')).refunds];
      assert.deepEqual(
        stuckPages.map((row) => row.refund_id).filter((id) => mineRefunds.has(id)),
        refundIds(pagedStuck).slice(0, stuckPages.filter((row) => mineRefunds.has(row.refund_id)).length),
        'refund pages are stable and in the same order',
      );
      assert.equal((await stuck('2, 0')).refunds.length, 2);

      const problem = (args) => value(client, adminId, `select public.admin_list_problem_payouts(${args}) as value`);
      const minePayouts = new Set(Object.values(money.payouts));
      const payoutIds = (data) => data.payouts.map((row) => row.id).filter((id) => minePayouts.has(id));
      const legacyProblem = await problem('');
      assert.deepEqual(
        payoutIds(legacyProblem),
        [money.payouts.pendingWithError, money.payouts.failedNew, money.payouts.failedOld],
        'no arguments keeps newest-first',
      );
      const pagedProblem = await problem('500, 0');
      assert.deepEqual(
        payoutIds(pagedProblem),
        [money.payouts.failedNew, money.payouts.failedOld, money.payouts.pendingWithError],
        'a page lists failed payouts first',
      );
      const withTransfers = pagedProblem.payouts.find((row) => row.id === money.payouts.pendingWithError);
      assert.equal(withTransfers.transfers.length, 2, 'transfers stay nested under their payout');
      assert.equal((await problem('1, 0')).payouts.length, 1);
      assert.equal((await problem('1, 1')).payouts.length, 1);

      // --- authorisation -----------------------------------------------------------------------
      await denied(client, otherId, `select public.admin_dashboard(30)`, [], 'admin_dashboard');
      await denied(client, otherId, `select * from public.admin_list_providers('all', null, 5, 0)`, [], 'admin_list_providers');
      await denied(client, otherId, `select * from public.admin_list_document_queue(5, 0)`, [], 'admin_list_document_queue');
      await denied(client, otherId, `select public.admin_list_audit(null, 5, 0)`, [], 'admin_list_audit');
      await denied(client, otherId, `select public.admin_rfq_dashboard(5, 0)`, [], 'admin_rfq_dashboard');
      await denied(client, otherId, `select public.admin_list_stuck_money(5, 0)`, [], 'admin_list_stuck_money');
      await denied(client, otherId, `select public.admin_list_problem_payouts(5, 0)`, [], 'admin_list_problem_payouts');
      await client.query('set role anon');
      try {
        for (const sql of [
          `select public.admin_list_stuck_money(5, 0)`,
          `select public.admin_list_problem_payouts(5, 0)`,
          `select public.admin_list_audit(null, 5, 0)`,
          `select public.admin_rfq_dashboard(5, 0)`,
        ]) {
          await assert.rejects(() => client.query(sql), (error) => error.code === '42501', `anon must not execute ${sql}`);
        }
      } finally {
        await client.query('reset role');
      }

      // --- a single overload per function (PostgREST named-argument calls stay unambiguous) ---
      const overloads = (await client.query(`
        select p.proname, count(*)::int as n
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and p.proname in ('admin_list_providers', 'admin_list_document_queue', 'admin_list_audit',
                             'admin_list_stuck_money', 'admin_list_problem_payouts', 'admin_rfq_dashboard')
         group by p.proname
      `)).rows;
      assert.equal(overloads.length, 6);
      assert.ok(overloads.every((row) => row.n === 1), `each paged RPC must have one signature; actual=${JSON.stringify(overloads)}`);

      // --- the migration runner owns the transaction and may apply the file more than once ---------
      const migrationSql = await readFile(MIGRATION, 'utf8');
      const statements = migrationSql.replace(/--.*$/gm, '').replace(/\$\$[\s\S]*?\$\$/g, '$$$$');
      assert.ok(!/^\s*(begin|commit|rollback|start\s+transaction|end)\s*;/gim.test(statements),
        'migration 0159 must not contain transaction-control statements');
      const runnerApply = async (ending) => {
        try {
          await client.query(`begin;\n${migrationSql}\n${ending};`);
        } catch (error) {
          await client.query('rollback').catch(() => undefined);
          throw error;
        }
      };
      await runnerApply('rollback');
      await runnerApply('commit');
      await runnerApply('commit');
      const reapplied = (await client.query(`
        select p.proname, count(*)::int as n, bool_or(has_function_privilege('authenticated', p.oid, 'execute')) as authed,
               bool_or(has_function_privilege('anon', p.oid, 'execute')) as anon
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and p.proname in ('admin_list_providers', 'admin_list_document_queue', 'admin_list_audit',
                             'admin_list_stuck_money', 'admin_list_problem_payouts', 'admin_rfq_dashboard')
         group by p.proname
      `)).rows;
      assert.equal(reapplied.length, 6);
      assert.ok(reapplied.every((row) => row.n === 1 && row.authed && !row.anon),
        `re-applied migration keeps one signature and the same grants; actual=${JSON.stringify(reapplied)}`);
      assert.equal((await people(2, 0)).length, 2, 'paged people RPC callable after re-apply');
      assert.equal(typeof (await value(client, adminId, `select public.admin_dashboard(30) as value`)).totals.documents_pending, 'number');
      await denied(client, otherId, `select * from public.admin_list_providers('all', null, 5, 0)`, [], 'admin_list_providers after re-apply');
    } finally {
      await client.query('reset role').catch(() => undefined);
      await replica(client, async () => {
        await client.query('delete from public.payout_transfers where id = any($1::uuid[])', [ids.transfers]);
        await client.query('delete from public.payouts where id = any($1::uuid[])', [ids.payouts]);
        await client.query('delete from public.refunds where id = any($1::uuid[])', [ids.refunds]);
        await client.query('delete from public.payments where id = any($1::uuid[])', [ids.payments]);
        await client.query('delete from public.rfqs where id = any($1::uuid[])', [ids.rfqs]);
      });
      await client.query('delete from public.admin_audit_log where id = any($1::bigint[])', [ids.audit]);
      await client.query('delete from public.provider_documents where id = any($1::uuid[])', [ids.documents]);
      await client.query('delete from public.shops where id = any($1::uuid[])', [ids.shops]);
      await client.query('delete from public.admins where user_id = any($1::uuid[])', [ids.users]);
      await client.query('delete from auth.users where id = any($1::uuid[])', [ids.users]);
    }
  });
}
