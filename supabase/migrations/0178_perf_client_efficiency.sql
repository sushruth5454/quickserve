-- perf_client_efficiency: bounded booking reads for Home (active booking) and
-- the Activity services list (keyset pages). Client kill switch; OFF restores the
-- full listMyBookings fetch.

insert into public.feature_flags (key, enabled, label, description, group_name, sort_order)
values (
  'perf_client_efficiency', true,
  'Client efficiency: bounded bookings and catalogue cache',
  'ON by default. Home loads only its active booking, Activity pages bookings 20 at a time, and category screens reuse the cached catalogue for 5 minutes. Turn OFF to restore the previous full fetches.',
  'Performance', 300
)
on conflict (key) do nothing;

-- Serves the Home active-booking lookup without scanning terminal history.
-- The predicate mirrors the client active list minus pending_payment (app/src/components/status.tsx).
create index if not exists bookings_customer_active_idx
  on public.bookings (customer_id, created_at desc, id desc)
  where status in (
    'confirmed', 'requested', 'accepted', 'en_route', 'inspecting', 'quote_sent',
    'awaiting_payment', 'in_progress', 'delivery_pending', 'completion_requested', 'disputed'
  );

-- Caller's own bookings, newest first, keyset-paged on (created_at, id).
-- p_active_only = true returns only the Home active statuses.
create or replace function public.list_my_bookings_page(
  p_active_only boolean default false,
  p_before_created_at timestamptz default null,
  p_before_id uuid default null,
  p_limit int default 20
)
returns setof public.bookings
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  select b.*
    from public.bookings as b
   where b.customer_id = auth.uid()
     and (
       not p_active_only
       or b.status in (
         'confirmed', 'requested', 'accepted', 'en_route', 'inspecting', 'quote_sent',
         'awaiting_payment', 'in_progress', 'delivery_pending', 'completion_requested', 'disputed'
       )
     )
     and (
       p_before_created_at is null
       or (b.created_at, b.id) < (p_before_created_at, p_before_id)
     )
   order by b.created_at desc, b.id desc
   limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

revoke all on function public.list_my_bookings_page(boolean, timestamptz, uuid, int)
  from public, anon;
grant execute on function public.list_my_bookings_page(boolean, timestamptz, uuid, int)
  to authenticated;
