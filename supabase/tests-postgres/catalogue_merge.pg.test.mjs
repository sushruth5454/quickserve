import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const MIGRATION = new URL('../migrations/0170_catalogue_cleanup.sql', import.meta.url);
const DATA_SECTION_MARKER = '-- Content clean-up.';

async function one(client, sql, params = []) {
  return (await client.query(sql, params)).rows[0];
}

async function as(client, uid, sql, params = []) {
  await client.query(`select set_config('request.jwt.claim.sub', $1::text, false)`, [uid ?? '']);
  await client.query(`select set_config('request.jwt.claim.role', 'authenticated', false)`);
  await client.query('set role authenticated');
  try {
    return (await client.query(sql, params)).rows;
  } finally {
    await client.query('reset role');
  }
}

async function setSwitch(client, enabled) {
  await client.query(
    `update public.feature_flags set enabled = $1::boolean where key = 'catalogue_merge_duplicates'`,
    [enabled],
  );
}

async function insertCategory(client, label, name, { shortName = null, mergedInto = null } = {}) {
  return one(client, `
    insert into categories (
      slug, name, pricing_mode, active, archetype, intake_schema, config_version,
      max_lead_days, min_lead_hours, requires_docs, deliverable_acceptance_hours,
      short_name, merged_into_id, vertical
    ) values (
      $1::text, $2::text, 'quote', true, 'inspect_quote',
      '{}'::jsonb, 1::int, 365::int, 1::int, '{}'::text[], 72::int,
      $3::text, $4::uuid, 'pg-merge-test'
    ) returning id, slug, short_name
  `, [label, name, shortName, mergedInto]);
}

async function createFixture(client) {
  const tag = randomUUID().replace(/-/g, '');
  let city = `Merge PG ${tag}`;
  const customer = randomUUID();
  const provider = randomUUID();
  const control = randomUUID();
  await client.query(`
    update app_config
       set value = coalesce(value, '{}'::jsonb) || '{"inspect_quote":true}'::jsonb
     where key = 'archetype_flags'
  `);
  await client.query(`
    insert into auth.users (id, phone, raw_user_meta_data)
    values ($1::uuid, $2::text, '{}'::jsonb), ($3::uuid, $4::text, '{}'::jsonb), ($5::uuid, $6::text, '{}'::jsonb)
  `, [
    customer, `+1557${tag.replace(/\D/g, '').slice(0, 10).padEnd(10, '1')}`,
    provider, `+1558${tag.replace(/\D/g, '').slice(0, 10).padEnd(10, '2')}`,
    control, `+1559${tag.replace(/\D/g, '').slice(0, 10).padEnd(10, '3')}`,
  ]);
  await client.query(`
    insert into providers (
      id, city, base_location, kyc_status, submitted_at, admin_review_status,
      is_online, paused, suspended
    ) values
      ($1::uuid, $2::text, extensions.st_setsrid(extensions.st_makepoint(80.60, 16.50), 4326),
       'verified', now(), 'approved', true, false, false),
      ($3::uuid, $2::text, extensions.st_setsrid(extensions.st_makepoint(80.60, 16.50), 4326),
       'verified', now(), 'approved', true, false, false)
  `, [provider, city, control]);
  // providers_normalise_city (0036) rewrites a city to the live launch city covering the base location,
  // so launch rows must use the stored city, not the requested label.
  const { rows: [stored] } = await client.query('select city from providers where id = $1::uuid', [provider]);
  city = stored.city;

  const canonical = await insertCategory(client, `merge-canon-${tag}`, `Canon ${tag}`);
  const child = await insertCategory(client, `merge-child-${tag}`, `Child ${tag}`, {
    shortName: `Child ${tag.slice(0, 6)}`,
    mergedInto: canonical.id,
  });
  for (const categoryId of [canonical.id, child.id]) {
    await client.query(`
      insert into category_cities (category_id, city, live, launched_at)
      values ($1::uuid, $2::text, true, '2026-01-01T00:00:00Z'::timestamptz)
    `, [categoryId, city]);
  }
  // The provider offers only the merged child; it must still be found for the canonical.
  await client.query(`
    insert into provider_services (provider_id, category_id, visit_fee, labour_rate, active)
    values ($1::uuid, $2::uuid, 0::int, 1000::int, true)
  `, [provider, child.id]);
  // Positive control: offers the canonical category directly, so base search must find it.
  await client.query(`
    insert into provider_services (provider_id, category_id, visit_fee, labour_rate, active)
    values ($1::uuid, $2::uuid, 0::int, 1000::int, true)
  `, [control, canonical.id]);

  return { tag, city, customer, provider, control, canonical, child };
}

async function bookingPredicates(client, providerId, categoryId, city) {
  const [row] = (await client.query(`
    select public._provider_is_live($1::uuid) as live,
           public._category_docs_ok($1::uuid, $2::uuid) as docs,
           public._is_bookable(c.id, $1::uuid, $3::text, c.archetype, null) as bookable
      from categories c where c.id = $2::uuid
  `, [providerId, categoryId, city])).rows;
  return row;
}

async function providerIdsFor(client, uid, slug, provider) {
  const rows = await as(client, uid, `
    select provider_id from public.search_providers($1::text, 16.50::double precision, 80.60::double precision)
  `, [slug]);
  const matchRows = await as(client, uid, `
    select provider_id from public.match_providers($1::text, 16.50::double precision, 80.60::double precision)
  `, [slug]);
  return {
    search: rows.some((r) => r.provider_id === provider),
    match: matchRows.some((r) => r.provider_id === provider),
  };
}

async function searchDiagnostics(client, { city, provider, control, canonical, child, customer }) {
  const family = await one(client, 'select public._category_slugs_for_search($1::text) as slugs', [child.slug]);
  const authContext = await as(client, customer, `
    select public._guest_browse_enabled() as guest_browse,
           current_setting('role', true) as role_guc,
           current_setting('request.jwt.claim.role', true) as jwt_role,
           (select count(*)::int from public.search_providers($1::text, 16.50::double precision, 80.60::double precision)) as wrapper_rows
  `, [child.slug]);
  const rawChild = await client.query(`
    select provider_id from public._search_providers_phase0(
      $1::text, 16.50::double precision, 80.60::double precision, 'recommended', null, null, null, false, 50
    )
  `, [child.slug]);
  const rawCanonical = await client.query(`
    select provider_id from public._search_providers_phase0(
      $1::text, 16.50::double precision, 80.60::double precision, 'recommended', null, null, null, false, 50
    )
  `, [canonical.slug]);
  const wrapperSteps = (await client.query(`
    select r.provider_id,
           r.provider_service_id is not null as has_ps,
           r.city as phase0_city,
           ps.category_id as ps_category,
           public._catalogue_canonical_id(ps.category_id) as canonical_id,
           public._is_bookable(public._catalogue_canonical_id(ps.category_id), r.provider_id, r.city,
             (select cc.archetype from public.categories cc where cc.id = public._catalogue_canonical_id(ps.category_id)), null) as bookable_phase0_city,
           public._is_bookable(public._catalogue_canonical_id(ps.category_id), r.provider_id, $2::text,
             (select cc.archetype from public.categories cc where cc.id = public._catalogue_canonical_id(ps.category_id)), null) as bookable_fixture_city
      from public._search_providers_phase0(
        $1::text, 16.50::double precision, 80.60::double precision, 'recommended', null, null, null, false, 50
      ) r
      left join public.provider_services ps on ps.id = r.provider_service_id
     where r.provider_id = $3::uuid
  `, [child.slug, city, provider])).rows;
  const profile = await one(client, 'select count(*)::int as n from public.profiles where id = $1::uuid', [provider]);
  const flags = await one(client, `select value from public.app_config where key = 'archetype_flags'`);
  return {
    family: family.slugs,
    authContext: authContext[0],
    rawChildHitIds: rawChild.rows.map((r) => r.provider_id),
    rawCanonicalHitIds: rawCanonical.rows.map((r) => r.provider_id),
    providerId: provider,
    controlId: control,
    profileRows: profile.n,
    archetypeFlags: flags?.value,
    wrapperSteps,
    providerPredicates: await bookingPredicates(client, provider, canonical.id, city),
    controlPredicates: await bookingPredicates(client, control, canonical.id, city),
  };
}

async function catalogSlugs(client, uid, city) {
  const rows = await as(client, uid, `select slug from public.get_catalog($1::text)`, [city]);
  return new Set(rows.map((r) => r.slug));
}

async function snapshotCategories(client) {
  const { rows } = await client.query(`
    select slug, name, short_name, merged_into_id
      from categories
     order by slug
  `);
  return rows;
}

async function expectError(promise, { code, message }) {
  let caught = null;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  assert.ok(caught, `expected an error (${message ?? code})`);
  if (code) assert.equal(caught.code, code, caught.message);
  if (message) assert.match(caught.message, new RegExp(message));
}

export async function run(context) {
  await context.withClient(async (client) => {
    const fx = await createFixture(client);
    const { customer, provider, canonical, child, city } = fx;
    try {
      await setSwitch(client, false);
      const offCatalog = await catalogSlugs(client, customer, city);
      assert.ok(offCatalog.has(child.slug), 'switch OFF: merged category stays listed');
      const offResolved = await as(client, customer, 'select slug from public.resolve_catalogue_category($1::text)', [child.slug]);
      assert.equal(offResolved[0]?.slug, child.slug, 'switch OFF: merged slug resolves to itself');
      const offCanon = await providerIdsFor(client, customer, canonical.slug, provider);
      assert.equal(offCanon.search, false, 'switch OFF: canonical search excludes merged-child providers');
      assert.equal(offCanon.match, false, 'switch OFF: canonical match excludes merged-child providers');

      await setSwitch(client, true);
      const onCatalog = await catalogSlugs(client, customer, city);
      assert.ok(onCatalog.has(canonical.slug), 'switch ON: canonical listed');
      assert.ok(!onCatalog.has(child.slug), 'switch ON: merged category hidden from catalogue');

      const bySlug = await as(client, customer, 'select slug, short_name from public.resolve_catalogue_category($1::text)', [child.slug]);
      assert.equal(bySlug[0]?.slug, canonical.slug, 'switch ON: merged slug deep link resolves to canonical');
      const byId = await as(client, customer, 'select slug from public.resolve_catalogue_category($1::text)', [child.id]);
      assert.equal(byId[0]?.slug, canonical.slug, 'switch ON: merged id deep link resolves to canonical');

      const onSearch = await providerIdsFor(client, customer, child.slug, provider);
      if (!onSearch.search) {
        const diag = await searchDiagnostics(client, { city, provider, control: fx.control, canonical, child, customer });
        assert.fail(`switch ON: searching by merged slug returns canonical providers. diag=${JSON.stringify(diag)}`);
      }
      assert.equal(onSearch.search, true, 'switch ON: searching by merged slug returns canonical providers');
      const onCanon = await providerIdsFor(client, customer, canonical.slug, provider);
      assert.equal(onCanon.search, true, 'switch ON: canonical search includes merged-child provider');
      assert.equal(onCanon.match, true, 'switch ON: canonical match includes merged-child provider');

      const bookable = await one(client, `
        select public._is_bookable($1::uuid, $2::uuid, $3::text, 'inspect_quote', null) as ok
      `, [canonical.id, provider, city]);
      assert.equal(bookable.ok, true, 'switch ON: provider is bookable for canonical');

      await setSwitch(client, false);
      const bookableOff = await one(client, `
        select public._is_bookable($1::uuid, $2::uuid, $3::text, 'inspect_quote', null) as ok
      `, [canonical.id, provider, city]);
      assert.equal(bookableOff.ok, false, 'switch OFF: provider not bookable for canonical');
    } finally {
      await setSwitch(client, true);
    }

    await expectError(
      client.query(`update categories set merged_into_id = id where id = $1::uuid`, [child.id]),
      { code: '23514', message: 'merge' },
    );
    const chainSource = await insertCategory(client, `merge-chain-${fx.tag}`, `Chain ${fx.tag}`);
    await expectError(
      client.query(`update categories set merged_into_id = $1::uuid where id = $2::uuid`, [child.id, chainSource.id]),
      { code: '23514' },
    );
    await expectError(
      client.query(`update categories set merged_into_id = $1::uuid where id = $2::uuid`, [chainSource.id, canonical.id]),
      { code: '23514' },
    );
    await expectError(
      client.query(`update categories set merged_into_id = $1::uuid where id = $2::uuid`, [randomUUID(), chainSource.id]),
      { code: '23503' },
    );

    await expectError(
      as(client, customer, `select public.admin_set_category_catalogue_fields($1::uuid, 'x', null)`, [child.id]),
      { message: 'admin only' },
    );

    const migrationSql = await readFile(MIGRATION, 'utf8');
    const dataSql = migrationSql.slice(migrationSql.indexOf(DATA_SECTION_MARKER));
    assert.ok(dataSql.length > DATA_SECTION_MARKER.length, 'data section located in migration');

    await client.query('begin');
    try {
      // Seeded categories may load after migrations, so the first application is not always a no-op.
      await client.query(dataSql);
      const before = await snapshotCategories(client);
      await client.query(dataSql);
      const after = await snapshotCategories(client);
      assert.deepEqual(after, before, 'migration data section re-run is a no-op');

      await client.query(`update categories set name = 'Admin edited name' where slug = 'ac-repair'`);
      await client.query(`update categories set short_name = 'Admin short' where slug = 'sofa-carpet-cleaning'`);
      await client.query(dataSql);
      const kept = await one(client, `
        select
          (select name from categories where slug = 'ac-repair') as name,
          (select short_name from categories where slug = 'sofa-carpet-cleaning') as short_name
      `);
      assert.equal(kept.name, 'Admin edited name', 'admin-edited name is not overwritten');
      assert.equal(kept.short_name, 'Admin short', 'admin-edited short name is not overwritten');
    } finally {
      await client.query('rollback');
    }
  });
}
