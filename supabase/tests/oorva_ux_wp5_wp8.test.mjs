// Covers 0154 (provider review replies) and 0155 (category image_path + storage bucket policies).
import { createHarness } from './harness.mjs';
import { as, db } from './r1-test-harness.mjs';

const { ok, scenario, finish } = createHarness();
const uuid = (value) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const denies = async (fn) => {
  try { await fn(); return null; } catch (error) { return String(error?.message ?? error); }
};

async function createReview(seed, customer, provider) {
  await db.query(`insert into auth.users (id) values ($1::uuid), ($2::uuid)`, [customer, provider]);
  await db.query(`update public.profiles set role_provider = true where id = $1::uuid`, [provider]);
  const category = (await one(`
    insert into public.categories (slug, name, pricing_mode, active)
    values ($1::text, $2::text, 'quote'::public.pricing_mode, true) returning id
  `, [`ux-wp5-${seed}`, `UX WP5 ${seed}`])).id;
  await db.query(`
    insert into public.providers (id, city, kyc_status, admin_review_status, submitted_at, is_online, paused, suspended)
    values ($1::uuid, $2::text, 'verified', 'approved', now(), true, false, false)
  `, [provider, `UX City ${seed}`]);
  await db.query(`
    insert into public.category_cities (category_id, city, live, launched_at)
    values ($1::uuid, $2::text, true, now())
  `, [category, `UX City ${seed}`]);
  const service = (await one(`
    insert into public.provider_services (provider_id, category_id, visit_fee, labour_rate, active)
    values ($1::uuid, $2::uuid, 19900, 0, true) returning id
  `, [provider, category])).id;
  const address = (await one(`
    insert into public.addresses (user_id, line1, city, lat, lng)
    values ($1::uuid, $2::text, $3::text, 18.5, 73.8) returning id
  `, [customer, `1 UX Road ${seed}`, `UX City ${seed}`])).id;
  const booking = (await one(`
    insert into public.bookings (
      customer_id, provider_id, category_id, provider_service_id, address_id,
      description, status, visit_fee, platform_fee, total_amount, coin_discount
    ) values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'UX review fixture',
      'completed'::public.booking_status, 19900, 2900, 19900, 0) returning id
  `, [customer, provider, category, service, address])).id;
  return (await one(`
    insert into public.reviews (booking_id, customer_id, provider_id, rating, comment)
    values ($1::uuid, $2::uuid, $3::uuid, 5, 'Great') returning id
  `, [booking, customer, provider])).id;
}

await scenario('WP5-REVIEW-REPLIES', async () => {
  const customer = uuid(950001);
  const provider = uuid(950002);
  const other = uuid(950003);
  await db.query(`insert into auth.users (id) values ($1::uuid)`, [other]);
  const review = await createReview(9501, customer, provider);

  const flag = await one(`select enabled from public.feature_flags where key = 'review_replies'`);
  ok(flag && flag.enabled === false, 'review_replies switch is registered default OFF');

  const offError = await denies(() => as(provider, 'authenticated', `select public.reply_to_review($1::uuid, 'Thanks')`, [review]));
  ok(/not available/.test(offError ?? ''), `reply refused while the switch is off: ${offError}`);

  await db.query(`update public.feature_flags set enabled = true where key = 'review_replies'`);

  const anonError = await denies(() => as(null, 'anon', `select public.reply_to_review($1::uuid, 'Thanks')`, [review]));
  ok(anonError !== null, `anon cannot call reply_to_review: ${anonError}`);

  const strangerError = await denies(() => as(other, 'authenticated', `select public.reply_to_review($1::uuid, 'Thanks')`, [review]));
  ok(/cannot reply/.test(strangerError ?? ''), `non-owner is denied: ${strangerError}`);
  const customerError = await denies(() => as(customer, 'authenticated', `select public.reply_to_review($1::uuid, 'Thanks')`, [review]));
  ok(/cannot reply/.test(customerError ?? ''), `the reviewing customer cannot reply: ${customerError}`);

  const emptyError = await denies(() => as(provider, 'authenticated', `select public.reply_to_review($1::uuid, '   ')`, [review]));
  ok(/between 1 and 1000/.test(emptyError ?? ''), `blank reply rejected: ${emptyError}`);
  const longError = await denies(() => as(provider, 'authenticated', `select public.reply_to_review($1::uuid, $2::text)`, [review, 'x'.repeat(1001)]));
  ok(/between 1 and 1000/.test(longError ?? ''), `over-long reply rejected: ${longError}`);

  const [created] = await as(provider, 'authenticated', `select public.reply_to_review($1::uuid, '  Thank you  ') as r`, [review]);
  ok(created.r.provider_reply === 'Thank you', 'owner reply is created and trimmed');
  const firstAt = (await one(`select provider_reply_at from public.reviews where id = $1::uuid`, [review])).provider_reply_at;
  ok(firstAt !== null, 'provider_reply_at is stamped');

  const [edited] = await as(provider, 'authenticated', `select public.reply_to_review($1::uuid, 'Updated') as r`, [review]);
  const after = await one(`select provider_reply, provider_reply_at from public.reviews where id = $1::uuid`, [review]);
  ok(edited.r.provider_reply === 'Updated' && after.provider_reply === 'Updated', 'owner edit persists');
  ok(String(after.provider_reply_at) === String(firstAt), 'an edit does not move the edit window anchor');

  await db.query(`update public.reviews set provider_reply_at = now() - interval '8 days' where id = $1::uuid`, [review]);
  const lateError = await denies(() => as(provider, 'authenticated', `select public.reply_to_review($1::uuid, 'Too late')`, [review]));
  ok(/7-day window/.test(lateError ?? ''), `edit after 7 days refused: ${lateError}`);

  await db.query(`update public.feature_flags set enabled = false where key = 'review_replies'`);
  const kept = await as(customer, 'authenticated', `select provider_reply from public.reviews where id = $1::uuid`, [review]);
  ok(kept[0]?.provider_reply === 'Updated', 'stored replies stay readable with the switch off');
});

await scenario('WP8-CATEGORY-IMAGES', async () => {
  const flag = await one(`select enabled from public.feature_flags where key = 'category_images'`);
  ok(flag && flag.enabled === true, 'category_images switch is registered default ON by 0173');

  const bucket = await one(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'category-images'`);
  ok(bucket && bucket.public === true && Number(bucket.file_size_limit) === 204800
    && bucket.allowed_mime_types.join(',') === 'image/webp,image/jpeg', 'category-images bucket is public, 200 KB, webp/jpeg only');

  const category = (await one(`
    insert into public.categories (slug, name, pricing_mode, active)
    values ('ux-wp8-img', 'UX WP8 image', 'quote'::public.pricing_mode, true) returning id
  `)).id;
  ok(!!(await one(`select 1 as x from public.categories where id = $1::uuid and image_path is null`, [category])), 'image_path defaults to null');

  await db.query(`update public.categories set image_path = 'home/cleaning.webp' where id = $1::uuid`, [category]);
  for (const bad of ['../x.webp', 'Upper.webp', 'a.png', '/abs.webp', 'a b.webp', '']) {
    const error = await denies(() => db.query(`update public.categories set image_path = $2::text where id = $1::uuid`, [category, bad]));
    ok(error !== null, `image_path shape rejects ${JSON.stringify(bad)}`);
  }

  const admin = uuid(950010);
  const user = uuid(950011);
  await db.query(`insert into auth.users (id) values ($1::uuid), ($2::uuid)`, [admin, user]);
  await db.query(`insert into public.admins (user_id) values ($1::uuid)`, [admin]);

  const adminInsert = await denies(() => as(admin, 'authenticated',
    `insert into storage.objects (bucket_id, name) values ('category-images', 'home/a.webp')`));
  ok(adminInsert === null, `admin can write to category-images: ${adminInsert}`);
  const userInsert = await denies(() => as(user, 'authenticated',
    `insert into storage.objects (bucket_id, name) values ('category-images', 'home/b.webp')`));
  ok(userInsert !== null, 'non-admin cannot write to category-images');
  const anonInsert = await denies(() => as(null, 'anon',
    `insert into storage.objects (bucket_id, name) values ('category-images', 'home/c.webp')`));
  ok(anonInsert !== null, 'anon cannot write to category-images');

  const anonRead = await as(null, 'anon', `select name from storage.objects where bucket_id = 'category-images'`);
  ok(anonRead.length === 1 && anonRead[0].name === 'home/a.webp', 'anon can read category-images objects');
  const userDelete = await as(user, 'authenticated', `delete from storage.objects where bucket_id = 'category-images' returning name`);
  ok(userDelete.length === 0, 'non-admin cannot delete category-images objects');
});

finish();
