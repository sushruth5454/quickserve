import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

async function makeUser(client) {
  const id = randomUUID();
  const digits = randomUUID().replace(/\D/g, '').slice(0, 10);
  await client.query(`
    insert into auth.users (id, phone, raw_user_meta_data)
    values ($1::uuid, $2::text, '{}'::jsonb)
  `, [id, `+1556${digits}`]);
  return id;
}

async function makeReviewFixture(client) {
  const customerId = await makeUser(client);
  const providerId = await makeUser(client);
  const strangerId = await makeUser(client);
  const city = `WP5 PostgreSQL ${randomUUID().slice(0, 8)}`;
  await client.query(`
    insert into public.providers (
      id, city, kyc_status, submitted_at, admin_review_status, is_online, paused, suspended
    ) values ($1::uuid, $2::text, 'verified', $3::timestamptz, 'approved', true, false, false)
  `, [providerId, city, '2035-01-01T00:00:00Z']);
  const categoryId = (await client.query(`
    insert into public.categories (
      slug, name, pricing_mode, active, archetype, intake_schema, config_version,
      max_lead_days, recurrence_allowed, allowed_frequencies, recurring_discount_bp
    ) values (
      $1::text, 'WP5 review reply', 'quote', true, 'time_based',
      '{}'::jsonb, 1, 365, true,
      array['daily','alternate_days','weekly','monthly','custom']::text[], 0
    ) returning id
  `, [`wp5-${randomUUID().replace(/-/g, '')}`])).rows[0].id;
  await client.query(`
    insert into public.category_cities (category_id, city, live, launched_at)
    values ($1::uuid, $2::text, true, $3::timestamptz)
  `, [categoryId, city, '2035-01-01T00:00:00Z']);
  await client.query(`
    insert into public.app_config (key, value)
    values ('archetype_flags', '{"time_based":true}'::jsonb)
    on conflict (key) do update
      set value = public.app_config.value || excluded.value
  `);
  const serviceId = (await client.query(`
    insert into public.provider_services (provider_id, category_id, visit_fee, labour_rate, active)
    values ($1::uuid, $2::uuid, 0, 10000, true) returning id
  `, [providerId, categoryId])).rows[0].id;
  const packageId = (await client.query(`
    insert into public.service_packages (
      provider_service_id, title, description, price_type, price, price_min,
      price_max, unit, qty_min, qty_max, duration_min, active
    ) values ($1::uuid, 'Single session', '', 'fixed', 20000, 20000, 20000, 'session', 1, 1, 60, true)
    returning id
  `, [serviceId])).rows[0].id;
  const addressId = (await client.query(`
    insert into public.addresses (user_id, label, line1, city, lat, lng)
    values ($1::uuid, 'Home', '1 WP5 Test Road', $2::text, 16.5, 80.6) returning id
  `, [customerId, city])).rows[0].id;
  const slotDate = new Date();
  slotDate.setUTCDate(slotDate.getUTCDate() + 30);
  slotDate.setUTCHours(10, 0, 0, 0);
  const slot = slotDate.toISOString();
  const bookingId = (await client.query(`
    insert into public.bookings (
      customer_id, provider_id, category_id, provider_service_id, address_id,
      description, scheduled_at, service_window, status, visit_fee, platform_fee,
      total_amount, archetype, exclusive, session_duration_min, service_package_id,
      commission_bp_snapshot
    ) values (
      $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid,
      'WP5 review reply fixture', $6::timestamptz,
      tstzrange($6::timestamptz, $6::timestamptz + interval '1 hour', '[)'),
      'completion_requested', 0, 0, 20000, 'time_based', true, 60, $7::uuid, 1000
    ) returning id
  `, [customerId, providerId, categoryId, serviceId, addressId, slot, packageId])).rows[0].id;
  const reviewId = (await client.query(`
    insert into public.reviews (booking_id, customer_id, provider_id, rating, comment)
    values ($1::uuid, $2::uuid, $3::uuid, 4, 'Fixture review')
    returning id
  `, [bookingId, customerId, providerId])).rows[0].id;
  return { customerId, providerId, strangerId, reviewId };
}

async function setFlag(client, enabled) {
  await client.query(`update public.feature_flags set enabled = $1::boolean where key = 'review_replies'`, [enabled]);
}

async function resetReview(client, reviewId) {
  await client.query(
    'update public.reviews set provider_reply = null, provider_reply_at = null where id = $1::uuid',
    [reviewId],
  );
}

async function reply(client, uid, reviewId, text) {
  await client.query('reset role');
  await client.query(`select set_config('request.jwt.claim.sub', $1::text, false)`, [uid]);
  await client.query('set role authenticated');
  try {
    const result = await client.query('select public.reply_to_review($1::uuid, $2::text) as r', [reviewId, text]);
    return { ok: true, value: result.rows[0].r };
  } catch (error) {
    return { ok: false, code: error.code, message: error.message };
  } finally {
    await client.query('reset role');
  }
}

export async function run(context) {
  await context.withClient(async (client) => {
    const flag = (await client.query(`select enabled from public.feature_flags where key = 'review_replies'`)).rows[0];
    assert.equal(flag?.enabled, false, `review_replies must be registered and default OFF; actual=${JSON.stringify(flag)}`);

    const fx = await makeReviewFixture(client);
    const { providerId, strangerId, reviewId } = fx;

    const off = await reply(client, providerId, reviewId, 'Thanks!');
    assert.equal(off.ok, false, `reply must be refused while the switch is OFF; actual=${JSON.stringify(off)}`);
    assert.equal(off.code, 'P0001', `switch-off error code; actual=${JSON.stringify(off)}`);

    await setFlag(client, true);
    try {
      const denied = await reply(client, strangerId, reviewId, 'Not my review');
      assert.equal(denied.ok, false, `non-owner must be denied; actual=${JSON.stringify(denied)}`);
      assert.equal(denied.code, '42501', `non-owner error code; actual=${JSON.stringify(denied)}`);
      const missing = await reply(client, providerId, randomUUID(), 'No such review');
      assert.equal(missing.code, '42501', `unknown review is indistinguishable from not-yours; actual=${JSON.stringify(missing)}`);
      const anon = await reply(client, randomUUID(), reviewId, 'Unknown caller');
      assert.equal(anon.code, '42501', `unrelated caller must be denied; actual=${JSON.stringify(anon)}`);

      for (const [label, text] of [['empty', ''], ['whitespace', '   \n '], ['1001 chars', 'x'.repeat(1001)]]) {
        const bad = await reply(client, providerId, reviewId, text);
        assert.equal(bad.ok, false, `${label} reply must be rejected; actual=${JSON.stringify(bad)}`);
        assert.equal(bad.code, 'P0001', `${label} error code; actual=${JSON.stringify(bad)}`);
      }
      const untouched = (await client.query(
        'select provider_reply, provider_reply_at from public.reviews where id = $1::uuid', [reviewId],
      )).rows[0];
      assert.equal(untouched.provider_reply, null, `rejected calls must not write; actual=${JSON.stringify(untouched)}`);

      const max = await reply(client, providerId, reviewId, 'y'.repeat(1000));
      assert.equal(max.ok, true, `1000 chars must be accepted; actual=${JSON.stringify(max)}`);
      await resetReview(client, reviewId);

      const first = await reply(client, providerId, reviewId, '  Thank you for the kind words.  ');
      assert.equal(first.ok, true, `owner reply must succeed; actual=${JSON.stringify(first)}`);
      assert.equal(first.value.provider_reply, 'Thank you for the kind words.', `reply is trimmed; actual=${JSON.stringify(first)}`);
      const stored = (await client.query(
        'select provider_reply, provider_reply_at from public.reviews where id = $1::uuid', [reviewId],
      )).rows[0];
      assert.equal(stored.provider_reply, 'Thank you for the kind words.', `stored reply; actual=${JSON.stringify(stored)}`);
      assert.ok(stored.provider_reply_at, `provider_reply_at must be set; actual=${JSON.stringify(stored)}`);

      const edit = await reply(client, providerId, reviewId, 'Edited reply');
      assert.equal(edit.ok, true, `edit inside the 7-day window must succeed; actual=${JSON.stringify(edit)}`);
      const afterEdit = (await client.query(
        'select provider_reply, provider_reply_at from public.reviews where id = $1::uuid', [reviewId],
      )).rows[0];
      assert.equal(afterEdit.provider_reply, 'Edited reply', `edited text; actual=${JSON.stringify(afterEdit)}`);
      assert.equal(
        afterEdit.provider_reply_at.toISOString(), stored.provider_reply_at.toISOString(),
        `an edit must not move the first-reply anchor; actual=${JSON.stringify({ stored, afterEdit })}`,
      );

      await client.query(
        `update public.reviews set provider_reply_at = now() - interval '6 days 23 hours' where id = $1::uuid`, [reviewId],
      );
      const lastDay = await reply(client, providerId, reviewId, 'Still editable');
      assert.equal(lastDay.ok, true, `edit at 6d23h must succeed; actual=${JSON.stringify(lastDay)}`);

      await client.query(
        `update public.reviews set provider_reply_at = now() - interval '7 days 1 hour' where id = $1::uuid`, [reviewId],
      );
      const late = await reply(client, providerId, reviewId, 'Too late');
      assert.equal(late.ok, false, `edit after 7 days must be rejected; actual=${JSON.stringify(late)}`);
      assert.equal(late.code, 'P0001', `late edit error code; actual=${JSON.stringify(late)}`);
      const afterLate = (await client.query(
        'select provider_reply from public.reviews where id = $1::uuid', [reviewId],
      )).rows[0];
      assert.equal(afterLate.provider_reply, 'Still editable', `late edit must not write; actual=${JSON.stringify(afterLate)}`);

      await client.query(
        `update public.reviews set provider_reply = 'Legacy reply', provider_reply_at = null where id = $1::uuid`, [reviewId],
      );
      const legacy = await reply(client, providerId, reviewId, 'Overwrite legacy');
      assert.equal(legacy.ok, false, `a pre-existing reply without provider_reply_at is locked; actual=${JSON.stringify(legacy)}`);
    } finally {
      await setFlag(client, false);
    }
  });
}
