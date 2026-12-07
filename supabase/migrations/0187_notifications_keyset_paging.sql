-- Keyset paging for the notification centre. The client passes the (at, id) of the last row it
-- has; without it the list could never reach older rows (the RPC returned at most 100 of the
-- newest records and the app requested 60). Rows are ordered by (at, id) so ties page stably.
drop function if exists public.list_my_notifications(int);

create or replace function public.list_my_notifications(
  p_limit int default 50,
  p_before_at timestamptz default null,
  p_before_id uuid default null
)
returns table (
  id uuid,
  kind text,
  title text,
  body text,
  data jsonb,
  count int,
  booking_id uuid,
  category_name text,
  at timestamptz,
  read_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return query
  select n.id,
         n.kind,
         n.title,
         n.body,
         case when jsonb_typeof(n.data) = 'object'
           then n.data || jsonb_build_object(
             '_notification_time_source',
             case when n.event_at is null then 'legacy_created_at' else 'queued_event' end
           )
           else n.data
         end,
         n.count,
         n.booking_id,
         public._notification_category(n),
         coalesce(n.event_at, n.created_at),
         n.read_at
    from public.notifications n
   where n.user_id = public._require_uid()
     and (
       p_before_at is null
       or (coalesce(n.event_at, n.created_at), n.id) < (p_before_at, p_before_id)
     )
   order by coalesce(n.event_at, n.created_at) desc, n.id desc
   limit least(greatest(coalesce(p_limit, 50), 1), 100);
end;
$$;

revoke execute on function public.list_my_notifications(int, timestamptz, uuid) from public, anon;
grant execute on function public.list_my_notifications(int, timestamptz, uuid) to authenticated;
