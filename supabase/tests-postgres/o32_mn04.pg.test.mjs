import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { assertLoopbackHttpUrl, assertPrivateTestStack } from './helpers.mjs';

let nextSlot = 0;
const fixtures = [];
const PgClient = pg.Client ?? pg.default?.Client;
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

async function bookingFixtureState(client, categoryId, providerId, serviceId, addressId, slot) {
  return (await client.query(`
    select jsonb_build_object(
      'category', to_jsonb(c),
      'provider', to_jsonb(p),
      'provider_service', to_jsonb(ps),
      'address', jsonb_build_object('id', a.id, 'city', a.city),
      'category_cities', coalesce((
        select jsonb_agg(to_jsonb(cc))
          from public.category_cities cc
         where cc.category_id = c.id
      ), '[]'::jsonb),
      'provider_documents', coalesce((
        select jsonb_agg(to_jsonb(pd))
          from public.provider_documents pd
         where pd.provider_id = p.id
           and (pd.category_id is null or pd.category_id = c.id)
      ), '[]'::jsonb),
      'archetype_flags', (
        select config.value
          from public.app_config config
         where config.key = 'archetype_flags'
      ),
      'bookability_checks', jsonb_build_object(
        'category_active', c.active,
        'category_not_restricted', not c.restricted,
        'archetype_matches_time_based', c.archetype = 'time_based',
        'archetype_enabled', public._archetype_enabled(c.archetype),
        'category_city_live_match', exists (
          select 1
            from public.category_cities cc
           where cc.category_id = c.id
             and cc.live
             and lower(trim(cc.city)) = lower(trim(coalesce(a.city, '')))
        ),
        'provider_is_live', public._provider_is_live(p.id),
        'provider_not_paused', not p.paused,
        'category_docs_ok', public._category_docs_ok(p.id, c.id),
        'active_provider_service_match', exists (
          select 1
            from public.provider_services active_service
           where active_service.provider_id = p.id
             and active_service.category_id = c.id
             and active_service.active
        ),
        'window_min_lead_ok',
          $5::timestamptz >= now() + make_interval(hours => c.min_lead_hours) - interval '5 minutes',
        'window_max_lead_ok',
          $5::timestamptz <= now() + make_interval(days => c.max_lead_days),
        'is_bookable',
          public._is_bookable(
            c.id,
            p.id,
            a.city,
            c.archetype,
            tstzrange($5::timestamptz, $5::timestamptz + interval '1 hour', '[)')
          )
      )
    ) as actual
      from public.categories c
      left join public.providers p on p.id = $2::uuid
      left join public.provider_services ps
        on ps.id = $3::uuid
       and ps.provider_id = p.id
       and ps.category_id = c.id
      left join public.addresses a on a.id = $4::uuid
     where c.id = $1::uuid
  `, [categoryId, providerId, serviceId, addressId, slot])).rows[0]?.actual;
}

async function makeUser(client) {
  const id = randomUUID();
  const digits = randomUUID().replace(/\D/g, '').slice(0, 10);
  await client.query(`
    insert into auth.users (id, phone, raw_user_meta_data)
    values ($1::uuid, $2::text, '{}'::jsonb)
  `, [id, `+1555${digits}`]);
  return id;
}

async function makePaymentFixture(client) {
  const fixture = {
    customerId: null,
    providerId: null,
    adminId: null,
    categoryId: null,
    serviceId: null,
    packageId: null,
    addressId: null,
    bookingId: null,
    paymentId: null,
    refundIds: [],
  };
  fixtures.push(fixture);
  fixture.customerId = await makeUser(client);
  fixture.providerId = await makeUser(client);
  fixture.adminId = await makeUser(client);
  await client.query(
    'insert into public.admins (user_id) values ($1::uuid)',
    [fixture.adminId],
  );
  const city = `MN04 PostgreSQL ${randomUUID().slice(0, 8)}`;
  await client.query(`
    insert into public.providers (
      id, city, kyc_status, submitted_at, admin_review_status,
      is_online, paused, suspended, razorpay_account_id
    ) values (
      $1::uuid, $2::text, 'verified', $3::timestamptz, 'approved',
      true, false, false, $4::text
    )
  `, [fixture.providerId, city, '2035-01-01T00:00:00Z', `acc_mn04_${fixture.providerId.slice(0, 8)}`]);
  fixture.categoryId = (await client.query(`
    insert into public.categories (
      slug, name, pricing_mode, active, archetype, intake_schema, config_version,
      max_lead_days, recurrence_allowed, allowed_frequencies, recurring_discount_bp
    ) values (
      $1::text, 'MN04 PostgreSQL refund retry', 'quote', true, 'time_based',
      '{}'::jsonb, 1, 365, true,
      array['daily','alternate_days','weekly','monthly','custom']::text[], 0
    ) returning id
  `, [`mn04-${randomUUID().replace(/-/g, '')}`])).rows[0].id;
  await client.query(`
    insert into public.category_cities (category_id, city, live, launched_at)
    values ($1::uuid, $2::text, true, $3::timestamptz)
  `, [fixture.categoryId, city, '2035-01-01T00:00:00Z']);
  await client.query(`
    insert into public.app_config (key, value)
    values ('archetype_flags', '{"time_based":true}'::jsonb)
    on conflict (key) do update
      set value = public.app_config.value || excluded.value
  `);
  fixture.serviceId = (await client.query(`
    insert into public.provider_services (
      provider_id, category_id, visit_fee, labour_rate, active
    ) values ($1::uuid, $2::uuid, 0, 10000, true)
    returning id
  `, [fixture.providerId, fixture.categoryId])).rows[0].id;
  fixture.packageId = (await client.query(`
    insert into public.service_packages (
      provider_service_id, title, description, price_type, price, price_min,
      price_max, unit, qty_min, qty_max, duration_min, active
    ) values (
      $1::uuid, 'Single session', '', 'fixed', 20000, 20000,
      20000, 'session', 1, 1, 60, true
    ) returning id
  `, [fixture.serviceId])).rows[0].id;
  fixture.addressId = (await client.query(`
    insert into public.addresses (user_id, label, line1, city, lat, lng)
    values ($1::uuid, 'Home', '1 MN04 Test Road', $2::text, 16.5, 80.6)
    returning id
  `, [fixture.customerId, city])).rows[0].id;
  nextSlot += 1;
  const slotDate = new Date();
  slotDate.setUTCDate(slotDate.getUTCDate() + 14 + nextSlot);
  slotDate.setUTCHours(10, 0, 0, 0);
  const slot = slotDate.toISOString();
  const fixtureState = await bookingFixtureState(
    client, fixture.categoryId, fixture.providerId, fixture.serviceId, fixture.addressId, slot,
  );
  if (!fixtureState?.bookability_checks?.is_bookable) {
    throw new Error(`booking fixture is not bookable; actual=${JSON.stringify(fixtureState)}`);
  }
  try {
    fixture.bookingId = (await client.query(`
      insert into public.bookings (
        customer_id, provider_id, category_id, provider_service_id, address_id,
        description, scheduled_at, service_window, status, visit_fee, platform_fee,
        total_amount, archetype, exclusive, session_duration_min, service_package_id,
        commission_bp_snapshot
      ) values (
        $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid,
        'MN04 PostgreSQL retry concurrency', $6::timestamptz,
        tstzrange($6::timestamptz, $6::timestamptz + interval '1 hour', '[)'),
        'completion_requested', 0, 0, 20000, 'time_based', true, 60, $7::uuid, 1000
      ) returning id
    `, [fixture.customerId, fixture.providerId, fixture.categoryId, fixture.serviceId,
      fixture.addressId, slot, fixture.packageId])).rows[0].id;
  } catch (error) {
    let actual;
    try {
      actual = await bookingFixtureState(
        client, fixture.categoryId, fixture.providerId, fixture.serviceId, fixture.addressId, slot,
      );
    } catch (diagnosticError) {
      actual = { diagnostic_error: diagnosticError?.message ?? String(diagnosticError) };
    }
    const failure = {
      message: error?.message ?? String(error),
      code: error?.code ?? null,
      where: error?.where ?? null,
      query: error?.query ?? null,
      booking_fixture: actual,
    };
    throw new Error(`booking insert failed; actual=${JSON.stringify(failure)}`, { cause: error });
  }
  fixture.paymentId = (await client.query(`
    insert into public.payments (
      booking_id, purpose, amount, status, razorpay_payment_id, paid_at
    ) values (
      $1::uuid, 'balance', 20000, 'paid', $2::text, $3::timestamptz
    ) returning id
  `, [fixture.bookingId, `mn04-${randomUUID()}`, slot])).rows[0].id;
  return fixture;
}

async function makeRefund(client, paymentId, amount) {
  const refundId = (await client.query(`
    insert into public.refunds (payment_id, amount, status, attempts, last_error)
    values ($1::uuid, $2::int, 'failed', 3, 'concurrent retry fixture')
    returning id
  `, [paymentId, amount])).rows[0].id;
  fixtures.find((fixture) => fixture.paymentId === paymentId)?.refundIds.push(refundId);
  return refundId;
}

async function makePendingRefund(client, paymentId, amount, createdAt) {
  const refundId = (await client.query(`
    insert into public.refunds (payment_id, amount, status, attempts, created_at)
    values ($1::uuid, $2::int, 'pending', 0, $3::timestamptz)
    returning id
  `, [paymentId, amount, createdAt])).rows[0].id;
  fixtures.find((fixture) => fixture.paymentId === paymentId)?.refundIds.push(refundId);
  return refundId;
}

async function makeProcessingRefund(client, paymentId, amount) {
  const refundId = await makeRefund(client, paymentId, amount);
  await client.query(`
    update public.refunds
       set status = 'processing', processing_started_at = now()
     where id = $1::uuid
  `, [refundId]);
  await client.query(`
    update public.payments set status = 'refund_processing'
     where id = $1::uuid
  `, [paymentId]);
  return refundId;
}

function formatFailure(error, seen = new Set()) {
  if (!error || (typeof error !== 'object' && typeof error !== 'function')) {
    return String(error);
  }
  if (seen.has(error)) return '[circular error cause]';
  seen.add(error);
  if (error instanceof AggregateError) {
    const nested = [...error.errors].map((item) => formatFailure(item, seen)).join(' | ');
    return `${error.name}: ${error.message}${nested ? `; nested=[${nested}]` : ''}`;
  }
  const details = ['code', 'detail', 'where', 'schema', 'table', 'column', 'constraint']
    .filter((key) => error[key] !== undefined && error[key] !== null && error[key] !== '')
    .map((key) => `${key}=${String(error[key])}`);
  const cause = error.cause ? `; cause=[${formatFailure(error.cause, seen)}]` : '';
  return `${error.name ?? 'Error'}: ${error.message ?? String(error)}`
    + `${details.length ? ` (${details.join('; ')})` : ''}${cause}`;
}

function formatCleanupErrors(errors) {
  return errors.map((error) => formatFailure(error)).join(' | ');
}

function statusEnvValue(output, key) {
  const line = output.split(/\r?\n/).find((candidate) =>
    new RegExp(`^(?:export\\s+)?${key}=`).test(candidate.trim()));
  assert.ok(line, `supabase status did not provide ${key}`);
  const raw = line.trim().slice(line.trim().indexOf('=') + 1).trim();
  if (raw.startsWith('"') && raw.endsWith('"')) return JSON.parse(raw);
  if (raw.startsWith("'") && raw.endsWith("'")) return raw.slice(1, -1);
  assert.ok(raw.length > 0, `supabase status returned an empty ${key}`);
  return raw;
}

function assertPrivateRunnerMarkers({ privateTestStack, githubActions, githubJob, githubRunId }) {
  assert.equal(privateTestStack, 'true',
    'PRIVATE_TEST_STACK=true is required before O32 fixture writes');
  assert.equal(githubActions, 'true',
    'O32 fixture writes are allowed only in the GitHub Actions private-stack job');
  assert.equal(githubJob, 'private-postgres',
    'O32 fixture writes are allowed only in the isolated private-postgres job');
  assert.ok(githubRunId, 'GITHUB_RUN_ID is required to identify the disposable CI run');
}

function assertPrivateApiMatchesStatus(localApiUrl, statusApiUrl) {
  const localApi = assertLoopbackHttpUrl(localApiUrl);
  const statusApi = assertLoopbackHttpUrl(statusApiUrl);
  assert.equal(localApi.origin, statusApi.origin,
    'LOCAL_API_URL must match the Supabase CLI local-stack API endpoint');
}

function driverConnectionParameters(connectionString) {
  assert.ok(PgClient, 'node-postgres Client is required to resolve effective connection parameters');
  return new PgClient({ connectionString }).connectionParameters;
}

function assertEffectiveDbMatchesStatus(parameters, statusDbUrl) {
  const statusDb = new URL(statusDbUrl);
  const statusDatabase = decodeURIComponent(statusDb.pathname.replace(/^\/+/, ''));
  const matches = typeof parameters.host === 'string'
    && parameters.host.toLowerCase() === statusDb.hostname.toLowerCase()
    && String(parameters.port) === String(statusDb.port || 5432)
    && parameters.database === statusDatabase
    && parameters.user === decodeURIComponent(statusDb.username)
    && parameters.password === decodeURIComponent(statusDb.password);
  assert.ok(matches,
    'effective node-postgres host/port/database/user/password do not match the live local Supabase CLI DB_URL; refusing test writes');
}

function assertFinancialEventsCleanupAuthority(role) {
  assert.ok(role?.is_superuser || role?.owns_table,
    'fixture cleanup requires the financial_events table owner or a superuser');
}

function runPrivateTargetGuardRegressions(context, stack) {
  const markers = {
    privateTestStack: process.env.PRIVATE_TEST_STACK,
    githubActions: process.env.GITHUB_ACTIONS,
    githubJob: process.env.GITHUB_JOB,
    githubRunId: process.env.GITHUB_RUN_ID,
  };
  assert.throws(
    () => assertPrivateRunnerMarkers({ ...markers, privateTestStack: undefined }),
    /PRIVATE_TEST_STACK=true/,
  );
  assert.throws(
    () => assertPrivateRunnerMarkers({ ...markers, githubActions: 'false' }),
    /GitHub Actions private-stack job/,
  );
  assert.throws(
    () => assertPrivateRunnerMarkers({ ...markers, githubJob: 'sql' }),
    /isolated private-postgres job/,
  );
  assert.throws(
    () => assertPrivateRunnerMarkers({ ...markers, githubRunId: undefined }),
    /GITHUB_RUN_ID/,
  );
  assert.throws(
    () => assertPrivateApiMatchesStatus(context.localApiUrl, 'https://hosted.example.invalid'),
    /loopback/,
  );
  assert.throws(
    () => assertPrivateApiMatchesStatus(context.localApiUrl, 'http://127.0.0.1:1'),
    /must match/,
  );
  const overrideUrl = new URL(context.connectionString);
  overrideUrl.searchParams.set('host', '203.0.113.7');
  const overridden = driverConnectionParameters(overrideUrl.toString());
  assert.equal(overridden.host, '203.0.113.7',
    'negative host-override fixture must exercise the node-postgres parser');
  assert.throws(
    () => assertEffectiveDbMatchesStatus(overridden, stack.dbUrl),
    /do not match the live local Supabase CLI DB_URL/,
  );
  assert.throws(
    () => assertFinancialEventsCleanupAuthority({ is_superuser: false, owns_table: false }),
    /table owner or a superuser/,
  );

  const databaseError = Object.assign(new Error('synthetic cleanup constraint error'), {
    code: '23503',
    detail: 'fixture refund reference',
    where: 'cleanupFixture',
    constraint: 'refund_fixture_fk',
  });
  const diagnostic = formatCleanupErrors([
    new AggregateError(
      [new Error('fixture delete failed', { cause: databaseError })],
      'fixture cleanup aggregate',
    ),
  ]);
  for (const expected of ['fixture cleanup aggregate', '23503', 'fixture refund reference', 'cleanupFixture', 'refund_fixture_fk']) {
    assert.ok(diagnostic.includes(expected),
      `cleanup diagnostics must retain nested ${expected}: ${diagnostic}`);
  }
  console.log('PASS MN04-PRIVATE-TARGET-GUARD-REGRESSIONS');
  console.log('PASS MN04-CLEANUP-ERROR-DIAGNOSTICS');
}

async function assertDisposableStackIdentity(context) {
  assertPrivateTestStack({
    connectionString: context.connectionString,
    privateTestStack: process.env.PRIVATE_TEST_STACK,
  });
  assert.equal(process.env.GITHUB_ACTIONS, 'true',
    'O32 fixture writes require the isolated GitHub Actions private-postgres job');
  let output;
  try {
    output = execFileSync('supabase', ['status', '-o', 'env'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 15000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    throw new Error('supabase status could not prove the disposable local stack; refusing fixture writes');
  }
  const stack = {
    apiUrl: statusEnvValue(output, 'API_URL'),
    dbUrl: statusEnvValue(output, 'DB_URL'),
  };
  assertPrivateRunnerMarkers({
    privateTestStack: process.env.PRIVATE_TEST_STACK,
    githubActions: process.env.GITHUB_ACTIONS,
    githubJob: process.env.GITHUB_JOB,
    githubRunId: process.env.GITHUB_RUN_ID,
  });
  assertPrivateApiMatchesStatus(context.localApiUrl, stack.apiUrl);
  assertEffectiveDbMatchesStatus(
    driverConnectionParameters(context.connectionString),
    stack.dbUrl,
  );
  return stack;
}

async function assertFinancialEventsDeleteGuard(client) {
  const trigger = (await client.query(`
    select tgenabled
      from pg_trigger
     where tgrelid = 'public.financial_events'::regclass
       and tgname = 'financial_events_no_update_delete'
       and not tgisinternal
  `)).rows[0];
  assert.equal(trigger?.tgenabled, 'O',
    `financial_events append-only delete guard must be enabled outside fixture cleanup: ${JSON.stringify(trigger)}`);
}

async function assertFinancialEventsCleanupPrivilege(client) {
  const role = (await client.query(`
    select current_user as role_name,
           r.rolsuper as is_superuser,
           c.relowner = r.oid as owns_table,
           pg_get_userbyid(c.relowner) as table_owner
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_roles r on r.rolname = current_user
     where n.nspname = 'public' and c.relname = 'financial_events'
  `)).rows[0];
  assertFinancialEventsCleanupAuthority(role);
}

async function cleanupFixture(client, fixture, context) {
  await assertDisposableStackIdentity(context);
  await assertFinancialEventsCleanupPrivilege(client);
  await client.query('begin');
  let cleanupCommitted = false;
  try {
    if (fixture.paymentId) {
      await client.query(`
        delete from public.notifications
         where booking_id = $1::uuid
            or data ->> 'payment_id' = $2::text
      `, [fixture.bookingId, fixture.paymentId]);
      await client.query(`
        delete from public.admin_audit_log
         where action = 'admin_retry_refund'
           and target_id in (
             select id from public.refunds where payment_id = $1::uuid
           )
      `, [fixture.paymentId]);
      await assertFinancialEventsDeleteGuard(client);
      await client.query(`
        alter table public.financial_events
        disable trigger financial_events_no_update_delete
      `);
      await client.query(`
        delete from public.financial_events
         where payment_id = $1::uuid
            or booking_id = $2::uuid
            or refund_id in (
              select id from public.refunds where payment_id = $1::uuid
            )
      `, [fixture.paymentId, fixture.bookingId]);
      await client.query(`
        alter table public.financial_events
        enable trigger financial_events_no_update_delete
      `);
      await assertFinancialEventsDeleteGuard(client);
      await client.query(`
        delete from public.refund_gateway_status_events
         where refund_id in (
           select id from public.refunds where payment_id = $1::uuid
         )
      `, [fixture.paymentId]);
      await client.query('delete from public.payments where id = $1::uuid', [fixture.paymentId]);
    }
    if (fixture.bookingId) {
      await client.query('delete from public.bookings where id = $1::uuid', [fixture.bookingId]);
    }
    if (fixture.addressId) {
      await client.query('delete from public.addresses where id = $1::uuid', [fixture.addressId]);
    }
    if (fixture.packageId) {
      await client.query('delete from public.service_packages where id = $1::uuid', [fixture.packageId]);
    }
    if (fixture.serviceId) {
      await client.query('delete from public.provider_services where id = $1::uuid', [fixture.serviceId]);
    }
    if (fixture.categoryId) {
      await client.query('delete from public.category_cities where category_id = $1::uuid', [fixture.categoryId]);
      await client.query('delete from public.categories where id = $1::uuid', [fixture.categoryId]);
    }
    if (fixture.providerId) {
      await client.query('delete from public.providers where id = $1::uuid', [fixture.providerId]);
    }
    if (fixture.adminId) {
      await client.query('delete from public.admins where user_id = $1::uuid', [fixture.adminId]);
    }
    const userIds = [fixture.customerId, fixture.providerId, fixture.adminId].filter(Boolean);
    if (userIds.length > 0) {
      await client.query('delete from auth.users where id = any($1::uuid[])', [userIds]);
    }
    await client.query('commit');
    cleanupCommitted = true;
    const remaining = (await client.query(`
      select jsonb_build_object(
        'payments', (select count(*)::int from public.payments where id = $1::uuid),
        'refunds', (select count(*)::int from public.refunds where payment_id = $1::uuid),
        'financial_events', (
          select count(*)::int
            from public.financial_events
           where payment_id = $1::uuid
              or booking_id = $2::uuid
              or refund_id = any($7::uuid[])
        ),
        'refund_status_events', (
          select count(*)::int
            from public.refund_gateway_status_events
           where refund_id = any($7::uuid[])
        ),
        'notifications', (
          select count(*)::int
            from public.notifications
           where booking_id = $2::uuid
              or data ->> 'payment_id' = $1::text
        ),
        'retry_audits', (
          select count(*)::int
            from public.admin_audit_log
           where action = 'admin_retry_refund'
             and details ->> 'payment_id' = $1::text
        ),
        'bookings', (select count(*)::int from public.bookings where id = $2::uuid),
        'addresses', (select count(*)::int from public.addresses where id = $10::uuid),
        'service_packages', (select count(*)::int from public.service_packages where id = $3::uuid),
        'provider_services', (select count(*)::int from public.provider_services where id = $4::uuid),
        'category_cities', (select count(*)::int from public.category_cities where category_id = $5::uuid),
        'categories', (select count(*)::int from public.categories where id = $5::uuid),
        'providers', (select count(*)::int from public.providers where id = $6::uuid),
        'admins', (select count(*)::int from public.admins where user_id = $8::uuid),
        'auth_users', (select count(*)::int from auth.users where id = any($9::uuid[]))
      ) as remaining
    `, [
      fixture.paymentId,
      fixture.bookingId,
      fixture.packageId,
      fixture.serviceId,
      fixture.categoryId,
      fixture.providerId,
      fixture.refundIds,
      fixture.adminId,
      userIds,
      fixture.addressId,
    ])).rows[0]?.remaining;
    const emptyFixture = Object.fromEntries(
      Object.keys(remaining ?? {}).map((key) => [key, 0]),
    );
    assert.deepEqual(remaining, emptyFixture,
      `synthetic fixture cleanup must leave no fixture rows: ${JSON.stringify({ fixture, remaining })}`);
    await assertFinancialEventsDeleteGuard(client);
  } catch (error) {
    if (!cleanupCommitted) {
      await client.query('rollback').catch(() => undefined);
    }
    try {
      await assertFinancialEventsDeleteGuard(client);
    } catch (restoreError) {
      throw new AggregateError(
        [error, restoreError],
        `fixture ${fixture.paymentId ?? '<partial>'}: cleanup rollback did not restore the append-only guard`,
      );
    }
    throw new Error(
      `fixture ${fixture.paymentId ?? '<partial>'}: ${cleanupCommitted ? 'post-commit cleanup verification failed' : 'cleanup transaction rolled back'}; ${formatFailure(error)}`,
      { cause: error },
    );
  }
}

async function restoreArchetypeFlagsCas(client, originalArchetypeFlags) {
  const expectedValue = (await client.query(`
    select case
      when $1::boolean then $2::jsonb || '{"time_based":true}'::jsonb
      else '{"time_based":true}'::jsonb
    end as value
  `, [
    Boolean(originalArchetypeFlags),
    originalArchetypeFlags ? JSON.stringify(originalArchetypeFlags.value) : null,
  ])).rows[0].value;
  const current = (await client.query(`
    select value from public.app_config
     where key = 'archetype_flags'
     for update
  `)).rows[0];
  if (!isDeepStrictEqual(current?.value, expectedValue)) {
    throw new Error('archetype_flags changed since MN04 fixture setup; refusing to overwrite the concurrent value');
  }

  const restored = originalArchetypeFlags
    ? await client.query(`
        update public.app_config
           set value = $1::jsonb
         where key = 'archetype_flags' and value = $2::jsonb
        returning key
      `, [JSON.stringify(originalArchetypeFlags.value), JSON.stringify(expectedValue)])
    : await client.query(`
        delete from public.app_config
         where key = 'archetype_flags' and value = $1::jsonb
        returning key
      `, [JSON.stringify(expectedValue)]);
  if (restored.rowCount !== 1) {
    throw new Error('archetype_flags compare-and-swap failed; refusing to overwrite the concurrent value');
  }
}

async function runArchetypeFlagsRestoreConflict(context, originalArchetypeFlags) {
  await assertDisposableStackIdentity(context);
  await context.withClient(async (client) => {
    await client.query('begin');
    let transactionOpen = true;
    try {
      const beforeRow = (await client.query(`
        select value from public.app_config where key = 'archetype_flags'
      `)).rows[0];
      assert.ok(beforeRow, 'fixture setup must create archetype_flags before conflict regression');
      const before = beforeRow.value;
      const marker = `mn04_conflict_${randomUUID().replace(/-/g, '')}`;
      await client.query(`
        update public.app_config
           set value = value || jsonb_build_object($1::text, 'sentinel'::text)
         where key = 'archetype_flags'
      `, [marker]);
      const conflictValue = (await client.query(`
        select value from public.app_config where key = 'archetype_flags'
      `)).rows[0].value;

      await assert.rejects(
        () => restoreArchetypeFlagsCas(client, originalArchetypeFlags),
        /changed since MN04 fixture setup/,
      );
      const afterRejectedRestore = (await client.query(`
        select value from public.app_config where key = 'archetype_flags'
      `)).rows[0].value;
      assert.ok(isDeepStrictEqual(afterRejectedRestore, conflictValue),
        'CAS conflict must leave the intervening config value unchanged');

      await client.query('rollback');
      transactionOpen = false;
      const afterRollback = (await client.query(`
        select value from public.app_config where key = 'archetype_flags'
      `)).rows[0].value;
      assert.ok(isDeepStrictEqual(afterRollback, before),
        'negative CAS fixture must roll back its sentinel update');
      console.log('PASS MN04-ARCHETYPE-FLAGS-RESTORE-CONFLICT');
    } finally {
      if (transactionOpen) await client.query('rollback').catch(() => undefined);
    }
  });
}

async function cleanupFixtures(context, originalArchetypeFlags) {
  const errors = [];
  for (const fixture of fixtures.splice(0)) {
    try {
      await context.withClient((client) => cleanupFixture(client, fixture, context));
    } catch (error) {
      errors.push(new Error(
        `MN04 synthetic fixture ${fixture.paymentId ?? '<partial>'} cleanup failed: ${formatFailure(error)}`,
        { cause: error },
      ));
    }
  }
  try {
    await context.withClient(async (client) => {
      await assertDisposableStackIdentity(context);
      await client.query('begin');
      try {
        await restoreArchetypeFlagsCas(client, originalArchetypeFlags);
        await client.query('commit');
      } catch (error) {
        await client.query('rollback').catch(() => undefined);
        throw new Error(`archetype_flags restore transaction rolled back; ${formatFailure(error)}`, { cause: error });
      }
    });
  } catch (error) {
    errors.push(new Error(
      `MN04 archetype flag restoration failed: ${formatFailure(error)}`,
      { cause: error },
    ));
  }
  if (errors.length > 0) {
    throw new AggregateError(
      errors,
      `MN04 cleanup had ${errors.length} error(s): ${formatCleanupErrors(errors)}`,
    );
  }
}

async function prepareAs(client, uid) {
  await client.query(
    'select set_config(\'request.jwt.claim.sub\', $1::text, false)',
    [uid],
  );
  await client.query('set role authenticated');
}

async function as(client, uid, sql, params = []) {
  await prepareAs(client, uid);
  try {
    return await client.query(sql, params);
  } finally {
    await client.query('reset role');
  }
}

async function waitForLockWait(
  observer,
  blockedPid,
  queryPattern = /admin_retry_refund/i,
  timeoutMs = 5000,
) {
  const deadline = Date.now() + timeoutMs;
  let actual = null;
  while (Date.now() < deadline) {
    await observer.query('select pg_stat_clear_snapshot()');
    actual = (await observer.query(`
      select pid, state, wait_event_type, wait_event, query,
             pg_blocking_pids(pid) as blockers
        from pg_stat_activity
       where pid = $1::int
    `, [blockedPid])).rows[0] ?? null;
    if (
      actual?.wait_event_type === 'Lock'
      && queryPattern.test(actual.query ?? '')
    ) return actual;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return actual;
}

function capture(promise) {
  return promise.then(
    (result) => ({ ok: true, rows: result.rows }),
    (error) => ({
      ok: false,
      code: error?.code ?? null,
      message: error?.message ?? String(error),
    }),
  );
}

async function runChildLockContention(context) {
  const fixture = await context.withClient((client) => makePaymentFixture(client));
  const targetId = await context.withClient((client) => makeRefund(client, fixture.paymentId, 5000));
  await context.withTwoClients(async (worker, retry) => {
    const workerPid = Number((await worker.query('select pg_backend_pid() as pid')).rows[0].pid);
    const retryPid = Number((await retry.query('select pg_backend_pid() as pid')).rows[0].pid);
    const pids = { workerPid, retryPid };
    assert.notEqual(workerPid, retryPid,
      `child-lock contention requires independent backends: ${JSON.stringify(pids)}`);
    await worker.query(`set statement_timeout = '5000ms'`);
    await retry.query(`set statement_timeout = '3000ms'`);

    let workerTransactionOpen = false;
    let retryTransactionOpen = false;
    try {
      await worker.query('begin');
      workerTransactionOpen = true;
      // Model the worker's refund-row-first, payment-row-second lock order.
      await worker.query(`
        select r.id from public.refunds r where r.id = $1::uuid for update
      `, [targetId]);

      await prepareAs(retry, fixture.adminId);
      await retry.query('begin');
      retryTransactionOpen = true;
      const outcome = await capture(retry.query(`
        select public.admin_retry_refund($1::uuid) as result
      `, [targetId]));
      const retryActivity = (await worker.query(`
        select state, wait_event_type, wait_event, query
          from pg_stat_activity
         where pid = $1::int
      `, [retryPid])).rows[0] ?? null;
      const diagnostics = { ...pids, targetId, outcome, retryActivity };
      assert.equal(outcome.ok, false,
        `the retry must fail rather than wait behind the worker-held child row: ${JSON.stringify(diagnostics)}`);
      assert.match(outcome.message?.toLowerCase() ?? '', /refund is changing/,
        `child lock contention must produce the retryable stale-state error: ${JSON.stringify(diagnostics)}`);
      assert.notEqual(retryActivity?.wait_event_type, 'Lock',
        `the retry backend must not remain blocked on the child lock: ${JSON.stringify(diagnostics)}`);

      await retry.query('rollback');
      retryTransactionOpen = false;
      await retry.query('reset role');
      const workerUpdate = await worker.query(`
        update public.payments
           set status = 'refund_processing'
         where id = $1::uuid
      `, [fixture.paymentId]);
      assert.equal(workerUpdate.rowCount, 1,
        `the worker can acquire the payment row after the retry exits: ${JSON.stringify(diagnostics)}`);
      await worker.query('rollback');
      workerTransactionOpen = false;

      const after = await context.withClient(async (client) => {
        const refunds = (await client.query(`
          select r.id, r.status::text as status, r.attempts
            from public.refunds r where r.id = $1::uuid
        `, [targetId])).rows;
        const audit = (await client.query(`
          select a.id from public.admin_audit_log a
           where a.action = 'admin_retry_refund' and a.target_id = $1::uuid
        `, [targetId])).rows;
        const payment = (await client.query(`
          select p.status::text as status
            from public.payments p where p.id = $1::uuid
        `, [fixture.paymentId])).rows[0];
        return { refunds, audit, payment };
      });
      assert.equal(after.refunds[0]?.status, 'failed',
        `contended target must remain failed: ${JSON.stringify({ diagnostics, after })}`);
      assert.equal(after.audit.length, 0,
        `contended retry must not write an audit row: ${JSON.stringify({ diagnostics, after })}`);
      assert.equal(after.payment?.status, 'paid',
        `the worker contention fixture must roll back without changing payment state: ${JSON.stringify({ diagnostics, after })}`);
      console.log(`PASS MN-REFUND-RETRY-CHILD-LOCK-CONTENTION ${JSON.stringify({ diagnostics, after })}`);
    } finally {
      if (retryTransactionOpen) {
        await retry.query('rollback').catch(() => undefined);
      }
      if (workerTransactionOpen) {
        await worker.query('rollback').catch(() => undefined);
      }
      await worker.query('reset role').catch(() => undefined);
      await retry.query('reset role').catch(() => undefined);
    }
  });
}

async function fixtureMoneyState(client, paymentId) {
  return (await client.query(`
    select p.amount::int as captured,
           coalesce(sum(r.amount) filter (where r.status <> 'failed'), 0)::bigint as reserved,
           coalesce(jsonb_agg(jsonb_build_object(
             'id', r.id, 'amount', r.amount, 'status', r.status::text
           ) order by r.id) filter (where r.id is not null), '[]'::jsonb) as refunds
      from public.payments p
      left join public.refunds r on r.payment_id = p.id
     where p.id = $1::uuid
     group by p.amount
  `, [paymentId])).rows[0];
}

function assertLockBarrier(blocked, blockerPid, queryPattern, label, diagnostics) {
  assert.equal(blocked?.wait_event_type, 'Lock',
    `${label} must overlap at a PostgreSQL lock barrier: ${JSON.stringify(diagnostics)}`);
  assert.match(blocked?.query ?? '', queryPattern,
    `${label} must block inside the actual database function: ${JSON.stringify(diagnostics)}`);
  assert.ok(
    (blocked?.blockers ?? []).map(Number).includes(blockerPid),
    `${label} blocker PID must match the opposing transaction: ${JSON.stringify(diagnostics)}`,
  );
}

async function runRetryVersusQueueQueueFirst(context) {
  const fixture = await context.withClient((client) => makePaymentFixture(client));
  const targetId = await context.withClient((client) => makeRefund(client, fixture.paymentId, 12000));
  await context.withTwoClients(async (queue, retry) => {
    const queuePid = Number((await queue.query('select pg_backend_pid() as pid')).rows[0].pid);
    const retryPid = Number((await retry.query('select pg_backend_pid() as pid')).rows[0].pid);
    const pids = { queuePid, retryPid };
    assert.notEqual(queuePid, retryPid,
      `queue/retry race requires distinct PostgreSQL backends: ${JSON.stringify(pids)}`);
    await queue.query(`set statement_timeout = '15000ms'`);
    await retry.query(`set statement_timeout = '15000ms'`);

    let queueTransactionOpen = false;
    let retryTransactionOpen = false;
    let retryPromise = null;
    let retryRoleSet = false;
    try {
      await queue.query('begin');
      queueTransactionOpen = true;
      await queue.query(`
        select p.id from public.payments p where p.id = $1::uuid for update
      `, [fixture.paymentId]);

      await retry.query('begin');
      retryTransactionOpen = true;
      await prepareAs(retry, fixture.adminId);
      retryRoleSet = true;
      retryPromise = capture(retry.query(`
        select public.admin_retry_refund($1::uuid) as result
      `, [targetId]));

      const blocked = await waitForLockWait(queue, retryPid, /admin_retry_refund/i);
      const barrier = { ...pids, blocked, targetId, paymentId: fixture.paymentId };
      assertLockBarrier(blocked, queuePid, /admin_retry_refund/i,
        'retry behind actual _queue_refund reservation lock', barrier);

      const queueOutcome = await capture(queue.query(`
        select public._queue_refund($1::uuid, $2::int, $3::text) as queued
      `, [fixture.paymentId, 12000, 'MN04 concurrent queue-first fixture']));
      assert.equal(queueOutcome.ok, true,
        `actual _queue_refund failed queue-first; full barrier/result diagnostics: ${JSON.stringify({
          ...barrier, queueOutcome,
        })}`);
      await queue.query('commit');
      queueTransactionOpen = false;

      const retryOutcome = await retryPromise;
      await retry.query('rollback');
      retryTransactionOpen = false;
      await retry.query('reset role');
      retryRoleSet = false;

      const after = await fixtureMoneyState(queue, fixture.paymentId);
      const audit = (await queue.query(`
        select a.target_id
          from public.admin_audit_log a
         where a.action = 'admin_retry_refund'
           and a.target_id in (
             select r.id from public.refunds r where r.payment_id = $1::uuid
           )
      `, [fixture.paymentId])).rows;
      const diagnostics = {
        ...barrier,
        queued: queueOutcome.rows[0]?.queued,
        retryOutcome,
        after,
        audit,
      };
      assert.equal(Number(queueOutcome.rows[0]?.queued), 12000,
        `actual _queue_refund should reserve the requested amount first: ${JSON.stringify(diagnostics)}`);
      assert.equal(retryOutcome.ok, false,
        `retry must reject capacity already reserved by _queue_refund: ${JSON.stringify(diagnostics)}`);
      assert.match(retryOutcome.message?.toLowerCase() ?? '', /capacity/,
        `queue-first retry conflict must be explicit: ${JSON.stringify(diagnostics)}`);
      assert.equal(after.refunds.find((refund) => refund.id === targetId)?.status, 'failed',
        `rejected retry target must remain failed: ${JSON.stringify(diagnostics)}`);
      assert.equal(Number(after.reserved), 12000,
        `queue-first reservation must remain within captured funds: ${JSON.stringify(diagnostics)}`);
      assert.ok(Number(after.reserved) <= Number(after.captured),
        `queue-first reservation must not exceed captured funds: ${JSON.stringify(diagnostics)}`);
      assert.equal(audit.length, 0,
        `rejected retry must not write an audit row: ${JSON.stringify(diagnostics)}`);
      console.log(`PASS MN-REFUND-RETRY-VS-QUEUE-QUEUE-FIRST ${JSON.stringify(diagnostics)}`);
    } finally {
      if (queueTransactionOpen) {
        await queue.query('rollback').catch(() => undefined);
      }
      if (retryPromise && retryTransactionOpen) {
        await retryPromise;
        await retry.query('rollback').catch(() => undefined);
      } else if (retryTransactionOpen) {
        await retry.query('rollback').catch(() => undefined);
      }
      await queue.query('reset role').catch(() => undefined);
      if (retryRoleSet || retryTransactionOpen) {
        await retry.query('reset role').catch(() => undefined);
      }
    }
  });
}

async function runRetryVersusQueueRetryFirst(context) {
  const fixture = await context.withClient((client) => makePaymentFixture(client));
  const targetId = await context.withClient((client) => makeRefund(client, fixture.paymentId, 12000));
  await context.withTwoClients(async (retry, queue) => {
    const retryPid = Number((await retry.query('select pg_backend_pid() as pid')).rows[0].pid);
    const queuePid = Number((await queue.query('select pg_backend_pid() as pid')).rows[0].pid);
    const pids = { retryPid, queuePid };
    assert.notEqual(retryPid, queuePid,
      `retry/queue race requires distinct PostgreSQL backends: ${JSON.stringify(pids)}`);
    await retry.query(`set statement_timeout = '15000ms'`);
    await queue.query(`set statement_timeout = '15000ms'`);

    let retryTransactionOpen = false;
    let queueTransactionOpen = false;
    let queuePromise = null;
    let retryRoleSet = false;
    try {
      await retry.query('begin');
      retryTransactionOpen = true;
      await retry.query(`
        select p.id from public.payments p where p.id = $1::uuid for update
      `, [fixture.paymentId]);

      await queue.query('begin');
      queueTransactionOpen = true;
      queuePromise = capture(queue.query(`
        select public._queue_refund($1::uuid, $2::int, $3::text) as queued
      `, [fixture.paymentId, 12000, 'MN04 concurrent retry-first fixture']));

      const blocked = await waitForLockWait(retry, queuePid, /_queue_refund/i);
      const barrier = { ...pids, blocked, targetId, paymentId: fixture.paymentId };
      assertLockBarrier(blocked, retryPid, /_queue_refund/i,
        '_queue_refund behind actual admin_retry_refund reservation lock', barrier);

      await prepareAs(retry, fixture.adminId);
      retryRoleSet = true;
      const retryOutcome = await retry.query(`
        select public.admin_retry_refund($1::uuid) as result
      `, [targetId]);
      await retry.query('reset role');
      retryRoleSet = false;
      await retry.query('commit');
      retryTransactionOpen = false;

      const queueOutcome = await queuePromise;
      assert.equal(queueOutcome.ok, true,
        `_queue_refund failed after retry-first barrier: ${JSON.stringify({
          ...barrier, retryOutcome: retryOutcome.rows[0]?.result, queueOutcome,
        })}`);
      await queue.query('commit');
      queueTransactionOpen = false;
      await queue.query('reset role');

      const after = await fixtureMoneyState(retry, fixture.paymentId);
      const audit = (await retry.query(`
        select a.target_id
          from public.admin_audit_log a
         where a.action = 'admin_retry_refund'
           and a.target_id in (
             select r.id from public.refunds r where r.payment_id = $1::uuid
           )
      `, [fixture.paymentId])).rows;
      const diagnostics = {
        ...barrier,
        retryOutcome: retryOutcome.rows[0]?.result,
        queued: queueOutcome.rows[0]?.queued,
        after,
        audit,
      };
      assert.equal(retryOutcome.rows[0]?.result?.refund_id, targetId,
        `retry-first operation must preserve the target PK: ${JSON.stringify(diagnostics)}`);
      assert.equal(Number(queueOutcome.rows[0]?.queued), 8000,
        `actual _queue_refund must clamp only to remaining captured capacity: ${JSON.stringify(diagnostics)}`);
      assert.equal(after.refunds.find((refund) => refund.id === targetId)?.status, 'pending',
        `successful retry target must remain pending: ${JSON.stringify(diagnostics)}`);
      assert.equal(Number(after.reserved), 20000,
        `retry-first reservation total must equal, not exceed, captured funds: ${JSON.stringify(diagnostics)}`);
      assert.ok(Number(after.reserved) <= Number(after.captured),
        `retry-first reservation must not exceed captured funds: ${JSON.stringify(diagnostics)}`);
      assert.equal(audit.length, 1,
        `successful retry must write exactly one audit row: ${JSON.stringify(diagnostics)}`);
      assert.equal(audit[0]?.target_id, targetId,
        `retry audit must identify the retried target: ${JSON.stringify(diagnostics)}`);
      console.log(`PASS MN-REFUND-RETRY-VS-QUEUE-RETRY-FIRST ${JSON.stringify(diagnostics)}`);
    } finally {
      if (retryTransactionOpen) {
        await retry.query('rollback').catch(() => undefined);
      }
      if (queuePromise && queueTransactionOpen) {
        await queuePromise;
        await queue.query('rollback').catch(() => undefined);
      } else if (queueTransactionOpen) {
        await queue.query('rollback').catch(() => undefined);
      }
      if (retryRoleSet || retryTransactionOpen) {
        await retry.query('reset role').catch(() => undefined);
      }
    }
  });
}

async function runRetryVersusClaim(context) {
  const fixture = await context.withClient((client) => makePaymentFixture(client));
  const targetId = await context.withClient((client) => makeRefund(client, fixture.paymentId, 12000));
  const claimId = await context.withClient(async (client) => {
    const id = await makePendingRefund(
      client, fixture.paymentId, 8000, '1900-01-01T00:00:00Z',
    );
    await client.query(`
      update public.payments set status = 'refund_pending'
       where id = $1::uuid
    `, [fixture.paymentId]);
    return id;
  });
  const firstDue = await context.withClient(async (client) => (await client.query(`
    select id
      from public.refunds
     where status = 'pending'
       and (next_attempt_at is null or next_attempt_at <= now())
     order by created_at
     limit 1
  `)).rows[0]?.id);
  assert.equal(firstDue, claimId,
    `claim fixture must be the first eligible refund so the bounded claim cannot touch unrelated rows: ${JSON.stringify({
      paymentId: fixture.paymentId, claimId, firstDue,
    })}`);

  await context.withTwoClients(async (retry, claim) => {
    const retryPid = Number((await retry.query('select pg_backend_pid() as pid')).rows[0].pid);
    const claimPid = Number((await claim.query('select pg_backend_pid() as pid')).rows[0].pid);
    const pids = { retryPid, claimPid };
    assert.notEqual(retryPid, claimPid,
      `retry/claim race requires distinct PostgreSQL backends: ${JSON.stringify(pids)}`);
    await retry.query(`set statement_timeout = '15000ms'`);
    await claim.query(`set statement_timeout = '15000ms'`);

    let retryTransactionOpen = false;
    let claimTransactionOpen = false;
    let claimPromise = null;
    let retryRoleSet = false;
    try {
      await retry.query('begin');
      retryTransactionOpen = true;
      await retry.query(`
        select p.id from public.payments p where p.id = $1::uuid for update
      `, [fixture.paymentId]);

      await claim.query('set role service_role');
      await claim.query('begin');
      claimTransactionOpen = true;
      claimPromise = capture(claim.query(
        'select * from public.claim_due_refunds($1::int)',
        [1],
      ));

      const blocked = await waitForLockWait(retry, claimPid, /claim_due_refunds/i);
      const barrier = { ...pids, blocked, targetId, claimId, paymentId: fixture.paymentId };
      assertLockBarrier(blocked, retryPid, /claim_due_refunds/i,
        'claim_due_refunds behind retry reservation lock', barrier);

      await prepareAs(retry, fixture.adminId);
      retryRoleSet = true;
      const retryOutcome = await retry.query(`
        select public.admin_retry_refund($1::uuid) as result
      `, [targetId]);
      await retry.query('reset role');
      retryRoleSet = false;
      await retry.query('commit');
      retryTransactionOpen = false;

      const claimOutcome = await claimPromise;
      await claim.query('commit');
      claimTransactionOpen = false;
      await claim.query('reset role');

      const after = await fixtureMoneyState(retry, fixture.paymentId);
      const audit = (await retry.query(`
        select a.target_id
          from public.admin_audit_log a
         where a.action = 'admin_retry_refund'
           and a.target_id in (
             select r.id from public.refunds r where r.payment_id = $1::uuid
           )
      `, [fixture.paymentId])).rows;
      const diagnostics = {
        ...barrier,
        retryOutcome: retryOutcome.rows[0]?.result,
        claimOutcome,
        after,
        audit,
      };
      assert.equal(retryOutcome.rows[0]?.result?.refund_id, targetId,
        `retry must complete while a real claim waits on the payment reservation lock: ${JSON.stringify(diagnostics)}`);
      assert.equal(claimOutcome.ok, true,
        `actual claim_due_refunds must finish after retry releases the parent lock: ${JSON.stringify(diagnostics)}`);
      assert.equal(claimOutcome.rows.length, 1,
        `bounded claim must process only the isolated oldest test refund: ${JSON.stringify(diagnostics)}`);
      assert.equal(claimOutcome.rows[0]?.refund_id, claimId,
        `actual claim must preserve the designated sibling refund: ${JSON.stringify(diagnostics)}`);
      assert.equal(after.refunds.find((refund) => refund.id === targetId)?.status, 'pending',
        `retried target remains pending and was not silently claimed: ${JSON.stringify(diagnostics)}`);
      assert.equal(after.refunds.find((refund) => refund.id === claimId)?.status, 'processing',
        `claim completes its own selected refund: ${JSON.stringify(diagnostics)}`);
      assert.equal(Number(after.reserved), 20000,
        `retry plus claim reservations must equal the captured 20000 without exceeding it: ${JSON.stringify(diagnostics)}`);
      assert.ok(Number(after.reserved) <= Number(after.captured),
        `claim/retry total must not exceed captured funds: ${JSON.stringify(diagnostics)}`);
      assert.equal(audit.length, 1,
        `only the successful retry writes its audit row: ${JSON.stringify(diagnostics)}`);
      assert.equal(audit[0]?.target_id, targetId,
        `retry audit must identify the retried target: ${JSON.stringify(diagnostics)}`);
      console.log(`PASS MN-REFUND-RETRY-VS-CLAIM ${JSON.stringify(diagnostics)}`);
    } finally {
      if (retryTransactionOpen) {
        await retry.query('rollback').catch(() => undefined);
      }
      if (claimPromise && claimTransactionOpen) {
        await claimPromise;
        await claim.query('rollback').catch(() => undefined);
      } else if (claimTransactionOpen) {
        await claim.query('rollback').catch(() => undefined);
      }
      if (retryRoleSet || retryTransactionOpen) {
        await retry.query('reset role').catch(() => undefined);
      }
      await claim.query('reset role').catch(() => undefined);
    }
  });
}

async function runRetryVersusWebhookStatus(context) {
  const fixture = await context.withClient((client) => makePaymentFixture(client));
  const targetId = await context.withClient((client) =>
    makeProcessingRefund(client, fixture.paymentId, 20000));
  const gatewayRefundId = `rfnd_mn04_${randomUUID().replace(/-/g, '')}`;

  await context.withTwoClients(async (retry, webhook) => {
    const retryPid = Number((await retry.query('select pg_backend_pid() as pid')).rows[0].pid);
    const webhookPid = Number((await webhook.query('select pg_backend_pid() as pid')).rows[0].pid);
    const pids = { retryPid, webhookPid };
    assert.notEqual(retryPid, webhookPid,
      `retry/webhook race requires distinct PostgreSQL backends: ${JSON.stringify(pids)}`);
    await retry.query(`set statement_timeout = '15000ms'`);
    await webhook.query(`set statement_timeout = '15000ms'`);

    let retryTransactionOpen = false;
    let webhookTransactionOpen = false;
    let webhookPromise = null;
    let retryRoleSet = false;
    try {
      await retry.query('begin');
      retryTransactionOpen = true;
      await retry.query(`
        select p.id from public.payments p where p.id = $1::uuid for update
      `, [fixture.paymentId]);

      await webhook.query('set role service_role');
      await webhook.query('begin');
      webhookTransactionOpen = true;
      webhookPromise = capture(webhook.query(`
        select public.record_refund_status(
          $1::text, 'processed'::text, $2::uuid
        )
      `, [gatewayRefundId, targetId]));

      const blocked = await waitForLockWait(retry, webhookPid, /record_refund_status/i);
      const barrier = { ...pids, blocked, targetId, paymentId: fixture.paymentId, gatewayRefundId };
      assertLockBarrier(blocked, retryPid, /record_refund_status/i,
        'actual record_refund_status waiting on retry-held payment row', barrier);

      await prepareAs(retry, fixture.adminId);
      retryRoleSet = true;
      const retryOutcome = await capture(retry.query(`
        select public.admin_retry_refund($1::uuid) as result
      `, [targetId]));
      assert.equal(retryOutcome.ok, false,
        `retry must return a retryable conflict while actual webhook status owns the child row: ${JSON.stringify({
          ...barrier, retryOutcome,
        })}`);
      assert.equal(retryOutcome.code, 'P0001',
        `webhook contention must map to the retryable application error: ${JSON.stringify({
          ...barrier, retryOutcome,
        })}`);
      assert.match(retryOutcome.message?.toLowerCase() ?? '', /refund is changing/,
        `webhook contention must remain explicit: ${JSON.stringify({ ...barrier, retryOutcome })}`);

      await retry.query('rollback');
      retryTransactionOpen = false;
      await retry.query('reset role');
      retryRoleSet = false;

      const webhookOutcome = await webhookPromise;
      await webhook.query('commit');
      webhookTransactionOpen = false;
      await webhook.query('reset role');

      const final = (await webhook.query(`
        select r.status::text as refund_status,
               r.razorpay_refund_id,
               p.status::text as payment_status,
               (select count(*)::int
                  from public.refund_gateway_status_events e
                 where e.refund_id = r.id
                   and e.razorpay_refund_id = $2::text
                   and e.status = 'processed') as gateway_events,
               (select count(*)::int
                  from public.financial_events e
                 where e.refund_id = r.id and e.kind = 'refund_processed') as processed_events,
               (select count(*)::int
                  from public.notifications n
                 where n.collapse_key = 'refund-completed:' || r.id::text) as completion_notifications,
               (select count(*)::int
                  from public.admin_audit_log a
                 where a.action = 'admin_retry_refund' and a.target_id = r.id) as retry_audits
          from public.refunds r
          join public.payments p on p.id = r.payment_id
         where r.id = $1::uuid
      `, [targetId, gatewayRefundId])).rows[0];
      const diagnostics = { ...barrier, retryOutcome, webhookOutcome, final };
      assert.equal(webhookOutcome.ok, true,
        `actual gateway status recorder must complete after retry releases the payment lock: ${JSON.stringify(diagnostics)}`);
      assert.equal(final.refund_status, 'refunded',
        `completed gateway state must remain recorded on the refund: ${JSON.stringify(diagnostics)}`);
      assert.equal(final.razorpay_refund_id, gatewayRefundId,
        `completed gateway identity must be preserved: ${JSON.stringify(diagnostics)}`);
      assert.equal(final.payment_status, 'refunded',
        `full gateway completion must update its payment: ${JSON.stringify(diagnostics)}`);
      assert.equal(final.gateway_events, 1,
        `gateway completion event must be recorded once: ${JSON.stringify(diagnostics)}`);
      assert.equal(final.processed_events, 1,
        `financial completion must be recorded once: ${JSON.stringify(diagnostics)}`);
      assert.equal(final.completion_notifications, 1,
        `completion notice must be recorded once: ${JSON.stringify(diagnostics)}`);
      assert.equal(final.retry_audits, 0,
        `rejected retry must not write an audit row: ${JSON.stringify(diagnostics)}`);
      console.log(`PASS MN-REFUND-RETRY-VS-WEBHOOK-STATUS ${JSON.stringify(diagnostics)}`);
    } finally {
      if (retryTransactionOpen) {
        await retry.query('rollback').catch(() => undefined);
      }
      if (webhookPromise && webhookTransactionOpen) {
        await webhookPromise;
        await webhook.query('rollback').catch(() => undefined);
      } else if (webhookTransactionOpen) {
        await webhook.query('rollback').catch(() => undefined);
      }
      if (retryRoleSet || retryTransactionOpen) {
        await retry.query('reset role').catch(() => undefined);
      }
      await webhook.query('reset role').catch(() => undefined);
    }
  });
}

async function runCases(context) {
  const fixture = await context.withClient((client) => makePaymentFixture(client));
  const targetA = await context.withClient((client) => makeRefund(client, fixture.paymentId, 12000));
  const targetB = await context.withClient((client) => makeRefund(client, fixture.paymentId, 12000));

  await context.withTwoClients(async (first, second) => {
    const firstPid = Number((await first.query('select pg_backend_pid() as pid')).rows[0].pid);
    const secondPid = Number((await second.query('select pg_backend_pid() as pid')).rows[0].pid);
    const pids = { firstPid, secondPid };
    assert.notEqual(firstPid, secondPid,
      `concurrent retries require distinct PostgreSQL backends: ${JSON.stringify(pids)}`);
    await first.query(`set statement_timeout = '15000ms'`);
    await second.query(`set statement_timeout = '15000ms'`);

    let firstTransactionOpen = false;
    let secondTransactionOpen = false;
    let secondRetryPromise = null;
    try {
      await first.query('begin');
      firstTransactionOpen = true;
      await first.query(`
        select p.id from public.payments p where p.id = $1::uuid for update
      `, [fixture.paymentId]);

      await prepareAs(second, fixture.adminId);
      await second.query('begin');
      secondTransactionOpen = true;
      secondRetryPromise = capture(second.query(`
        select public.admin_retry_refund($1::uuid) as result
      `, [targetB]));

      const blocked = await waitForLockWait(first, secondPid);
      const barrier = { ...pids, blocked, targetA, targetB, paymentId: fixture.paymentId };
      assert.equal(blocked?.wait_event_type, 'Lock',
        `second transaction must overlap and wait on the first payment reservation lock: ${JSON.stringify(barrier)}`);
      assert.match(blocked?.query ?? '', /admin_retry_refund/i,
        `the blocked statement must be the competing retry: ${JSON.stringify(barrier)}`);
      assert.ok(
        (blocked?.blockers ?? []).map(Number).includes(firstPid),
        `the first backend must hold the reservation lock observed by the second: ${JSON.stringify(barrier)}`,
      );

      const firstRetry = await as(first, fixture.adminId, `
        select public.admin_retry_refund($1::uuid) as result
      `, [targetA]);
      await first.query('commit');
      firstTransactionOpen = false;

      const secondRetry = await secondRetryPromise;
      await second.query('rollback');
      secondTransactionOpen = false;
      await second.query('reset role');

      const refunds = (await first.query(`
        select r.id, r.amount, r.status::text as status, r.attempts
          from public.refunds r
         where r.payment_id = $1::uuid
         order by r.id
      `, [fixture.paymentId])).rows;
      const audit = (await first.query(`
        select a.admin_id, a.action, a.target_id, a.details
          from public.admin_audit_log a
         where a.action = 'admin_retry_refund'
           and a.target_id = any($1::uuid[])
         order by a.target_id
      `, [[targetA, targetB]])).rows;
      const totals = (await first.query(`
        select coalesce(sum(r.amount) filter (where r.status <> 'failed'), 0)::bigint as reserved,
               p.amount as captured
          from public.payments p
          left join public.refunds r on r.payment_id = p.id
         where p.id = $1::uuid
         group by p.amount
      `, [fixture.paymentId])).rows[0];
      const diagnostics = {
        ...pids,
        blocked,
        firstRetry: firstRetry.rows,
        secondRetry,
        refunds,
        audit,
        totals,
      };

      assert.equal(firstRetry.rows[0]?.result?.refund_id, targetA,
        `one retry must succeed on its original PK: ${JSON.stringify(diagnostics)}`);
      assert.equal(firstRetry.rows[0]?.result?.status, 'pending',
        `the successful retry must become pending: ${JSON.stringify(diagnostics)}`);
      assert.equal(secondRetry.ok, false,
        `the competing retry must be rejected after rechecking capacity: ${JSON.stringify(diagnostics)}`);
      assert.match(secondRetry.message?.toLowerCase() ?? '', /capacity/,
        `the losing retry must report stale capacity: ${JSON.stringify(diagnostics)}`);
      assert.equal(refunds.filter((refund) => refund.status === 'pending').length, 1,
        `at most one failed 12000 refund may become pending: ${JSON.stringify(diagnostics)}`);
      assert.equal(refunds.find((refund) => refund.id === targetB)?.status, 'failed',
        `the rejected target must remain failed: ${JSON.stringify(diagnostics)}`);
      assert.equal(Number(totals?.reserved), 12000,
        `reserved refunds must remain within the captured 20000: ${JSON.stringify(diagnostics)}`);
      assert.equal(Number(totals?.captured), 20000,
        `the fixture payment must remain the captured 20000 amount: ${JSON.stringify(diagnostics)}`);
      assert.equal(audit.length, 1,
        `only the successful retry may create an audit row: ${JSON.stringify(diagnostics)}`);
      assert.equal(audit[0]?.target_id, targetA,
        `the audit row must point to the successful target: ${JSON.stringify(diagnostics)}`);
      console.log(`PASS MN-REFUND-RETRY-CONCURRENT ${JSON.stringify(diagnostics)}`);
    } finally {
      if (firstTransactionOpen) {
        await first.query('rollback').catch(() => undefined);
      }
      if (secondRetryPromise && secondTransactionOpen) {
        await secondRetryPromise;
        await second.query('rollback').catch(() => undefined);
      }
      await first.query('reset role').catch(() => undefined);
      await second.query('reset role').catch(() => undefined);
    }
  });
  await runChildLockContention(context);
  await runRetryVersusQueueQueueFirst(context);
  await runRetryVersusQueueRetryFirst(context);
  await runRetryVersusClaim(context);
  await runRetryVersusWebhookStatus(context);
}

export async function run(context) {
  const stackIdentity = await assertDisposableStackIdentity(context);
  runPrivateTargetGuardRegressions(context, stackIdentity);
  const originalArchetypeFlags = await context.withClient(async (client) => (
    (await client.query(`
      select value from public.app_config where key = 'archetype_flags'
    `)).rows[0] ?? null
  ));
  let runError;
  try {
    await runCases(context);
    await runArchetypeFlagsRestoreConflict(context, originalArchetypeFlags);
  } catch (error) {
    runError = error;
  }

  let cleanupError;
  try {
    await cleanupFixtures(context, originalArchetypeFlags);
  } catch (error) {
    cleanupError = error;
  }
  if (runError && cleanupError) {
    throw new AggregateError(
      [runError, cleanupError],
      `MN04 test run failed: ${formatFailure(runError)}; cleanup failed: ${formatFailure(cleanupError)}`,
    );
  }
  if (runError) throw runError;
  if (cleanupError) throw cleanupError;
}
