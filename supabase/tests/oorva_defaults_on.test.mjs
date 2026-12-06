import { createHarness } from './harness.mjs';
import { db } from './r1-test-harness.mjs';

const { ok, scenario, finish } = createHarness();

const ON_KEYS = [
  'oorva_brand', 'oorva_launch_animation', 'oorva_external_brand', 'oorva_home_ux',
  'oorva_auth_ux', 'oorva_catalogue_ux', 'oorva_booking_ux', 'oorva_recurring_ux',
  'oorva_shops_ux', 'oorva_rfq_ux', 'oorva_sports_ux', 'oorva_creators_ux',
  'oorva_account_ux', 'oorva_comms_ux', 'oorva_provider_ux', 'oorva_onboarding_ux',
  'oorva_merchant_shop_ux', 'oorva_business_staff_ux', 'oorva_venue_ops_ux',
  'oorva_admin_ops_ux', 'oorva_admin_config_ux', 'oorva_admin_money_ux', 'oorva_ai_ux',
  'category_images', 'home_v2', 'unified_search', 'creators_landing', 'booking_steps', 'book_again',
];
const OFF_KEYS = ['branding_runtime', 'branding_editor', 'guest_browse'];

await scenario('0173 defaults every Oorva switch ON and leaves branding runtime OFF', async () => {
  const { rows } = await db.query(
    `select key, enabled from public.feature_flags where key = any($1::text[])`,
    [[...ON_KEYS, ...OFF_KEYS]],
  );
  const byKey = Object.fromEntries(rows.map((row) => [row.key, row.enabled]));

  const missingOn = ON_KEYS.filter((key) => byKey[key] !== true);
  ok(missingOn.length === 0, `every default-ON switch is registered and enabled; missing=${JSON.stringify(missingOn)}`);

  const wrongOff = OFF_KEYS.filter((key) => byKey[key] !== false);
  ok(wrongOff.length === 0, `branding runtime, branding editor and guest browse stay OFF; wrong=${JSON.stringify(wrongOff)}`);
});

await scenario('0173 Oorva switches resolve as effective through the parent closure', async () => {
  const oorvaKeys = ON_KEYS.filter((key) => key.startsWith('oorva_'));
  const { rows } = await db.query(
    `select key, public._oorva_feature_enabled(key) as effective
       from unnest($1::text[]) as key`,
    [oorvaKeys],
  );
  const notEffective = rows.filter((row) => row.effective !== true).map((row) => row.key);
  ok(notEffective.length === 0, `every Oorva switch is effective with oorva_brand ON; notEffective=${JSON.stringify(notEffective)}`);
});

finish();
