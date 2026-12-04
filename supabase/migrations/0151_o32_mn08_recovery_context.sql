create or replace function public.admin_get_booking(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v jsonb;
begin
  perform public._assert(public._is_admin(), 'admin only');
  select jsonb_build_object(
    'booking', to_jsonb(b) - 'service_window',
    'category', c.name,
    'customer', jsonb_build_object('id', b.customer_id, 'name', cp.full_name, 'phone', cu.phone),
    'provider', jsonb_build_object('id', b.provider_id, 'name', pp.full_name, 'phone', pu.phone),
    'address', (
      select jsonb_build_object('line1', a.line1, 'city', a.city)
        from public.addresses a
       where a.id = b.address_id
    ),
    'events', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'at', e.at,
          'from', e.from_status,
          'to', e.to_status,
          'note', e.note,
          'actor_id', e.actor_id,
          'actor_role', case
            when e.actor_id is null then 'system'
            when e.actor_id = b.customer_id then 'customer'
            when e.actor_id = b.provider_id then 'provider'
            when exists (select 1 from public.admins a where a.user_id = e.actor_id) then 'admin'
            else 'system'
          end
        ) order by e.at, e.id
      )
        from public.booking_events e
       where e.booking_id = b.id
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', pm.id,
          'purpose', pm.purpose,
          'amount', pm.amount,
          'status', pm.status,
          'paid_at', pm.paid_at,
          'gateway_id', pm.razorpay_payment_id,
          'funding_source', pm.funding_source
        ) order by pm.created_at, pm.id
      )
        from public.payments pm
       where pm.booking_id = b.id
    ), '[]'::jsonb),
    'refunds', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'payment_id', r.payment_id,
          'amount', r.amount,
          'status', r.status,
          'attempts', r.attempts,
          'last_error', r.last_error,
          'created_at', r.created_at
        ) order by r.created_at, r.id
      )
        from public.refunds r
        join public.payments pm on pm.id = r.payment_id
       where pm.booking_id = b.id
    ), '[]'::jsonb),
    'payouts', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', po.id,
          'gross', po.gross,
          'commission', po.commission,
          'amount', po.amount,
          'status', po.status,
          'release_after', po.release_after,
          'transferred_at', po.transferred_at
        ) order by po.created_at, po.id
      )
        from public.payouts po
       where po.booking_id = b.id
    ), '[]'::jsonb),
    'transfers', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', t.id,
          'payout_id', t.payout_id,
          'status', t.status,
          'last_error', t.last_error,
          'attempts', t.attempts,
          'amount', t.amount,
          'rail', t.rail,
          'gateway_status', t.gateway_status,
          'transferred_at', t.transferred_at
        ) order by t.created_at, t.id
      )
        from public.payout_transfers t
        join public.payouts po on po.id = t.payout_id
       where po.booking_id = b.id
    ), '[]'::jsonb),
    'reversals', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'payout_transfer_id', r.payout_transfer_id,
          'amount', r.amount,
          'rail', r.rail,
          'status', r.status,
          'attempts', r.attempts,
          'last_error', r.last_error,
          'created_at', r.created_at,
          'completed_at', r.completed_at
        ) order by r.created_at, r.id
      )
        from public.payout_transfer_reversals r
        join public.payout_transfers t on t.id = r.payout_transfer_id
        join public.payouts po on po.id = t.payout_id
       where po.booking_id = b.id
    ), '[]'::jsonb),
    'receivables', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'provider_id', r.provider_id,
          'amount', r.amount,
          'recovered', r.recovered,
          'reason', r.reason,
          'status', r.status,
          'created_at', r.created_at,
          'recoveries', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'id', rr.id,
                'receivable_id', rr.receivable_id,
                'payout_transfer_id', rr.payout_transfer_id,
                'payout_id', t.payout_id,
                'amount', rr.amount,
                'at', rr.at,
                'payout_status', po.status,
                'transfer_status', t.status
              ) order by rr.at, rr.id
            )
              from public.provider_receivable_recoveries rr
              join public.payout_transfers t on t.id = rr.payout_transfer_id
              join public.payouts po on po.id = t.payout_id
             where rr.receivable_id = r.id
          ), '[]'::jsonb)
        ) order by r.created_at, r.id
      )
        from public.provider_receivables r
       where r.booking_id = b.id
    ), '[]'::jsonb)
  ) into v
    from public.bookings b
    join public.categories c on c.id = b.category_id
    left join public.profiles cp on cp.id = b.customer_id
    left join auth.users cu on cu.id = b.customer_id
    left join public.profiles pp on pp.id = b.provider_id
    left join auth.users pu on pu.id = b.provider_id
   where b.id = p_booking_id;
  perform public._assert(v is not null, 'booking not found');
  return v;
end;
$$;
