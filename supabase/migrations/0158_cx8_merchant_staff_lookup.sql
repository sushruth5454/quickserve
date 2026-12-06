-- WP-CX8 (E-07): add business staff by phone number instead of a typed user UUID.
--
-- Forward-only. Adds one table and one RPC; it does not insert, update or flip any feature_flags row.
-- Rollback note (manual, only if ever needed): drop function public.add_business_member_by_phone(uuid, text, text);
-- drop table public.business_member_phone_attempts; the UUID path (add_business_member) is untouched and keeps working.
--
-- Security design:
--  * Every authorisation and switch check runs BEFORE the phone is looked up, so a caller who may not manage
--    the business learns nothing about whether a number has an account (no user-enumeration oracle).
--  * The phone is resolved to a user only inside this function; no user id or profile data is returned.
--    The result is one generic status: added | already_member | no_account.
--  * Authorisation reuses add_business_member exactly: merchant_staff flag, owner only (_acts_for), role
--    manager|staff, business owner must exist. The member upsert is the same statement.
--  * Server-side switch: oorva_cx_merchant (and its parent chain) through _oorva_feature_enabled.
--  * Abuse control: at most 20 lookups per actor per hour, recorded in business_member_phone_attempts
--    (no phone is stored). The same table is the audit trail of who added whom and when.

create table if not exists public.business_member_phone_attempts (
  id bigint generated always as identity primary key,
  actor_id uuid not null references public.profiles (id) on delete cascade,
  owner_id uuid not null,
  member_id uuid references public.profiles (id) on delete set null,
  outcome text not null check (outcome in ('added', 'already_member', 'no_account')),
  attempted_at timestamptz not null default now()
);
create index if not exists business_member_phone_attempts_actor_idx
  on public.business_member_phone_attempts (actor_id, attempted_at desc);

alter table public.business_member_phone_attempts enable row level security;
revoke all on public.business_member_phone_attempts from public, anon, authenticated;

create or replace function public.add_business_member_by_phone(p_owner_id uuid, p_phone text, p_role text)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := public._require_uid();
  v_digits text;
  v_member uuid;
  v_existing public.business_members;
  v_outcome text;
begin
  perform public._assert(public._oorva_feature_enabled('oorva_cx_merchant'), 'adding staff by phone is unavailable');
  perform public._assert(public._feature_enabled('merchant_staff'), 'merchant staff is disabled');
  perform public._assert(public._acts_for(p_owner_id, 'owner'), 'owner only');
  perform public._assert(p_role in ('manager', 'staff'), 'staff role must be manager or staff');
  perform public._assert(
    exists (select 1 from public.providers p where p.id = p_owner_id)
    or exists (select 1 from public.shops s where s.owner_id = p_owner_id)
    or exists (select 1 from public.sports_venues v where v.owner_id = p_owner_id),
    'business owner not found'
  );

  -- Same rules as normalizeIndianPhone in the app: 10 digits [6-9]xxxxxxxxx, or 91 followed by those 10 digits.
  v_digits := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  if v_digits ~ '^[6-9][0-9]{9}$' then
    v_digits := '91' || v_digits;
  end if;
  perform public._assert(v_digits ~ '^91[6-9][0-9]{9}$', 'enter a valid 10-digit Indian mobile number');

  delete from public.business_member_phone_attempts
   where actor_id = v_uid and attempted_at < now() - interval '90 days';
  perform public._assert(
    (select count(*) from public.business_member_phone_attempts
      where actor_id = v_uid and attempted_at > now() - interval '1 hour') < 20,
    'too many attempts, try again later'
  );

  select pr.id into v_member
    from auth.users u
    join public.profiles pr on pr.id = u.id
   where regexp_replace(coalesce(u.phone, ''), '\D', '', 'g') = v_digits
   limit 1;

  if v_member is null then
    v_outcome := 'no_account';
  else
    perform public._assert(v_member <> p_owner_id, 'member must be a different existing user');
    select * into v_existing
      from public.business_members bm
     where bm.owner_id = p_owner_id and bm.member_id = v_member;
    if found and v_existing.active and v_existing.role = p_role then
      v_outcome := 'already_member';
    else
      insert into public.business_members (owner_id, member_id, role, active, invited_at)
      values (p_owner_id, v_member, p_role, true, now())
      on conflict (owner_id, member_id) do update
        set role = excluded.role, active = true, invited_at = now();
      v_outcome := 'added';
    end if;
  end if;

  insert into public.business_member_phone_attempts (actor_id, owner_id, member_id, outcome)
  values (v_uid, p_owner_id, v_member, v_outcome);
  return v_outcome;
end;
$$;

revoke execute on function public.add_business_member_by_phone(uuid, text, text) from public, anon;
grant execute on function public.add_business_member_by_phone(uuid, text, text) to authenticated;
