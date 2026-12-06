-- WP-CX10b (oorva_cx_admin): admin queue counts and bounded list paging.
--
-- Read-only and backward compatible. Forward-only; no data is written.
--   * admin_dashboard: two additive totals keys, documents_pending and shop_approvals_pending.
--   * admin_list_providers / admin_list_document_queue / admin_list_audit / admin_list_stuck_money /
--     admin_list_problem_payouts / admin_rfq_dashboard: new trailing p_limit / p_offset parameters.
--     Calling with the previous arguments (or none) behaves as before: NULL p_limit keeps today's cap
--     (providers 300, document queue 100, audit 100, stuck money and problem payouts unbounded, RFQ dashboard 20).
--     A non-NULL p_limit returns one deterministic page; the money lists and the RFQ dashboard put failed, stale or
--     needs-attention rows first in that mode.
--   * Admin guards (public._is_admin()), security definer, search_path and grants are unchanged.
--
-- Postgres treats a signature with extra defaulted parameters as a new overload, so each changed function drops its old
-- signature first. Callers that name only the old arguments (PostgREST/RPC) resolve to the new single function.
--
-- Rollback (forward-only fix): drop the six changed signatures below plus nothing else, then re-run the previous
-- definitions: admin_dashboard from 0142_o30_cm07_oorva.sql (create or replace), admin_list_providers and
-- admin_list_document_queue from 0140_o38_id01_oorva.sql, admin_list_stuck_money and admin_list_problem_payouts from
-- 0139_o32_mn08_oorva.sql, admin_list_audit from 0086_o3_admin_money_visibility.sql and admin_rfq_dashboard from
-- 0130_o19_mk06_oorva.sql, each with its own revoke/grant lines. The new JSON keys are ignored by old clients.

-- No transaction-control statements: the migration runner owns the transaction. Every changed function drops its
-- new signature before creating it, so the file can be applied again (dry run then real apply, or an already-applied
-- database) without "function already exists" errors.

create or replace function public.admin_dashboard(p_days int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_days int := least(greatest(coalesce(p_days, 30), 1), 180);
  v_from timestamptz;
  v_totals jsonb;
  v_daily jsonb;
  v_top jsonb;
  v_status jsonb;
begin
  perform public._assert(public._is_admin(), 'admin only');
  v_from := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' - make_interval(days => v_days - 1);

  select jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'customers', (select count(*) from public.profiles where role_customer),
    'providers', (select count(*) from public.providers),
    'providers_verified', (select count(*) from public.providers where kyc_status = 'verified' and not suspended),
    'providers_online', (select count(*) from public.providers where is_online and not suspended),
    'providers_pending', (select count(*) from public.providers
                           where admin_review_status in ('pending', 'needs_clarification') and submitted_at is not null),
    'creators', (select count(distinct ps.provider_id) from public.provider_services ps
                   join public.categories c on c.id = ps.category_id where c.archetype = 'proposal' and ps.active),
    'bookings', (select count(*) from public.bookings),
    'bookings_active', (select count(*) from public.bookings where status not in
                          ('completed', 'closed', 'closed_no_work', 'declined', 'expired', 'cancelled', 'refunded')),
    'disputes_open', (select count(*) from public.bookings where status = 'disputed'),
    'gmv_paise', (select coalesce(sum(amount), 0) from public.payments where status = 'paid'),
    'gmv_period_paise', (select coalesce(sum(amount), 0) from public.payments where status = 'paid' and coalesce(paid_at, created_at) >= v_from),
    'platform_fees_paise', (select coalesce(sum(amount), 0) from public.payments where status = 'paid' and purpose = 'platform_fee'),
    'requests_open', (select count(*) from public.service_requests where status = 'open' and expires_at > now()),
    'support_open', (select count(*) from public.support_threads where status = 'open'),
    'support_unread', (select coalesce(sum(admin_unread), 0) from public.support_threads),
    'documents_pending', (select count(*) from public.provider_documents where status = 'pending'),
    'shop_approvals_pending', (select count(*) from public.shops where status in ('submitted', 'under_review'))
  ) into v_totals;

  select coalesce(jsonb_agg(jsonb_build_object(
           'day', to_char(d, 'YYYY-MM-DD'),
           'signups', (select count(*) from public.profiles p where p.created_at >= d and p.created_at < d + interval '1 day'),
           'bookings', (select count(*) from public.bookings b where b.created_at >= d and b.created_at < d + interval '1 day'),
           'requests', (select count(*) from public.service_requests r where r.created_at >= d and r.created_at < d + interval '1 day'),
           'paid_paise', (select coalesce(sum(amount), 0) from public.payments pm
                           where pm.status = 'paid' and coalesce(pm.paid_at, pm.created_at) >= d and coalesce(pm.paid_at, pm.created_at) < d + interval '1 day')
         ) order by d), '[]'::jsonb)
    into v_daily
    from generate_series(v_from, v_from + make_interval(days => v_days - 1), interval '1 day') d;

  select coalesce(jsonb_agg(x order by x.bookings desc), '[]'::jsonb) into v_top from (
    select c.name, c.archetype, count(*)::int as bookings
      from public.bookings b join public.categories c on c.id = b.category_id
     where b.created_at >= v_from
     group by c.name, c.archetype
     order by count(*) desc
     limit 5
  ) x;

  select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) into v_status from (
    select status::text, count(*)::int n from public.bookings where created_at >= v_from group by status
  ) s;

  return jsonb_build_object('days', v_days, 'totals', v_totals, 'daily', v_daily, 'top_categories', v_top, 'status', v_status);
end;
$$;

drop function if exists public.admin_list_providers(text, text);
drop function if exists public.admin_list_providers(text, text, int, int);

create function public.admin_list_providers(
  p_filter text default 'all', p_search text default null, p_limit int default null, p_offset int default 0
)
returns table (
  id uuid, full_name text, phone text, city text, kyc_status text, admin_review_status text,
  has_payout_account boolean, suspended boolean, paused boolean, is_online boolean,
  rating_avg numeric, rating_count int, jobs_completed int, is_creator boolean, categories text[],
  submitted_at timestamptz, created_at timestamptz, go_live jsonb, review_note text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_q text := nullif(lower(trim(coalesce(p_search, ''))), '');
  v_limit int := case when p_limit is null then 300 else least(greatest(p_limit, 1), 500) end;
  v_offset int := greatest(coalesce(p_offset, 0), 0);
begin
  perform public._assert(public._is_admin(), 'admin only');
  return query
  select * from (
    select p.id, pr.full_name, u.phone::text, p.city, p.kyc_status::text,
           p.admin_review_status,
           p.razorpay_account_id is not null
             or exists (select 1 from public.provider_payout_accounts pa where pa.provider_id = p.id),
           p.suspended, coalesce(p.paused, false), p.is_online,
           p.rating_avg, p.rating_count, p.jobs_completed,
           exists (select 1 from public.provider_services ps join public.categories c on c.id = ps.category_id
                    where ps.provider_id = p.id and ps.active and c.archetype = 'proposal') as is_creator,
           coalesce((select array_agg(c.name order by c.name) from public.provider_services ps
                       join public.categories c on c.id = ps.category_id where ps.provider_id = p.id and ps.active), '{}') as categories,
           p.submitted_at, p.created_at, public._provider_go_live(p.id), p.review_note
      from public.providers p
      join public.profiles pr on pr.id = p.id
      left join auth.users u on u.id = p.id
  ) x
  where (coalesce(p_filter, 'all') = 'all'
         or (p_filter = 'creators' and x.is_creator)
         or (p_filter = 'pending' and x.admin_review_status in ('pending', 'needs_clarification')
             and x.submitted_at is not null)
         or (p_filter = 'suspended' and x.suspended))
    and (v_q is null or lower(coalesce(x.full_name, '')) like '%' || v_q || '%' or coalesce(x.phone, '') like '%' || v_q || '%'
         or lower(coalesce(x.city, '')) like '%' || v_q || '%')
  order by x.created_at desc, x.id
  limit v_limit offset v_offset;
end;
$$;

revoke execute on function public.admin_list_providers(text, text, int, int) from public, anon;
grant execute on function public.admin_list_providers(text, text, int, int) to authenticated;

drop function if exists public.admin_list_document_queue(int);
drop function if exists public.admin_list_document_queue(int, int);

create function public.admin_list_document_queue(p_limit int default 100, p_offset int default 0)
returns table (
  document_id uuid, provider_id uuid, provider_name text, doc_type text, category_id uuid,
  category_name text, file_path text, expires_on date, created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public._assert(public._is_admin(), 'admin only');
  return query
    select d.id, d.provider_id, pf.full_name, d.doc_type, d.category_id,
           case when d.category_id is null then 'General' else c.name end,
           d.file_path, d.expires_on, d.created_at
      from public.provider_documents d
      join public.profiles pf on pf.id = d.provider_id
      left join public.categories c on c.id = d.category_id
     where d.status = 'pending'
     order by d.created_at, d.id
     limit least(greatest(coalesce(p_limit, 100), 1), 500)
    offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

revoke execute on function public.admin_list_document_queue(int, int) from public, anon;
grant execute on function public.admin_list_document_queue(int, int) to authenticated;

drop function if exists public.admin_list_stuck_money();
drop function if exists public.admin_list_stuck_money(int, int);

create function public.admin_list_stuck_money(p_limit int default null, p_offset int default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit int := case when p_limit is null then null else least(greatest(p_limit, 1), 500) end;
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_refunds jsonb;
  v_transfers jsonb;
begin
  perform public._assert(public._is_admin(), 'admin only');
  select coalesce(jsonb_agg(x.entry order by x.rk, x.created_at desc, x.id), '[]'::jsonb)
    into v_refunds
    from (
      select r.id, r.created_at,
             case when v_limit is null or r.status = 'failed' then 0 else 1 end as rk,
             jsonb_build_object(
               'refund_id', r.id, 'payment_id', p.id, 'booking_id', p.booking_id,
               'sports_booking_id', p.sports_booking_id, 'pack_purchase_id', p.pack_purchase_id,
               'amount', r.amount, 'status', r.status, 'attempts', r.attempts,
               'last_error', r.last_error, 'created_at', r.created_at,
               'processing_started_at', r.processing_started_at
             ) as entry
        from public.refunds r
        join public.payments p on p.id = r.payment_id
       where r.status = 'failed'
          or (r.status = 'processing'
              and r.processing_started_at <= now() - interval '30 minutes')
       order by case when v_limit is null or r.status = 'failed' then 0 else 1 end, r.created_at desc, r.id
       limit v_limit offset v_offset
    ) x;

  select coalesce(jsonb_agg(x.entry order by x.rk, x.created_at desc, x.id), '[]'::jsonb)
    into v_transfers
    from (
      select t.id, t.created_at,
             case when v_limit is null or t.status = 'failed' then 0 else 1 end as rk,
             jsonb_build_object(
               'transfer_id', t.id, 'payout_id', t.payout_id, 'booking_id', po.booking_id,
               'sports_booking_id', po.sports_booking_id, 'pack_purchase_id', source_payment.pack_purchase_id,
               'amount', t.amount, 'status', t.status, 'attempts', t.attempts,
               'last_error', t.last_error, 'created_at', t.created_at,
               'processing_started_at', t.processing_started_at, 'rail', t.rail,
               'gateway_status', t.gateway_status
             ) as entry
        from public.payout_transfers t
        join public.payouts po on po.id = t.payout_id
        left join public.payments source_payment on source_payment.id = t.source_payment_id
       where t.status in ('failed', 'processing')
       order by case when v_limit is null or t.status = 'failed' then 0 else 1 end, t.created_at desc, t.id
       limit v_limit offset v_offset
    ) x;
  return jsonb_build_object('refunds', v_refunds, 'transfers', v_transfers);
end;
$$;

drop function if exists public.admin_list_problem_payouts();
drop function if exists public.admin_list_problem_payouts(int, int);

create function public.admin_list_problem_payouts(p_limit int default null, p_offset int default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit int := case when p_limit is null then null else least(greatest(p_limit, 1), 500) end;
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_payouts jsonb;
begin
  perform public._assert(public._is_admin(), 'admin only');
  with page as (
    select po.*,
           case when v_limit is null or po.status = 'failed' then 0 else 1 end as rk
      from public.payouts po
     where po.status = 'failed'
        or exists (
          select 1
            from public.payout_transfers t
           where t.payout_id = po.id
             and (
               t.last_error is not null
               or (t.status = 'processing'
                   and t.processing_started_at <= now() - interval '30 minutes')
             )
        )
     order by case when v_limit is null or po.status = 'failed' then 0 else 1 end, po.created_at desc, po.id
     limit v_limit offset v_offset
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', po.id,
      'booking_id', po.booking_id,
      'sports_booking_id', po.sports_booking_id,
      'provider_id', po.provider_id,
      'payee_id', po.payee_id,
      'provider_name', coalesce(provider.full_name, payee.full_name),
      'gross', po.gross,
      'commission', po.commission,
      'amount', po.amount,
      'status', po.status,
      'release_after', po.release_after,
      'transferred_at', po.transferred_at,
      'transfers', coalesce(tx.transfers, '[]'::jsonb)
    ) order by po.rk, po.created_at desc, po.id
  ), '[]'::jsonb)
    into v_payouts
    from page po
    left join public.profiles provider on provider.id = po.provider_id
    left join public.profiles payee on payee.id = po.payee_id
    left join lateral (
      select jsonb_agg(
        jsonb_build_object(
          'id', t.id,
          'booking_id', po.booking_id,
          'sports_booking_id', po.sports_booking_id,
          'pack_purchase_id', source_payment.pack_purchase_id,
          'status', t.status,
          'last_error', t.last_error,
          'attempts', t.attempts,
          'amount', t.amount,
          'rail', t.rail,
          'gateway_status', t.gateway_status,
          'processing_started_at', t.processing_started_at,
          'created_at', t.created_at
        ) order by t.created_at, t.id
      ) as transfers
        from public.payout_transfers t
        left join public.payments source_payment on source_payment.id = t.source_payment_id
       where t.payout_id = po.id
    ) tx on true;
  return jsonb_build_object('payouts', v_payouts);
end;
$$;

revoke all on function public.admin_list_stuck_money(int, int), public.admin_list_problem_payouts(int, int)
from public, anon;
grant execute on function public.admin_list_stuck_money(int, int), public.admin_list_problem_payouts(int, int)
to authenticated;

drop function if exists public.admin_list_audit(uuid, int);
drop function if exists public.admin_list_audit(uuid, int, int);

create function public.admin_list_audit(p_target uuid default null, p_limit int default 100, p_offset int default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_entries jsonb;
begin
  perform public._assert(public._is_admin(), 'admin only');
  perform public._assert(p_limit is not null and p_limit between 1 and 500, 'limit must be between 1 and 500');
  perform public._assert(p_offset is not null and p_offset >= 0, 'offset must not be negative');
  select coalesce(jsonb_agg(row_data.entry order by row_data.audit_at desc, row_data.audit_id desc), '[]'::jsonb)
    into v_entries
    from (
      select
        l.id as audit_id,
        l.at as audit_at,
        jsonb_build_object(
          'id', l.id::text,
          'admin_id', l.admin_id,
          'admin_name', coalesce(nullif(btrim(p.full_name), ''), 'Admin ' || left(l.admin_id::text, 8)),
          'action', l.action,
          'target_id', l.target_id,
          'details', l.details,
          'created_at', l.at
        ) as entry
        from public.admin_audit_log l
        left join public.profiles p on p.id = l.admin_id
       where p_target is null
          or l.target_id = p_target
       order by l.at desc, l.id desc
       limit p_limit offset p_offset
    ) row_data;
  return v_entries;
end;
$$;

revoke all on function public.admin_list_audit(uuid, int, int) from public, anon;
grant execute on function public.admin_list_audit(uuid, int, int) to authenticated;

drop function if exists public.admin_rfq_dashboard();
drop function if exists public.admin_rfq_dashboard(int, int);

create function public.admin_rfq_dashboard(p_limit int default null, p_offset int default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit int := case when p_limit is null then 20 else least(greatest(p_limit, 1), 500) end;
  v_offset int := greatest(coalesce(p_offset, 0), 0);
begin
  perform public._assert(public._is_admin(), 'admin only');
  return (
    with per_rfq as (
      select r.id, r.title, r.city, r.status, r.expires_at, r.created_at,
             (select count(*)::int from public.supplier_quotes q
               where q.rfq_id = r.id and q.status in ('sent', 'selected', 'rejected', 'expired')) as quote_count,
             (select min(q.created_at) from public.supplier_quotes q where q.rfq_id = r.id) as first_response_at
        from public.rfqs r
    ),
    recent as (
      select id, title, city, status, expires_at, created_at, quote_count,
             case when p_limit is not null and status = 'open'
                   and (quote_count = 0 or expires_at <= now()) then 0 else 1 end as rk
        from per_rfq
       order by case when p_limit is not null and status = 'open'
                      and (quote_count = 0 or expires_at <= now()) then 0 else 1 end, created_at desc, id
       limit v_limit offset v_offset
    )
    select jsonb_build_object(
      'open_rfqs', (select count(*) from per_rfq where status = 'open' and expires_at > now()),
      'total_rfqs', (select count(*) from per_rfq),
      'total_quotes', (select coalesce(sum(quote_count), 0) from per_rfq),
      'average_quotes_per_rfq', (select coalesce(round(avg(quote_count)::numeric, 1), 0) from per_rfq),
      'average_response_minutes', (
        select coalesce(round(avg(extract(epoch from (first_response_at - created_at)) / 60.0)::numeric, 1), 0)
          from per_rfq where first_response_at is not null
      ),
      'recent_rfqs', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', id, 'title', title, 'city', city, 'status', status, 'expires_at', expires_at,
          'created_at', created_at, 'quote_count', quote_count
        ) order by rk, created_at desc, id) from recent
      ), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function public.admin_rfq_dashboard(int, int) from public, anon;
grant execute on function public.admin_rfq_dashboard(int, int) to authenticated;
