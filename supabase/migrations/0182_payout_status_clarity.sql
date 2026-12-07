-- Provider payout status clarity (switch payout_status_clarity, default ON; OFF = earlier generic copy).
-- Read-only presentation: no change to claim, transfer, retry or money logic. The state is derived from the
-- same gate the claim job uses (0060b claim_due_transfers) and the retry outcome (0088b fail_transfer).
-- The server never returns last_error or secrets. Rail readiness comes from app_config key 'payout_rail_status',
-- which release-payouts writes on every run from env presence only ({enabled, route_enabled, checked_at}).

insert into public.feature_flags (key, enabled, label, description, group_name, sort_order)
values (
  'payout_status_clarity',
  true,
  'Clear payout status',
  'Show each provider payout as on hold, processing, transferred or needing action, with hold date, account state and amount breakdown. Off keeps the earlier generic payout text.',
  'Payments',
  71
)
on conflict (key) do nothing;

create or replace function public.get_my_payout_statuses(p_payout_ids uuid[])
returns table (
  payout_id uuid,
  payout_state text,
  state_at timestamptz,
  hold_until timestamptz,
  failed_attempts int,
  transferred_amount int,
  reversed_amount int,
  recovered_amount int,
  utr text
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_rail jsonb;
  v_payouts_on boolean;
  v_route_on boolean;
  v_any_success boolean;
begin
  perform public._assert(v_uid is not null, 'sign in required');
  perform public._assert(
    p_payout_ids is not null and cardinality(p_payout_ids) <= 500,
    'invalid payout list'
  );

  -- Missing or malformed flags stay null (unknown). Unknown counts as off only if no transfer has ever succeeded.
  select value into v_rail from public.app_config where key = 'payout_rail_status';
  v_payouts_on := case when v_rail->>'enabled' in ('true', 'false') then (v_rail->>'enabled')::boolean end;
  v_route_on := case when v_rail->>'route_enabled' in ('true', 'false') then (v_rail->>'route_enabled')::boolean end;
  select exists (select 1 from public.payout_transfers where transferred_at is not null) into v_any_success;

  return query
  with scoped as (
    select po.id,
           po.status,
           po.release_after,
           po.transferred_at,
           po.provider_id,
           po.payee_id,
           coalesce(po.provider_id, po.payee_id) as account_owner_id,
           b.status as booking_status
      from public.payouts po
      left join public.bookings b on b.id = po.booking_id
     where po.id = any (p_payout_ids)
       and (
         po.provider_id = v_uid
         or (po.payee_id = v_uid and public._feature_enabled('provider_earnings_statement'))
       )
  ),
  transfers as (
    select t.id,
           t.payout_id,
           t.status,
           t.amount,
           t.attempts,
           t.next_attempt_at,
           t.release_after,
           t.transferred_at,
           t.processing_started_at,
           t.last_error,
           t.utr,
           t.reversed_amount,
           t.recovered_amount,
           coalesce(
             (coalesce(t.rail, 'route') = 'route'
               and coalesce(pr.razorpay_account_id, pa.razorpay_account_id) is not null
               and (s.provider_id is not null or pa.activation_status = 'activated'))
             or
             (t.rail = 'payouts' and pa.fund_account_id is not null
               and ((s.provider_id is not null and pr.kyc_status = 'verified')
                 or (s.payee_id is not null and pa.activation_status = 'activated'))),
             false
           ) as gate_ready,
           case when coalesce(t.rail, 'route') = 'route' then v_route_on else v_payouts_on end as rail_on
      from scoped s
      join public.payout_transfers t on t.payout_id = s.id
      left join public.providers pr on pr.id = s.provider_id
      left join public.provider_payout_accounts pa on pa.provider_id = s.account_owner_id
  ),
  agg as (
    select tr.payout_id,
           count(*) filter (where tr.status = 'pending') as n_pending,
           count(*) filter (where tr.status = 'processing') as n_processing,
           count(*) filter (where tr.status = 'pending' and tr.attempts > 0) as n_retry,
           count(*) filter (
             where tr.status = 'pending' and tr.gate_ready and tr.release_after <= now()
               and (tr.rail_on is false or (tr.rail_on is null and not v_any_success))
           ) as n_rail_off,
           count(*) filter (
             where tr.status = 'pending' and tr.gate_ready and tr.release_after <= now()
               and tr.rail_on is null and v_any_success
           ) as n_rail_unknown,
           count(*) filter (where tr.status = 'pending' and not tr.gate_ready) as n_no_account,
           max(tr.attempts) filter (where tr.status = 'pending') as failed_attempts,
           max(tr.release_after) filter (where tr.status = 'pending') as max_transfer_release,
           min(tr.next_attempt_at) filter (where tr.status = 'pending' and tr.attempts > 0) as next_attempt,
           max(tr.processing_started_at) filter (where tr.status = 'processing') as processing_since,
           max(tr.transferred_at) filter (where tr.status = 'transferred') as last_transferred_at,
           coalesce(sum(tr.amount) filter (where tr.status = 'transferred'), 0)::int as transferred_amount,
           coalesce(sum(tr.reversed_amount), 0)::int as reversed_amount,
           coalesce(sum(tr.recovered_amount), 0)::int as recovered_amount,
           string_agg(distinct tr.utr, ', ') filter (where tr.utr is not null) as utr
      from transfers tr
     group by tr.payout_id
  ),
  base as (
    select s.id as payout_id,
           s.status as po_status,
           s.booking_status,
           s.transferred_at as po_transferred_at,
           greatest(s.release_after, coalesce(a.max_transfer_release, s.release_after)) as hold_until,
           coalesce(a.n_pending, 0) as n_pending,
           coalesce(a.n_processing, 0) as n_processing,
           coalesce(a.n_retry, 0) as n_retry,
           coalesce(a.n_rail_off, 0) as n_rail_off,
           coalesce(a.n_rail_unknown, 0) as n_rail_unknown,
           coalesce(a.n_no_account, 0) as n_no_account,
           a.failed_attempts,
           a.next_attempt,
           a.processing_since,
           a.last_transferred_at,
           coalesce(a.transferred_amount, 0) as transferred_amount,
           coalesce(a.reversed_amount, 0) as reversed_amount,
           coalesce(a.recovered_amount, 0) as recovered_amount,
           a.utr
      from scoped s
      left join agg a on a.payout_id = s.id
  ),
  classified as (
    select b.*,
           case
             when b.po_status = 'demo' then 'demo'
             when b.po_status = 'transferred' then 'transferred'
             when b.po_status = 'reversed' then 'reversed'
             when b.po_status = 'partially_reversed' then 'partially_reversed'
             when b.po_status = 'failed' then 'failed'
             when b.po_status = 'frozen' or b.booking_status = 'disputed' then 'dispute_hold'
             when b.n_processing > 0 or b.n_rail_unknown > 0 then 'processing'
             when b.po_status = 'pending' and b.hold_until > now() then 'on_hold'
             when b.po_status = 'pending' and b.n_no_account > 0 then 'needs_account'
             when b.n_rail_off > 0 then 'rail_not_enabled'
             when b.n_retry > 0 then 'retrying'
             when b.transferred_amount > 0 and b.n_pending > 0 then 'partially_transferred'
             when b.po_status = 'pending' then 'queued'
             else 'unknown'
           end as state
      from base b
  )
  select c.payout_id,
         c.state,
         case c.state
           when 'on_hold' then c.hold_until
           when 'processing' then c.processing_since
           when 'retrying' then c.next_attempt
           when 'rail_not_enabled' then c.next_attempt
           when 'transferred' then coalesce(c.po_transferred_at, c.last_transferred_at)
           when 'partially_transferred' then c.last_transferred_at
           else null
         end::timestamptz,
         c.hold_until,
         c.failed_attempts,
         c.transferred_amount,
         c.reversed_amount,
         c.recovered_amount,
         c.utr
    from classified c;
end;
$$;

revoke all on function public.get_my_payout_statuses(uuid[]) from public, anon, service_role;
grant execute on function public.get_my_payout_statuses(uuid[]) to authenticated;
