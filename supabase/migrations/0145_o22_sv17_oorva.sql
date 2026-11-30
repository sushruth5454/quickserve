create or replace function public.get_creator_proposal_config()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_creator jsonb;
  v_proposal jsonb;
  v_default_revisions int := 1;
  v_min_revisions int := 0;
  v_max_revisions int := 10;
  v_max_advance_bp int := 2500;
  v_value text;
begin
  perform public._require_uid();
  select c.value into v_creator from public.app_config c where c.key = 'creator';
  v_value := v_creator ->> 'default_revisions';
  if v_value is not null then
    perform public._assert(v_value ~ '^(0|[1-9]|10)$', 'creator revision configuration is invalid');
    v_default_revisions := v_value::int;
  end if;
  select c.value into v_proposal from public.app_config c where c.key = 'proposal';
  v_value := v_proposal ->> 'max_advance_bp';
  if v_value is not null then
    perform public._assert(v_value ~ '^[0-9]+$', 'proposal advance configuration is invalid');
    v_max_advance_bp := v_value::int;
  end if;
  perform public._assert(
    v_default_revisions between v_min_revisions and v_max_revisions,
    'creator revision configuration is invalid'
  );
  perform public._assert(v_max_advance_bp between 0 and 10000, 'proposal advance configuration is invalid');
  return jsonb_build_object(
    'default_revisions', v_default_revisions,
    'min_revisions', v_min_revisions,
    'max_revisions', v_max_revisions,
    'max_advance_bp', v_max_advance_bp
  );
end;
$$;
