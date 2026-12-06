import assert from 'node:assert/strict';

export async function run(context) {
  const overloads = await context.withClient((client) => client.query(`
    select p.pronargs, has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute,
           has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = '_create_session_booking'
  `));

  assert.equal(
    overloads.rows.length,
    1,
    `expected exactly one public._create_session_booking overload, found ${overloads.rows.length}: ${JSON.stringify(overloads.rows)}`,
  );
  assert.equal(overloads.rows[0].pronargs, 13);
  assert.equal(overloads.rows[0].anon_execute, false);
  assert.equal(overloads.rows[0].authenticated_execute, false);
}
