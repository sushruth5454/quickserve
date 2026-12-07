-- Edge function rate limiting (fixed window, Postgres-backed).
-- consume_rate_limit is one atomic upsert per call; the row lock on (key, window_start) serialises parallel
-- callers, so at most p_limit calls per key and window return true. Callers are edge functions using the
-- service role only. Kill switch: feature_flags.edge_rate_limits (OFF = the helper skips the RPC entirely).
-- Per-function limits: app_config.rate_limits (JSON object keyed by function name).

create table if not exists public.rate_limit_buckets (
  key text not null,
  window_start timestamptz not null,
  count integer not null default 0 check (count >= 0),
  primary key (key, window_start)
);
create index if not exists rate_limit_buckets_window_start_idx on public.rate_limit_buckets (window_start);

alter table public.rate_limit_buckets enable row level security;
revoke all on public.rate_limit_buckets from public, anon, authenticated;

create or replace function public.consume_rate_limit(p_key text, p_limit int, p_window_seconds int)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_window timestamptz;
  v_count integer;
begin
  if p_key is null or length(p_key) = 0 or length(p_key) > 300 then
    raise exception 'invalid_rate_limit_key' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100000 then
    raise exception 'invalid_rate_limit' using errcode = '22023';
  end if;
  if p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'invalid_rate_limit_window' using errcode = '22023';
  end if;

  v_window := to_timestamp(floor(extract(epoch from clock_timestamp()) / p_window_seconds) * p_window_seconds);

  insert into public.rate_limit_buckets as b (key, window_start, count)
  values (p_key, v_window, 1)
  on conflict (key, window_start) do update set count = b.count + 1
  returning b.count into v_count;

  -- Opportunistic cleanup: only when this call opened a new bucket, so the delete runs once per key-window.
  if v_count = 1 then
    delete from public.rate_limit_buckets where window_start < now() - interval '1 day';
  end if;

  return v_count <= p_limit;
end;
$$;

revoke all on function public.consume_rate_limit(text, int, int) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, int, int) to service_role;

insert into public.feature_flags (key, enabled, label, description, group_name, sort_order)
values
  ('edge_rate_limits', true, 'Edge function rate limits', 'Per-user and per-IP request limits on AI assistant, payment creation/verification and places lookups. Off disables limiting (kill switch).', 'Platform', 900)
on conflict (key) do nothing;

insert into public.app_config (key, value)
values (
  'rate_limits',
  '{
    "ai_assistant": {"limit": 20, "window_seconds": 60},
    "create_payment": {"limit": 10, "window_seconds": 60},
    "verify_payment": {"limit": 30, "window_seconds": 60},
    "places": {"limit": 60, "window_seconds": 60}
  }'::jsonb
)
on conflict (key) do nothing;
