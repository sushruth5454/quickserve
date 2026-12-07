-- Client error reporting: crash/error events uploaded by the app through the client-errors edge function.
-- Rows are written only with the service role. Admins read aggregates through admin_client_error_summary();
-- rows older than 30 days are pruned by prune_client_error_events() (pg_cron when available).
-- Kill switch: feature_flags.client_error_reporting (OFF = the app stops capturing and uploading; the function drops events).

create table if not exists public.client_error_events (
  id uuid primary key default gen_random_uuid(),
  fingerprint text not null check (length(fingerprint) between 1 and 64),
  error_name text not null check (length(error_name) <= 100),
  message text not null check (length(message) <= 500),
  stack text check (stack is null or length(stack) <= 2000),
  route text check (route is null or length(route) <= 200),
  source text not null check (length(source) <= 60),
  app_version text check (app_version is null or length(app_version) <= 40),
  build text check (build is null or length(build) <= 40),
  runtime_version text check (runtime_version is null or length(runtime_version) <= 60),
  platform text not null check (platform in ('ios', 'android', 'web', 'other')),
  os_version text check (os_version is null or length(os_version) <= 40),
  channel text check (channel is null or length(channel) <= 40),
  install_id text not null check (length(install_id) between 8 and 64),
  user_id uuid,
  flags text[] not null default '{}' check (cardinality(flags) <= 50),
  occurrences integer not null default 1 check (occurrences between 1 and 1000),
  created_at timestamptz not null default now()
);

create index if not exists client_error_events_created_at_idx on public.client_error_events (created_at desc);
create index if not exists client_error_events_fingerprint_created_idx on public.client_error_events (fingerprint, created_at desc);

alter table public.client_error_events enable row level security;
revoke all on public.client_error_events from public, anon, authenticated;
grant select, insert, delete on public.client_error_events to service_role;

create or replace function public.admin_client_error_summary(p_window_hours integer default 24)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public._assert(public._is_admin(), 'admin only');
  perform public._assert(p_window_hours between 1 and 168, 'window must be 1-168 hours');

  return (
    with ev as (
      select * from public.client_error_events
      where created_at >= now() - make_interval(hours => p_window_hours)
    ),
    fp as (
      select
        fingerprint,
        (array_agg(error_name order by created_at desc))[1] as error_name,
        (array_agg(message order by created_at desc))[1] as message,
        (array_agg(stack order by created_at desc))[1] as stack,
        (array_agg(route order by created_at desc))[1] as route,
        min(created_at) as first_seen,
        max(created_at) as last_seen,
        count(*) as events,
        sum(occurrences) as occurrences,
        count(distinct install_id) as installs
      from ev
      group by fingerprint
      order by sum(occurrences) desc
      limit 50
    )
    select jsonb_build_object(
      'window_hours', p_window_hours,
      'total_occurrences', coalesce((select sum(occurrences) from ev), 0),
      'total_events', (select count(*) from ev),
      'top', coalesce((select jsonb_agg(to_jsonb(fp) order by fp.occurrences desc) from fp), '[]'::jsonb),
      'by_platform', coalesce((
        select jsonb_agg(jsonb_build_object('platform', x.platform, 'occurrences', x.occurrences) order by x.occurrences desc)
        from (select platform, sum(occurrences) as occurrences from ev group by platform) x
      ), '[]'::jsonb),
      'by_version', coalesce((
        select jsonb_agg(jsonb_build_object('app_version', y.app_version, 'platform', y.platform, 'occurrences', y.occurrences) order by y.occurrences desc)
        from (
          select app_version, platform, sum(occurrences) as occurrences
          from ev group by app_version, platform
          order by sum(occurrences) desc
          limit 50
        ) y
      ), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function public.admin_client_error_summary(integer) from public, anon;
grant execute on function public.admin_client_error_summary(integer) to authenticated;

create or replace function public.prune_client_error_events()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_deleted integer;
begin
  delete from public.client_error_events where created_at < now() - interval '30 days';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.prune_client_error_events() from public, anon, authenticated;
grant execute on function public.prune_client_error_events() to service_role;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('client-error-events-prune', '17 3 * * *', 'select public.prune_client_error_events()');
  end if;
end;
$$;

insert into public.feature_flags (key, enabled, label, description, group_name, sort_order)
values
  ('client_error_reporting', true, 'Client error reporting', 'Sends app crash and error reports, with personal data scrubbed, to the admin error view. Off stops capture and upload (kill switch).', 'Platform', 910)
on conflict (key) do nothing;

insert into public.app_config (key, value)
values ('rate_limits', '{"client-errors": {"limit": 30, "window_seconds": 60}}'::jsonb)
on conflict (key) do update set value = public.app_config.value || excluded.value;
