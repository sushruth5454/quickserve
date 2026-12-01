import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

async function one(client, sql, params = []) {
  return (await client.query(sql, params)).rows[0];
}

async function as(client, uid, sql, params = []) {
  await client.query(
    `select set_config('request.jwt.claim.sub', $1::text, false)`,
    [uid ?? ''],
  );
  await client.query('set role authenticated');
  try {
    return (await client.query(sql, params)).rows;
  } finally {
    await client.query('reset role');
  }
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
  const retryLink = `o16-retry-link-${randomUUID()}`;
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
    insert into payments (booking_id, quote_id, purpose, amount, status)
    values ($1::uuid, $2::uuid, 'balance'::public.payment_purpose, 1000::int,
            'created'::public.payment_status)
    returning id
  `, [booking, quote])).id;
  return { customer, provider, category, service, address, booking, quote, payment, link, retryLink, capture,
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

export async function run(context) {
  const safetyConfig = await context.withClient(async (client) => (
    (await client.query("select value from app_config where key = 'home_booking_safety'")).rows[0]?.value ?? null
  ));
  const archetypeFlags = await context.withClient(async (client) => (
    (await client.query("select value from app_config where key = 'archetype_flags'")).rows[0]?.value ?? null
  ));
  const fixture = await context.withClient((client) => createFixture(client));
  let stalePreparedPaymentId = null;
  try {
    await context.withClient((client) => client.query(`
      update app_config
         set value = '{"stalled_timeout_hours":24,"no_show_grace_minutes":30}'::jsonb
       where key = 'home_booking_safety'
    `));
    await context.withTwoClients(async (expiry, attacher) => {
      const expiryPid = Number((await expiry.query('select pg_backend_pid() pid')).rows[0].pid);
      const attachPid = Number((await attacher.query('select pg_backend_pid() pid')).rows[0].pid);
      assert.notEqual(expiryPid, attachPid,
        `lock barrier requires independent PostgreSQL backends: ${JSON.stringify({ expiryPid, attachPid, fixture })}`);
      await expiry.query(`set statement_timeout = '15000ms'`);
      await attacher.query(`set statement_timeout = '15000ms'`);
      await expiry.query('begin');
      let expiryTransactionOpen = true;
      let attachTransactionOpen = false;
      try {
        await expiry.query('select id from bookings where id = $1::uuid for update', [fixture.booking]);
        await expiry.query(
          "update bookings set updated_at = now() - interval '24 hours' where id = $1::uuid",
          [fixture.booking],
        );
        const exactBoundary = (await as(expiry, fixture.customer, `
          select public.get_service_booking_ui_state($1::uuid) as state
        `, [fixture.booking]))[0].state;
        const exactBoundaryState = await one(expiry, `
          select b.updated_at, now() as server_now
            from bookings b where b.id = $1::uuid
        `, [fixture.booking]);
        const boundaryDetails = JSON.stringify({ exactBoundary, exactBoundaryState });
        assert.ok(exactBoundary.can_pay_pending_quote,
          `the strict timeout boundary remains payable at exactly configured timeout: ${boundaryDetails}`);
        assert.equal(
          Date.parse(exactBoundaryState.server_now) - Date.parse(exactBoundaryState.updated_at),
          24 * 60 * 60 * 1000,
          `fixture is exactly on the configured stale timeout boundary: ${boundaryDetails}`,
        );
        const exactBoundaryPrepared = await one(expiry,
          'select * from public.prepare_payment($1::uuid, $2::uuid)',
          [fixture.booking, fixture.customer]);
        stalePreparedPaymentId = exactBoundaryPrepared.payment_id;
        const exactBoundaryPaymentCount = (await one(expiry,
          'select count(*)::int as count from payments where booking_id = $1::uuid',
          [fixture.booking])).count;
        const exactPreparationDetails = JSON.stringify({
          exactBoundaryPrepared,
          exactBoundaryPaymentCount,
          exactBoundaryState,
        });
        assert.ok(exactBoundaryPrepared.payment_id
          && exactBoundaryPrepared.amount === 1000
          && exactBoundaryPrepared.purpose === 'balance'
          && exactBoundaryPrepared.short_url === null
          && exactBoundaryPaymentCount === 2,
        `prepare_payment remains allowed at the exact configured timeout boundary: ${exactPreparationDetails}`);
        const exactBoundaryPayable = (await as(expiry, fixture.customer, `
          select public.get_service_booking_ui_state($1::uuid) as state
        `, [fixture.booking]))[0].state;
        assert.ok(exactBoundaryPayable.can_pay_pending_quote,
          `the read capability remains payable at the exact configured timeout boundary: ${JSON.stringify({
            exactBoundaryPayable,
            exactBoundaryPrepared,
          })}`);
        await expiry.query(
          "update bookings set updated_at = now() - interval '72 hours' where id = $1::uuid",
          [fixture.booking],
        );
        const beforeStalePrepare = (await one(expiry,
          'select count(*)::int as count from payments where booking_id = $1::uuid',
          [fixture.booking])).count;
        await expiry.query('savepoint stale_prepare');
        let stalePrepareError = null;
        try {
          await expiry.query(
            'select * from public.prepare_payment($1::uuid, $2::uuid)',
            [fixture.booking, fixture.customer],
          );
        } catch (error) {
          stalePrepareError = error?.message ?? String(error);
          await expiry.query('rollback to savepoint stale_prepare');
        }
        await expiry.query('release savepoint stale_prepare');
        const afterStalePrepare = await one(expiry, `
          select count(*)::int as payment_rows,
                 coalesce(bool_or(short_url is not null or razorpay_link_id is not null), false) as has_link
            from payments where booking_id = $1::uuid
        `, [fixture.booking]);
        const stalePreparationDetails = JSON.stringify({
          stalePrepareError, beforeStalePrepare, afterStalePrepare,
        });
        assert.match(stalePrepareError ?? '', /stalled booking payment window has expired/i,
          `stale prepare_payment fails closed while expiry is lock-deferred: ${stalePreparationDetails}`);
        assert.equal(afterStalePrepare.payment_rows, beforeStalePrepare,
          `stale prepare_payment inserts no new payment attempt: ${stalePreparationDetails}`);
        assert.equal(afterStalePrepare.has_link, false,
          `stale prepare_payment returns no usable checkout link: ${stalePreparationDetails}`);
        await expiry.query('commit');
        expiryTransactionOpen = false;
        await expiry.query('begin');
        expiryTransactionOpen = true;
        await expiry.query('select id from bookings where id = $1::uuid for update', [fixture.booking]);
        await attacher.query('begin');
        attachTransactionOpen = true;
        await attacher.query('select id from payments where id = $1::uuid for update', [stalePreparedPaymentId]);
        const attached = (await attacher.query(`
          update payments
             set razorpay_link_id = $1::text, short_url = $2::text
           where id = $3::uuid and status = 'created'
           returning id
        `, [fixture.link, 'https://checkout.example.test/o16', stalePreparedPaymentId])).rows;
        assert.equal(attached.length, 1,
          `the edge attach succeeds while holding the payment-row lock: ${JSON.stringify({ attached, fixture })}`);
        const attachState = await one(attacher, `
          select status::text as payment_status, razorpay_link_id, short_url, cancel_link_pending
            from payments where id = $1::uuid
        `, [stalePreparedPaymentId]);
        const startedAt = Date.now();
        const expiredCount = (await expiry.query('select public.expire_stalled_bookings() as count')).rows[0].count;
        const deferredState = await one(expiry, `
          select b.status::text as booking_status, q.status::text as quote_status,
                 p.status::text as payment_status, p.cancel_link_pending,
                 p.razorpay_link_id, p.short_url, b.updated_at,
                 b.updated_at < now() - interval '24 hours' as expiry_retryable
            from bookings b
            join quotes q on q.id = $2::uuid
            join payments p on p.id = $3::uuid
           where b.id = $1::uuid
        `, [fixture.booking, fixture.quote, stalePreparedPaymentId]);
        const deferredCapability = (await as(expiry, fixture.customer, `
          select public.get_service_booking_ui_state($1::uuid) as state
        `, [fixture.booking]))[0].state;
        const elapsedMs = Date.now() - startedAt;
        const deferredDetails = JSON.stringify({
          expiryPid, attachPid, attached, attachState, expiredCount, elapsedMs,
          deferredState, deferredCapability,
        });
        assert.equal(expiredCount, 0,
          `contended expiry must defer this booking instead of closing it with a live link: ${deferredDetails}`);
        assert.ok(elapsedMs < 5000,
          `payment-row NOWAIT contention must not block expiry: ${deferredDetails}`);
        assert.equal(deferredState.booking_status, 'awaiting_payment',
          `contended expiry leaves the booking active for safe payment resolution: ${deferredDetails}`);
        assert.equal(deferredState.quote_status, 'approved_pending_payment',
          `contended expiry leaves the active quote untouched: ${deferredDetails}`);
        assert.equal(deferredState.payment_status, 'created',
          `the attachment remains active only while its booking remains open: ${deferredDetails}`);
        assert.equal(deferredState.cancel_link_pending, false,
          `no cancellation is claimed until the payment row can be locked: ${deferredDetails}`);
        assert.equal(deferredState.expiry_retryable, true,
          `the stale booking remains durably eligible for the next expiry pass: ${deferredDetails}`);
        assert.equal(deferredCapability.can_pay_pending_quote, false,
          `stale awaiting-payment UI state exposes no payable balance capability: ${deferredDetails}`);
        assert.equal(deferredCapability.can_pay_due, false,
          `stale awaiting-payment UI state exposes no due-payment capability: ${deferredDetails}`);
        assert.equal(deferredCapability.payable_quote_id, null,
          `stale awaiting-payment UI state exposes no payable quote identifier: ${deferredDetails}`);
        assert.equal(deferredCapability.pay_pending_quote_reason, 'stalled_payment_window_expired',
          `stale payment is explained by the configured timeout: ${deferredDetails}`);
        assert.ok(attachState.payment_status === 'created'
          && attachState.razorpay_link_id === fixture.link
          && attachState.short_url === 'https://checkout.example.test/o16'
          && attachState.cancel_link_pending === false,
        `the Edge attach result remains a live link only while expiry keeps its booking active: ${deferredDetails}`);
        await expiry.query('commit');
        expiryTransactionOpen = false;
        await attacher.query('commit');
        attachTransactionOpen = false;
      } finally {
        if (expiryTransactionOpen) await expiry.query('rollback').catch(() => undefined);
        if (attachTransactionOpen) await attacher.query('rollback').catch(() => undefined);
      }
    });
    const final = await context.withClient(async (client) => {
      const committedState = await one(client, `
        select b.status::text as booking_status, p.status::text as payment_status,
               p.razorpay_link_id, p.short_url, p.cancel_link_pending,
               b.updated_at < now() - interval '24 hours' as expiry_retryable
          from bookings b
          join payments p on p.booking_id = b.id
         where b.id = $1::uuid and p.id = $2::uuid
      `, [fixture.booking, stalePreparedPaymentId]);
      const staleCaptureResult = (await client.query(
        'select public.record_payment_paid($1::text, $2::text, $3::int) as result',
        [fixture.link, fixture.capture, 1000],
      )).rows[0].result;
      const staleCaptureState = await one(client, `
        select b.status::text as booking_status, q.status::text as quote_status,
               p.status::text as payment_status, p.razorpay_payment_id,
               exists (select 1 from refunds r where r.payment_id = p.id) as refund_queued
          from bookings b
          join quotes q on q.id = $2::uuid
          join payments p on p.id = $3::uuid
         where b.id = $1::uuid
      `, [fixture.booking, fixture.quote, stalePreparedPaymentId]);
      const retryPayment = (await one(client, `
        insert into payments (booking_id, quote_id, purpose, amount, status, razorpay_link_id, short_url)
        values ($1::uuid, $2::uuid, 'balance'::public.payment_purpose, 1000::int,
                'created'::public.payment_status, $3::text, $4::text)
        returning id
      `, [fixture.booking, fixture.quote, fixture.retryLink, 'https://checkout.example.test/o16-retry'])).id;
      const expiredCount = (await client.query('select public.expire_stalled_bookings() as count')).rows[0].count;
      const cancellationClaims = (await client.query(
        'select * from public.claim_link_cancellations($1::uuid, $2::int)',
        [fixture.booking, 10],
      )).rows;
      let prepareError = null;
      try {
        await client.query(
          'select * from public.prepare_payment($1::uuid, $2::uuid)',
          [fixture.booking, fixture.customer],
        );
      } catch (error) {
        prepareError = error?.message ?? String(error);
      }
      const afterClosureCapture = (await client.query(
        'select public.record_payment_paid($1::text, $2::text, $3::int) as result',
        [fixture.link, `o16-late-capture-${randomUUID()}`, 1000],
      )).rows[0].result;
      const finalState = await one(client, `
        select b.status::text as booking_status, q.status::text as quote_status,
               captured.status::text as captured_payment_status, captured.razorpay_payment_id,
               retry.status::text as retry_payment_status, retry.cancel_link_pending,
               retry.razorpay_link_id,
               exists (select 1 from refunds r where r.payment_id = $4::uuid) as capture_refund_queued
          from bookings b
          join quotes q on q.id = $2::uuid
          join payments captured on captured.id = $3::uuid
          join payments retry on retry.id = $5::uuid
         where b.id = $1::uuid
      `, [fixture.booking, fixture.quote, stalePreparedPaymentId, afterClosureCapture.capture_payment_id, retryPayment]);
      return {
        committedState, staleCaptureResult, staleCaptureState, expiredCount,
        afterClosureCapture,
        cancellationClaims, prepareError, finalState, retryPayment,
      };
    });
    const details = JSON.stringify(final);
    assert.ok(final.committedState.booking_status === 'awaiting_payment'
      && final.committedState.payment_status === 'created'
      && final.committedState.razorpay_link_id === fixture.link
      && final.committedState.short_url === 'https://checkout.example.test/o16'
      && final.committedState.cancel_link_pending === false
      && final.committedState.expiry_retryable,
    `the attachment is committed while the booking is still open and durably retryable: ${details}`);
    assert.equal(final.staleCaptureResult.refund, true,
      `stale awaiting-payment capture is not owed and queues a refund: ${details}`);
    assert.equal(final.staleCaptureState.booking_status, 'awaiting_payment',
      `stale capture does not move or reopen the booking: ${details}`);
    assert.equal(final.staleCaptureState.quote_status, 'approved_pending_payment',
      `stale capture does not activate the quote: ${details}`);
    assert.equal(final.staleCaptureState.payment_status, 'refund_pending',
      `stale capture remains recorded in refund processing: ${details}`);
    assert.equal(final.staleCaptureState.razorpay_payment_id, fixture.capture,
      `stale capture identity is retained: ${details}`);
    assert.equal(final.staleCaptureState.refund_queued, true,
      `stale capture creates a durable refund obligation: ${details}`);
    assert.equal(final.expiredCount, 1,
      `the unchanged stale-booking predicate retries and expires after lock release: ${details}`);
    assert.equal(final.finalState.booking_status, 'closed_no_work',
      `the retry closes the exact expired booking after successful retirement: ${details}`);
    assert.equal(final.finalState.quote_status, 'superseded',
      `the retry supersedes the exact stale quote: ${details}`);
    assert.equal(final.finalState.captured_payment_status, 'refund_pending',
      `the stale capture remains in refund processing after closure: ${details}`);
    assert.equal(final.finalState.retry_payment_status, 'failed',
      `the unconsumed stale payment link is retired before closure: ${details}`);
    assert.equal(final.finalState.cancel_link_pending, true,
      `the retry link leaves a durable cancellation claim: ${details}`);
    assert.ok(final.cancellationClaims.length === 1
      && final.cancellationClaims[0].payment_id === final.retryPayment
      && final.cancellationClaims[0].razorpay_link_id === fixture.retryLink,
    `the existing cancellation worker can claim the stale external link: ${details}`);
    assert.match(final.prepareError ?? '', /nothing to pay in this state/i,
      `the prepare/read path rejects closed booking payment attempts: ${details}`);
    assert.equal(final.afterClosureCapture.refund, true,
      `a second late capture is still recorded and refunded after closure: ${details}`);
    assert.equal(final.afterClosureCapture.duplicate_capture, true,
      `late capture uses the established duplicate/refund branch: ${details}`);
    assert.equal(final.finalState.booking_status, 'closed_no_work',
      `late capture cannot reopen the booking: ${details}`);
    assert.equal(final.finalState.capture_refund_queued, true,
      `late capture value remains queued for refund: ${details}`);
  } finally {
    await context.withClient((client) => cleanupFixture(client, fixture, safetyConfig, archetypeFlags));
  }
}
