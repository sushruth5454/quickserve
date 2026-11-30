-- The trim-character set below matches ECMAScript String.prototype.trim (WhiteSpace and LineTerminator).
create or replace function public._proposal_has_delivery(p_deliverables jsonb)
returns boolean
language sql
immutable
parallel safe
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from jsonb_array_elements(
        case
          when jsonb_typeof(p_deliverables) = 'array' then p_deliverables
          else '[]'::jsonb
        end
      ) as item(value)
     where jsonb_typeof(item.value) = 'object'
       and jsonb_typeof(item.value -> 'type') = 'string'
       and nullif(
         btrim(item.value ->> 'type', (
           chr(9) || chr(10) || chr(11) || chr(12) || chr(13)
           || chr(32) || chr(160) || chr(5760)
           || chr(8192) || chr(8193) || chr(8194) || chr(8195) || chr(8196)
           || chr(8197) || chr(8198) || chr(8199) || chr(8200) || chr(8201) || chr(8202)
           || chr(8232) || chr(8233) || chr(8239) || chr(8287) || chr(12288) || chr(65279)
         )),
         ''
       ) is not null
       and btrim(item.value ->> 'type', (
         chr(9) || chr(10) || chr(11) || chr(12) || chr(13)
         || chr(32) || chr(160) || chr(5760)
         || chr(8192) || chr(8193) || chr(8194) || chr(8195) || chr(8196)
         || chr(8197) || chr(8198) || chr(8199) || chr(8200) || chr(8201) || chr(8202)
         || chr(8232) || chr(8233) || chr(8239) || chr(8287) || chr(12288) || chr(65279)
       )) <> 'revisions'
  );
$$;

revoke all on function public._proposal_has_delivery(jsonb)
  from public, anon, authenticated, service_role;

create or replace function public.accept_proposal(
  p_proposal_id uuid,
  p_address_id uuid default null,
  p_expected_platform_fee int default null,
  p_expected_service_due int default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._require_uid();
  v_proposal public.proposals;
  v_request public.service_requests;
  v_private public.request_private;
  v_address public.addresses;
  v_category public.categories;
  v_booking uuid;
  v_existing uuid;
  v_quote uuid;
  v_address_id uuid;
  v_window tstzrange;
  v_platform_fee int;
  v_cancel_snapshot jsonb := '{}'::jsonb;
  v_fee_snapshot jsonb;
  v_commissionable int;
  v_seq int;
  v_fee_config jsonb := public._platform_fee_config();
  v_proposal_bp int;
  v_proposal_min int;
  v_proposal_max int;
  v_service_due int;
begin
  select * into v_proposal from public.proposals where id = p_proposal_id for update;
  perform public._assert(found, 'proposal not found');
  select * into v_request from public.service_requests where id = v_proposal.request_id for update;
  perform public._assert(v_request.customer_id = v_uid, 'only the customer can accept this proposal');
  select b.id into v_existing
    from public.bookings b
   where b.service_request_id = v_request.id
     and b.status in ('pending_payment', 'confirmed', 'accepted', 'en_route', 'in_progress',
                      'delivery_pending', 'completion_requested', 'disputed')
   limit 1;
  if v_existing is not null then
    perform public._assert(
      exists (select 1 from public.bookings where id = v_existing and proposal_id = p_proposal_id),
      'this request already has an active booking'
    );
    return v_existing;
  end if;
  perform public._assert(v_request.status = 'open', 'request is not open');
  perform public._assert(v_proposal.status = 'sent' and v_proposal.valid_until > now(), 'proposal is no longer valid');

  perform pg_advisory_xact_lock(hashtext(v_proposal.provider_id::text));
  select * into v_category from public.categories where id = v_request.category_id;
  perform public._assert(v_category.active and v_category.archetype = 'proposal', 'category is unavailable');
  select * into v_private from public.request_private where request_id = v_request.id;
  v_address_id := coalesce(p_address_id, v_private.address_id);
  if v_address_id is not null then
    select * into v_address from public.addresses where id = v_address_id;
    perform public._assert(found and v_address.user_id = v_uid, 'address belongs to another customer');
  elsif v_private.lat is not null and v_private.lng is not null then
    insert into public.addresses (user_id, label, line1, city, lat, lng)
    values (v_uid, 'Event venue', coalesce(v_private.venue_text, v_request.area), v_request.city,
            v_private.lat, v_private.lng)
    returning id into v_address_id;
  else
    raise exception 'address is required for booking' using errcode = 'P0001';
  end if;

  v_window := tstzrange(v_request.event_start, v_request.event_end, '[)');
  perform public._assert(not exists (
    select 1 from public.bookings b
     where b.provider_id = v_proposal.provider_id
       and b.service_window && v_window
       and b.status in ('pending_payment', 'confirmed', 'accepted', 'en_route', 'in_progress',
                        'delivery_pending', 'completion_requested')
       and (b.status <> 'pending_payment' or coalesce(b.payment_hold_expires_at, '-infinity') > now())
  ), 'provider is no longer available for this event');

  v_proposal_bp := (v_fee_config #>> '{proposal,bp}')::int;
  v_proposal_min := (v_fee_config #>> '{proposal,min}')::int;
  v_proposal_max := (v_fee_config #>> '{proposal,max}')::int;
  v_platform_fee := least(
    v_proposal_max,
    greatest(v_proposal_min, round(v_proposal.total::numeric * v_proposal_bp / 10000)::int)
  );
  select coalesce(sum(ps.amount) filter (
           where ps.due_rule = 'at_booking' or ps.due_at <= now()
         ), 0)::int
    into v_service_due
    from public.proposal_schedule ps
   where ps.proposal_id = v_proposal.id;
  -- Client preview values are freshness guards only; the server computes the charged fee and due amount.
  perform public._assert(
    (p_expected_platform_fee is null) = (p_expected_service_due is null),
    'fee preview values must be supplied together'
  );
  if p_expected_platform_fee is not null then
    perform public._assert(
      p_expected_platform_fee = v_platform_fee and p_expected_service_due = v_service_due,
      'proposal fee preview changed; refresh and confirm before accepting'
    );
  end if;
  v_fee_snapshot := jsonb_build_object(
    'archetype', 'proposal', 'rate_bp', v_proposal_bp,
    'minimum', v_proposal_min, 'maximum', v_proposal_max, 'amount', v_platform_fee
  );
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'cancellation_policies') then
    execute $sql$
      select rules from public.cancellation_policies
       where key = 'event_moderate' limit 1
    $sql$ into v_cancel_snapshot;
  end if;

  insert into public.bookings (
    customer_id, provider_id, category_id, provider_service_id, address_id, description,
    scheduled_at, status, visit_fee, platform_fee, total_amount, service_window,
    service_request_id, proposal_id, archetype, category_config_version,
    pricing_snapshot, payment_template_snapshot, cancellation_snapshot, platform_fee_rule_snapshot,
    payment_hold_expires_at, delivery_status, delivery_snapshot, delivery_due_at
  ) values (
    v_uid, v_proposal.provider_id, v_request.category_id, v_proposal.provider_service_id, v_address_id,
    'Proposal request ' || left(v_request.id::text, 8), v_request.event_start, 'pending_payment',
    0, v_platform_fee, v_proposal.total + v_platform_fee, v_window,
    v_request.id, v_proposal.id, 'proposal', v_category.config_version,
    v_proposal.pricing_snapshot, v_proposal.payment_snapshot, coalesce(v_cancel_snapshot, '{}'::jsonb),
    v_fee_snapshot, now() + interval '30 minutes',
    case when public._proposal_has_delivery(v_proposal.deliverables) then 'pending' else 'not_applicable' end,
    v_proposal.deliverables, v_proposal.delivery_due_at
  ) returning id into v_booking;

  update public.bookings
     set commission_bp_snapshot = public._booking_commission_bp(v_booking, now())
   where id = v_booking;
  select coalesce(sum(round(pi.qty * pi.unit_price)::int), 0)::int
    into v_commissionable
    from public.proposal_items pi
   where pi.proposal_id = v_proposal.id
     and public._commissionable(pi.kind);
  insert into public.quotes (
    booking_id, version, status, is_change_order, subtotal_other,
    subtotal_commissionable, total, note
  ) values (
    v_booking, 1, 'approved_pending_payment', false, v_proposal.total,
    v_commissionable, v_proposal.total, v_proposal.note
  ) returning id into v_quote;

  insert into public.quote_items (quote_id, kind, title, qty, unit, unit_price, bill_photo_url)
  select v_quote, pi.kind, pi.title, pi.qty, pi.unit, pi.unit_price, pi.bill_photo_url
    from public.proposal_items pi
   where pi.proposal_id = v_proposal.id
   order by pi.seq;

  update public.bookings set approved_quote_id = v_quote where id = v_booking;
  insert into public.booking_secrets (booking_id, start_otp) values (v_booking, public._gen_otp());
  insert into public.booking_events (booking_id, actor_id, from_status, to_status, note)
  values (v_booking, v_uid, null, 'pending_payment', 'proposal accepted; 30 minute payment hold');

  insert into public.payment_schedule (
    booking_id, quote_id, seq, obligation_type, label, amount, due_rule, due_at,
    status, purpose, obligation_kind, proposal_schedule_id
  )
  select v_booking, v_quote, ps.seq, 'service', ps.label, ps.amount, ps.due_rule, ps.due_at,
         case when ps.due_rule = 'at_booking' or ps.due_at <= now() then 'due' else 'upcoming' end,
         case
           when ps.due_rule = 'at_booking' then 'advance'::public.payment_purpose
           when ps.due_rule in ('on_completion', 'on_delivery') then 'final'::public.payment_purpose
           else 'milestone'::public.payment_purpose
         end,
         'service', ps.id
    from public.proposal_schedule ps
   where ps.proposal_id = v_proposal.id
   order by ps.seq;

  select coalesce(max(seq), 0) + 1 into v_seq from public.payment_schedule where booking_id = v_booking;
  insert into public.payment_schedule (
    booking_id, quote_id, seq, obligation_type, label, amount, due_rule, due_at,
    status, purpose, obligation_kind
  ) values (
    v_booking, v_quote, v_seq, 'platform_fee', 'QuickServe platform fee', v_platform_fee, 'at_booking', now(),
    'due', 'platform_fee', 'platform_fee'
  );

  update public.proposals set status = 'accepted', updated_at = now() where id = v_proposal.id;
  update public.service_requests set status = 'closed', updated_at = now() where id = v_request.id;
  return v_booking;
end;
$$;

create or replace function public.confirm_completion(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._require_uid();
  b public.bookings := public._lock_booking(p_booking_id);
begin
  perform public._assert(b.customer_id = v_uid, 'only the customer can confirm');
  perform public._assert(b.status = 'completion_requested', 'completion was not requested');
  perform public._assert(
    b.archetype <> 'time_based',
    'time-based bookings must use session completion'
  );
  if b.archetype = 'proposal' then
    perform public._assert(
      b.delivery_status = 'not_applicable',
      'accept submitted delivery before generic completion'
    );
    perform public._assert(not exists (
      select 1 from public.payment_schedule where booking_id = b.id and status <> 'paid'
    ), 'all milestones must be paid before completion');
  end if;
  perform public._finalize_completion(b.id, v_uid, 'confirmed by customer');
end;
$$;

create or replace function public.complete_booking(p_booking_id uuid, p_otp text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._require_uid();
  b public.bookings := public._lock_booking(p_booking_id);
  s public.booking_secrets;
begin
  perform public._assert(b.provider_id = v_uid, 'only the provider can complete');
  perform public._assert(b.status = 'completion_requested', 'completion was not requested');
  perform public._assert(
    b.archetype <> 'time_based',
    'time-based bookings must use session completion'
  );
  if b.archetype = 'proposal' then
    perform public._assert(
      b.delivery_status = 'not_applicable',
      'accept submitted delivery before generic completion'
    );
  end if;
  select * into s from public.booking_secrets where booking_id = b.id for update;
  if s.end_attempts >= 5 then
    return jsonb_build_object('ok', false, 'error', 'locked', 'attempts_left', 0);
  end if;
  if s.end_otp is null or p_otp is distinct from s.end_otp then
    update public.booking_secrets set end_attempts = end_attempts + 1 where booking_id = b.id;
    return jsonb_build_object('ok', false, 'error', 'invalid_otp', 'attempts_left', 4 - s.end_attempts);
  end if;
  if b.archetype = 'proposal' then
    perform public._assert(not exists (
      select 1 from public.payment_schedule where booking_id = b.id and status <> 'paid'
    ), 'all milestones must be paid before completion');
  end if;
  perform public._finalize_completion(b.id, v_uid, 'end code verified');
  return jsonb_build_object('ok', true);
end;
$$;

-- One-time, idempotent correction of revisions-only delivery metadata.
-- Every selector requires a revisions entry and rejects snapshots containing non-revision work.
-- No delivery/payment/pricing snapshot, link, amount, proposal schedule, or payment amount changes.
-- Row-bounded rollback, only before any later booking/payment action or notification delivery:
-- use the printed run_at and exact marker events. First select only events with that at timestamp
-- and a note beginning 'O22-DELIVERY legacy correction'. Restore [active-pending] rows only when
-- their status still equals the marker's to_status, delivery_status is not_applicable, links and
-- submission fields remain empty, and the snapshot is still revisions-only; set delivery_status
-- back to pending. Restore [delivery-pending] rows only when status is still in_progress and the
-- delivery state is unchanged; set status back to delivery_pending and delivery_status to pending.
-- For each [submitted-completion] event, the note records the exact schedule id and prior due_at /
-- reminded_at values. Restore only that on_completion row to upcoming and those recorded values,
-- and delete only its still-pending o22-delivery:<booking>:<schedule> notification. Remove only the
-- matching marker event after the row is restored. Group multiple submitted markers for a booking;
-- require no linked/attempted payment and no later non-O22 booking event after its highest marker id.
-- If a notice was sent or any state no longer matches, stop and forward-fix that row.
do $migration$
declare
  v_run_at timestamptz := transaction_timestamp();
  v_delivery_type_trim_chars text := (
    chr(9) || chr(10) || chr(11) || chr(12) || chr(13)
    || chr(32) || chr(160) || chr(5760)
    || chr(8192) || chr(8193) || chr(8194) || chr(8195) || chr(8196)
    || chr(8197) || chr(8198) || chr(8199) || chr(8200) || chr(8201) || chr(8202)
    || chr(8232) || chr(8233) || chr(8239) || chr(8287) || chr(12288) || chr(65279)
  );
  v_active_pending int := 0;
  v_delivery_pending int := 0;
  v_submitted_completion int := 0;
  v_obligations_due int := 0;
  v_notification_calls int := 0;
  v_correction_events int := 0;
  v_rows int;
  v_booking_obligations int;
  b record;
  obligation record;
begin
  for b in
    select booking.id, booking.status
      from public.bookings booking
     where booking.archetype = 'proposal'
       and booking.status in ('pending_payment', 'confirmed', 'accepted', 'en_route', 'in_progress')
       and booking.delivery_status = 'pending'
       and booking.delivery_submitted_at is null
       and booking.delivery_accepted_at is null
       and booking.delivery_links = '[]'::jsonb
       and booking.completed_at is null
       and exists (
         select 1
           from jsonb_array_elements(
             case
               when jsonb_typeof(booking.delivery_snapshot) = 'array' then booking.delivery_snapshot
               else '[]'::jsonb
             end
           ) as item(value)
          where jsonb_typeof(item.value) = 'object'
            and btrim(item.value ->> 'type', v_delivery_type_trim_chars) = 'revisions'
       )
       and not public._proposal_has_delivery(booking.delivery_snapshot)
     for update of booking
  loop
    update public.bookings
       set delivery_status = 'not_applicable'
     where id = b.id
       and delivery_status = 'pending';
    get diagnostics v_rows = row_count;
    if v_rows <> 1 then
      raise exception 'O22-DELIVERY active-pending selector changed for booking %', b.id;
    end if;
    insert into public.booking_events (
      booking_id, actor_id, from_status, to_status, note, at
    ) values (
      b.id, null, b.status, b.status,
      'O22-DELIVERY legacy correction [active-pending]', v_run_at
    );
    v_active_pending := v_active_pending + 1;
    v_correction_events := v_correction_events + 1;
  end loop;

  for b in
    select booking.id
      from public.bookings booking
     where booking.archetype = 'proposal'
       and booking.status = 'delivery_pending'
       and booking.delivery_status = 'pending'
       and booking.delivery_submitted_at is null
       and booking.delivery_accepted_at is null
       and booking.delivery_links = '[]'::jsonb
       and booking.completed_at is null
       and exists (
         select 1
           from jsonb_array_elements(
             case
               when jsonb_typeof(booking.delivery_snapshot) = 'array' then booking.delivery_snapshot
               else '[]'::jsonb
             end
           ) as item(value)
          where jsonb_typeof(item.value) = 'object'
            and btrim(item.value ->> 'type', v_delivery_type_trim_chars) = 'revisions'
       )
       and not public._proposal_has_delivery(booking.delivery_snapshot)
     for update of booking
  loop
    update public.bookings
       set status = 'in_progress',
           delivery_status = 'not_applicable'
     where id = b.id
       and status = 'delivery_pending'
       and delivery_status = 'pending';
    get diagnostics v_rows = row_count;
    if v_rows <> 1 then
      raise exception 'O22-DELIVERY delivery-pending selector changed for booking %', b.id;
    end if;
    insert into public.booking_events (
      booking_id, actor_id, from_status, to_status, note, at
    ) values (
      b.id, null, 'delivery_pending', 'in_progress',
      'O22-DELIVERY legacy correction [delivery-pending]', v_run_at
    );
    v_delivery_pending := v_delivery_pending + 1;
    v_correction_events := v_correction_events + 1;
  end loop;

  for b in
    select booking.id, booking.customer_id
      from public.bookings booking
     where booking.archetype = 'proposal'
       and booking.status = 'completion_requested'
       and booking.delivery_status = 'submitted'
       and booking.delivery_submitted_at is not null
       and booking.delivery_accepted_at is null
       and jsonb_array_length(
         case
           when jsonb_typeof(booking.delivery_links) = 'array' then booking.delivery_links
           else '[]'::jsonb
         end
       ) > 0
       and booking.completed_at is null
       and exists (
         select 1
           from jsonb_array_elements(
             case
               when jsonb_typeof(booking.delivery_snapshot) = 'array' then booking.delivery_snapshot
               else '[]'::jsonb
             end
           ) as item(value)
          where jsonb_typeof(item.value) = 'object'
            and btrim(item.value ->> 'type', v_delivery_type_trim_chars) = 'revisions'
       )
       and not public._proposal_has_delivery(booking.delivery_snapshot)
       and exists (
         select 1
           from public.payment_schedule schedule
          where schedule.booking_id = booking.id
            and schedule.due_rule = 'on_completion'
            and schedule.status = 'upcoming'
       )
     for update of booking
  loop
    v_booking_obligations := 0;
    for obligation in
      select schedule.id, schedule.label, schedule.due_at, schedule.reminded_at
        from public.payment_schedule schedule
       where schedule.booking_id = b.id
         and schedule.due_rule = 'on_completion'
         and schedule.status = 'upcoming'
       for update
    loop
      update public.payment_schedule schedule
         set status = 'due',
             due_at = coalesce(obligation.due_at, v_run_at),
             reminded_at = coalesce(obligation.reminded_at, v_run_at)
       where schedule.id = obligation.id
         and schedule.due_rule = 'on_completion'
         and schedule.status = 'upcoming';
      get diagnostics v_rows = row_count;
      if v_rows <> 1 then
        raise exception 'O22-DELIVERY submitted-completion selector changed for booking %, schedule %',
          b.id, obligation.id;
      end if;
      perform public._queue_notification(
        b.customer_id,
        'milestone_due',
        b.id,
        'Payment milestone due',
        obligation.label || ' is ready to pay in QuickServe.',
        jsonb_build_object('booking_id', b.id, 'schedule_id', obligation.id),
        'o22-delivery:' || b.id::text || ':' || obligation.id::text
      );
      insert into public.booking_events (
        booking_id, actor_id, from_status, to_status, note, at
      ) values (
        b.id, null, 'completion_requested', 'completion_requested',
        format(
          'O22-DELIVERY legacy correction [submitted-completion] schedule=%s prior_due_at=%s prior_reminded_at=%s',
          obligation.id,
          coalesce(obligation.due_at::text, 'NULL'),
          coalesce(obligation.reminded_at::text, 'NULL')
        ),
        v_run_at
      );
      v_booking_obligations := v_booking_obligations + 1;
      v_obligations_due := v_obligations_due + 1;
      v_notification_calls := v_notification_calls + 1;
      v_correction_events := v_correction_events + 1;
    end loop;

    if v_booking_obligations > 0 then
      v_submitted_completion := v_submitted_completion + 1;
    end if;
  end loop;

  raise notice
    'O22-DELIVERY correction run_at=% active_pending=% delivery_pending=% submitted_completion=% obligations_due=% notification_calls=% correction_events=%',
    v_run_at, v_active_pending, v_delivery_pending, v_submitted_completion,
    v_obligations_due, v_notification_calls, v_correction_events;
end;
$migration$;
