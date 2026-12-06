-- Oorva catalogue photo grid switch (default ON). OFF is the kill switch and keeps today's category list rows.
-- Requires oorva_brand; the parent link is part of _oorva_feature_enabled so server-side checks fail closed.
-- The parent list must stay a superset of every earlier definition (0097, 0157): any key missing here would
-- evaluate as OFF server-side, so the ten oorva_cx_* switches from 0157 are carried forward.

insert into public.feature_flags (key, enabled, label, description, group_name, sort_order)
values
  ('oorva_catalogue_grid_ux', true, 'Oorva catalogue photo grid', 'Show Home services and Creators & events as a 3-column photo grid with See all. Off keeps today''s list rows.', 'Oorva experience', 235)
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
      ('oorva_cx_admin', 'oorva_brand'),
      ('oorva_catalogue_grid_ux', 'oorva_brand')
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
