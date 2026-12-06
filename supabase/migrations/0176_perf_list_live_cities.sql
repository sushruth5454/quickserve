-- Performance: list_live_cities evaluated public._provider_is_live() once per
-- provider x service x category join row (~2.8k buffers, ~240 ms on demo).
-- Evaluate liveness once per candidate provider in a materialized CTE and join
-- the result. Predicates and output are unchanged; the grant set is kept.

create or replace function public.list_live_cities()
returns table (city text, categories int, providers int, lat double precision, lng double precision)
language sql
stable
security definer
set search_path = public, extensions
as $$
  -- The signed-out city picker needs public city counts, never provider-derived center coordinates.
  with live_providers as materialized (
    select p.id, p.city, p.base_location
      from public.providers as p
     where public._guest_browse_enabled()
       and p.base_location is not null
       and not p.paused
       and public._provider_is_live(p.id)
  )
  select p.city,
         count(distinct ps.category_id)::int,
         count(distinct p.id)::int,
         case when current_setting('request.jwt.claim.role', true) = 'anon'
              then null::double precision
              else avg(extensions.st_y(p.base_location::extensions.geometry))
          end,
         case when current_setting('request.jwt.claim.role', true) = 'anon'
              then null::double precision
              else avg(extensions.st_x(p.base_location::extensions.geometry))
          end
    from live_providers as p
    join public.provider_services as ps on ps.provider_id = p.id and ps.active
    join public.categories as c on c.id = ps.category_id and c.active and not c.restricted
   where exists (
       select 1 from public.category_cities as cc
        where cc.category_id = c.id and cc.live and lower(trim(cc.city)) = lower(trim(p.city))
     )
   group by p.city
   order by count(distinct p.id) desc, p.city;
$$;
