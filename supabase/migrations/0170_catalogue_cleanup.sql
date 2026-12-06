-- 0170: catalogue clean-up (duplicate merges, short display names, consistent naming).
-- Idempotent. Merge behaviour sits behind feature switch catalogue_merge_duplicates (default ON).
-- Historical rows (bookings, quotes, requests) keep their original category_id; family
-- resolution happens at read time and no provider, price or booking row is rewritten.

alter table public.categories add column if not exists short_name text;
alter table public.categories add column if not exists merged_into_id uuid references public.categories (id);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'categories_short_name_check') then
    alter table public.categories add constraint categories_short_name_check
      check (short_name is null or (char_length(short_name) between 1 and 22 and short_name = btrim(short_name)));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'categories_merged_not_self_check') then
    alter table public.categories add constraint categories_merged_not_self_check
      check (merged_into_id is null or merged_into_id <> id);
  end if;
end;
$$;

create index if not exists categories_merged_into_idx
  on public.categories (merged_into_id) where merged_into_id is not null;

create or replace function public._categories_merge_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_target public.categories;
begin
  if new.merged_into_id is null then
    return new;
  end if;
  if new.merged_into_id = new.id then
    raise exception 'a category cannot be merged into itself' using errcode = 'check_violation';
  end if;
  select * into v_target from public.categories where id = new.merged_into_id for update;
  if not found then
    raise exception 'merge target does not exist' using errcode = 'foreign_key_violation';
  end if;
  if v_target.merged_into_id is not null then
    raise exception 'merge target is itself merged; merge chains are not allowed' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.categories x where x.merged_into_id = new.id) then
    raise exception 'category has merged children and cannot itself be merged' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists categories_merge_guard on public.categories;
create trigger categories_merge_guard
  before insert or update of merged_into_id on public.categories
  for each row execute function public._categories_merge_guard();

insert into public.feature_flags (key, enabled, label, description, group_name, sort_order)
values (
  'catalogue_merge_duplicates',
  true,
  'Merge duplicate categories',
  'Customers see one category per service family. Merged categories are hidden from browse, search and the provider service picker; old links and searches resolve to the main category. Off: every category is listed as before.',
  'Oorva experience',
  236
)
on conflict (key) do nothing;

create or replace function public._catalogue_merge_enabled()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public._feature_enabled('catalogue_merge_duplicates');
$$;

-- Effective canonical category: the merge target when the switch is ON and the target is
-- active and unrestricted; otherwise the category itself (an inactive target never hides children).
create or replace function public._catalogue_canonical_id(p_category_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select t.id
       from public.categories c
       join public.categories t on t.id = c.merged_into_id
      where c.id = p_category_id
        and public._catalogue_merge_enabled()
        and t.active
        and not t.restricted),
    p_category_id
  );
$$;

-- The canonical category plus every category merged into it (only when the switch is ON).
create or replace function public._category_and_merged_ids(p_category_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select array_agg(x.id)
       from public.categories x
      where public._catalogue_merge_enabled()
        and (x.id = public._catalogue_canonical_id(p_category_id)
             or x.merged_into_id = public._catalogue_canonical_id(p_category_id))),
    array[p_category_id]
  );
$$;

-- Slugs to search for a category key (slug, or a merged category's name/short name).
-- The canonical slug comes first, then the rest of the family.
create or replace function public._category_slugs_for_search(p_slug text)
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_slugs text[];
begin
  if not public._catalogue_merge_enabled() then
    return array[p_slug];
  end if;

  select c.id into v_id from public.categories c where c.slug = p_slug;
  if v_id is null then
    select c.id into v_id
      from public.categories c
     where lower(trim(c.name)) = lower(trim(p_slug))
        or lower(trim(c.short_name)) = lower(trim(p_slug))
     order by (c.merged_into_id is null) desc, c.sort_order, c.slug
     limit 1;
  end if;
  if v_id is null then
    return array[p_slug];
  end if;

  select array_agg(x.slug order by (x.id = public._catalogue_canonical_id(v_id)) desc, x.sort_order, x.slug)
    into v_slugs
    from public.categories x
   where x.id = any(public._category_and_merged_ids(v_id));

  return coalesce(v_slugs, array[p_slug]);
end;
$$;

-- A provider offers a category through any service in its family (canonical + merged children).
create or replace function public._is_bookable(
  p_category_id uuid,
  p_provider_id uuid,
  p_city text,
  p_archetype text,
  p_window tstzrange default null
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.categories c
      join public.providers p on p.id = p_provider_id
     where c.id = p_category_id
       and c.active
       and not c.restricted
       and c.archetype = p_archetype
       and public._archetype_enabled(c.archetype)
       and exists (
         select 1 from public.category_cities cc
          where cc.category_id = c.id
            and cc.live
            and lower(trim(cc.city)) = lower(trim(coalesce(p_city, '')))
       )
       and public._provider_is_live(p.id)
       and not p.paused
       and public._category_docs_ok(p.id, c.id)
       and exists (
         select 1 from public.provider_services ps
          where ps.provider_id = p.id
            and ps.category_id = any(public._category_and_merged_ids(c.id))
            and ps.active
       )
       and (
         p_window is null
         or (
           lower(p_window) >= now() + make_interval(hours => c.min_lead_hours) - interval '5 minutes'
           and lower(p_window) <= now() + make_interval(days => c.max_lead_days)
         )
       )
  );
$$;

-- ---------------------------------------------------------------------------
-- Catalogue listing: merged categories are hidden only when their canonical category is listed
-- in the same city, so a merge never empties a family.
-- ---------------------------------------------------------------------------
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
  image_path text,
  short_name text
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
       and (
         public._catalogue_canonical_id(c.id) = c.id
         or not exists (
           select 1
             from public.categories as m
             join public.category_cities as mcc on mcc.category_id = m.id and mcc.live
            where m.id = public._catalogue_canonical_id(c.id)
              and lower(trim(mcc.city)) = lower(trim(coalesce(t.city, '')))
              and public._archetype_enabled(m.archetype)
              and public._home_services_catalogue_visible(m.slug, m.vertical)
         )
       )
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
         c.recurrence_allowed, c.allowed_frequencies, c.image_path, c.short_name
    from result as c
   order by c.sort_order, c.name;
$$;

revoke execute on function public.get_catalog(text) from public;
grant execute on function public.get_catalog(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Discovery: search and match run each family slug through the phase0 ranking,
-- then keep one row per provider (best family hit). With one slug the result is unchanged.
-- ---------------------------------------------------------------------------
create or replace function public.search_providers(
  p_category_slug text,
  p_lat double precision default null,
  p_lng double precision default null,
  p_sort text default 'recommended',
  p_min_rating numeric default null,
  p_skill_level public.skill_level default null,
  p_max_visit_fee int default null,
  p_online_only boolean default false,
  p_limit int default 50
)
returns table (
  provider_id uuid,
  provider_service_id uuid,
  full_name text,
  avatar_url text,
  city text,
  skill_level public.skill_level,
  visit_fee int,
  labour_rate int,
  rate_unit public.rate_unit,
  rating_avg numeric,
  rating_count int,
  jobs_completed int,
  years_experience int,
  is_online boolean,
  distance_km double precision,
  score double precision
)
language sql
stable
security definer
set search_path = public
as $$
  with family as (
    select s.slug, s.ord::int as slug_ord, count(*) over () as family_size
      from unnest(public._category_slugs_for_search(p_category_slug)) with ordinality as s(slug, ord)
  ),
  hits as (
    select f.slug_ord, f.family_size, r.*
      from family as f
      cross join lateral public._search_providers_phase0(
        f.slug, p_lat, p_lng, p_sort, p_min_rating, p_skill_level,
        p_max_visit_fee, p_online_only, p_limit
      ) as r
  ),
  bookable as (
    select h.*,
           row_number() over (
             partition by h.provider_id order by h.score desc, h.slug_ord, h.provider_service_id
           ) as family_rank
      from hits as h
      join public.provider_services as ps on ps.id = h.provider_service_id
      join public.categories as c on c.id = ps.category_id
     where public._guest_browse_enabled()
       and public._is_bookable(
             public._catalogue_canonical_id(c.id), h.provider_id, h.city,
             (select cc.archetype from public.categories as cc where cc.id = public._catalogue_canonical_id(c.id)),
             null
           )
  )
  select b.provider_id, b.provider_service_id, b.full_name, b.avatar_url, b.city, b.skill_level,
         b.visit_fee, b.labour_rate, b.rate_unit, b.rating_avg, b.rating_count, b.jobs_completed,
         b.years_experience, b.is_online, b.distance_km, b.score
    from bookable as b
   where b.family_size = 1 or b.family_rank = 1
   order by
     case when p_sort = 'rating' then b.rating_avg end desc nulls last,
     case when p_sort = 'rating' then b.rating_count end desc nulls last,
     case when p_sort = 'price' then b.visit_fee end asc nulls last,
     case when p_sort = 'distance' then b.distance_km end asc nulls last,
     case when p_sort = 'experience' then b.years_experience end desc nulls last,
     b.score desc
   limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

create or replace function public.match_providers(
  p_category_slug text,
  p_lat double precision,
  p_lng double precision,
  p_needs jsonb default '{}'::jsonb,
  p_scheduled_at timestamptz default null,
  p_max_visit_fee int default null,
  p_limit int default 6
)
returns table (
  provider_id uuid,
  provider_service_id uuid,
  full_name text,
  avatar_url text,
  city text,
  skill_level public.skill_level,
  visit_fee int,
  labour_rate int,
  rate_unit public.rate_unit,
  rating_avg numeric,
  rating_count int,
  jobs_completed int,
  years_experience int,
  is_online boolean,
  distance_km double precision,
  score double precision,
  tier text,
  score_components jsonb,
  matched_needs text[],
  evidence_quotes jsonb,
  is_new_pro boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with family as (
    select s.slug, s.ord::int as slug_ord, count(*) over () as family_size
      from unnest(public._category_slugs_for_search(p_category_slug)) with ordinality as s(slug, ord)
  ),
  hits as (
    select f.slug_ord, f.family_size, r.*
      from family as f
      cross join lateral public._match_providers_phase0(
        f.slug, p_lat, p_lng, p_needs, p_scheduled_at, p_max_visit_fee, p_limit
      ) as r
  ),
  bookable as (
    select h.*,
           row_number() over (
             partition by h.provider_id order by h.score desc, h.slug_ord, h.provider_service_id
           ) as family_rank
      from hits as h
      join public.provider_services as ps on ps.id = h.provider_service_id
      join public.categories as c on c.id = ps.category_id
     where public._is_bookable(
       public._catalogue_canonical_id(c.id),
       h.provider_id,
       h.city,
       (select cc.archetype from public.categories as cc where cc.id = public._catalogue_canonical_id(c.id)),
       case when p_scheduled_at is null then null
            else tstzrange(p_scheduled_at, p_scheduled_at + interval '2 hours', '[)') end
     )
  )
  select b.provider_id, b.provider_service_id, b.full_name, b.avatar_url, b.city, b.skill_level,
         b.visit_fee, b.labour_rate, b.rate_unit, b.rating_avg, b.rating_count, b.jobs_completed,
         b.years_experience, b.is_online, b.distance_km, b.score, b.tier, b.score_components,
         b.matched_needs, b.evidence_quotes, b.is_new_pro
    from bookable as b
   where b.family_size = 1 or b.family_rank = 1
   order by b.score desc, b.distance_km nulls last, b.provider_service_id
   limit greatest(1, least(coalesce(p_limit, 6), 20));
$$;

-- Deep links: a merged category's slug or id resolves to its canonical category.
create or replace function public.resolve_catalogue_category(p_key text)
returns table (id uuid, slug text, name text, short_name text)
language sql
stable
security definer
set search_path = public
as $$
  with requested as (
    select c.id
      from public.categories as c
     where c.slug = trim(p_key) or c.id::text = lower(trim(p_key))
     order by (c.slug = trim(p_key)) desc
     limit 1
  )
  select c.id, c.slug, c.name, c.short_name
    from requested as r
    join public.categories as c on c.id = public._catalogue_canonical_id(r.id)
   where public._guest_browse_enabled()
     and c.active
     and not c.restricted;
$$;

revoke execute on function public.resolve_catalogue_category(text) from public;
grant execute on function public.resolve_catalogue_category(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Provider service picker: merged categories are not offered for new services.
-- Existing provider services in merged categories keep working through the family rules above.
-- ---------------------------------------------------------------------------
-- (The picker reads public.get_catalog, which already hides merged categories.)

-- ---------------------------------------------------------------------------
-- Admin: list and edit the new fields. Writes are audited like admin_set_category_image.
-- ---------------------------------------------------------------------------
drop function if exists public.admin_list_categories();
create function public.admin_list_categories()
returns table (
  id uuid, name text, slug text, archetype text, active boolean, sort_order int,
  cities jsonb, providers int, bookings_30d int, parent_id uuid, vertical text,
  icon text, pricing_mode public.pricing_mode, location_modes text[], pricing_units text[],
  intake_schema jsonb, payment_template text, cancellation_policy text, commission_bp int,
  min_lead_hours int, max_lead_days int, restricted boolean, config_version int,
  requires_docs text[], recommended_docs text[], recurrence_allowed boolean,
  allowed_frequencies text[], recurring_discount_bp int, image_path text,
  short_name text, merged_into_id uuid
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
         c.allowed_frequencies, c.recurring_discount_bp, c.image_path,
         c.short_name, c.merged_into_id
    from public.categories c
   order by c.archetype nulls first, c.sort_order, c.name;
end;
$$;

revoke execute on function public.admin_list_categories() from public, anon;
grant execute on function public.admin_list_categories() to authenticated;

create or replace function public.admin_set_category_catalogue_fields(
  p_category_id uuid,
  p_short_name text,
  p_merged_into_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._require_uid();
  v_short text := nullif(btrim(coalesce(p_short_name, '')), '');
begin
  perform public._assert(public._is_admin(), 'admin only');
  perform public._assert(v_short is null or char_length(v_short) <= 22, 'short name must be 22 characters or fewer');
  perform 1 from public.categories as c where c.id = p_category_id for update;
  perform public._assert(found, 'category not found');

  update public.categories
     set short_name = v_short,
         merged_into_id = p_merged_into_id
   where id = p_category_id;

  insert into public.admin_audit_log (admin_id, action, target_id, details)
  values (v_uid, 'set_category_catalogue_fields', p_category_id,
          jsonb_build_object('short_name', v_short, 'merged_into_id', p_merged_into_id));
end;
$$;

revoke execute on function public.admin_set_category_catalogue_fields(uuid, text, uuid) from public, anon;
grant execute on function public.admin_set_category_catalogue_fields(uuid, text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Content clean-up. Every statement touches only rows still equal to their seeded value,
-- so admin edits are never overwritten and re-running the migration changes nothing.
-- ---------------------------------------------------------------------------
update public.categories as c
   set merged_into_id = t.id
  from (values
    ('full-house-cleaning', 'Full house cleaning', 'house-cleaning'),
    ('part-time-cook', 'Part-time cook', 'daily-cook'),
    ('full-time-cook', 'Full-time cook', 'daily-cook'),
    ('cooking-meal-prep', 'Cooking & meal prep', 'daily-cook')
  ) as m(child_slug, child_name, target_slug)
  join public.categories as t on t.slug = m.target_slug
 where c.slug = m.child_slug
   and c.name = m.child_name
   and c.merged_into_id is null
   and c.id <> t.id;

update public.categories as c
   set name = m.new_name
  from (values
    ('daily-cook', 'Daily cook', 'Cook'),
    ('ac-repair', 'AC servicing & repair', 'AC repair'),
    ('instagram-influencer', 'Instagram Influencer', 'Instagram influencer'),
    ('youtube-creator', 'YouTube Creator', 'YouTube creator'),
    ('ugc-creator', 'UGC Creator', 'UGC creator'),
    ('reel-maker', 'Reel Maker / Editor', 'Reel maker / editor'),
    ('wedding-photographer', 'Wedding Photographer', 'Wedding photographer'),
    ('candid-photographer', 'Candid Photographer', 'Candid photographer'),
    ('pre-wedding-shoot', 'Pre-wedding Shoot', 'Pre-wedding shoot'),
    ('maternity-newborn', 'Maternity & Newborn Photography', 'Maternity & newborn photography'),
    ('product-photographer', 'Product Photographer', 'Product photographer'),
    ('event-videographer', 'Event Videographer', 'Event videographer'),
    ('drone-operator', 'Drone Operator', 'Drone operator'),
    ('photo-booth', 'Photo Booth', 'Photo booth'),
    ('bridal-makeup', 'Bridal Makeup', 'Bridal makeup'),
    ('mehendi-artist', 'Mehendi Artist', 'Mehendi artist'),
    ('live-band', 'Live Band', 'Live band'),
    ('wedding-planner', 'Wedding Planner', 'Wedding planner')
  ) as m(slug, old_name, new_name)
 where c.slug = m.slug
   and c.name = m.old_name;

update public.categories as c
   set short_name = m.short_name
  from (values
    ('sofa-carpet-cleaning', 'Sofa & carpet'),
    ('maid-household-helper', 'Maid & helper'),
    ('fridge-washing-machine-repair', 'Fridge & washer repair'),
    ('ro-water-purifier-service', 'Water purifier (RO)'),
    ('appliance-installation', 'Appliance install'),
    ('maternity-newborn', 'Maternity & newborn')
  ) as m(slug, short_name)
 where c.slug = m.slug
   and c.short_name is null;
