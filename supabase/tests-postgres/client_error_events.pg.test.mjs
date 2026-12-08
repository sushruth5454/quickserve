import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

async function asRole(client, role, callback) {
  await client.query(`set role ${role}`);
  try {
    return await callback();
  } finally {
    await client.query('reset role');
  }
}

async function asUser(client, uid, callback) {
  await client.query(`select set_config('request.jwt.claim.sub', $1::text, false)`, [uid ?? '']);
  await client.query(`select set_config('request.jwt.claim.role', 'authenticated', false)`);
  return asRole(client, 'authenticated', callback);
}

async function expectRejection(callback, label) {
  let actual = null;
  try {
    await callback();
  } catch (error) {
    actual = error;
  }
  assert.ok(actual, `${label} should be rejected`);
  return actual;
}

async function insertEvent(client, { fingerprint, occurrences = 1, installId, createdAt = null, platform = 'android' }) {
  await client.query(
    `insert into public.client_error_events
       (fingerprint, error_name, message, stack, route, source, app_version, platform,
        install_id, occurrences, created_at)
     values ($1, 'TypeError', 'boom', 'stack', '/booking', 'global', '1.4.2', $2, $3, $4,
             coalesce($5::timestamptz, now()))`,
    [fingerprint, platform, installId, occurrences, createdAt],
  );
}

export async function run({ withClient }) {
  const adminId = randomUUID();
  const userId = randomUUID();
  const fingerprint = `fp-${randomUUID().slice(0, 12)}`;
  const oldFingerprint = `old-${randomUUID().slice(0, 12)}`;

  await withClient(async (client) => {
    await client.query(`insert into auth.users (id) values ($1::uuid), ($2::uuid)`, [adminId, userId]);
    await client.query(`insert into public.admins (user_id) values ($1::uuid)`, [adminId]);

    await insertEvent(client, { fingerprint, occurrences: 3, installId: 'install-aaaa1111' });
    await insertEvent(client, { fingerprint, occurrences: 2, installId: 'install-bbbb2222', platform: 'ios' });
    await insertEvent(client, {
      fingerprint: oldFingerprint,
      installId: 'install-cccc3333',
      createdAt: new Date(Date.now() - 40 * 24 * 3600 * 1000).toISOString(),
    });

    const relations = await client.query(`
      select
        has_table_privilege('anon', 'public.client_error_events', 'SELECT') as anon_select,
        has_table_privilege('authenticated', 'public.client_error_events', 'SELECT') as authenticated_select,
        has_table_privilege('authenticated', 'public.client_error_events', 'INSERT') as authenticated_insert,
        has_table_privilege('service_role', 'public.client_error_events', 'INSERT') as service_insert,
        has_function_privilege('anon', 'public.admin_client_error_summary(integer)', 'EXECUTE') as anon_summary,
        has_function_privilege('authenticated', 'public.admin_client_error_summary(integer)', 'EXECUTE') as authenticated_summary
    `);
    assert.deepEqual(relations.rows[0], {
      anon_select: false,
      authenticated_select: false,
      authenticated_insert: false,
      service_insert: true,
      anon_summary: false,
      authenticated_summary: true,
    });

    await asRole(client, 'anon', async () => {
      const error = await expectRejection(
        () => client.query('select count(*) from public.client_error_events'),
        'anon select',
      );
      assert.equal(error.code, '42501');
    });

    await asUser(client, userId, async () => {
      await expectRejection(
        () => client.query('select count(*) from public.client_error_events'),
        'authenticated select',
      );
      await expectRejection(
        () => client.query(`select public.admin_client_error_summary(24)`),
        'non-admin summary',
      );
    });

    const summary = await asUser(client, adminId, async () => (
      await client.query('select public.admin_client_error_summary(24) as body')
    ));
    const body = summary.rows[0].body;
    const entry = body.top.find((row) => row.fingerprint === fingerprint);
    assert.ok(entry, `fingerprint must be aggregated; actual=${JSON.stringify(body.top)}`);
    assert.equal(entry.events, 2);
    assert.equal(entry.occurrences, 5);
    assert.equal(entry.installs, 2);
    assert.equal(body.top.some((row) => row.fingerprint === oldFingerprint), false, 'old rows are outside the 24 h window');
    assert.ok(body.by_platform.some((row) => row.platform === 'ios'));

    await asUser(client, adminId, async () => {
      await expectRejection(
        () => client.query('select public.admin_client_error_summary(0)'),
        'window below range',
      );
    });

    const pruned = await asRole(client, 'service_role', async () => (
      await client.query('select public.prune_client_error_events() as deleted')
    ));
    assert.ok(pruned.rows[0].deleted >= 1, 'prune must delete the 40-day-old row');
    const remaining = await client.query(
      'select count(*)::int as n from public.client_error_events where fingerprint = $1',
      [oldFingerprint],
    );
    assert.equal(remaining.rows[0].n, 0);
    const recent = await client.query(
      'select count(*)::int as n from public.client_error_events where fingerprint = $1',
      [fingerprint],
    );
    assert.equal(recent.rows[0].n, 2);
  });
}
