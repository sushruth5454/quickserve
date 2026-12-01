-- O32-SV11: keep read previews aligned with the configured server writers.

create or replace function public.get_booking_price_preview(
  p_provider_service_id uuid,
  p_quantity int
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_visit_fee int;
  v_platform_fee int;
  v_package_total int := 0;
  v_total int;
  v_pay_now int;
  v_archetype text;
begin
  perform public._require_uid();
  perform public._assert(p_quantity is not null and p_quantity > 0, 'quantity must be greater than zero');

  select ps.visit_fee, c.archetype
    into v_visit_fee, v_archetype
    from public.provider_services ps
    join public.categories c on c.id = ps.category_id
   where ps.id = p_provider_service_id
     and ps.active;
  perform public._assert(found, 'service not available');

  if v_archetype = 'fixed' then
    v_visit_fee := 0;
    v_platform_fee := public.get_fixed_booking_fee();
  elsif v_archetype in ('inspect_quote', 'time_based') then
    v_platform_fee := (public._platform_fee_config() ->> (
      case when v_archetype = 'inspect_quote' then 'inspect_quote' else 'time_based_session' end
    ))::int;
    if v_archetype = 'time_based' then
      v_visit_fee := 0;
    end if;
  else
    raise exception 'price preview is not available for this booking type' using errcode = 'P0001';
  end if;

  v_total := greatest(v_visit_fee, v_package_total) + v_platform_fee;
  v_pay_now := case when v_archetype = 'inspect_quote' then v_visit_fee else v_total end;

  return jsonb_build_object(
    'visit_fee', v_visit_fee,
    'platform_fee', v_platform_fee,
    'package_total', v_package_total,
    'total', v_total,
    'pay_now', v_pay_now
  );
end;
$$;

revoke all on function public.get_booking_price_preview(uuid, int) from public, anon;
grant execute on function public.get_booking_price_preview(uuid, int) to authenticated, service_role;

create or replace function public.get_session_pack_fee()
returns int
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public._require_uid();
  return (public._platform_fee_config() ->> 'pack')::int;
end;
$$;

revoke all on function public.get_session_pack_fee() from public, anon, service_role;
grant execute on function public.get_session_pack_fee() to authenticated;

create or replace function public._recurring_plan_quote(p jsonb, p_customer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_service public.provider_services;
  v_category public.categories;
  v_package public.service_packages;
  v_address public.addresses;
  v_schedule public.recurring_schedules;
  v_rules jsonb;
  v_service_id uuid;
  v_package_id uuid;
  v_address_id uuid;
  v_archetype text;
  v_frequency text;
  v_billing_frequency text;
  v_interval int;
  v_weekdays smallint[] := '{}'::smallint[];
  v_month_day int;
  v_custom_dates date[] := '{}'::date[];
  v_start_date date;
  v_end_date date;
  v_max_occurrences int;
  v_start_time time;
  v_timezone text;
  v_duration int;
  v_package_qty numeric(10,2);
  v_service_paise int;
  v_platform_fee int;
  v_discount_bp int;
  v_discount_per_visit int;
  v_cycle_start date;
  v_cycle_end date;
  v_max_plan_days int;
  v_first_at timestamptz;
  v_visits_first_cycle int;
  v_visits_total int;
  v_first_dates jsonb;
  v_description text;
  v_value text;
  v_count int;
begin
  perform public._assert(p_customer_id is not null, 'authentication required');
  perform public._assert(public._recurring_feature('recurring_bookings'), 'Recurring bookings are turned off right now.');
  perform public._assert(jsonb_typeof(p) = 'object', 'recurring plan input must be an object');
  select value into v_rules from public.app_config where key = 'recurring_rules';
  perform public._assert(v_rules is not null, 'recurring rules are not configured');

  v_service_id := nullif(p ->> 'provider_service_id', '')::uuid;
  v_package_id := nullif(p ->> 'package_id', '')::uuid;
  v_address_id := nullif(p ->> 'address_id', '')::uuid;
  v_archetype := p ->> 'archetype';
  v_frequency := p ->> 'frequency';
  v_billing_frequency := coalesce(p ->> 'billing_frequency', 'per_visit');
  perform public._assert(
    v_billing_frequency = 'per_visit',
    'weekly, monthly, and prepaid recurring billing are unavailable until cycle billing is integrated'
  );
  v_interval := coalesce(nullif(p ->> 'interval_count', '')::int, 1);
  v_month_day := nullif(p ->> 'month_day', '')::int;
  v_start_date := nullif(p ->> 'start_date', '')::date;
  v_end_date := nullif(p ->> 'end_date', '')::date;
  v_max_occurrences := nullif(p ->> 'max_occurrences', '')::int;
  v_start_time := nullif(p ->> 'start_time', '')::time;
  v_timezone := coalesce(nullif(btrim(p ->> 'timezone'), ''), 'Asia/Kolkata');
  v_duration := nullif(p ->> 'duration_min', '')::int;
  v_package_qty := nullif(p ->> 'package_qty', '')::numeric;
  v_description := coalesce(p ->> 'description', '');

  perform public._assert(v_service_id is not null, 'provider service is required');
  perform public._assert(v_address_id is not null, 'saved address is required');
  perform public._assert(v_archetype is not null and v_archetype in ('time_based', 'fixed'),
    'recurrence is not available for this service type');
  perform public._assert(v_frequency is not null and v_frequency in ('daily', 'alternate_days', 'weekly', 'monthly', 'custom'),
    'unsupported recurrence frequency');
  perform public._assert(v_interval between 1 and 12, 'interval_count must be between 1 and 12');
  perform public._assert(v_start_date is not null and v_start_date >= current_date, 'start date must be today or later');
  perform public._assert(v_start_time is not null, 'start time is required');
  perform public._assert(v_end_date is null or v_end_date >= v_start_date, 'end date must be on or after start date');
  perform public._assert(v_max_occurrences is null or v_max_occurrences between 1 and 400, 'max_occurrences must be between 1 and 400');
  perform public._assert(v_end_date is null or v_end_date <= v_start_date + coalesce(nullif(public._recurring_rule('max_plan_days'), '')::int, 365),
    'recurring plan exceeds the configured maximum length');
  perform public._assert(
    coalesce(v_rules -> 'frequencies', '[]'::jsonb) ? v_frequency,
    'frequency is not allowed by recurring rules'
  );
  perform public._assert(
    coalesce(v_rules -> 'payment_frequencies', '[]'::jsonb) ? v_billing_frequency,
    'billing frequency is not allowed by recurring rules'
  );

  select * into v_service
    from public.provider_services
   where id = v_service_id and active
   for share;
  perform public._assert(found, 'service not available');
  select * into v_category
    from public.categories
   where id = v_service.category_id;
  perform public._assert(found and v_category.active, 'service category is not available');
  perform public._assert(v_category.recurrence_allowed, 'recurring plans are not enabled for this category');
  perform public._assert(v_category.archetype = v_archetype, 'archetype does not match the service category');
  perform public._assert(v_frequency = any(v_category.allowed_frequencies), 'frequency is not allowed for this category');
  perform public._assert(
    coalesce((select (value ->> v_archetype)::boolean from public.app_config where key = 'archetype_flags'), false),
    'service type is turned off'
  );
  perform public._assert(v_service.provider_id <> p_customer_id, 'cannot book yourself');
  perform public._assert(public._provider_is_live(v_service.provider_id), 'provider is not available');
  perform public._assert_provider_not_paused(v_service.provider_id);

  select * into v_address
    from public.addresses
   where id = v_address_id and user_id = p_customer_id;
  perform public._assert(found, 'saved address not found');
  perform public._assert(
    nullif(btrim(coalesce(v_address.line1, '')), '') is not null
      and nullif(btrim(coalesce(v_address.city, '')), '') is not null,
    'saved address must include a non-empty line and city'
  );
  perform public._assert_bookable(v_category.id, v_service.provider_id, v_address.city, v_archetype, null);

  if v_frequency = 'weekly' then
    perform public._assert(jsonb_typeof(p -> 'weekdays') = 'array', 'weekdays must be an array for weekly recurrence');
    perform public._assert(
      not exists (
        select 1 from jsonb_array_elements_text(p -> 'weekdays') x(value)
         where value !~ '^[1-7]$'
      ),
      'weekdays must contain ISO days 1 through 7'
    );
    select coalesce(array_agg(value::smallint order by value::smallint), '{}'::smallint[]),
           count(*)::int,
           count(distinct value)::int
      into v_weekdays, v_count, v_visits_first_cycle
      from jsonb_array_elements_text(p -> 'weekdays') x(value);
    perform public._assert(v_count between 1 and 7 and v_visits_first_cycle = v_count,
      'weekly recurrence requires unique weekdays');
  else
    v_weekdays := '{}'::smallint[];
  end if;
  if v_frequency = 'monthly' then
    perform public._assert(v_month_day between 1 and 28, 'monthly recurrence requires month_day 1 through 28');
  else
    perform public._assert(v_month_day is null, 'month_day is only valid for monthly recurrence');
  end if;
  if v_frequency = 'custom' then
    perform public._assert(jsonb_typeof(p -> 'custom_dates') = 'array', 'custom recurrence requires custom_dates');
    perform public._assert(jsonb_array_length(p -> 'custom_dates') between 1 and 120, 'custom recurrence requires 1 to 120 dates');
    perform public._assert(
      not exists (
        select 1 from jsonb_array_elements_text(p -> 'custom_dates') x(value)
         where value is null or value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      ),
      'custom dates must use YYYY-MM-DD format'
    );
    select array_agg(value::date order by value::date)
      into v_custom_dates
      from jsonb_array_elements_text(p -> 'custom_dates') x(value);
    perform public._assert(
      cardinality(v_custom_dates) = (select count(distinct value) from unnest(v_custom_dates) x(value))
      and not exists (select 1 from unnest(v_custom_dates) x(value) where value < v_start_date),
      'custom dates must be unique and on or after the start date'
    );
  else
    v_custom_dates := '{}'::date[];
  end if;

  if v_archetype = 'time_based' then
    perform public._assert(v_duration between 15 and 480, 'duration_min must be between 15 and 480');
    if v_package_id is not null then
      v_package := public._assert_session_package(v_service.id, v_package_id);
      v_service_paise := v_package.price;
      v_duration := coalesce(v_package.duration_min, v_duration);
    else
      v_service_paise := greatest(round(v_service.labour_rate::numeric * v_duration / 60.0), 1)::int;
    end if;
    v_platform_fee := (public._platform_fee_config() ->> 'time_based_session')::int;
  else
    perform public._assert(v_package_id is not null, 'fixed recurrence requires a fixed-price service package');
    select * into v_package
      from public.service_packages
     where id = v_package_id
       and provider_service_id = v_service.id
       and active
       and price_type = 'fixed'
     for share;
    perform public._assert(found, 'active fixed package not found');
    v_package_qty := coalesce(v_package_qty, v_package.qty_min);
    perform public._assert(
      v_package_qty between v_package.qty_min and v_package.qty_max
      and (v_package_qty = trunc(v_package_qty) or v_package.qty_max > 1),
      'quantity is outside the package bounds'
    );
    perform public._assert(v_package_qty <= coalesce((public._fixed_booking_config() ->> 'max_quantity')::numeric, 100),
      'quantity exceeds the configured maximum');
    v_service_paise := round(v_package.price::numeric * v_package_qty)::int;
    v_duration := case
      when v_package.qty_min = 1 and v_package.qty_max = 1 then coalesce(v_package.duration_min, 60)
      else coalesce(v_package.duration_min, 60) * ceil(v_package_qty)::int
    end;
    perform public._assert(
      v_duration between 15 and 480,
      'fixed recurring duration must be between 15 and 480 minutes'
    );
    v_platform_fee := greatest(coalesce((public._fixed_booking_config() ->> 'platform_fee_paise')::int, 2900), 0);
  end if;
  perform public._assert(v_service_paise > 0 and v_service_paise <= 100000000, 'invalid per-visit amount');

  v_discount_bp := coalesce(v_category.recurring_discount_bp, nullif(public._recurring_rule('recurring_discount_bp'), '')::int, 0);
  perform public._assert(
    v_discount_bp = 0
      and coalesce(nullif(public._recurring_rule('recurring_discount_bp'), '')::int, 0) = 0,
    'recurring discounts are unavailable until both occurrence charge paths apply them'
  );
  v_discount_per_visit := round(v_service_paise::numeric * v_discount_bp / 10000)::int;
  v_max_plan_days := coalesce(nullif(public._recurring_rule('max_plan_days'), '')::int, 365);

  v_schedule.id := gen_random_uuid();
  v_schedule.frequency := v_frequency;
  v_schedule.interval_count := v_interval;
  v_schedule.weekdays := v_weekdays;
  v_schedule.month_day := v_month_day;
  v_schedule.custom_dates := v_custom_dates;
  v_schedule.starts_on := v_start_date;
  v_schedule.ends_on := v_end_date;

  v_cycle_start := v_start_date;
  v_cycle_end := case v_billing_frequency
    when 'weekly' then v_start_date + 6
    when 'monthly' then (v_start_date + interval '1 month' - interval '1 day')::date
    when 'prepaid_package' then coalesce(v_end_date, v_start_date + v_max_plan_days)
    else v_start_date
  end;
  v_cycle_end := least(v_cycle_end, coalesce(v_end_date, v_cycle_end), v_start_date + v_max_plan_days);
  select count(*)::int into v_visits_first_cycle
    from public._recurrence_dates(v_schedule, v_cycle_start, v_cycle_end);
  if v_max_occurrences is not null then
    v_visits_first_cycle := least(v_visits_first_cycle, v_max_occurrences);
  end if;
  if v_billing_frequency = 'per_visit' then
    v_visits_first_cycle := 1;
  end if;
  select count(*)::int into v_visits_total
    from public._recurrence_dates(
      v_schedule,
      v_start_date,
      coalesce(v_end_date, v_start_date + v_max_plan_days)
    );
  if v_max_occurrences is not null then
    v_visits_total := least(v_visits_total, v_max_occurrences);
  elsif v_end_date is null then
    v_visits_total := null;
  end if;
  select coalesce(jsonb_agg(to_char(d, 'YYYY-MM-DD') order by d), '[]'::jsonb)
    into v_first_dates
    from (
      select d
        from public._recurrence_dates(
          v_schedule,
          v_start_date,
          least(v_start_date + v_max_plan_days, coalesce(v_end_date, v_start_date + v_max_plan_days))
        ) d
       order by d
       limit least(10, coalesce(v_max_occurrences, 10))
    ) dates;
  perform public._assert(jsonb_array_length(v_first_dates) > 0, 'recurrence does not produce a visit within the plan range');
  v_first_at := make_timestamptz(
    extract(year from (v_first_dates ->> 0)::date)::int,
    extract(month from (v_first_dates ->> 0)::date)::int,
    extract(day from (v_first_dates ->> 0)::date)::int,
    extract(hour from v_start_time)::int,
    extract(minute from v_start_time)::int,
    extract(second from v_start_time),
    v_timezone
  );
  perform public._assert(v_first_at >= now() + interval '60 minutes',
    'first recurring visit must be scheduled at least 60 minutes ahead');

  return jsonb_build_object(
    'quote', jsonb_build_object(
      'per_visit_paise', v_service_paise,
      'visits_in_first_cycle', v_visits_first_cycle,
      'visits_total', v_visits_total,
      'discount_bp', v_discount_bp,
      'discount_paise', v_discount_per_visit::bigint * v_visits_first_cycle,
      'platform_fee_paise', v_platform_fee::bigint * v_visits_first_cycle,
      'gst_paise', 0,
      'total_paise_per_cycle', greatest(v_service_paise - v_discount_per_visit, 0)::bigint * v_visits_first_cycle
        + v_platform_fee::bigint * v_visits_first_cycle,
      'billing_frequency', v_billing_frequency,
      'first_dates', v_first_dates
    ),
    'internal', jsonb_build_object(
      'customer_id', p_customer_id,
      'provider_id', v_service.provider_id,
      'provider_service_id', v_service.id,
      'service_package_id', v_package_id,
      'archetype', v_archetype,
      'frequency', v_frequency,
      'interval_count', v_interval,
      'weekdays', to_jsonb(v_weekdays),
      'month_day', v_month_day,
      'custom_dates', to_jsonb(v_custom_dates),
      'starts_on', v_start_date,
      'ends_on', v_end_date,
      'max_occurrences', v_max_occurrences,
      'start_time', v_start_time,
      'timezone', v_timezone,
      'duration_min', v_duration,
      'package_qty', v_package_qty,
      'billing_frequency', v_billing_frequency,
      'address_line', v_address.line1,
      'city', v_address.city,
      'lat', v_address.lat,
      'lng', v_address.lng,
      'description', v_description
    )
  );
end;
$$;
