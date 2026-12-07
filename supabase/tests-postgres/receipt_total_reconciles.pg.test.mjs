import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Migration 0181: a receipt total follows the approved quote, not a stale bookings.total_amount.
// Corrections are append-only, admin-only, and leave the original receipt snapshot untouched.
// Every scenario runs in one transaction that is rolled back.

const QUOTE_TOTAL = 185000;
const VISIT_FEE = 14900;
const PLATFORM_FEE = 2900;
const GROSS_TOTAL = 187900; // _required_total(185000, 14900, 2900)
const STALE_TOTAL = 184900; // demo seed literal that was 30 short of its quote

async function makeUser(client) {
  const id = randomUUID();
  const digits = randomUUID().replace(/\D/g, '').slice(0, 10);
  await client.query(`
    insert into auth.users (id, phone, raw_user_meta_data)
    values ($1::uuid, $2::text, '{}'::jsonb)
  `, [id, `+1555${digits}`]);
  return id;
}

async function createBooking(client, bookingTotal = STALE_TOTAL) {
  const customer = await makeUser(client);
  const provider = await makeUser(client);
  const city = `Receipt ${randomUUID().slice(0, 8)}`;
  await client.query(`
    insert into public.providers (
      id, city, kyc_status, submitted_at, admin_review_status,
      is_online, paused, suspended, razorpay_account_id
    ) values (
      $1::uuid, $2::text, 'verified', now(), 'approved',
      true, false, false, $3::text
    )
  `, [provider, city, `acc_receipt_${provider.slice(0, 8)}`]);
  const category = (await client.query(`
    insert into public.categories (
      slug, name, pricing_mode, active, archetype, intake_schema, config_version,
      max_lead_days, recurrence_allowed, allowed_frequencies, recurring_discount_bp
    ) values (
      $1::text, 'Receipt test service', 'quote', true, 'time_based',
      '{}'::jsonb, 1, 365, true,
      array['daily','alternate_days','weekly','monthly','custom']::text[], 0
    ) returning id
  `, [`receipt-${randomUUID().replace(/-/g, '')}`])).rows[0].id;
  const service = (await client.query(`
    insert into public.provider_services (provider_id, category_id, visit_fee, labour_rate, active)
    values ($1::uuid, $2::uuid, $3::int, 0, true)
    returning id
  `, [provider, category, VISIT_FEE])).rows[0].id;
  const address = (await client.query(`
    insert into public.addresses (user_id, label, line1, city, lat, lng)
    values ($1::uuid, 'Home', '1 Receipt Road', $2::text, 18.5, 73.8)
    returning id
  `, [customer, city])).rows[0].id;

  // Replica mode skips the BEFORE trigger that fills the booking core contract (archetype,
  // category_config_version, location_mode, snapshots, exclusive), so every NOT NULL column it
  // would fill is set explicitly here.
  await client.query('set local session_replication_role = replica');
  const booking = (await client.query(`
    insert into public.bookings (
      customer_id, provider_id, category_id, provider_service_id, address_id,
      description, scheduled_at, service_window, status, visit_fee, platform_fee, total_amount,
      coin_discount, archetype, booking_origin, delivery_status,
      category_config_version, location_mode, pricing_snapshot, payment_template_snapshot,
      cancellation_snapshot, platform_fee_rule_snapshot, exclusive
    ) values (
      $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid,
      'Receipt fixture', '2027-04-15T04:30:00Z'::timestamptz,
      tstzrange('2027-04-15T04:30:00Z'::timestamptz, '2027-04-15T06:30:00Z'::timestamptz, '[)'),
      'awaiting_payment'::public.booking_status, $6::int, $7::int, $8::int,
      0, 'inspect_quote', 'marketplace', 'not_applicable',
      (select config_version from public.categories where id = $3::uuid), 'at_customer', '{}'::jsonb,
      '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, false
    )
    returning id
  `, [customer, provider, category, service, address, VISIT_FEE, PLATFORM_FEE, bookingTotal])).rows[0].id;
  const quote = (await client.query(`
    insert into public.quotes (
      booking_id, version, status, subtotal_labour, subtotal_parts, subtotal_other, total
    ) values ($1::uuid, 1, 'approved'::public.quote_status, 90000, 65000, 30000, $2::int)
    returning id
  `, [booking, QUOTE_TOTAL])).rows[0].id;
  await client.query(`
    insert into public.quote_items (quote_id, kind, title, qty, unit_price)
    values ($1::uuid, 'labour'::public.quote_item_kind, 'Labour', 1, 90000),
           ($1::uuid, 'part'::public.quote_item_kind, 'Parts', 1, 65000),
           ($1::uuid, 'other'::public.quote_item_kind, 'Other work', 1, 30000)
  `, [quote]);
  await client.query(
    'update public.bookings set approved_quote_id = $2::uuid, total_amount = $3::int where id = $1::uuid',
    [booking, quote, bookingTotal],
  );
  return { customer, provider, booking, quote };
}

// Mirrors record_payment_paid: the status change to 'paid' fires the receipt trigger in origin mode.
// The commission trigger needs commission fixtures this test does not model, so it is disabled for the rolled-back transaction.
async function payCustomer(client, fixture, amount, purpose = 'balance', quoteId = fixture.quote) {
  const paymentId = randomUUID();
  await client.query(`
    insert into public.payments (id, booking_id, quote_id, purpose, amount, status, funding_source)
    values ($1::uuid, $2::uuid, $3::uuid, $4::public.payment_purpose, $5::int, 'created'::public.payment_status, 'customer')
  `, [paymentId, fixture.booking, quoteId, purpose, amount]);
  await client.query('alter table public.payments disable trigger payments_snapshot_booking_commission');
  await client.query('set local session_replication_role = origin');
  await client.query(`
    update public.payments
       set status = 'paid'::public.payment_status, paid_at = now(), razorpay_payment_id = $2::text
     where id = $1::uuid
  `, [paymentId, `pay_test_${paymentId}`]);
  return paymentId;
}

async function receiptFor(client, paymentId) {
  return (await client.query(
    'select receipt_no, snapshot from public.payment_receipts where payment_id = $1::uuid',
    [paymentId],
  )).rows[0];
}

async function exceptionFor(client, paymentId) {
  return (await client.query(
    'select receipt_total, collected_total from public.payment_receipt_exceptions where payment_id = $1::uuid',
    [paymentId],
  )).rows[0] ?? null;
}

// Runs as an authenticated user. A failure rolls back to the savepoint so the enclosing transaction stays usable.
async function attempt(client, uid, sql, params) {
  await client.query('savepoint attempt');
  try {
    await client.query(`select set_config('request.jwt.claim.sub', $1::text, true)`, [uid]);
    await client.query('set local role authenticated');
    const rows = (await client.query(sql, params)).rows;
    await client.query('reset role');
    await client.query('release savepoint attempt');
    return { rows };
  } catch (error) {
    await client.query('rollback to savepoint attempt');
    await client.query('release savepoint attempt');
    return { error };
  }
}

async function inTransaction(client, callback) {
  await client.query('begin');
  try {
    await callback();
  } finally {
    await client.query('rollback');
  }
}

const RECORD_SQL = 'select * from public.admin_record_receipt_correction($1::text, $2::text)';

async function quoteDerivedTotalScenario(client) {
  const fixture = await createBooking(client);
  const paymentId = await payCustomer(client, fixture, GROSS_TOTAL);
  const { snapshot } = await receiptFor(client, paymentId);
  assert.equal(snapshot.subtotal, QUOTE_TOTAL, 'receipt subtotal is the quote line items');
  assert.equal(snapshot.platform_fee, PLATFORM_FEE);
  assert.equal(snapshot.total, GROSS_TOTAL, 'receipt total ignores the stale bookings.total_amount');
  assert.equal(snapshot.total_adjustment, 0);
  assert.equal(snapshot.balance_due, 0);
  assert.equal(snapshot.items.length, 3);
  assert.equal(await exceptionFor(client, paymentId), null, 'a fully collected receipt raises no exception');
}

async function overCollectionScenario(client) {
  const fixture = await createBooking(client);
  const fullPayment = await payCustomer(client, fixture, GROSS_TOTAL);
  const extra = await payCustomer(client, fixture, 500);
  assert.equal(await exceptionFor(client, fullPayment), null);
  const { snapshot } = await receiptFor(client, extra);
  assert.equal(snapshot.total, GROSS_TOTAL);
  assert.equal(snapshot.balance_due, 0);
  assert.deepEqual(await exceptionFor(client, extra), {
    receipt_total: GROSS_TOTAL,
    collected_total: GROSS_TOTAL + 500,
  });
}

// Change order: quote B replaces quote A after A was paid. bookings.total_amount stays stale
// (approve_quote does not rewrite it), so the balance receipt must follow quote B, not the stale total.
async function changeOrderScenario(client) {
  const CHANGE_TOTAL = 190000;
  const fixture = await createBooking(client);
  const firstPayment = await payCustomer(client, fixture, GROSS_TOTAL);
  await client.query('set local session_replication_role = replica');
  const quoteB = (await client.query(`
    insert into public.quotes (booking_id, version, status, subtotal_labour, subtotal_parts, subtotal_other, total)
    values ($1::uuid, 2, 'approved'::public.quote_status, 0, 0, 0, $2::int)
    returning id
  `, [fixture.booking, CHANGE_TOTAL])).rows[0].id;
  await client.query(
    'update public.bookings set approved_quote_id = $2::uuid where id = $1::uuid',
    [fixture.booking, quoteB],
  );
  const balance = await payCustomer(client, fixture, 192900 - GROSS_TOTAL, 'balance', quoteB);
  const { snapshot } = await receiptFor(client, balance);
  assert.equal(snapshot.subtotal, CHANGE_TOTAL);
  assert.equal(snapshot.total, 192900, 'balance receipt follows the approved change-order quote');
  assert.notEqual(snapshot.total, STALE_TOTAL);
  assert.equal(snapshot.total_adjustment, 0);
  assert.equal(snapshot.prior_payments.length, 1);
  assert.equal(snapshot.balance_due, 0);
  assert.equal(await exceptionFor(client, balance), null);
  assert.equal((await receiptFor(client, firstPayment)).snapshot.total, GROSS_TOTAL);
}

async function correctionScenario(client) {
  const fixture = await createBooking(client);
  const paymentId = await payCustomer(client, fixture, GROSS_TOTAL);
  const original = await receiptFor(client, paymentId);
  // Restore the receipt as the pre-0181 path issued it: total from the stale bookings.total_amount.
  await client.query(`
    update public.payment_receipts
       set snapshot = jsonb_set(jsonb_set(snapshot, '{total}', $2::jsonb), '{total_adjustment}', $3::jsonb)
     where payment_id = $1::uuid
  `, [paymentId, String(STALE_TOTAL), String(STALE_TOTAL - GROSS_TOTAL)]);
  const snapshotText = async () => (await client.query(
    'select snapshot::text as s from public.payment_receipts where payment_id = $1::uuid',
    [paymentId],
  )).rows[0].s;
  const before = await snapshotText();

  const admin = await makeUser(client);
  await client.query('insert into public.admins (user_id) values ($1::uuid)', [admin]);

  const denied = await attempt(client, fixture.customer, RECORD_SQL, [original.receipt_no, 'customer attempt']);
  assert.equal(denied.error?.code, '42501', 'a non-admin cannot record a correction');

  const blank = await attempt(client, admin, RECORD_SQL, [original.receipt_no, '   ']);
  assert.match(blank.error?.message ?? '', /reason is required/);

  const recorded = await attempt(client, admin, RECORD_SQL, [original.receipt_no, 'seed total was 30 short of its quote']);
  assert.equal(recorded.error, undefined, recorded.error?.message);
  assert.deepEqual(
    {
      original_total: recorded.rows[0].original_total,
      corrected_total: recorded.rows[0].corrected_total,
      delta: recorded.rows[0].delta,
    },
    { original_total: STALE_TOTAL, corrected_total: GROSS_TOTAL, delta: GROSS_TOTAL - STALE_TOTAL },
  );

  const duplicate = await attempt(client, admin, RECORD_SQL, [original.receipt_no, 'second attempt']);
  assert.equal(duplicate.error?.code, '23505', 'one correction row per receipt');

  assert.equal(await snapshotText(), before, 'the issued receipt snapshot is byte-identical');

  const second = await createBooking(client);
  const secondPayment = await payCustomer(client, second, GROSS_TOTAL);
  await payCustomer(client, second, 100);
  const secondReceipt = await receiptFor(client, secondPayment);
  const mismatch = await attempt(client, admin, RECORD_SQL, [secondReceipt.receipt_no, 'collected exceeds total']);
  assert.match(mismatch.error?.message ?? '', /refusing correction/);

  await client.query(`update public.feature_flags set enabled = true where key = 'payment_receipts'`);
  const stranger = await makeUser(client);
  const correctionFor = (uid) => attempt(client, uid, 'select * from public.get_receipt_correction($1::uuid)', [paymentId]);
  const customerView = await correctionFor(fixture.customer);
  assert.equal(customerView.rows.length, 1, 'a booking participant reads the correction');
  assert.equal(customerView.rows[0].corrected_total, GROSS_TOTAL);
  assert.equal((await correctionFor(stranger)).rows.length, 0, 'a stranger cannot read the correction');
  assert.equal((await correctionFor(admin)).rows.length, 1, 'an admin reads the correction');

  await client.query(`update public.feature_flags set enabled = false where key = 'payment_receipts'`);
  assert.equal((await correctionFor(fixture.customer)).rows.length, 0, 'receipt access off hides the correction');
}

export async function run({ withClient }) {
  await withClient(async (client) => {
    await inTransaction(client, () => quoteDerivedTotalScenario(client));
    await inTransaction(client, () => overCollectionScenario(client));
    await inTransaction(client, () => changeOrderScenario(client));
    await inTransaction(client, () => correctionScenario(client));
  });
}
