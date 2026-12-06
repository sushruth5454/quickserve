-- CX registry: ten Oorva CX switches for the screen-by-screen CX work packages (docs/22 section 3).
-- ON by default (Oorva is final). Turn a switch OFF in admin to restore the previous layout for that package.
-- Each switch is a child of `oorva_brand`: its effective value is ON only when `oorva_brand` AND the switch are ON,
-- in the app (featureFlagModel.FEATURE_PARENTS) and in public._oorva_feature_enabled (same parent map as 0097).
-- No rows are touched other than the ten new feature_flags keys; the helper below only gains ten parent entries.
--
-- ROLLBACK (manual, do not run automatically):
--   a switch: select public.admin_set_feature('<oorva_cx_key>', false);   -- restores the previous layout
--   all rows: delete from public.feature_flags where key like 'oorva\_cx\_%' escape '\';
--   then re-apply public._oorva_feature_enabled from 0097_o03_oorva.sql (without the oorva_cx_* parent entries).

insert into public.feature_flags (key, enabled, label, description, group_name, sort_order)
values
  ('oorva_cx_foundations', true, 'Oorva CX shared components', 'ON by default (Oorva is final). Turn OFF in admin to restore the previous layout: single-line header subtitles, list rows and buttons as before', 'Oorva experience', 225),
  ('oorva_cx_auth', true, 'Oorva CX sign-in and brand lockup', 'ON by default (Oorva is final). Turn OFF in admin to restore the previous layout: sign-in, role, verify and location screens and logo size as before', 'Oorva experience', 226),
  ('oorva_cx_activity', true, 'Oorva CX notifications and activity', 'ON by default (Oorva is final). Turn OFF in admin to restore the previous layout: notifications, activity and booking-detail screens as before', 'Oorva experience', 227),
  ('oorva_cx_provider', true, 'Oorva CX provider workspace', 'ON by default (Oorva is final). Turn OFF in admin to restore the previous layout: provider profile hub, Me tab and services step as before', 'Oorva experience', 228),
  ('oorva_cx_booking', true, 'Oorva CX booking and checkout', 'ON by default (Oorva is final). Turn OFF in admin to restore the previous layout: booking and checkout screens as before; pricing is unchanged either way', 'Oorva experience', 229),
  ('oorva_cx_discovery', true, 'Oorva CX discovery and home', 'ON by default (Oorva is final). Turn OFF in admin to restore the previous layout: home, category and top-rated screens as before', 'Oorva experience', 230),
  ('oorva_cx_sports', true, 'Oorva CX sports and venue owner', 'ON by default (Oorva is final). Turn OFF in admin to restore the previous layout: sports and venue-owner screens as before', 'Oorva experience', 231),
  ('oorva_cx_merchant', true, 'Oorva CX shops and merchant', 'ON by default (Oorva is final). Turn OFF in admin to restore the previous layout: shop and merchant screens as before; new merchant controls are hidden', 'Oorva experience', 232),
  ('oorva_cx_creator', true, 'Oorva CX creator workspace', 'ON by default (Oorva is final). Turn OFF in admin to restore the previous layout: creator and proposal screens as before', 'Oorva experience', 233),
  ('oorva_cx_admin', true, 'Oorva CX admin tools', 'ON by default (Oorva is final). Turn OFF in admin to restore the previous layout: admin screens and controls as before; new confirmations and reason prompts are hidden', 'Oorva experience', 234)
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
