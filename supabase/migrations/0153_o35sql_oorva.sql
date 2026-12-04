-- O35SQL: future outbound identity only. Preserve every existing guard and side effect.

create or replace function public._outbound_brand(p_legacy text)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_enabled boolean;
begin
  begin
    v_enabled := coalesce(public._oorva_feature_enabled('oorva_brand'), false)
      and coalesce(public._oorva_feature_enabled('oorva_external_brand'), false);
  exception
    when others then
      raise warning 'Outbound brand flag lookup failed (SQLSTATE %); using legacy copy', SQLSTATE;
      return p_legacy;
  end;
  if v_enabled then
    case p_legacy
      when 'QuickServe support replied' then
        return 'Oorva support replied — Your world, closer.';
      when 'Payment milestone due' then
        return 'Payment milestone due · Oorva · Your world, closer.';
      when ' is ready to pay in QuickServe.' then
        return ' is ready to pay in Oorva. Your world, closer.';
      when 'Seva Coins redeemed on a QuickServe booking' then
        return 'Seva Coins redeemed on an Oorva booking — Your world, closer.';
      when 'QuickServe platform fee' then
        return 'Oorva platform fee — Your world, closer.';
      else
        return p_legacy;
    end case;
  end if;
  return p_legacy;
end;
$$;

revoke all on function public._outbound_brand(text)
  from public, anon, authenticated, service_role;

create or replace function public._support_post(
  p_thread public.support_threads,
  p_sender uuid,
  p_from_admin boolean,
  p_body text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_body text := trim(coalesce(p_body, ''));
  v_name text;
begin
  perform public._assert(char_length(v_body) between 1 and 2000, 'message must be 1 to 2000 characters');
  insert into public.support_messages (thread_id, sender_id, from_admin, body)
  values (p_thread.id, p_sender, p_from_admin, v_body);
  update public.support_threads
     set status = 'open',
         last_message = left(v_body, 200),
         last_from_admin = p_from_admin,
         last_message_at = now(),
         user_unread = case when p_from_admin then user_unread + 1 else 0 end,
         admin_unread = case when p_from_admin then 0 else admin_unread + 1 end
   where id = p_thread.id;
  if p_from_admin then
    perform public._queue_notification(
      p_thread.user_id,
      'support_reply',
      null,
      public._mask_preview(public._outbound_brand('QuickServe support replied'), 120),
      public._mask_preview(left(v_body, 300), 300),
      jsonb_build_object('url', '/support/' || p_thread.id, 'thread_id', p_thread.id),
      'support:' || p_thread.id::text
    );
  else
    select full_name into v_name from public.profiles where id = p_sender;
    perform public._queue_notification(
      a,
      'support_message',
      null,
      public._mask_preview(
        'Support: ' || coalesce(nullif(v_name, ''), 'a user') || ' · ' || p_thread.subject,
        120
      ),
      public._mask_preview(left(v_body, 300), 300),
      jsonb_build_object('url', '/admin/support/' || p_thread.id, 'thread_id', p_thread.id),
      'support-admin:' || p_thread.id::text
    )
      from public._admin_user_ids() a
     where a <> p_sender;
  end if;
end;
$$;

create or replace function public.request_completion(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._require_uid();
  b public.bookings := public._lock_booking(p_booking_id);
  v_milestone record;
begin
  perform public._assert(b.provider_id = v_uid, 'only the provider can request completion');
  perform public._assert(b.status = 'in_progress', 'job is not in progress');
  if b.archetype = 'proposal' then
    perform public._assert(b.delivery_status = 'not_applicable', 'submit deliverables instead');
    for v_milestone in
      update public.payment_schedule
         set status = 'due',
             due_at = coalesce(due_at, now()),
             reminded_at = now()
       where booking_id = b.id
         and due_rule = 'on_completion'
         and status <> 'paid'
       returning id, label
    loop
      perform public._queue_notification(
        b.customer_id,
        'milestone_due',
        b.id,
        public._outbound_brand('Payment milestone due'),
        v_milestone.label || public._outbound_brand(' is ready to pay in QuickServe.'),
        jsonb_build_object('booking_id', b.id, 'schedule_id', v_milestone.id),
        'milestone:' || v_milestone.id::text
      );
    end loop;
  else
    perform public._assert(not exists (
      select 1 from public.quotes
       where booking_id = b.id and status in ('sent', 'approved_pending_payment')
    ), 'resolve the pending change order first');
  end if;
  update public.booking_secrets
     set end_otp = public._gen_otp(), end_attempts = 0
   where booking_id = b.id;
  update public.bookings set completion_requested_at = now() where id = b.id;
  perform public._set_status(b.id, 'completion_requested', v_uid);
end;
$$;

create or replace function public.submit_delivery(p_booking_id uuid, p_links jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._require_uid();
  b public.bookings := public._lock_booking(p_booking_id);
  v_link jsonb;
  v_milestone record;
begin
  perform public._assert(b.provider_id = v_uid, 'only the provider can submit delivery');
  perform public._assert(b.archetype = 'proposal' and b.status = 'delivery_pending', 'delivery is not ready to submit');
  perform public._assert(b.delivery_status in ('pending', 'revision_requested'), 'delivery was already submitted');
  perform public._assert(jsonb_typeof(p_links) = 'array' and jsonb_array_length(p_links) between 1 and 20,
                         'submit 1 to 20 delivery links');
  for v_link in select value from jsonb_array_elements(p_links)
  loop
    perform public._assert(
      jsonb_typeof(v_link) = 'object'
      and coalesce(v_link ->> 'url', '') ~ '^https://[^[:space:]]+$',
      'every delivery item needs a full https URL'
    );
    perform public._assert(
      not public._creator_contact_hint(coalesce(v_link ->> 'title', '')),
      'Remove phone numbers, emails or payment handles from delivery titles'
    );
  end loop;
  update public.bookings
     set delivery_links = p_links, delivery_status = 'submitted', delivery_submitted_at = now(),
         completion_requested_at = now()
   where id = b.id;
  for v_milestone in
    update public.payment_schedule
       set status = case when status = 'paid' then status else 'due' end,
           due_at = coalesce(due_at, now()),
           reminded_at = case when status = 'paid' then reminded_at else now() end
     where booking_id = b.id and due_rule = 'on_delivery'
     returning id, label, status
  loop
    if v_milestone.status <> 'paid' then
      perform public._queue_notification(
        b.customer_id,
        'milestone_due',
        b.id,
        public._outbound_brand('Payment milestone due'),
        v_milestone.label || public._outbound_brand(' is ready to pay in QuickServe.'),
        jsonb_build_object('booking_id', b.id, 'schedule_id', v_milestone.id),
        'milestone:' || v_milestone.id::text
      );
    end if;
  end loop;
  perform public._set_status(b.id, 'completion_requested', v_uid, 'deliverables submitted');
  perform public._queue_notification(
    b.customer_id, 'delivery_submitted', b.id, 'Your deliverables are ready',
    'Review the delivery and pay any final milestone to complete the booking.',
    jsonb_build_object('booking_id', b.id), 'delivery:' || b.id::text
  );
end;
$$;

create or replace function public._apply_quote_coins(
  p_booking_id uuid, p_quote_id uuid, p_use_coins boolean
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  b public.bookings;
  q public.quotes;
  v_uid uuid := public._require_uid();
  v_config jsonb := public._coins_config();
  v_unit int := (v_config ->> 'coin_paise')::int;
  v_existing int;
  v_service_cap int;
  v_platform_cap int;
  v_allowed int;
  v_new int;
  v_restore int;
  v_spent int;
  v_balance int;
  v_restore_id uuid;
  v_use boolean := coalesce(p_use_coins, false);
begin
  if v_use and not public._feature_enabled('coins_redemption') then
    v_use := false;
  end if;
  select * into b from public.bookings where id = p_booking_id for update;
  perform public._assert(found and b.customer_id = v_uid, 'only the customer can redeem');
  select * into q from public.quotes where id = p_quote_id and booking_id = b.id for update;
  perform public._assert(found and q.status = 'sent', 'quote is not open');
  if q.coin_discount > 0 or q.coin_discount_funder = 'platform' then
    return q.coin_discount;
  end if;

  perform public._lock_coin_account(v_uid);
  v_existing := b.coin_discount;
  v_service_cap := floor(greatest(q.total, b.visit_fee)::numeric * (v_config ->> 'redeem_cap_bp')::int / 10000)::int;
  v_platform_cap := public._coin_platform_cap(b.id, q.id);

  if v_existing > 0 then
    v_new := floor(least(v_existing, v_service_cap, v_platform_cap)::numeric / v_unit)::int * v_unit;
    v_restore := v_existing - v_new;
    if v_restore > 0 then
      v_restore_id := gen_random_uuid();
      insert into public.coin_ledger (
        user_id, delta, kind, booking_id, expires_at, ref, reason, created_by
      ) values (
        v_uid, v_restore, 'admin', b.id,
        now() + make_interval(months => (v_config ->> 'expiry_months')::int),
        'restore:' || b.id::text || ':' || q.id::text,
        'coins restored because a lower change order reduced the redemption cap', null
      )
      on conflict (ref) do nothing
      returning id into v_restore_id;
      if v_new > 0 then
        update public.payments
           set amount = v_new
         where booking_id = b.id and funding_source = 'coins' and status = 'paid';
      else
        delete from public.payments
         where booking_id = b.id and funding_source = 'coins' and status = 'paid';
      end if;
    end if;
  elsif v_use then
    v_balance := public._coin_balance(v_uid);
    v_allowed := floor(least(v_balance, v_service_cap, v_platform_cap)::numeric / v_unit)::int * v_unit;
    v_spent := public._spend_coin_lots(
      v_uid, v_allowed, 'redeem', b.id, 'redeem:' || b.id::text || ':' || q.id::text,
      public._outbound_brand('Seva Coins redeemed on a QuickServe booking')
    );
    v_new := v_spent;
  else
    v_new := 0;
  end if;

  perform public._assert(v_new <= v_service_cap, 'coin redemption exceeds configured service-value cap');
  perform public._assert(v_new <= v_platform_cap, 'coin redemption exceeds platform revenue');
  update public.quotes
     set coin_discount = v_new,
         coin_discount_funder = case when v_new > 0 then 'platform' else null end
   where id = q.id;
  update public.bookings set coin_discount = v_new where id = b.id;
  if v_new > 0 and v_existing = 0 then
    insert into public.payments (
      booking_id, quote_id, purpose, amount, status, funding_source, paid_at
    ) values (
      b.id, q.id, 'balance', v_new, 'paid', 'coins', now()
    );
  elsif v_existing > 0 and v_new > 0 then
    update public.payments
       set quote_id = q.id, amount = v_new
     where booking_id = b.id and funding_source = 'coins' and status = 'paid';
  end if;

  if v_new > 0 and v_existing = 0 and to_regclass('public.analytics_events') is not null then
    execute 'insert into public.analytics_events (user_id, event, props) values ($1, ''coins_redeemed'', jsonb_build_object(''amount_paise'', $2, ''booking_id'', $3))'
      using v_uid, v_new, b.id;
  end if;
  return v_new;
end;
$$;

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
    v_booking, v_quote, v_seq, 'platform_fee', public._outbound_brand('QuickServe platform fee'), v_platform_fee, 'at_booking', now(),
    'due', 'platform_fee', 'platform_fee'
  );

  update public.proposals set status = 'accepted', updated_at = now() where id = v_proposal.id;
  update public.service_requests set status = 'closed', updated_at = now() where id = v_request.id;
  return v_booking;
end;
$$;
