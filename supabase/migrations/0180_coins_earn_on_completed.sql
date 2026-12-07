-- Seva coins were credited only on completed -> closed. Closing needs the payout
-- transfer to complete, so a booking whose payout stayed pending never earned coins.
-- The coins_earning flag text describes earning on completed in-app bookings, so the
-- trigger now credits on completed. _credit_booking_coins stays idempotent (earn:<id>
-- and bonus:<id> refs), so the later completed -> closed transition adds nothing.

create or replace function public._coins_earned_after_close()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status in ('completed', 'closed') and old.status is distinct from new.status then
    perform public._credit_booking_coins(new.id);
  end if;
  return new;
end;
$$;

-- Retroactive credit for completed bookings that never earned. Ordered by creation so the
-- first-booking bonus goes to the customer's earliest qualifying booking. Re-running is a
-- no-op because _credit_booking_coins skips bookings that already have earn/bonus rows,
-- and it does nothing while coins_earning is off.
do $$
declare
  r record;
begin
  for r in
    select b.id
      from public.bookings b
     where b.status = 'completed'
       and b.approved_quote_id is not null
       and not exists (
         select 1 from public.coin_ledger l
          where l.booking_id = b.id and l.kind in ('earn', 'bonus')
       )
     order by b.created_at, b.id
  loop
    perform public._credit_booking_coins(r.id);
  end loop;
end;
$$;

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
