create or replace function public.get_service_booking_ui_state(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_stalled_timeout_hours int := (public._home_booking_safety_config() ->> 'stalled_timeout_hours')::int;
  v_stalled_awaiting_payment boolean := false;
  b public.bookings;
  q public.quotes;
  v_business_role text;
  v_viewer_role text;
  v_actual_party text;
  v_no_show_grace int;
  v_dispute_days int;
  v_closed_at timestamptz;
  v_delivery_deadline timestamptz;
  v_start_opens_at timestamptz;
  v_start_window_open boolean := false;
  v_no_show_opens_at timestamptz;
  v_no_show_party text;
  v_closure_event record;
  v_closure_reason text;
  v_can_report_no_show boolean := false;
  v_can_manage_quotes boolean := false;
  v_can_respond_to_quote boolean := false;
  v_can_cancel boolean := false;
  v_can_cancel_delivery boolean := false;
  v_can_provider_cancel boolean := false;
  v_can_start_trip boolean := false;
  v_can_verify_start boolean := false;
  v_can_verify_completion boolean := false;
  v_can_confirm_completion boolean := false;
  v_can_request_completion boolean := false;
  v_can_begin_delivery boolean := false;
  v_can_submit_delivery boolean := false;
  v_can_accept_delivery boolean := false;
  v_can_request_revision boolean := false;
  v_can_report_payment_default boolean := false;
  v_can_dispute boolean := false;
  v_can_review boolean := false;
  v_can_pay_due boolean := false;
  v_can_pay_pending_quote boolean := false;
  v_review_id uuid;
  v_payable_quote_id uuid;
  v_no_show_reason text;
  v_manage_quotes_reason text;
  v_respond_to_quote_reason text;
  v_cancel_reason text;
  v_provider_cancel_reason text;
  v_start_trip_reason text;
  v_start_window_reason text;
  v_begin_delivery_reason text;
  v_submit_delivery_reason text;
  v_accept_delivery_reason text;
  v_revision_reason text;
  v_payment_default_reason text;
  v_dispute_reason text;
  v_review_reason text;
  v_pay_due_reason text;
  v_pay_pending_quote_reason text;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  select * into b from public.bookings where id = p_booking_id;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  v_stalled_awaiting_payment := b.archetype = 'inspect_quote'
    and b.status = 'awaiting_payment'
    and b.updated_at < v_now - make_interval(hours => v_stalled_timeout_hours);

  v_business_role := public._business_role(b.provider_id);
  if b.customer_id = v_uid then
    v_viewer_role := 'customer';
    v_actual_party := 'customer';
  elsif b.provider_id = v_uid then
    v_viewer_role := 'provider_owner';
    v_actual_party := 'provider';
  elsif v_business_role = 'manager' then
    v_viewer_role := 'manager';
    v_actual_party := null;
  elsif v_business_role = 'staff' then
    v_viewer_role := 'staff';
    v_actual_party := null;
  elsif public._is_admin() then
    v_viewer_role := 'admin';
    v_actual_party := null;
  else
    raise exception 'booking not found' using errcode = 'P0002';
  end if;

  select coalesce((public._home_booking_safety_config() ->> 'no_show_grace_minutes')::int, 30)
    into v_no_show_grace;
  v_no_show_opens_at := case when b.scheduled_at is not null
    then b.scheduled_at + make_interval(mins => v_no_show_grace) end;
  v_can_report_no_show := public._feature_enabled('home_no_show_reporting')
    and v_viewer_role in ('customer', 'provider_owner')
    and b.archetype in ('inspect_quote', 'fixed', 'time_based')
    and b.status in ('accepted', 'en_route')
    and v_no_show_opens_at is not null
    and v_now > v_no_show_opens_at;
  v_no_show_party := case
    when v_can_report_no_show and v_viewer_role = 'customer' then 'provider'
    when v_can_report_no_show and v_viewer_role = 'provider_owner' then 'customer'
  end;
  v_no_show_reason := case
    when not public._feature_enabled('home_no_show_reporting') then 'feature_off'
    when v_viewer_role not in ('customer', 'provider_owner') then 'actual_booking_party_required'
    when b.archetype not in ('inspect_quote', 'fixed', 'time_based') then 'unsupported_booking_family'
    when b.status not in ('accepted', 'en_route') then 'booking_not_accepted_or_en_route'
    when b.scheduled_at is null then 'booking_not_scheduled'
    when v_now <= v_no_show_opens_at then 'configured_grace_not_elapsed'
    else null
  end;

  v_start_opens_at := case
    when b.archetype = 'proposal' and b.scheduled_at is not null
      then case when b.scheduled_at::date = v_now::date
        then date_trunc('day', v_now)
        else b.scheduled_at - interval '30 minutes' end
    when b.archetype = 'time_based' and b.scheduled_at is not null
      then b.scheduled_at - interval '15 minutes'
    else null
  end;
  v_start_window_open := case
    when b.archetype = 'proposal' then
      b.scheduled_at is not null
      and (
        b.scheduled_at between v_now - interval '30 minutes' and v_now + interval '30 minutes'
        or b.scheduled_at::date = v_now::date
      )
      and not exists (
        select 1 from public.payment_schedule ps
         where ps.booking_id = b.id and ps.status = 'due'
           and ps.due_rule not in ('on_delivery', 'on_completion')
      )
    when b.archetype = 'time_based' then
      b.scheduled_at is not null
      and b.scheduled_at between v_now - interval '15 minutes' and v_now + interval '15 minutes'
      and not exists (
        select 1 from public.payment_schedule ps
         where ps.booking_id = b.id and ps.status in ('upcoming', 'due')
      )
    else b.status = 'accepted' and b.archetype in ('inspect_quote', 'fixed')
  end;
  v_start_window_reason := case
    when b.archetype in ('proposal', 'time_based') and b.scheduled_at is null then 'booking_not_scheduled'
    when b.archetype in ('proposal', 'time_based') and not v_start_window_open
      and exists (select 1 from public.payment_schedule ps where ps.booking_id = b.id and ps.status in ('upcoming', 'due'))
      then 'payment_due'
    when b.archetype in ('proposal', 'time_based') and not v_start_window_open then 'start_window_not_open'
    else null
  end;

  select * into q
    from public.quotes
   where booking_id = b.id and status = 'sent'
   order by version desc
   limit 1;
  v_can_manage_quotes := v_viewer_role in ('provider_owner', 'manager')
    and (
      (b.booking_origin = 'byo' and b.status in ('quote_sent', 'in_progress'))
      or (b.booking_origin = 'marketplace' and b.archetype = 'inspect_quote'
          and b.status in ('inspecting', 'quote_sent', 'in_progress'))
      or (b.booking_origin = 'marketplace' and b.archetype = 'fixed' and b.status = 'in_progress')
    );
  v_manage_quotes_reason := case
    when v_viewer_role not in ('provider_owner', 'manager') then 'provider_owner_or_manager_required'
    when not v_can_manage_quotes then 'quote_action_not_available_in_current_family_or_state'
    else null
  end;
  v_can_respond_to_quote := v_viewer_role = 'customer'
    and q.id is not null
    and (
      (b.booking_origin = 'byo' and q.quote_type = 'itemized')
      or (b.booking_origin = 'marketplace' and b.archetype = 'inspect_quote' and q.quote_type = 'itemized')
      or (b.booking_origin = 'marketplace' and b.archetype = 'fixed' and b.status = 'in_progress'
          and q.is_change_order and q.quote_type = 'package')
    )
    and b.status in ('quote_sent', 'in_progress');
  v_respond_to_quote_reason := case
    when v_viewer_role <> 'customer' then 'customer_required'
    when q.id is null then 'no_open_quote'
    when b.status not in ('quote_sent', 'in_progress') then 'quote_not_actionable_in_current_state'
    when not v_can_respond_to_quote then 'quote_not_supported_for_booking_family'
    else null
  end;

  v_can_cancel_delivery := v_viewer_role = 'customer'
    and b.archetype = 'proposal'
    and b.status = 'delivery_pending'
    and b.delivery_due_at is not null
    and v_now > b.delivery_due_at + interval '48 hours';
  v_can_cancel := v_viewer_role = 'customer'
    and (
      b.status in ('pending_payment', 'requested', 'accepted', 'confirmed', 'en_route',
                   'inspecting', 'quote_sent', 'awaiting_payment', 'in_progress',
                   'completion_requested')
      or v_can_cancel_delivery
    );
  v_cancel_reason := case
    when v_viewer_role <> 'customer' then 'customer_required'
    when v_can_cancel then null
    when b.status = 'delivery_pending' then 'delivery_cancellation_window_not_open'
    else 'cancellation_not_available_in_current_state'
  end;
  v_can_provider_cancel := v_viewer_role = 'provider_owner'
    and b.status in ('requested', 'accepted', 'confirmed', 'en_route',
                     'inspecting', 'quote_sent', 'awaiting_payment');
  v_provider_cancel_reason := case
    when v_viewer_role <> 'provider_owner' then 'actual_provider_required'
    when not v_can_provider_cancel then 'provider_cancellation_not_available_in_current_state'
    else null
  end;

  v_can_start_trip := v_viewer_role = 'provider_owner'
    and b.archetype in ('inspect_quote', 'fixed')
    and b.status = 'accepted';
  v_start_trip_reason := case
    when v_viewer_role <> 'provider_owner' then 'actual_provider_required'
    when b.status <> 'accepted' then 'booking_not_accepted'
    when b.archetype not in ('inspect_quote', 'fixed') then 'start_trip_not_supported_for_booking_family'
    else null
  end;
  v_can_verify_start := v_viewer_role = 'provider_owner'
    and (
      (b.archetype in ('inspect_quote', 'fixed') and b.status = 'en_route')
      or (b.archetype = 'time_based' and b.status = 'accepted' and v_start_window_open)
      or (b.archetype = 'proposal' and b.status = 'confirmed' and v_start_window_open)
    )
    and not exists (
      select 1 from public.booking_secrets s
       where s.booking_id = b.id and s.start_attempts >= 5
    );
  v_can_verify_completion := v_viewer_role = 'provider_owner'
    and b.status = 'completion_requested'
    and not (b.archetype = 'proposal' and b.delivery_status = 'submitted')
    and not exists (
      select 1 from public.booking_secrets s
       where s.booking_id = b.id and s.end_attempts >= 5
    );
  v_can_confirm_completion := v_viewer_role = 'customer'
    and b.status = 'completion_requested'
    and not (b.archetype = 'proposal' and b.delivery_status = 'submitted');
  v_can_request_completion := v_viewer_role = 'provider_owner'
    and b.status = 'in_progress'
    and (
      b.archetype <> 'proposal'
      or b.delivery_status = 'not_applicable'
    )
    and not exists (
      select 1 from public.quotes x
       where x.booking_id = b.id and x.status in ('sent', 'approved_pending_payment')
    );
  v_can_begin_delivery := v_viewer_role = 'provider_owner'
    and b.archetype = 'proposal'
    and b.status = 'in_progress'
    and b.delivery_status = 'pending';
  v_can_submit_delivery := v_viewer_role = 'provider_owner'
    and b.archetype = 'proposal'
    and b.status = 'delivery_pending'
    and b.delivery_status in ('pending', 'revision_requested');
  v_can_accept_delivery := v_viewer_role = 'customer'
    and b.archetype = 'proposal'
    and b.status = 'completion_requested'
    and b.delivery_status = 'submitted'
    and not exists (
      select 1 from public.payment_schedule ps
       where ps.booking_id = b.id and ps.status <> 'paid'
    );
  v_accept_delivery_reason := case
    when v_viewer_role <> 'customer' then 'customer_required'
    when b.archetype <> 'proposal' or b.status <> 'completion_requested' or b.delivery_status <> 'submitted'
      then 'submitted_delivery_not_awaiting_acceptance'
    when exists (
      select 1 from public.payment_schedule ps
       where ps.booking_id = b.id and ps.status <> 'paid'
    ) then 'payment_due_before_acceptance'
    else null
  end;

  v_can_request_revision := v_viewer_role = 'customer'
    and public._feature_enabled('creator_revisions')
    and b.archetype = 'proposal'
    and b.status = 'completion_requested'
    and b.delivery_status = 'submitted'
    and b.revisions_used < b.revisions_allowed;
  v_revision_reason := case
    when v_viewer_role <> 'customer' then 'customer_required'
    when not public._feature_enabled('creator_revisions') then 'feature_off'
    when b.archetype <> 'proposal' or b.status <> 'completion_requested' or b.delivery_status <> 'submitted'
      then 'delivery_not_available_for_revision'
    when b.revisions_used >= b.revisions_allowed then 'no_revisions_remaining'
    else null
  end;
  v_can_report_payment_default := v_viewer_role = 'provider_owner'
    and b.archetype = 'proposal'
    and (
      b.status in ('confirmed', 'in_progress')
      or (b.status = 'completion_requested' and b.delivery_status = 'submitted')
    )
    and exists (
      select 1 from public.payment_schedule ps
       where ps.booking_id = b.id
         and ps.status = 'due'
         and ps.due_at <= v_now - interval '48 hours'
         and ps.reminded_at is not null
    );
  v_payment_default_reason := case
    when v_viewer_role <> 'provider_owner' then 'actual_provider_required'
    when b.archetype <> 'proposal' then 'proposal_booking_required'
    when b.status not in ('confirmed', 'in_progress', 'completion_requested') then 'proposal_not_active'
    when not v_can_report_payment_default then 'no_reminded_milestone_overdue_by_48_hours'
    else null
  end;

  select case
           when c.value ->> 'max_days_after_close' ~ '^[0-9]+$'
             then (c.value ->> 'max_days_after_close')::int
         end
    into v_dispute_days
    from public.app_config c
   where c.key = 'dispute_rules';
  select max(e.at) into v_closed_at
    from public.booking_events e
   where e.booking_id = b.id and e.to_status = 'closed';
  v_can_dispute := v_viewer_role = 'customer'
    and b.status in ('in_progress', 'delivery_pending', 'completion_requested', 'completed', 'closed')
    and (
      b.status <> 'closed'
      or coalesce(
        v_dispute_days between 1 and 3650
        and v_closed_at is not null
        and v_closed_at > v_now - make_interval(days => v_dispute_days),
        false
      )
    );
  v_dispute_reason := case
    when v_viewer_role <> 'customer' then 'customer_required'
    when b.status not in ('in_progress', 'delivery_pending', 'completion_requested', 'completed', 'closed')
      then 'dispute_not_allowed_in_current_state'
    when b.status = 'closed' and v_dispute_days not between 1 and 3650 then 'closed_dispute_window_not_configured'
    when b.status = 'closed' and (v_closed_at is null or v_closed_at <= v_now - make_interval(days => v_dispute_days))
      then 'closed_dispute_window_expired'
    else null
  end;

  select r.id into v_review_id from public.reviews r where r.booking_id = b.id limit 1;
  v_can_review := v_viewer_role = 'customer'
    and b.status in ('completed', 'closed')
    and b.total_amount is not null
    and public._paid_total(b.id) >= b.total_amount
    and v_review_id is null;
  v_review_reason := case
    when v_viewer_role <> 'customer' then 'customer_required'
    when v_review_id is not null then 'already_reviewed'
    when b.status not in ('completed', 'closed') then 'booking_not_complete'
    when b.total_amount is null or public._paid_total(b.id) < b.total_amount then 'booking_not_paid_in_app'
    else null
  end;
  select b.delivery_submitted_at + make_interval(hours => coalesce(c.deliverable_acceptance_hours, 72))
    into v_delivery_deadline
    from public.categories c
   where c.id = b.category_id
     and b.delivery_submitted_at is not null
     and b.archetype = 'proposal';

  select e.from_status::text as from_status, e.actor_id, e.note
    into v_closure_event
    from public.booking_events e
   where e.booking_id = b.id
     and e.to_status = b.status
     and b.status in ('closed', 'closed_no_work', 'declined', 'expired', 'cancelled', 'refunded')
   order by e.at desc
   limit 1;
  v_closure_reason := case
    when b.status = 'closed_no_work' and v_closure_event.note ilike 'automatically closed after %'
      then 'quote_payment_timeout'
    when b.status = 'closed_no_work' and v_closure_event.note ilike 'quote v% rejected'
      then 'quote_declined'
    when b.status = 'closed_no_work' then 'closed_without_work'
    when b.status = 'declined' then 'provider_declined'
    when b.status = 'expired' then 'request_expired'
    when b.status = 'cancelled' and v_closure_event.actor_id = b.customer_id then 'customer_cancelled'
    when b.status = 'cancelled' and v_closure_event.actor_id = b.provider_id then 'provider_cancelled'
    when b.status = 'cancelled' then 'booking_cancelled'
    when b.status in ('closed', 'refunded') then b.status::text
    else null
  end;
  v_can_pay_due := v_viewer_role = 'customer'
    and not v_stalled_awaiting_payment
    and (
      b.status = 'pending_payment'
      or (
        b.status in ('awaiting_payment', 'in_progress', 'completion_requested')
        and exists (
          select 1 from public.payment_schedule ps
           where ps.booking_id = b.id and ps.status = 'due'
        )
      )
    );
  select x.id into v_payable_quote_id
    from public.quotes x
   where x.id = b.approved_quote_id
     and x.booking_id = b.id
     and x.status = 'approved_pending_payment'
     and b.status in ('awaiting_payment', 'in_progress')
     and not v_stalled_awaiting_payment;
  v_can_pay_pending_quote := v_viewer_role = 'customer'
    and b.status in ('awaiting_payment', 'in_progress')
    and not v_stalled_awaiting_payment
    and v_payable_quote_id is not null;

  v_pay_due_reason := case
    when v_viewer_role <> 'customer' then 'customer_required'
    when v_stalled_awaiting_payment then 'stalled_payment_window_expired'
    when b.status not in ('pending_payment', 'awaiting_payment', 'in_progress', 'completion_requested')
      then 'payment_not_available_in_current_state'
    when not v_can_pay_due then 'no_due_payment'
    else null
  end;
  v_pay_pending_quote_reason := case
    when v_viewer_role <> 'customer' then 'customer_required'
    when v_stalled_awaiting_payment then 'stalled_payment_window_expired'
    when b.status not in ('awaiting_payment', 'in_progress') then 'booking_not_payable'
    when not v_can_pay_pending_quote then 'no_active_approved_quote_payment'
    else null
  end;

  return jsonb_build_object(
    'booking_id', b.id,
    'status', b.status::text,
    'viewer_role', v_viewer_role,
    'actual_party', v_actual_party,
    'server_now', v_now
  ) || jsonb_build_object(
    'can_report_no_show', v_can_report_no_show,
    'report_party', v_no_show_party,
    'no_show_opens_at', v_no_show_opens_at,
    'no_show_reason', v_no_show_reason,
    'can_manage_quotes', v_can_manage_quotes,
    'manage_quotes_reason', v_manage_quotes_reason,
    'can_respond_to_quote', v_can_respond_to_quote,
    'respond_to_quote_reason', v_respond_to_quote_reason,
    'can_cancel', v_can_cancel,
    'cancel_reason', v_cancel_reason,
    'can_cancel_delivery', v_can_cancel_delivery,
    'can_provider_cancel', v_can_provider_cancel,
    'provider_cancel_reason', v_provider_cancel_reason,
    'can_start_trip', v_can_start_trip,
    'start_trip_reason', v_start_trip_reason,
    'can_verify_start', v_can_verify_start,
    'verify_start_reason', case
      when v_viewer_role <> 'provider_owner' then 'actual_provider_required'
      when not (
        (b.archetype in ('inspect_quote', 'fixed') and b.status = 'en_route')
        or (b.archetype = 'time_based' and b.status = 'accepted' and v_start_window_open)
        or (b.archetype = 'proposal' and b.status = 'confirmed' and v_start_window_open)
      ) then coalesce(v_start_window_reason, 'start_not_available_in_current_state')
      when exists (select 1 from public.booking_secrets s where s.booking_id = b.id and s.start_attempts >= 5)
        then 'start_code_locked'
      else null end,
    'can_verify_completion', v_can_verify_completion,
    'verify_completion_reason', case
      when v_viewer_role <> 'provider_owner' then 'actual_provider_required'
      when b.status <> 'completion_requested' then 'completion_not_requested'
      when b.archetype = 'proposal' and b.delivery_status = 'submitted' then 'delivery_review_required'
      when exists (select 1 from public.booking_secrets s where s.booking_id = b.id and s.end_attempts >= 5)
        then 'completion_code_locked'
      else null end,
    'can_confirm_completion', v_can_confirm_completion,
    'confirm_completion_reason', case
      when v_viewer_role <> 'customer' then 'customer_required'
      when b.status <> 'completion_requested' then 'completion_not_requested'
      when b.archetype = 'proposal' and b.delivery_status = 'submitted' then 'accept_delivery_instead'
      else null end
  ) || jsonb_build_object(
    'can_request_completion', v_can_request_completion,
    'request_completion_reason', case
      when v_viewer_role <> 'provider_owner' then 'actual_provider_required'
      when b.status <> 'in_progress' then 'booking_not_in_progress'
      when b.archetype = 'proposal' and b.delivery_status <> 'not_applicable' then 'submit_delivery_instead'
      when exists (
        select 1 from public.quotes x where x.booking_id = b.id
          and x.status in ('sent', 'approved_pending_payment')
      ) then 'resolve_pending_quote_first'
      else null end,
    'start_opens_at', v_start_opens_at,
    'start_window_open', v_start_window_open,
    'start_window_reason', v_start_window_reason,
    'can_begin_delivery', v_can_begin_delivery,
    'begin_delivery_reason', case when v_can_begin_delivery then null else 'delivery_cannot_begin_in_current_state' end,
    'can_submit_delivery', v_can_submit_delivery,
    'submit_delivery_reason', case when v_can_submit_delivery then null else 'delivery_cannot_be_submitted_in_current_state' end,
    'can_accept_delivery', v_can_accept_delivery,
    'accept_delivery_reason', v_accept_delivery_reason,
    'delivery_review_deadline_at', v_delivery_deadline,
    'can_request_revision', v_can_request_revision,
    'revision_reason', v_revision_reason
  ) || jsonb_build_object(
    'can_report_payment_default', v_can_report_payment_default,
    'payment_default_reason', v_payment_default_reason,
    'can_dispute', v_can_dispute,
    'dispute_reason', v_dispute_reason,
    'closed_dispute_deadline_at', case
      when b.status = 'closed' and v_closed_at is not null and v_dispute_days between 1 and 3650
        then v_closed_at + make_interval(days => v_dispute_days)
      else null end,
    'can_review', v_can_review,
    'review_reason', v_review_reason,
    'review_id', case when v_viewer_role = 'customer' then v_review_id else null end,
    'closure_reason', v_closure_reason,
    'can_pay_due', v_can_pay_due,
    'pay_due_reason', v_pay_due_reason,
    'can_pay_pending_quote', v_can_pay_pending_quote,
    'pay_pending_quote_reason', v_pay_pending_quote_reason,
    'payable_quote_id', v_payable_quote_id
  );
end;
$$;

revoke all on function public.get_service_booking_ui_state(uuid) from public, anon, service_role;
grant execute on function public.get_service_booking_ui_state(uuid) to authenticated;

create or replace function public.expire_stalled_bookings()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expired int := 0;
  v_timeout_hours int := (public._home_booking_safety_config() ->> 'stalled_timeout_hours')::int;
  v_paid_visit_fee int;
  v_payment_lock_conflict boolean;
  p record;
  b public.bookings;
begin
  for b in
    select *
      from public.bookings
     where archetype = 'inspect_quote'
       and status in ('quote_sent', 'awaiting_payment')
       and updated_at < now() - make_interval(hours => v_timeout_hours)
     order by updated_at, id
     for update skip locked
  loop
    v_payment_lock_conflict := false;
    for p in
      select pay.id
        from public.payments pay
        join public.quotes q on q.id = pay.quote_id
       where pay.booking_id = b.id
         and pay.status = 'created'
         and pay.purpose::text = 'balance'
         and q.status in ('sent', 'approved_pending_payment')
       order by pay.id
    loop
      begin
        perform 1 from public.payments pay where pay.id = p.id for update nowait;
      exception when lock_not_available then
        v_payment_lock_conflict := true;
        exit;
      end;
    end loop;
    -- Leave this stale booking active; the unchanged timeout predicate retries it after the attachment releases its lock.
    if v_payment_lock_conflict then
      continue;
    end if;
    update public.payments pay
       set status = 'failed', cancel_link_pending = true
      from public.quotes q
     where pay.booking_id = b.id
       and pay.quote_id = q.id
       and pay.status = 'created'
       and pay.purpose::text = 'balance'
       and q.status in ('sent', 'approved_pending_payment');

    select coalesce(sum(greatest(pay.amount - coalesce(r.amount, 0), 0)), 0)::int
      into v_paid_visit_fee
      from public.payments pay
      left join lateral (
        select coalesce(sum(refund.amount) filter (where refund.status <> 'failed'), 0)::int as amount
          from public.refunds refund
         where refund.payment_id = pay.id
      ) r on true
     where pay.booking_id = b.id
       and pay.purpose::text = 'visit_fee'
       and pay.status = 'paid'
       and pay.razorpay_payment_id is not null
       and pay.funding_source is distinct from 'coins';
    if b.visit_fee > 0 and v_paid_visit_fee >= b.visit_fee then
      perform public._create_payout(
        b.id, b.visit_fee, b.visit_fee, now() + interval '24 hours'
      );
    end if;
    update public.quotes
       set status = 'superseded'
     where booking_id = b.id
       and status in ('sent', 'approved_pending_payment');
    perform public._set_status(
      b.id, 'closed_no_work', null,
      format('automatically closed after %s hours', v_timeout_hours)
    );
    v_expired := v_expired + 1;
  end loop;
  return v_expired;
end;
$$;

create or replace function public.record_payment_paid(p_link_id text, p_payment_id text, p_amount int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.payments;
  p2 public.payments;
  b public.bookings;
  q public.quotes;
  v_ids uuid[];
  v_required int;
  v_accept boolean;
  v_all_due boolean;
  v_any_at_booking boolean;
  v_all_base boolean;
  v_all_addon boolean;
  v_refund int;
  v_stalled_timeout_hours int := (public._home_booking_safety_config() ->> 'stalled_timeout_hours')::int;
  v_now timestamptz := now();
begin
  perform pg_advisory_xact_lock(hashtext(p_payment_id));
  if exists (select 1 from public.payments where razorpay_payment_id = p_payment_id) then
    delete from public.payment_exceptions where razorpay_payment_id = p_payment_id;
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  select * into p from public.payments where razorpay_link_id = p_link_id for update;
  if not found then
    perform public._record_payment_exception(p_link_id, p_payment_id, p_amount, 'unknown link');
    return jsonb_build_object('ok', false, 'error', 'unknown link', 'exception', true);
  end if;
  if p.razorpay_payment_id = p_payment_id then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  if p_amount is null or p_amount <= 0 then
    perform public._record_payment_exception(p_link_id, p_payment_id, p_amount, 'captured amount must be positive');
    return jsonb_build_object('ok', false, 'error', 'captured amount must be positive', 'exception', true);
  end if;
  if p.amount <> p_amount then
    if p.status = 'created' then
      update public.payments
         set status = 'failed', cancel_link_pending = false
       where id = p.id;
    end if;
    insert into public.payments (
      booking_id, quote_id, purpose, amount, status, razorpay_link_id, razorpay_payment_id, paid_at
    ) values (
      p.booking_id, p.quote_id, p.purpose, p_amount, 'paid', 'capture:' || p_payment_id, p_payment_id, now()
    ) returning * into p2;
    perform public._append_payment_capture_event(p2.id);
    v_refund := public._queue_refund(p2.id, p_amount, 'amount mismatch');
    perform public._record_payment_exception(p_link_id, p_payment_id, p_amount, 'amount mismatch');
    perform public._log_event(p.booking_id, null, 'payment ' || p_payment_id || ' amount mismatch; refund queued');
    return jsonb_build_object(
      'ok', true, 'amount_mismatch', true, 'refund', v_refund > 0,
      'refund_amount', v_refund, 'capture_payment_id', p2.id, 'exception', true
    );
  end if;
  if p.status <> 'created' or p.razorpay_payment_id is not null then
    insert into public.payments (
      booking_id, quote_id, purpose, amount, status, razorpay_link_id, razorpay_payment_id, paid_at
    ) values (
      p.booking_id, p.quote_id, p.purpose, p_amount, 'paid', 'extra-capture:' || p_payment_id, p_payment_id, now()
    ) returning * into p2;
    perform public._append_payment_capture_event(p2.id);
    v_refund := public._queue_refund(p2.id, p_amount, 'duplicate capture');
    perform public._log_event(p.booking_id, null, 'duplicate capture ' || p_payment_id || ' refunded');
    return jsonb_build_object(
      'ok', true, 'duplicate_capture', true, 'refund', v_refund > 0,
      'refund_amount', v_refund, 'capture_payment_id', p2.id
    );
  end if;
  delete from public.payment_exceptions where razorpay_payment_id = p_payment_id;
  b := public._lock_booking(p.booking_id);

  select array_agg(o.schedule_id) into v_ids from public.payment_obligations o where o.payment_id = p.id;
  if v_ids is null and p.schedule_id is not null then
    v_ids := array[p.schedule_id];
  end if;

  if v_ids is not null and b.archetype in ('proposal', 'fixed') then
    perform 1 from public.payment_schedule ps where ps.id = any (v_ids) for update;
    select coalesce(bool_and(ps.status = 'due'), false),
           coalesce(bool_or(ps.due_rule = 'at_booking'), false),
           coalesce(bool_and(ps.obligation_type in ('service', 'platform_fee')), false),
           coalesce(bool_and(ps.obligation_type = 'addon'), false)
      into v_all_due, v_any_at_booking, v_all_base, v_all_addon
      from public.payment_schedule ps
     where ps.id = any (v_ids);
    v_all_due := v_all_due
      and (select coalesce(sum(ps.amount), 0) from public.payment_schedule ps where ps.id = any (v_ids)) = p.amount;

    if b.archetype = 'proposal' then
      v_accept := p.status = 'created' and v_all_due
        and b.status not in ('expired', 'cancelled', 'declined')
        and (not v_any_at_booking or coalesce(b.payment_hold_expires_at, '-infinity') > now());
    else
      select * into q from public.quotes where id = p.quote_id for update;
      v_accept := p.status = 'created' and v_all_due and q.id is not null
        and ((b.status = 'pending_payment' and q.status = 'approved_pending_payment' and v_all_base)
          or (b.status = 'in_progress' and q.status = 'approved_pending_payment' and v_all_addon));
    end if;

    update public.payments
       set status = 'paid', razorpay_payment_id = p_payment_id, paid_at = now(), cancel_link_pending = false
     where id = p.id;
    perform public._append_payment_capture_event(p.id);
    if not v_accept then
      perform public._queue_refund(p.id, p.amount, 'stale, expired or excess scheduled payment');
      perform public._log_event(b.id, null, 'payment ' || p_payment_id || ' not owed; refund queued');
      return jsonb_build_object('ok', true, 'booking_id', b.id, 'refund', true);
    end if;

    update public.payment_schedule
       set status = 'paid', payment_id = p.id, paid_at = now(), updated_at = now()
     where id = any (v_ids);

    if b.archetype = 'proposal' then
      update public.bookings set payment_hold_expires_at = null
       where id = b.id
         and not exists (
           select 1 from public.payment_schedule
            where booking_id = b.id and due_rule = 'at_booking' and status <> 'paid'
         );
      if b.status = 'pending_payment' and not exists (
        select 1 from public.payment_schedule
         where booking_id = b.id and due_rule = 'at_booking' and status <> 'paid'
      ) then
        perform 1 from public.service_requests where id = b.service_request_id for update;
        update public.quotes set status = 'approved' where id = b.approved_quote_id;
        update public.service_requests set status = 'booked', updated_at = now() where id = b.service_request_id;
        update public.proposals set status = 'rejected', updated_at = now()
         where request_id = b.service_request_id and status = 'sent' and id <> b.proposal_id;
        update public.bookings set accepted_at = now(), payment_hold_expires_at = null where id = b.id;
        perform public._set_status(b.id, 'confirmed', null, 'advance and platform fee paid');
        begin
          perform public._queue_notification(
            b.customer_id, 'proposal_booked', b.id, 'Booking confirmed',
            'Your advance is paid and the provider is confirmed.',
            jsonb_build_object('booking_id', b.id, 'proposal_id', b.proposal_id), 'proposal-booked:' || b.id::text
          );
          perform public._queue_notification(
            b.provider_id, 'proposal_booked', b.id, 'You have a confirmed booking',
            'The customer paid the booking advance.',
            jsonb_build_object('booking_id', b.id, 'proposal_id', b.proposal_id), 'proposal-booked:' || b.id::text
          );
        exception when others then
          raise warning 'proposal booking notification skipped: %', sqlerrm;
        end;
      end if;
    elsif not exists (
      select 1 from public.payment_schedule x
       where x.booking_id = b.id and x.quote_id = q.id and x.status <> 'paid'
    ) then
      perform public._activate_quote(b.id, q.id);
      if b.status = 'pending_payment' then
        perform public._set_status(b.id, 'requested', null, 'fixed package fully paid');
        if b.recurring_schedule_id is not null and exists (
          select 1 from public.recurring_schedules r
           where r.id = b.recurring_schedule_id
             and r.acceptance_mode = 'plan'
             and r.provider_acceptance = 'accepted'
        ) then
          update public.bookings set accepted_at = now() where id = b.id;
          perform public._set_status(b.id, 'accepted', null, 'recurring plan pre-accepted');
        end if;
      else
        perform public._log_event(b.id, null, 'fixed add-on v' || q.version || ' paid');
      end if;
    end if;
    begin
      perform public._queue_notification(
        b.customer_id, 'payment_received', b.id, 'Payment received',
        'Your payment has been received and confirmed.',
        jsonb_build_object(
          'url', '/booking/' || b.id,
          'booking_id', b.id,
          'payment_id', p.id,
          'amount_paise', p.amount
        ),
        'payment-received:' || p.id::text
      );
    exception when others then
      raise warning 'payment notification skipped: %', sqlerrm;
    end;
    return jsonb_build_object('ok', true, 'booking_id', b.id, 'schedule_ids', to_jsonb(v_ids));
  end if;

  if p.status = 'created' then
    if p.purpose = 'fixed' and b.booking_origin = 'byo' and b.status = 'pending_payment' then
      select * into q from public.quotes where id = p.quote_id for update;
      if q.status = 'approved' then
        v_required := b.total_amount;
      end if;
    elsif p.purpose = 'visit_fee' and b.status = 'pending_payment' then
      v_required := b.visit_fee;
    elsif p.purpose = 'balance' and p.quote_id is not null then
      select * into q from public.quotes where id = p.quote_id for update;
      if q.status = 'approved_pending_payment' then
        v_required := public._required_total(q.total, b.visit_fee, b.platform_fee);
      end if;
    end if;
  end if;
  v_accept := v_required is not null
    and public._net_paid(b.id) + p.amount <= v_required
    and (p.purpose <> 'balance' or b.status in ('awaiting_payment', 'in_progress'))
    and not (
      p.purpose = 'balance'
      and b.archetype = 'inspect_quote'
      and b.status = 'awaiting_payment'
      and b.updated_at < v_now - make_interval(hours => v_stalled_timeout_hours)
    );
  update public.payments
     set status = 'paid', razorpay_payment_id = p_payment_id, paid_at = now(), cancel_link_pending = false
   where id = p.id;
  perform public._append_payment_capture_event(p.id);
  if not v_accept then
    perform public._queue_refund(p.id, p.amount, 'stale or excess payment');
    perform public._log_event(b.id, null, 'payment ' || p_payment_id || ' not owed; queued for refund');
    return jsonb_build_object('ok', true, 'booking_id', b.id, 'refund', true);
  end if;
  if p.purpose = 'fixed' then
    update public.bookings set accepted_at = now() where id = b.id;
    perform public._set_status(b.id, 'accepted', null, 'BYO fixed payment received');
  elsif p.purpose = 'visit_fee' then
    perform public._set_status(b.id, 'requested', null, 'visit fee paid');
  elsif public._net_paid(b.id) >= v_required then
    perform public._activate_quote(b.id, q.id);
    if b.status = 'awaiting_payment' then
      perform public._set_status(b.id, 'in_progress', null, 'balance paid');
    else
      perform public._log_event(b.id, null, 'change order v' || q.version || ' paid');
    end if;
  end if;
  begin
    perform public._queue_notification(
      b.customer_id, 'payment_received', b.id, 'Payment received',
      'Your payment has been received and confirmed.',
      jsonb_build_object(
        'url', '/booking/' || b.id,
        'booking_id', b.id,
        'payment_id', p.id,
        'amount_paise', p.amount
      ),
      'payment-received:' || p.id::text
    );
  exception when others then
    raise warning 'booking notification skipped: %', sqlerrm;
  end;
  return jsonb_build_object('ok', true, 'booking_id', b.id);
end;
$$;
