import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const FN_SIG = 'public.consume_rate_limit(text,integer,integer)';

export async function run(context) {
  await context.withClient(async (client) => {
    const grants = (await client.query(`
      select
        has_function_privilege('anon', $1::text, 'EXECUTE') as anon_exec,
        has_function_privilege('authenticated', $1::text, 'EXECUTE') as authenticated_exec,
        has_function_privilege('public', $1::text, 'EXECUTE') as public_exec,
        has_function_privilege('service_role', $1::text, 'EXECUTE') as service_exec,
        has_table_privilege('anon', 'public.rate_limit_buckets', 'SELECT') as anon_table,
        has_table_privilege('authenticated', 'public.rate_limit_buckets', 'SELECT') as authenticated_table
    `, [FN_SIG])).rows[0];
    assert.deepEqual(
      {
        anon_exec: grants.anon_exec,
        authenticated_exec: grants.authenticated_exec,
        public_exec: grants.public_exec,
        service_exec: grants.service_exec,
        anon_table: grants.anon_table,
        authenticated_table: grants.authenticated_table,
      },
      {
        anon_exec: false,
        authenticated_exec: false,
        public_exec: false,
        service_exec: true,
        anon_table: false,
        authenticated_table: false,
      },
      `consume_rate_limit must be service_role-only; actual=${JSON.stringify(grants)}`,
    );

    for (const [label, args] of [
      ['empty key', ['', 10, 60]],
      ['zero limit', ['k', 0, 60]],
      ['zero window', ['k', 10, 0]],
      ['window above one day', ['k', 10, 86401]],
    ]) {
      await assert.rejects(
        client.query('select public.consume_rate_limit($1::text, $2::int, $3::int)', args),
        (error) => error.code === '22023',
        `${label} must be rejected with 22023`,
      );
    }
  });

  const key = `pgtest:${randomUUID()}`;
  const limit = 10;
  const attempts = 25;
  const clients = await Promise.all(Array.from({ length: attempts }, async () => {
    const client = await context.createClient();
    await client.connect();
    return client;
  }));
  try {
    const results = await Promise.all(clients.map((client) => client.query(
      'select public.consume_rate_limit($1::text, $2::int, $3::int) as allowed',
      [key, limit, 3600],
    )));
    const allowed = results.filter((result) => result.rows[0].allowed === true).length;
    assert.equal(allowed, limit, `parallel calls must allow exactly ${limit}; actual=${allowed}`);
  } finally {
    await Promise.all(clients.map((client) => client.end().catch(() => undefined)));
  }

  await context.withClient(async (client) => {
    const row = (await client.query(
      'select sum(count)::int as total from public.rate_limit_buckets where key = $1',
      [key],
    )).rows[0];
    assert.equal(row.total, attempts, `every attempt must be counted, including rejected ones; actual=${JSON.stringify(row)}`);

    const other = await client.query(
      'select public.consume_rate_limit($1::text, $2::int, $3::int) as allowed',
      [`${key}:other`, 1, 3600],
    );
    assert.equal(other.rows[0].allowed, true, 'a different key must have its own bucket');
  });
}
