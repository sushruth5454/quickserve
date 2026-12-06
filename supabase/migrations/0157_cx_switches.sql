-- CX registry: ten default-OFF switches for the Oorva screen-by-screen CX work packages (docs/22 section 3).
-- Each switch is a child of `oorva_brand`: its effective value is ON only when `oorva_brand` AND the switch are ON,
-- in the app (featureFlagModel.FEATURE_PARENTS) and in public._oorva_feature_enabled (same parent map as 0097).
-- No rows are touched other than the ten new feature_flags keys; the helper below only gains ten parent entries.
--
-- ROLLBACK (manual, only if the CX work is abandoned; do not run automatically):
--   delete from public.feature_flags where key like 'oorva\_cx\_%' escape '\';
--   then re-apply public._oorva_feature_enabled from 0097_o03_oorva.sql (without the oorva_cx_* parent entries).

insert into public.feature_flags (key, enabled, label, description, group_name, sort_order)
values
  ('oorva_cx_foundations', false, 'Oorva CX shared components', 'Shared header subtitles, list rows and buttons keep today''s single-line clipping and sizing', 'Oorva experience', 225),
  ('oorva_cx_auth', false, 'Oorva CX sign-in and brand lockup', 'Sign-in, role, verify and location screens keep today''s layout and logo size', 'Oorva experience', 226),
  ('oorva_cx_activity', false, 'Oorva CX notifications and activity', 'Notifications, activity and booking-detail screens keep today''s layout and wording', 'Oorva experience', 227),
  ('oorva_cx_provider', false, 'Oorva CX provider workspace', 'Provider profile hub, Me tab and services step keep today''s layout and wording', 'Oorva experience', 228),
  ('oorva_cx_booking', false, 'Oorva CX booking and checkout', 'Booking and checkout screens keep today''s layout and wording; pricing is unchanged either way', 'Oorva experience', 229),
  ('oorva_cx_discovery', false, 'Oorva CX discovery and home', 'Home, category and top-rated screens keep today''s layout and wording', 'Oorva experience', 230),
  ('oorva_cx_sports', false, 'Oorva CX sports and venue owner', 'Sports and venue-owner screens keep today''s layout and wording', 'Oorva experience', 231),
  ('oorva_cx_merchant', false, 'Oorva CX shops and merchant', 'Shop and merchant screens keep today''s layout and wording; new merchant controls stay hidden', 'Oorva experience', 232),
  ('oorva_cx_creator', false, 'Oorva CX creator workspace', 'Creator and proposal screens keep today''s layout and wording', 'Oorva experience', 233),
  ('oorva_cx_admin', false, 'Oorva CX admin tools', 'Admin screens keep today''s layout and controls; new confirmations and reason prompts stay hidden', 'Oorva experience', 234)
on conflict (key) do nothing;

create or replace function public._oorva_feature_enabled(p_key text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with recursive feature_parent(key, parent_key) as (
    values
      ('oorva_brand'::text, null::text),
      ('branding_runtime', 'oorva_brand'),
      ('branding_editor', 'branding_runtime'),
      ('oorva_launch_animation', 'oorva_brand'),
      ('oorva_home_ux', 'oorva_brand'),
      ('oorva_auth_ux', 'oorva_brand'),
      ('oorva_catalogue_ux', 'oorva_brand'),
      ('oorva_booking_ux', 'oorva_brand'),
      ('oorva_recurring_ux', 'oorva_brand'),
      ('oorva_shops_ux', 'oorva_brand'),
      ('oorva_rfq_ux', 'oorva_brand'),
      ('oorva_sports_ux', 'oorva_brand'),
      ('oorva_creators_ux', 'oorva_brand'),
      ('oorva_account_ux', 'oorva_brand'),
      ('oorva_comms_ux', 'oorva_brand'),
      ('oorva_provider_ux', 'oorva_brand'),
      ('oorva_onboarding_ux', 'oorva_brand'),
      ('oorva_merchant_shop_ux', 'oorva_brand'),
      ('oorva_business_staff_ux', 'oorva_brand'),
      ('oorva_venue_ops_ux', 'oorva_brand'),
      ('oorva_admin_ops_ux', 'oorva_brand'),
      ('oorva_admin_config_ux', 'oorva_brand'),
      ('oorva_admin_money_ux', 'oorva_brand'),
      ('oorva_ai_ux', 'oorva_brand'),
      ('oorva_external_brand', 'oorva_brand'),
      ('oorva_cx_foundations', 'oorva_brand'),
      ('oorva_cx_auth', 'oorva_brand'),
      ('oorva_cx_activity', 'oorva_brand'),
      ('oorva_cx_provider', 'oorva_brand'),
      ('oorva_cx_booking', 'oorva_brand'),
      ('oorva_cx_discovery', 'oorva_brand'),
      ('oorva_cx_sports', 'oorva_brand'),
      ('oorva_cx_merchant', 'oorva_brand'),
      ('oorva_cx_creator', 'oorva_brand'),
      ('oorva_cx_admin', 'oorva_brand')
  ),
  feature_chain(key, parent_key, enabled) as (
    select p.key, p.parent_key, coalesce(f.enabled, false)
      from feature_parent as p
      left join public.feature_flags as f on f.key = p.key
     where p.key = p_key
    union all
    select p.key, p.parent_key, coalesce(f.enabled, false)
      from feature_chain as c
      join feature_parent as p on p.key = c.parent_key
      left join public.feature_flags as f on f.key = p.key
  )
  select coalesce(bool_and(enabled), false)
    from feature_chain;
$$;

revoke all on function public._oorva_feature_enabled(text)
  from public, anon, authenticated, service_role;
