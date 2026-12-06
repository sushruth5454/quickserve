-- book_sports_slot: replay a same-key booking that committed while this call waited for the venue locks.
-- Body is 0080 (latest definition) plus the idempotency re-check after the advisory locks.
-- create or replace keeps the existing function ACL.

create or replace function public.book_sports_slot(
  p_resource_id uuid,
  p_starts_at timestamptz,
  p_slots int,
  p_participants int,
  p_payment_mode text,
  p_note text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._require_uid();
  v_existing public.sports_bookings%rowtype;
  v_resource record;
  v_venue_id uuid;
  v_start_local timestamp;
  v_end_local timestamp;
  v_day smallint;
  v_hours public.sports_hours;
  v_end_at timestamptz;
  v_request_expires timestamptz;
  v_hold_expires timestamptz;
  v_price int;
  v_price_total bigint := 0;
  v_fee int := 0;
  v_total bigint;
  v_used int;
  v_slot_used int;
  v_hold_minutes int;
  v_commission_bp int;
  v_booking_mode text;
  v_status text;
  v_booking_id uuid;
  v_response_minutes int;
  v_min_lead_minutes int;
  v_max_active_holds int;
  v_active_holds int;
  v_slot_start timestamptz;
  v_slot_local time;
  v_slot_end_local time;
  i int;
begin
  perform public._assert(char_length(btrim(coalesce(p_idempotency_key, ''))) between 1 and 200,
                         'idempotency key is required');
  perform public._assert(p_payment_mode in ('online', 'pay_at_venue'), 'payment mode must be online or pay_at_venue');

  select * into v_existing from public.sports_bookings
   where customer_id = v_uid and idempotency_key = btrim(p_idempotency_key);
  if found then
    return jsonb_build_object(
      'booking_id', v_existing.id, 'status', v_existing.status,
      'total_paise', coalesce(v_existing.total_paise, v_existing.price_paise),
      'hold_expires_at', v_existing.hold_expires_at, 'pay_by', v_existing.pay_by
    );
  end if;

  perform public._assert(public._sports_feature('sports'), 'Sports & venues are turned off right now.');
  if p_payment_mode = 'online' then
    perform public._assert(public._sports_feature('sports_online_payments'),
                           'Sports online payments are turned off right now.');
  end if;
  perform public._assert(p_starts_at > now() and p_starts_at <= now() + interval '30 days',
                         'start time must be within the next 30 days');
  perform public._assert(p_slots between 1 and 4, 'slot count must be between 1 and 4');
  perform public._assert(p_participants between 1 and 50, 'participant count must be between 1 and 50');
  perform public._assert(char_length(coalesce(p_note, '')) <= 500, 'request note is too long');
  perform public._assert(extract(second from (p_starts_at at time zone 'Asia/Kolkata')) = 0,
                         'start time must align to a slot boundary');
  perform public._assert(p_slots = 1 or public._sports_feature('sports_multi_slot'),
                         'Sports multi-slot booking is turned off right now.');
  perform public._assert(p_participants = 1 or public._sports_feature('sports_capacity_slots'),
                         'Sports capacity booking is turned off right now.');

  select r.venue_id into v_venue_id
    from public.sports_resources r
   where r.id = p_resource_id and r.active;
  perform public._assert(found, 'resource is unavailable');
  perform pg_advisory_xact_lock(hashtext('sports-venue:' || v_venue_id::text));
  perform pg_advisory_xact_lock(hashtext(p_resource_id::text));
  perform pg_advisory_xact_lock(hashtext('sports-customer:' || v_uid::text));

  -- A same-key call may have committed while this one waited for the locks; replay it before the capacity check.
  select * into v_existing from public.sports_bookings
   where customer_id = v_uid and idempotency_key = btrim(p_idempotency_key);
  if found then
    return jsonb_build_object(
      'booking_id', v_existing.id, 'status', v_existing.status,
      'total_paise', coalesce(v_existing.total_paise, v_existing.price_paise),
      'hold_expires_at', v_existing.hold_expires_at, 'pay_by', v_existing.pay_by
    );
  end if;

  select r.id, r.venue_id, r.slot_minutes, r.capacity, r.booking_mode,
         v.owner_id, v.name venue_name, v.status venue_status, v.payment_modes,
         a.active activity_active
    into v_resource
    from public.sports_resources r
    join public.sports_venues v on v.id = r.venue_id
    join public.sports_activities a on a.id = r.activity_id
   where r.id = p_resource_id and r.active;
  perform public._assert(found and v_resource.venue_status = 'verified' and v_resource.activity_active,
                         'resource is unavailable');
  perform public._assert(v_resource.owner_id <> v_uid, 'venue owners cannot book their own venue');
  if p_payment_mode = 'online' then
    perform public._assert(
      'online' = any(v_resource.payment_modes)
      and exists (
        select 1 from public.provider_payout_accounts pa
         where pa.provider_id = v_resource.owner_id and pa.activation_status = 'activated'
      ),
      'This venue does not accept online payment yet'
    );
  else
    perform public._assert('pay_at_venue' = any(v_resource.payment_modes),
                           'This venue does not accept pay-at-venue booking yet');
  end if;

  v_max_active_holds := coalesce(nullif(public._sports_rule('max_active_holds_per_customer'), '')::int, -1);
  perform public._assert(v_max_active_holds between 1 and 100,
                         'sports booking limit is unavailable');
  select count(*)::int into v_active_holds
    from public.sports_bookings b
   where b.customer_id = v_uid
     and (
       (b.status = 'requested' and b.expires_at > now())
       or (b.status = 'pending_payment' and b.hold_expires_at > now())
       or (b.status = 'awaiting_payment' and b.pay_by > now())
       or (b.status = 'accepted' and b.starts_at > now() and b.payment_mode = 'pay_at_venue')
     );
  perform public._assert(v_active_holds < v_max_active_holds,
                         'You have too many pending sports bookings.');

  v_start_local := p_starts_at at time zone 'Asia/Kolkata';
  v_end_at := p_starts_at + make_interval(mins => v_resource.slot_minutes * p_slots);
  v_end_local := v_end_at at time zone 'Asia/Kolkata';
  v_day := extract(dow from v_start_local)::smallint;
  select * into v_hours from public.sports_hours h
   where h.venue_id = v_resource.venue_id and h.weekday = v_day;
  perform public._assert(found, 'venue is closed on that day');
  perform public._assert(v_start_local::date = v_end_local::date
                         and v_start_local::time >= v_hours.opens
                         and v_end_local::time <= v_hours.closes,
                         'requested time is outside opening hours');
  perform public._assert(
    mod(extract(epoch from (v_start_local::time - v_hours.opens))::int, v_resource.slot_minutes * 60) = 0,
    'start time is not aligned to the venue slot schedule'
  );
  v_response_minutes := coalesce(nullif(public._sports_rule('request_response_minutes'), '')::int, -1);
  v_min_lead_minutes := coalesce(nullif(public._sports_rule('min_lead_minutes'), '')::int, -1);
  perform public._assert(v_response_minutes between 5 and 1440
                         and v_min_lead_minutes between 0 and 43200,
                         'sports booking window rules are unavailable');
  perform public._assert(p_starts_at > now() + make_interval(mins => v_min_lead_minutes),
                         'slot must start beyond the configured lead time');
  perform public._assert(not exists (
    select 1 from public.sports_blocks b
     where b.resource_id = p_resource_id and b.starts_at < v_end_at and b.ends_at > p_starts_at
  ), 'slot is blocked by the venue');

  v_used := 0;
  for i in 0 .. p_slots - 1 loop
    v_slot_start := p_starts_at + make_interval(mins => v_resource.slot_minutes * i);
    select coalesce(sum(b.participants), 0)::int into v_slot_used
      from public.sports_bookings b
     where b.resource_id = p_resource_id
       and b.starts_at < v_slot_start + make_interval(mins => v_resource.slot_minutes)
       and b.ends_at > v_slot_start
       and (
         b.status = 'accepted'
         or (b.status = 'requested' and b.expires_at > now())
         or (b.status = 'awaiting_payment' and b.pay_by > now())
         or (b.status = 'pending_payment' and b.hold_expires_at > now())
       );
    v_used := greatest(v_used, v_slot_used);
  end loop;
  perform public._assert(v_used + p_participants <= v_resource.capacity, 'slot is no longer available');

  for i in 0 .. p_slots - 1 loop
    v_slot_start := p_starts_at + make_interval(mins => v_resource.slot_minutes * i);
    v_slot_local := (v_slot_start at time zone 'Asia/Kolkata')::time;
    v_slot_end_local := ((v_slot_start + make_interval(mins => v_resource.slot_minutes)) at time zone 'Asia/Kolkata')::time;
    select r.price_paise into v_price
      from public.sports_price_rules r
     where r.resource_id = p_resource_id
       and (r.weekday = v_day or r.weekday is null)
       and r.starts <= v_slot_local and r.ends >= v_slot_end_local
     order by (r.weekday is null), r.starts
     limit 1;
    perform public._assert(v_price is not null, 'no price rule covers every requested slot');
    v_price_total := v_price_total + v_price;
  end loop;
  perform public._assert(v_price_total between 1 and 2147483647, 'total price is too large');

  v_commission_bp := coalesce(nullif(public._sports_rule('commission_bp'), '')::int, -1);
  perform public._assert(v_commission_bp between 0 and 5000, 'sports commission rule is unavailable');
  if p_payment_mode = 'online' then
    v_fee := coalesce(nullif(public._sports_rule('customer_fee_paise'), '')::int, -1);
    v_hold_minutes := coalesce(nullif(public._sports_rule('payment_hold_minutes'), '')::int, -1);
    perform public._assert(v_fee >= 0 and v_hold_minutes between 5 and 1440,
                           'sports payment rules are unavailable');
  end if;
  v_total := v_price_total + v_fee;
  perform public._assert(v_total between 1 and 2147483647, 'total price is too large');

  v_request_expires := least(
    p_starts_at - make_interval(mins => v_min_lead_minutes),
    now() + make_interval(mins => v_response_minutes)
  );
  perform public._assert(v_request_expires > now(), 'slot is inside the configured lead time');
  v_booking_mode := case
    when v_resource.booking_mode = 'instant' and public._sports_feature('sports_instant_booking') then 'instant'
    else 'approval'
  end;
  if p_payment_mode = 'online' and v_booking_mode = 'instant' then
    v_status := 'pending_payment';
    v_hold_expires := now() + make_interval(mins => v_hold_minutes);
  elsif p_payment_mode = 'pay_at_venue' and v_booking_mode = 'instant' then
    v_status := 'accepted';
  else
    v_status := 'requested';
  end if;

  insert into public.sports_bookings
    (customer_id, venue_id, resource_id, starts_at, ends_at, status, price_paise, note, expires_at,
     payment_mode, participants, hold_expires_at, customer_fee_paise, total_paise, commission_bp,
     idempotency_key, decided_at)
  values
    (v_uid, v_resource.venue_id, p_resource_id, p_starts_at, v_end_at, v_status, v_price_total::int,
     coalesce(p_note, ''), coalesce(v_hold_expires, v_request_expires), p_payment_mode,
     p_participants, v_hold_expires, v_fee, v_total::int, v_commission_bp,
     btrim(p_idempotency_key), case when v_status = 'accepted' then now() else null end)
  on conflict (customer_id, idempotency_key) where idempotency_key is not null do nothing
  returning id into v_booking_id;

  if v_booking_id is null then
    select * into v_existing from public.sports_bookings
     where customer_id = v_uid and idempotency_key = btrim(p_idempotency_key);
    perform public._assert(found, 'booking could not be created');
    return jsonb_build_object(
      'booking_id', v_existing.id, 'status', v_existing.status,
      'total_paise', coalesce(v_existing.total_paise, v_existing.price_paise),
      'hold_expires_at', v_existing.hold_expires_at, 'pay_by', v_existing.pay_by
    );
  end if;

  if v_status = 'requested' then
    begin
      perform public._queue_notification(
        v_resource.owner_id, 'sports_booking_requested', null, 'New sports venue request',
        v_resource.venue_name || ' has a new booking request.',
        jsonb_build_object('sports_booking_id', v_booking_id, 'url', '/sports-booking/' || v_booking_id::text),
        'sports-booking-request:' || v_booking_id::text
      );
    exception when others then
      raise warning 'sports notification skipped: %', sqlerrm;
    end;
  elsif v_status = 'accepted' then
    begin
      perform public._queue_notification(
        v_uid, 'sports_booking_confirmed', null, 'Sports booking confirmed',
        v_resource.venue_name || ' booking confirmed.',
        jsonb_build_object('sports_booking_id', v_booking_id, 'url', '/sports-booking/' || v_booking_id::text),
        'sports-booking-confirmed:' || v_booking_id::text
      );
    exception when others then
      raise warning 'sports notification skipped: %', sqlerrm;
    end;
    begin
      perform public._queue_notification(
        v_resource.owner_id, 'sports_booking_confirmed', null, 'Sports booking confirmed',
        v_resource.venue_name || ' has a confirmed booking.',
        jsonb_build_object('sports_booking_id', v_booking_id, 'url', '/sports-booking/' || v_booking_id::text),
        'sports-booking-confirmed:' || v_booking_id::text
      );
    exception when others then
      raise warning 'sports notification skipped: %', sqlerrm;
    end;
  end if;

  return jsonb_build_object(
    'booking_id', v_booking_id, 'status', v_status, 'total_paise', v_total::int,
    'hold_expires_at', v_hold_expires, 'pay_by', null
  );
end;
$$;
