-- O32-MN01: persist the gateway submission separately from terminal refund proof.

alter table public.refunds
  add column if not exists gateway_retry_key uuid;

create or replace function public.record_refund_status(
  p_razorpay_refund_id text,
  p_status text,
  p_refund_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.refunds;
  v_refund_id uuid;
  v_event_id text;
  v_attempts int;
  v_payment uuid;
  v_booking uuid;
  v_customer uuid;
  v_amount int;
  v_processed_at timestamptz;
begin
  perform public._assert(coalesce(p_status in ('processed', 'failed'), false), 'invalid Razorpay refund status');
  perform public._assert(coalesce(p_razorpay_refund_id, '') <> '', 'Razorpay refund id is required');

  select e.refund_id
    into v_refund_id
    from public.refund_gateway_status_events e
   where e.razorpay_refund_id = p_razorpay_refund_id
   order by e.recorded_at
   limit 1;
  if v_refund_id is null then
    if p_refund_id is not null then
      v_refund_id := p_refund_id;
    else
      select x.id
        into v_refund_id
        from public.refunds x
       where x.razorpay_refund_id = p_razorpay_refund_id;
    end if;
  end if;
  perform public._assert(v_refund_id is not null, 'refund not found for Razorpay refund id');

  select * into r
    from public.refunds x
   where x.id = v_refund_id
   for update;
  perform public._assert(found, 'refund not found for Razorpay refund id');
  if p_refund_id is not null then
    perform public._assert(p_refund_id = r.id, 'refund id does not match gateway refund');
  end if;
  perform public._assert(
    r.razorpay_refund_id is null or r.razorpay_refund_id = p_razorpay_refund_id,
    'Razorpay refund id does not match the recorded submission'
  );

  insert into public.refund_gateway_status_events (razorpay_refund_id, status, refund_id)
  values (p_razorpay_refund_id, p_status, r.id)
  on conflict do nothing
  returning razorpay_refund_id into v_event_id;
  if v_event_id is null then
    if p_status = 'failed'
       and r.status = 'processing'
       and r.gateway_retry_key is null
       and (r.razorpay_refund_id is null or r.razorpay_refund_id = p_razorpay_refund_id) then
      update public.refunds
         set status = 'pending',
             razorpay_refund_id = null,
             gateway_retry_key = gen_random_uuid(),
             processing_started_at = null,
             next_attempt_at = now() + interval '5 minutes',
             last_error = 'Razorpay replayed a previously failed refund'
       where id = r.id and status = 'processing';
      update public.payments
         set status = 'refund_pending'
       where id = r.payment_id and status in ('refund_pending', 'refund_processing', 'refunded');
    end if;
    return;
  end if;

  if p_status = 'processed' then
    update public.refunds
       set status = 'refunded',
           razorpay_refund_id = p_razorpay_refund_id,
           processed_at = coalesce(processed_at, now()),
           processing_started_at = null,
           next_attempt_at = null,
           last_error = null
     where id = r.id
    returning payment_id, amount, processed_at into v_payment, v_amount, v_processed_at;
    update public.payments p
       set status = 'refunded'
     where p.id = v_payment
       and p.status in ('refund_pending', 'refund_processing', 'refunded')
       and (select coalesce(sum(x.amount), 0)
              from public.refunds x
             where x.payment_id = p.id and x.status = 'refunded') >= p.amount;
    insert into public.financial_events (
      kind, booking_id, payment_id, refund_id, amount_paise, gateway_ref, payload
    )
    select 'refund_processed', p.booking_id, p.id, r.id, r.amount, p_razorpay_refund_id,
           jsonb_build_object('status', 'processed')
      from public.payments p
     where p.id = v_payment;
    select p.booking_id, coalesce(b.customer_id, k.customer_id)
      into v_booking, v_customer
      from public.payments p
      left join public.bookings b on b.id = p.booking_id
      left join public.pack_purchases k on k.id = p.pack_purchase_id
     where p.id = v_payment;
    if v_customer is not null then
      begin
        perform public._queue_notification(
          v_customer, 'refund_completed', v_booking, 'Refund processed',
          'Your refund of ₹' || to_char(v_amount::numeric / 100, 'FM9999999990.00') || ' is complete.',
          jsonb_build_object(
            'url', case when v_booking is null then null else '/booking/' || v_booking end,
            'booking_id', v_booking,
            'payment_id', v_payment,
            'refund_id', r.id,
            'amount_paise', v_amount,
            'processed_at', v_processed_at
          ),
          'refund-completed:' || r.id::text
        );
      exception when others then
        raise warning 'refund notification skipped: %', sqlerrm;
      end;
    end if;
  else
    v_attempts := r.attempts + 1;
    update public.refunds
       set attempts = v_attempts,
           razorpay_refund_id = case when v_attempts >= 5 then p_razorpay_refund_id else null end,
           gateway_retry_key = case when v_attempts >= 5
                                    then r.gateway_retry_key
                                    else gen_random_uuid() end,
           status = case when v_attempts >= 5
                         then 'failed'::public.refund_status
                         else 'pending'::public.refund_status end,
           next_attempt_at = case when v_attempts >= 5 then null
                                  else now() + interval '5 minutes' * power(2, r.attempts) end,
           processing_started_at = null,
           processed_at = null,
           last_error = 'Razorpay reported refund failed'
     where id = r.id;
    update public.payments
       set status = 'refund_pending'
     where id = r.payment_id and status in ('refund_pending', 'refund_processing', 'refunded');
    insert into public.financial_events (
      kind, booking_id, payment_id, refund_id, amount_paise, gateway_ref, payload
    )
    select 'refund_failed', p.booking_id, p.id, r.id, r.amount, p_razorpay_refund_id,
           jsonb_build_object('status', 'failed', 'attempts', v_attempts)
      from public.payments p
     where p.id = r.payment_id;
  end if;
end;
$$;

create or replace function public.record_refund_submission(
  p_refund_id uuid,
  p_razorpay_refund_id text,
  p_status text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.refunds;
begin
  perform public._assert(p_refund_id is not null, 'refund id is required');
  perform public._assert(coalesce(p_razorpay_refund_id, '') <> '', 'Razorpay refund id is required');

  select * into r
    from public.refunds x
   where x.id = p_refund_id
   for update;
  perform public._assert(found, 'refund not found');
  if coalesce(p_status, '') <> 'processed' and exists (
    select 1
      from public.refund_gateway_status_events e
     where e.refund_id = r.id
       and e.razorpay_refund_id = p_razorpay_refund_id
       and e.status = 'failed'
  ) and (r.razorpay_refund_id is null or r.razorpay_refund_id = p_razorpay_refund_id) then
    if r.status = 'processing' then
      update public.refunds
         set status = 'pending',
             razorpay_refund_id = null,
             gateway_retry_key = gen_random_uuid(),
             processing_started_at = null,
             next_attempt_at = now() + interval '5 minutes',
             last_error = 'Razorpay replayed a previously failed refund'
       where id = r.id and status = 'processing';
      update public.payments
         set status = 'refund_pending'
       where id = r.payment_id and status in ('refund_pending', 'refund_processing', 'refunded');
    end if;
    return;
  end if;
  if r.razorpay_refund_id is not null then
    perform public._assert(
      r.razorpay_refund_id = p_razorpay_refund_id,
      'Razorpay refund id does not match the recorded submission'
    );
  else
    perform public._assert(r.status = 'processing', 'refund is not claimed for processing');
    update public.refunds
       set razorpay_refund_id = p_razorpay_refund_id
     where id = p_refund_id;
  end if;

  if p_status in ('processed', 'failed') then
    perform public.record_refund_status(p_razorpay_refund_id, p_status, p_refund_id);
  end if;
end;
$$;

create or replace function public.admin_retry_refund(p_refund_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._require_uid();
  v_payment_id uuid;
  v_payment_amount int;
  v_reserved_amount bigint;
  r public.refunds;
begin
  perform public._assert(public._is_admin(), 'admin only');
  select rf.payment_id
    into v_payment_id
    from public.refunds rf
   where rf.id = p_refund_id;
  perform public._assert(found, 'refund not found');

  select p.amount
    into v_payment_amount
    from public.payments p
   where p.id = v_payment_id
     for update;
  perform public._assert(found, 'refund payment not found');

  begin
    select rf.*
      into r
      from public.refunds rf
     where rf.id = p_refund_id
       for update nowait;
  exception
    when lock_not_available then
      raise exception using
        errcode = 'P0001',
        message = 'refund is changing; reload and retry';
  end;
  perform public._assert(
    found and r.payment_id = v_payment_id and r.status = 'failed',
    'only a failed refund can be retried'
  );
  perform public._assert(r.amount > 0, 'refund amount is invalid');

  select r.amount::bigint + coalesce(sum(sibling.amount), 0)::bigint
    into v_reserved_amount
    from public.refunds sibling
   where sibling.payment_id = v_payment_id
     and sibling.id <> r.id
     and sibling.status <> 'failed';
  perform public._assert(
    v_reserved_amount <= v_payment_amount::bigint,
    'refund capacity is no longer available; reload and review before retrying'
  );

  update public.refunds
     set status = 'pending',
         attempts = 0,
         next_attempt_at = null,
         processing_started_at = null,
         last_error = null,
         razorpay_refund_id = null, gateway_retry_key = null
   where id = r.id;
  insert into public.admin_audit_log (admin_id, action, target_id, details)
  values (
    v_uid, 'admin_retry_refund', r.id,
    jsonb_build_object('payment_id', r.payment_id, 'amount_paise', r.amount)
  );
  return jsonb_build_object('refund_id', r.id, 'status', 'pending', 'attempts', 0);
end;
$$;

revoke all on function public.record_refund_status(text, text, uuid),
  public.record_refund_submission(uuid, text, text)
from public, anon, authenticated;
grant execute on function public.record_refund_status(text, text, uuid),
  public.record_refund_submission(uuid, text, text)
to service_role;
