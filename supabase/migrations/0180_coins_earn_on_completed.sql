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
