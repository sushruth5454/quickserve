-- WP8 follow-up: wire category and sports-activity images (forward-only).
-- Adds sports_activities.image_path and product_categories.image_path, backfills image_path for the committed images under
-- supabase/category-images/ (never overwriting a non-null value), exposes image_path through the customer catalog,
-- sports activity list and admin category list, and adds the admin-only RPC used by the category editor.
-- The files themselves are uploaded to the public `category-images` bucket by deploy-backend.yml.
-- The customer UI only renders them when the default-OFF `category_images` switch is ON.
--
-- ROLLBACK (manual, only if the feature is abandoned; do not run automatically):
--   drop function if exists public.admin_set_category_image(uuid, text);
--   alter table public.sports_activities drop column if exists image_path;
--   alter table public.product_categories drop column if exists image_path;
--   update public.categories set image_path = null;
--   -- then re-create get_catalog (0087), list_sports_activities (0087) and admin_list_categories (0056)
--   -- without the image_path column (drop function first; the return type changes).

alter table public.sports_activities
  add column if not exists image_path text null
    constraint sports_activities_image_path_shape
      check (image_path is null or (length(image_path) between 1 and 300 and image_path ~ '^[a-z0-9][a-z0-9/_.-]*\.(webp|jpe?g)$'));

update public.categories as c
   set image_path = v.path
  from (values
    ('ac-repair', 'categories/ac-repair.webp'),
    ('ac-servicing', 'categories/ac-servicing.webp'),
    ('appliance-installation', 'categories/appliance-installation.webp'),
    ('appliance-repair', 'categories/appliance-repair.webp'),
    ('babysitting', 'categories/babysitting.webp'),
    ('bathroom-cleaning', 'categories/bathroom-cleaning.webp'),
    ('bike-mechanic', 'categories/bike-mechanic.webp'),
    ('bridal-makeup', 'categories/bridal-makeup.webp'),
    ('candid-photographer', 'categories/candid-photographer.webp'),
    ('car-mechanic', 'categories/car-mechanic.webp'),
    ('carpenter', 'categories/carpenter.webp'),
    ('caterer', 'categories/caterer.webp'),
    ('cooking-meal-prep', 'categories/cooking-meal-prep.webp'),
    ('daily-cook', 'categories/daily-cook.webp'),
    ('decorator', 'categories/decorator.webp'),
    ('deep-cleaning', 'categories/deep-cleaning.webp'),
    ('dishwashing', 'categories/dishwashing.webp'),
    ('dj', 'categories/dj.webp'),
    ('drone-operator', 'categories/drone-operator.webp'),
    ('elderly-assistance', 'categories/elderly-assistance.webp'),
    ('electrician', 'categories/electrician.webp'),
    ('event-videographer', 'categories/event-videographer.webp'),
    ('fridge-washing-machine-repair', 'categories/fridge-washing-machine-repair.webp'),
    ('full-house-cleaning', 'categories/full-house-cleaning.webp'),
    ('full-time-cook', 'categories/full-time-cook.webp'),
    ('gardening', 'categories/gardening.webp'),
    ('home-other', 'categories/home-other.webp'),
    ('home-repairs', 'categories/home-repairs.webp'),
    ('home-sanitisation', 'categories/home-sanitisation.webp'),
    ('house-cleaning', 'categories/house-cleaning.webp'),
    ('household-help', 'categories/household-help.webp'),
    ('instagram-influencer', 'categories/instagram-influencer.webp'),
    ('kitchen-cleaning', 'categories/kitchen-cleaning.webp'),
    ('laundry-ironing', 'categories/laundry-ironing.webp'),
    ('live-band', 'categories/live-band.webp'),
    ('maid-household-helper', 'categories/maid-household-helper.webp'),
    ('maternity-newborn', 'categories/maternity-newborn.webp'),
    ('mehendi-artist', 'categories/mehendi-artist.webp'),
    ('packers-movers', 'categories/packers-movers.webp'),
    ('painter', 'categories/painter.webp'),
    ('part-time-cook', 'categories/part-time-cook.webp'),
    ('pest-control', 'categories/pest-control.webp'),
    ('photo-booth', 'categories/photo-booth.webp'),
    ('plumber', 'categories/plumber.webp'),
    ('pre-wedding-shoot', 'categories/pre-wedding-shoot.webp'),
    ('product-photographer', 'categories/product-photographer.webp'),
    ('reel-maker', 'categories/reel-maker.webp'),
    ('ro-water-purifier-service', 'categories/ro-water-purifier-service.webp'),
    ('sofa-carpet-cleaning', 'categories/sofa-carpet-cleaning.webp'),
    ('ugc-creator', 'categories/ugc-creator.webp'),
    ('water-tank-cleaning', 'categories/water-tank-cleaning.webp'),
    ('wedding-photographer', 'categories/wedding-photographer.webp'),
    ('wedding-planner', 'categories/wedding-planner.webp'),
    ('youtube-creator', 'categories/youtube-creator.webp')
  ) as v(slug, path)
 where c.slug = v.slug
   and c.image_path is null;

update public.sports_activities as a
   set image_path = v.path
  from (values
    ('badminton', 'sports/badminton.webp'),
    ('coaching', 'sports/coaching.webp'),
    ('cricket-turf', 'sports/cricket-turf.webp'),
    ('fitness', 'sports/fitness.webp'),
    ('football-turf', 'sports/football-turf.webp'),
    ('swimming', 'sports/swimming.webp'),
    ('table-tennis', 'sports/table-tennis.webp'),
    ('tennis', 'sports/tennis.webp')
  ) as v(slug, path)
 where a.slug = v.slug
   and a.image_path is null;

alter table public.product_categories
  add column if not exists image_path text null
    constraint product_categories_image_path_shape
      check (image_path is null or (length(image_path) between 1 and 300 and image_path ~ '^[a-z0-9][a-z0-9/_.-]*\.(webp|jpe?g)$'));

update public.product_categories as p
   set image_path = v.path
  from (values
    ('construction', 'products/construction.webp'),
    ('electrical', 'products/electrical.webp'),
    ('hardware', 'products/hardware.webp'),
    ('home-improvement', 'products/home-improvement.webp'),
    ('lighting', 'products/lighting.webp'),
    ('other', 'products/other.webp'),
    ('paints', 'products/paints.webp'),
    ('plumbing', 'products/plumbing.webp'),
    ('sanitaryware', 'products/sanitaryware.webp'),
    ('tiles', 'products/tiles.webp')
  ) as v(slug, path)
 where p.slug = v.slug
   and p.image_path is null;

drop function if exists public.get_catalog(text);
create function public.get_catalog(p_city text default null)
returns table (
  id uuid,
  slug text,
  name text,
  icon text,
  vertical text,
  parent_id uuid,
  archetype text,
  location_modes text[],
  pricing_units text[],
  intake_schema jsonb,
  payment_template text,
  cancellation_policy text,
  commission_bp int,
  min_lead_hours int,
  max_lead_days int,
  requires_docs text[],
  recommended_docs text[],
  restricted boolean,
  config_version int,
  pricing_mode public.pricing_mode,
  sort_order int,
  profile_schema jsonb,
  review_tags text[],
  recurrence_allowed boolean,
  allowed_frequencies text[],
  image_path text
)
language sql
stable
security definer
set search_path = public
as $$
  with target as (
    select coalesce(
      nullif(trim(p_city), ''),
      (select value #>> '{}' from public.app_config where key = 'launch_city')
    ) as city
  ),
  visible as (
    select c.*
      from public.categories as c
      join public.category_cities as cc on cc.category_id = c.id and cc.live
      cross join target as t
     where public._guest_browse_enabled()
       and c.active
       and not c.restricted
       and lower(trim(cc.city)) = lower(trim(coalesce(t.city, '')))
       and public._archetype_enabled(c.archetype)
       and public._home_services_catalogue_visible(c.slug, c.vertical)
  ),
  result as (
    select v.* from visible as v
    union all
    select g.*
      from public.categories as g
     where public._guest_browse_enabled()
       and public._feature_enabled('home_services_catalogue_v2')
       and g.parent_id is null
       and g.archetype is null
       and exists (select 1 from visible as child where child.parent_id = g.id)
  )
  select c.id, c.slug, c.name, c.icon, c.vertical, c.parent_id, c.archetype,
         c.location_modes, c.pricing_units, c.intake_schema, c.payment_template,
         c.cancellation_policy, c.commission_bp, c.min_lead_hours, c.max_lead_days,
         c.requires_docs, c.recommended_docs, c.restricted, c.config_version,
         c.pricing_mode, c.sort_order, c.profile_schema, c.review_tags,
         c.recurrence_allowed, c.allowed_frequencies, c.image_path
    from result as c
   order by c.sort_order, c.name;
$$;

revoke execute on function public.get_catalog(text) from public;
grant execute on function public.get_catalog(text) to anon, authenticated, service_role;

drop function if exists public.list_sports_activities();
create function public.list_sports_activities()
returns table (id uuid, slug text, name text, icon text, sort_order int, image_path text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public._assert(public._sports_feature('sports'), 'Sports & venues are turned off right now.');
  return query
    select a.id, a.slug, a.name, a.icon, a.sort_order, a.image_path
      from public.sports_activities as a
     where a.active
     order by a.sort_order, a.name;
end;
$$;

revoke execute on function public.list_sports_activities() from public, anon;
grant execute on function public.list_sports_activities() to anon, authenticated;

drop function if exists public.admin_list_categories();
create function public.admin_list_categories()
returns table (
  id uuid, name text, slug text, archetype text, active boolean, sort_order int,
  cities jsonb, providers int, bookings_30d int, parent_id uuid, vertical text,
  icon text, pricing_mode public.pricing_mode, location_modes text[], pricing_units text[],
  intake_schema jsonb, payment_template text, cancellation_policy text, commission_bp int,
  min_lead_hours int, max_lead_days int, restricted boolean, config_version int,
  requires_docs text[], recommended_docs text[], recurrence_allowed boolean,
  allowed_frequencies text[], recurring_discount_bp int, image_path text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public._assert(public._is_admin(), 'admin only');
  return query
  select c.id, c.name, c.slug, c.archetype, c.active, c.sort_order,
         coalesce((select jsonb_agg(jsonb_build_object('city', cc.city, 'live', cc.live) order by cc.city)
                     from public.category_cities cc where cc.category_id = c.id), '[]'::jsonb),
         (select count(distinct ps.provider_id)::int from public.provider_services ps where ps.category_id = c.id and ps.active),
         (select count(*)::int from public.bookings b where b.category_id = c.id and b.created_at > now() - interval '30 days'),
         c.parent_id, c.vertical, c.icon, c.pricing_mode, c.location_modes, c.pricing_units,
         c.intake_schema, c.payment_template, c.cancellation_policy, c.commission_bp,
         c.min_lead_hours, c.max_lead_days, c.restricted, c.config_version,
         c.requires_docs, c.recommended_docs, c.recurrence_allowed,
         c.allowed_frequencies, c.recurring_discount_bp, c.image_path
    from public.categories c
   order by c.archetype nulls first, c.sort_order, c.name;
end;
$$;

revoke execute on function public.admin_list_categories() from public, anon;
grant execute on function public.admin_list_categories() to authenticated;

create or replace function public.admin_set_category_image(p_category_id uuid, p_image_path text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._require_uid();
  v_slug text;
begin
  perform public._assert(public._is_admin(), 'admin only');
  select c.slug into v_slug from public.categories as c where c.id = p_category_id;
  perform public._assert(found, 'category not found');
  perform public._assert(
    p_image_path is null or p_image_path ~ ('^categories/' || v_slug || '\.(webp|jpe?g)$'),
    'image path must be categories/<slug>.webp or .jpg'
  );

  update public.categories set image_path = p_image_path where id = p_category_id;

  insert into public.admin_audit_log (admin_id, action, target_id, details)
  values (v_uid, 'set_category_image', p_category_id, jsonb_build_object('image_path', p_image_path));
  return p_image_path;
end;
$$;

revoke execute on function public.admin_set_category_image(uuid, text) from public, anon;
grant execute on function public.admin_set_category_image(uuid, text) to authenticated;
