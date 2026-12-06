-- 0173: Oorva is final. Default every Oorva switch ON.
--
-- Owner decision (2026-12-06): Oorva is the brand and all Oorva appearance is final.
-- This migration turns ON the Oorva switches registered in 0097 (except the two
-- branding-runtime switches), the category photos switch from 0155, and the redesign
-- switches the Oorva experience builds on (0087).
--
-- Deliberately left OFF:
--   * branding_runtime: ON without a published branding version shows the legacy
--     identity with no logo, so it is not an Oorva appearance switch.
--   * branding_editor: depends on branding_runtime and is an admin tool, not appearance.
--   * guest_browse: anonymous read access to marketplace data. Enabling it is a data
--     exposure decision, so it stays an explicit admin action.
--
-- This is a default, not a lock. Admins can still turn any switch off with
-- admin_set_feature as a kill switch. The deploy workflow records 0173 in
-- supabase_migrations.schema_migrations and skips it afterwards, so it runs once.
-- Do not re-run it by hand: that would turn back ON any switch an admin turned off.

update public.feature_flags
   set enabled = true,
       updated_at = now()
 where key in (
   'oorva_brand',
   'oorva_launch_animation',
   'oorva_external_brand',
   'oorva_home_ux',
   'oorva_auth_ux',
   'oorva_catalogue_ux',
   'oorva_booking_ux',
   'oorva_recurring_ux',
   'oorva_shops_ux',
   'oorva_rfq_ux',
   'oorva_sports_ux',
   'oorva_creators_ux',
   'oorva_account_ux',
   'oorva_comms_ux',
   'oorva_provider_ux',
   'oorva_onboarding_ux',
   'oorva_merchant_shop_ux',
   'oorva_business_staff_ux',
   'oorva_venue_ops_ux',
   'oorva_admin_ops_ux',
   'oorva_admin_config_ux',
   'oorva_admin_money_ux',
   'oorva_ai_ux',
   'oorva_cx_foundations',
   'oorva_cx_auth',
   'oorva_cx_activity',
   'oorva_cx_provider',
   'oorva_cx_booking',
   'oorva_cx_discovery',
   'oorva_cx_sports',
   'oorva_cx_merchant',
   'oorva_cx_creator',
   'oorva_cx_admin',
   'oorva_catalogue_grid_ux',
   'category_images',
   'home_v2',
   'unified_search',
   'creators_landing',
   'booking_steps',
   'book_again'
 )
   and enabled = false;
