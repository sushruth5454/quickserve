-- ==================================================================================================
-- QUICKServe SANGAREDDY DEMO PROVIDERS — CI / MANUAL TEST ENVIRONMENTS ONLY (never production)
-- --------------------------------------------------------------------------------------------------
-- Adds verified, online demo providers around Sangareddy (Telangana) so the app can be tested there.
-- Covers every active bookable category (one or more providers each; the 3 group parents are not bookable).
-- Each provider copies the service settings, rate card, packages and social link of the matching
-- seed-all-services.sql demo template, so run that seed first (it deletes every demo_only user), then this file.
-- scripts/ci/e2e-demo-state.py and scripts/ci/local-supabase.sh apply both in that order.
-- Idempotent: each run deletes and recreates only the providers created here (raw_user_meta_data.demo_city),
-- except providers with a frozen booking (real payment or coin credit), which are left untouched.
--
-- The caller MUST mark the transaction as a demo seed:
--   select set_config('quickserve.demo_seed', '1', true);
-- Customers find these pros by distance from their selected location; booking checks the address city, so
-- category_cities is launched for 'Sangareddy' and the 'Sangareddi' spelling, and the founder gets a saved
-- "Sangareddy (demo)" address to pick in the location screen.
-- ==================================================================================================

begin;

do $$
begin
  if coalesce(current_setting('quickserve.demo_seed', true), '') <> '1' then
    raise exception 'seed-sangareddy.sql is DEMO ONLY; set quickserve.demo_seed=1 in the same transaction';
  end if;
end;
$$;

-- Same UUID scheme as seed-all-services.sql (source rows) and a separate namespace for this file.
create or replace function pg_temp.src_sid(p_key text) returns uuid
language sql immutable as $$
  select (substr(h, 1, 8) || '-5eed-de00-' || substr(h, 17, 4) || '-' || substr(h, 21, 12))::uuid
    from (select md5('quickserve-demo-all-services:' || p_key) as h) x
$$;
create or replace function pg_temp.sg_sid(p_key text) returns uuid
language sql immutable as $$
  select (substr(h, 1, 8) || '-5eed-5a6d-' || substr(h, 17, 4) || '-' || substr(h, 21, 12))::uuid
    from (select md5('quickserve-demo-sangareddy:' || p_key) as h) x
$$;

-- Same freeze rule as seed-all-services.sql: real money, a real coin credit, or a status moved past the
-- pre-service states (requested / pending_payment / quote_sent) protects a booking. Sangareddy seeds no
-- bookings, so any booking here was created or progressed after seeding.
create or replace function pg_temp.sg_booking_frozen(p_booking uuid) returns boolean
language sql stable as $$
  select p_booking is not null and (
    exists (
      select 1 from public.payments p
       where p.booking_id = p_booking
         and ((p.razorpay_payment_id is not null and p.razorpay_payment_id not like 'pay\_demo%')
              or (p.razorpay_link_id is not null and p.razorpay_link_id not like 'plink\_demo%'))
    )
    or exists (
      select 1 from public.coin_ledger c
       where c.ref = 'earn:' || p_booking::text
    )
    or exists (
      select 1 from public.bookings b
       where b.id = p_booking and b.status::text not in ('requested', 'pending_payment', 'quote_sent')
    )
  )
$$;

do $$
begin
  if not exists (select 1 from public.provider_services where id = pg_temp.src_sid('service:ac-repair')) then
    raise exception 'run seed-all-services.sql first: the Vijayawada demo services are the templates';
  end if;
end;
$$;

create temp table sg_specs (
  key text primary key,
  slug text not null,
  full_name text not null,
  bio text not null,
  phone text not null,
  area text not null,
  lat double precision not null,
  lng double precision not null,
  visit_fee int not null,
  rating numeric(3,2) not null,
  rating_count int not null,
  jobs int not null,
  years int not null
) on commit drop;

insert into sg_specs values
  ('ac-1', 'ac-repair', 'Srinivas Cool Care', '[DEMO ONLY] Split and window AC servicing, gas refill and installation in Sangareddy.', '919000005201', 'Pothireddypally', 17.6248, 78.0867, 14900, 4.8, 64, 210, 9),
  ('ac-2', 'ac-repair', 'Mahesh AC Point', '[DEMO ONLY] Inverter AC specialist; same-day visits around Sangareddy and Kandi.', '919000005202', 'Kandi', 17.6020, 78.1120, 19900, 4.5, 31, 96, 5),
  ('el-1', 'electrician', 'Ramesh Electricals', '[DEMO ONLY] House wiring, MCB boards, fans and inverter connections.', '919000005203', 'Sangareddy Town', 17.6195, 78.0821, 9900, 4.7, 52, 180, 11),
  ('el-2', 'electrician', 'Venkatesh Power Works', '[DEMO ONLY] Licensed electrician for new homes and repairs.', '919000005204', 'Fasalwadi', 17.6390, 78.0710, 12900, 4.4, 18, 47, 4),
  ('pl-1', 'plumber', 'Anjaiah Plumbing Services', '[DEMO ONLY] Leaks, motor fitting, bathroom and kitchen plumbing.', '919000005205', 'Sanjeeva Nagar', 17.6280, 78.0930, 9900, 4.6, 40, 150, 12),
  ('ap-1', 'appliance-repair', 'Swathi Appliance Care', '[DEMO ONLY] Washing machine, fridge, geyser and RO repairs.', '919000005206', 'Rajampet', 17.6150, 78.0960, 14900, 4.7, 37, 120, 7),
  ('cp-1', 'carpenter', 'Yadagiri Woodworks', '[DEMO ONLY] Furniture repair, wardrobes, doors and locks.', '919000005207', 'Pothireddypally', 17.6305, 78.0790, 9900, 4.5, 22, 85, 15),
  ('pt-1', 'painter', 'Krishna Colour Works', '[DEMO ONLY] Interior and exterior painting with waterproofing.', '919000005208', 'Kandi', 17.6080, 78.1040, 0, 4.6, 29, 70, 10),
  ('bm-1', 'bike-mechanic', 'Shankar Bike Clinic', '[DEMO ONLY] Doorstep two-wheeler service and puncture repair.', '919000005209', 'Sangareddy Town', 17.6210, 78.0880, 9900, 4.4, 26, 140, 8),
  ('cm-1', 'car-mechanic', 'Raghu Auto Care', '[DEMO ONLY] Multi-brand car diagnostics and periodic service.', '919000005210', 'Patancheru Road', 17.5950, 78.1180, 19900, 4.5, 19, 60, 9),
  ('hc-1', 'house-cleaning', 'Laxmi Home Cleaning', '[DEMO ONLY] Deep cleaning team with machines and supplies.', '919000005211', 'Sanjeeva Nagar', 17.6260, 78.0950, 0, 4.7, 44, 130, 6),
  ('wt-1', 'water-tank-cleaning', 'Balraj Tank Cleaners', '[DEMO ONLY] Sump and overhead tank cleaning with disinfection.', '919000005212', 'Fasalwadi', 17.6350, 78.0750, 0, 4.6, 21, 75, 5),
  ('pc-1', 'pest-control', 'Sangareddy Pest Shield', '[DEMO ONLY] Cockroach, termite and bed-bug treatments.', '919000005213', 'Rajampet', 17.6130, 78.0990, 0, 4.5, 27, 90, 7),
  ('wp-1', 'wedding-photographer', 'Sai Teja Weddings', '[DEMO ONLY] Candid and traditional wedding photography.', '919000005214', 'Sangareddy Town', 17.6230, 78.0850, 0, 4.9, 33, 55, 8),
  ('bm-2', 'bridal-makeup', 'Keerthi Bridal Studio', '[DEMO ONLY] HD and airbrush bridal makeup with trial.', '919000005215', 'Pothireddypally', 17.6270, 78.0800, 0, 4.8, 28, 64, 6),
  ('ig-1', 'instagram-influencer', 'Sneha Sangareddy Vlogs', '[DEMO ONLY] Telugu food and lifestyle creator for local businesses.', '919000005216', 'Kandi', 17.6050, 78.1090, 0, 4.6, 12, 25, 3),
  ('ht-1', 'demo-home-tutor', 'Sravya Tutions', '[DEMO ONLY] Maths and science home tutor for classes 6-10.', '919000005217', 'Sanjeeva Nagar', 17.6290, 78.0910, 0, 4.8, 15, 40, 6),
  ('rm-1', 'reel-maker', 'Harsha Reel Studio', '[DEMO ONLY] Short-form reels and motion edits for local shops.', '919000005218', 'Sangareddy Town', 17.6210, 78.0880, 0, 4.6, 22, 48, 4),
  ('ugc-1', 'ugc-creator', 'Pooja Creator Lab', '[DEMO ONLY] UGC product demos and founder testimonials.', '919000005219', 'Kandi', 17.6020, 78.1120, 0, 4.5, 17, 35, 3),
  ('yt-1', 'youtube-creator', 'Chaitanya Frames', '[DEMO ONLY] Local business and product YouTube integrations.', '919000005220', 'Fasalwadi', 17.6390, 78.0710, 0, 4.4, 14, 22, 4),
  ('cc-1', 'candid-photographer', 'Rahul Candid Moments', '[DEMO ONLY] Natural candid photography for private events.', '919000005221', 'Rajampet', 17.6150, 78.0960, 0, 4.7, 26, 60, 6),
  ('pw-1', 'pre-wedding-shoot', 'Nithya Love Stories', '[DEMO ONLY] Location-led pre-wedding photo sessions.', '919000005222', 'Pothireddypally', 17.6248, 78.0867, 0, 4.8, 19, 38, 5),
  ('pp-1', 'product-photographer', 'Vamsi Product Studio', '[DEMO ONLY] E-commerce and food product photography.', '919000005223', 'Sanjeeva Nagar', 17.6280, 78.0930, 0, 4.5, 16, 41, 4),
  ('ev-1', 'event-videographer', 'Naveen Event Films', '[DEMO ONLY] Multi-camera event films with same-day teasers.', '919000005224', 'Sangareddy Town', 17.6195, 78.0821, 0, 4.6, 21, 47, 7),
  ('mn-1', 'maternity-newborn', 'Lalitha Maternity Portraits', '[DEMO ONLY] Safe maternity and newborn lifestyle sessions at home or studio.', '919000005225', 'Kandi', 17.6080, 78.1040, 0, 4.9, 24, 52, 6),
  ('dr-1', 'drone-operator', 'Sandeep Aerial Views', '[DEMO ONLY] Aerial coverage for weddings and events with location permission checks.', '919000005226', 'Patancheru Road', 17.5950, 78.1180, 0, 4.4, 11, 19, 3),
  ('pb-1', 'photo-booth', 'Bhavana Booth Works', '[DEMO ONLY] Open-air and 360 photo booth setups for events.', '919000005227', 'Rajampet', 17.6130, 78.0990, 0, 4.5, 13, 30, 3),
  ('ct-1', 'caterer', 'Sri Lakshmi Caterers', '[DEMO ONLY] Telugu and South Indian catering for functions up to 800 guests.', '919000005228', 'Pothireddypally', 17.6305, 78.0790, 0, 4.6, 29, 88, 12),
  ('dc-1', 'decorator', 'Mounika Event Decor', '[DEMO ONLY] Floral, pastel and traditional event decoration.', '919000005229', 'Fasalwadi', 17.6350, 78.0750, 0, 4.7, 18, 44, 5),
  ('dj-1', 'dj', 'Teja DJ Nights', '[DEMO ONLY] Tollywood, Bollywood and EDM event sets.', '919000005230', 'Kandi', 17.6020, 78.1120, 0, 4.5, 15, 36, 6),
  ('lb-1', 'live-band', 'Sangareddy Sur Band', '[DEMO ONLY] Acoustic, folk and fusion live performances.', '919000005231', 'Sangareddy Town', 17.6230, 78.0850, 0, 4.6, 12, 27, 8),
  ('mh-1', 'mehendi-artist', 'Shaheen Mehendi Art', '[DEMO ONLY] Bridal and guest mehendi with natural henna cones.', '919000005232', 'Sanjeeva Nagar', 17.6260, 78.0950, 0, 4.8, 37, 95, 7),
  ('wp-2', 'wedding-planner', 'Sirisha Wedding Planners', '[DEMO ONLY] Full, partial and day-of wedding planning.', '919000005233', 'Pothireddypally', 17.6270, 78.0800, 0, 4.7, 20, 33, 9),
  ('dcl-1', 'deep-cleaning', 'Venkata Deep Clean Crew', '[DEMO ONLY] Four-person deep-cleaning crew with supplied chemicals.', '919000005234', 'Sanjeeva Nagar', 17.6290, 78.0910, 0, 4.6, 23, 70, 6),
  ('bc-1', 'bathroom-cleaning', 'Usha Bath Care', '[DEMO ONLY] Descaling, grout and fitting cleaning for bathrooms.', '919000005235', 'Fasalwadi', 17.6390, 78.0710, 0, 4.5, 18, 54, 5),
  ('kc-1', 'kitchen-cleaning', 'Pavani Kitchen Shine', '[DEMO ONLY] Chimney, hob and cabinet degreasing for home kitchens.', '919000005236', 'Kandi', 17.6050, 78.1090, 0, 4.6, 16, 41, 4),
  ('sc-1', 'sofa-carpet-cleaning', 'Mohan Upholstery Care', '[DEMO ONLY] Sofa, mattress and carpet shampoo with quick-dry extraction.', '919000005237', 'Rajampet', 17.6130, 78.0960, 0, 4.5, 20, 58, 7),
  ('fh-1', 'full-house-cleaning', 'Shanti Full Home Clean', '[DEMO ONLY] Full-home cleaning across all rooms with a fixed checklist.', '919000005238', 'Sangareddy Town', 17.6210, 78.0880, 0, 4.7, 31, 92, 6),
  ('lu-1', 'laundry-ironing', 'Ganesh Laundry Express', '[DEMO ONLY] Wash, dry and steam-press pickup with next-day delivery.', '919000005239', 'Pothireddypally', 17.6248, 78.0867, 0, 4.4, 27, 110, 8),
  ('acs-1', 'ac-servicing', 'Kiran AC Service Point', '[DEMO ONLY] Routine split and window AC servicing with filter wash and coil check.', '919000005240', 'Patancheru Road', 17.5950, 78.1180, 0, 4.6, 25, 80, 6),
  ('ai-1', 'appliance-installation', 'Rakesh Install Works', '[DEMO ONLY] Installation of geysers, chimneys, washing machines and wall-mount appliances.', '919000005241', 'Sanjeeva Nagar', 17.6280, 78.0930, 0, 4.5, 14, 39, 7),
  ('ro-1', 'ro-water-purifier-service', 'Nagesh RO Care', '[DEMO ONLY] RO membrane, filter and TDS service for home purifiers.', '919000005242', 'Rajampet', 17.6150, 78.0960, 0, 4.6, 19, 62, 5),
  ('fw-1', 'fridge-washing-machine-repair', 'Srikanth Fridge Works', '[DEMO ONLY] Fridge and washing machine diagnosis with transparent quotes.', '919000005243', 'Kandi', 17.6020, 78.1120, 0, 4.5, 21, 57, 9),
  ('hs-1', 'home-sanitisation', 'Chandu Sanitise Team', '[DEMO ONLY] Fogging and surface sanitisation for homes after illness or move-in.', '919000005244', 'Fasalwadi', 17.6350, 78.0750, 0, 4.7, 9, 18, 3),
  ('dw-1', 'dishwashing', 'Rukmini Dish Helper', '[DEMO ONLY] Daily dishwashing and kitchen tidy-up in scheduled slots.', '919000005245', 'Sangareddy Town', 17.6230, 78.0850, 0, 4.4, 12, 46, 4),
  ('cmp-1', 'cooking-meal-prep', 'Vijaya Meal Prep Kitchen', '[DEMO ONLY] Weekly meal prep with Telugu and South Indian menus.', '919000005246', 'Pothireddypally', 17.6305, 78.0790, 0, 4.6, 17, 42, 5),
  ('dcook-1', 'daily-cook', 'Saraswathi Daily Cook', '[DEMO ONLY] Daily home cooking for breakfast, lunch and dinner slots.', '919000005247', 'Sanjeeva Nagar', 17.6260, 78.0950, 0, 4.7, 16, 38, 8),
  ('ptc-1', 'part-time-cook', 'Pushpa Lunch Cook', '[DEMO ONLY] Two-hour part-time cooking for weekday lunches.', '919000005248', 'Kandi', 17.6080, 78.1040, 0, 4.5, 13, 29, 6),
  ('ftc-1', 'full-time-cook', 'Chandrika Home Cook', '[DEMO ONLY] Full-day household cook with planned weekly menus.', '919000005249', 'Rajampet', 17.6130, 78.0990, 0, 4.6, 10, 21, 7),
  ('mhh-1', 'maid-household-helper', 'Ellamma Home Help', '[DEMO ONLY] Daily household help for sweeping, mopping and laundry support.', '919000005250', 'Sanjeeva Nagar', 17.6290, 78.0910, 0, 4.4, 15, 44, 5),
  ('gd-1', 'gardening', 'Narasimha Garden Care', '[DEMO ONLY] Lawn mowing, potted plant care and pruning visits.', '919000005251', 'Fasalwadi', 17.6390, 78.0710, 0, 4.5, 11, 24, 6),
  ('bs-1', 'babysitting', 'Keerthana Childcare', '[DEMO ONLY] Verified childcare for hourly and evening sitting.', '919000005252', 'Sangareddy Town', 17.6195, 78.0821, 0, 4.8, 18, 36, 4),
  ('ea-1', 'elderly-assistance', 'Ramana Senior Companion', '[DEMO ONLY] Companion support, medicine reminders and errands for seniors.', '919000005253', 'Pothireddypally', 17.6248, 78.0867, 0, 4.7, 12, 27, 6),
  ('pm-1', 'packers-movers', 'Jagadish Packers and Movers', '[DEMO ONLY] Household shifting with survey, packing and insured transport.', '919000005254', 'Patancheru Road', 17.5950, 78.1180, 0, 4.3, 24, 65, 10);

create temp table sg_ids on commit drop as
select id from auth.users where coalesce(raw_user_meta_data ->> 'demo_city', '') = 'Sangareddy';

-- Providers with a frozen booking (real payment, coin credit, progressed booking) or an owner-changed
-- state (suspended, paused, offline, not approved) are kept as they are: no delete, no rebuild.
create temp table sg_kept_providers on commit drop as
select distinct b.provider_id as id
  from public.bookings b
 where b.provider_id in (select id from sg_ids) and pg_temp.sg_booking_frozen(b.id)
union
select p.id
  from public.providers p
 where p.id in (select id from sg_ids)
   and (p.suspended or p.paused or not p.is_online
        or p.admin_review_status <> 'approved' or p.kyc_status <> 'verified');

delete from sg_specs where pg_temp.sg_sid('provider:' || key) in (select id from sg_kept_providers);

do $$
begin
  -- F6 (0078) refund gateway events restrict refund deletion, which cascades from these bookings.
  if to_regclass('public.refund_gateway_status_events') is not null then
    execute $sql$
      delete from public.refund_gateway_status_events e
       using public.refunds r, public.payments p, public.bookings b
       where r.id = e.refund_id and p.id = r.payment_id and b.id = p.booking_id
         and b.provider_id in (select id from sg_ids)
         and not pg_temp.sg_booking_frozen(b.id)
    $sql$;
  end if;
  -- B2 (0084) receipts reference bookings without cascade; remove these demo providers' receipts first.
  if to_regclass('public.payment_receipts') is not null then
    execute $sql$
      delete from public.payment_receipts r
       using public.bookings b
       where b.id = r.booking_id and b.provider_id in (select id from sg_ids)
         and not pg_temp.sg_booking_frozen(b.id)
    $sql$;
  end if;
end;
$$;
delete from public.bookings b
 where b.provider_id in (select id from sg_ids) and not pg_temp.sg_booking_frozen(b.id);
delete from auth.users where id in (select id from sg_ids) and id not in (select id from sg_kept_providers);

insert into auth.users (
  instance_id, id, aud, role, phone, phone_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select '00000000-0000-0000-0000-000000000000', pg_temp.sg_sid('provider:' || s.key),
       'authenticated', 'authenticated', s.phone, now(),
       '{"provider":"phone","providers":["phone"],"demo_only":"true"}'::jsonb,
       jsonb_build_object('full_name', s.full_name, 'demo_only', 'true', 'demo_city', 'Sangareddy'),
       now() - interval '150 days', now()
  from sg_specs s;

insert into public.profiles (id, full_name, role_customer, role_provider, created_at)
select pg_temp.sg_sid('provider:' || key), full_name, false, true, now() - interval '150 days'
  from sg_specs
on conflict (id) do update set full_name = excluded.full_name, role_customer = false, role_provider = true;

insert into public.private_user_accounts (user_id, phone, updated_at)
select pg_temp.sg_sid('provider:' || key), phone, now() from sg_specs
on conflict (user_id) do update set phone = excluded.phone, updated_at = now();

insert into public.providers (
  id, bio, city, service_radius_km, base_location, years_experience, languages, kyc_status, admin_review_status,
  suspended, is_online, rating_avg, rating_count, jobs_completed, commission_tier, razorpay_account_id,
  created_at, timezone, base_area, max_jobs_per_day, paused, onboarding_step, submitted_at,
  terms_version, terms_accepted_at, kyc_updated_at
)
select pg_temp.sg_sid('provider:' || s.key), s.bio, 'Sangareddy', 25,
       extensions.st_setsrid(extensions.st_makepoint(s.lng, s.lat), 4326)::extensions.geography,
s.years, array['Telugu','Hindi','English'], 'verified'::public.kyc_status, 'approved',
       false, true, s.rating, s.rating_count, s.jobs, 10, 'acc_demo_only_never_payout_sg_' || s.key,
       now() - interval '150 days', 'Asia/Kolkata', s.area, 6, false, 7,
       now() - interval '140 days', 'demo-only-v1', now() - interval '140 days', now() - interval '140 days'
  from sg_specs s
on conflict (id) do update
set bio = excluded.bio, city = excluded.city, base_location = excluded.base_location, base_area = excluded.base_area;

insert into public.category_cities (category_id, city, live, launched_at)
select c.id, x.city, true, now()
  from public.categories c
  join (select distinct slug from sg_specs) s on s.slug = c.slug
  cross join (values ('Sangareddy'), ('Sangareddi')) x(city)
on conflict (category_id, city) do update set live = true;

insert into public.provider_services (
  id, provider_id, category_id, skill_level, visit_fee, labour_rate, rate_unit, active,
  attributes, max_travel_km, travel_fee_mode, travel_fee_flat, travel_fee_per_km
)
select pg_temp.sg_sid('service:' || s.key), pg_temp.sg_sid('provider:' || s.key), src.category_id,
       src.skill_level, case when c.archetype = 'inspect_quote' then s.visit_fee else src.visit_fee end,
       src.labour_rate, src.rate_unit, true, src.attributes, src.max_travel_km,
       src.travel_fee_mode, src.travel_fee_flat, src.travel_fee_per_km
  from sg_specs s
  join public.provider_services src on src.id = pg_temp.src_sid('service:' || s.slug)
  join public.categories c on c.id = src.category_id;

insert into public.provider_availability (id, provider_id, weekday, start_time, end_time)
select pg_temp.sg_sid('availability:' || s.key || ':' || d), pg_temp.sg_sid('provider:' || s.key), d, time '07:00', time '21:00'
  from sg_specs s cross join generate_series(0, 6) d;

insert into public.provider_documents (id, provider_id, doc_type, category_id, status, expires_on, file_path, reviewed_at, created_at)
select pg_temp.sg_sid('document:' || s.key || ':' || d.doc_type), pg_temp.sg_sid('provider:' || s.key),
       d.doc_type, c.id, 'approved', current_date + interval '365 days',
       'demo-only/sangareddy/' || s.key || '/' || d.doc_type || '.pdf', now(), now() - interval '30 days'
  from sg_specs s
  join public.categories c on c.slug = s.slug
  cross join lateral unnest(c.requires_docs) d(doc_type);

insert into public.provider_payout_accounts (
  provider_id, rail, razorpay_account_id, beneficiary_name, bank_last4, ifsc, email,
  activation_status, requirements, created_at, updated_at
)
select pg_temp.sg_sid('provider:' || s.key), 'route', 'acc_demo_only_sg_' || s.key, s.full_name, '4242', 'HDFC0001234',
       'sangareddy.' || s.key || '@demo.example', 'active', '[]'::jsonb, now() - interval '140 days', now()
  from sg_specs s;

insert into public.rate_card_items (id, provider_service_id, title, price)
select pg_temp.sg_sid('rate:' || s.key || ':' || r.id), pg_temp.sg_sid('service:' || s.key), r.title, r.price
  from sg_specs s
  join public.rate_card_items r on r.provider_service_id = pg_temp.src_sid('service:' || s.slug);

insert into public.service_packages (
  id, provider_service_id, package_template_id, title, description, price_type, price, price_min, price_max,
  unit, qty_min, qty_max, duration_min, inclusions, exclusions, deliverables, turnaround_days,
  revisions_included, raw_files_included, usage_rights, travel_included_km, active, sort_order
)
select pg_temp.sg_sid('package:' || s.key || ':' || p.id), pg_temp.sg_sid('service:' || s.key), p.package_template_id,
       p.title, p.description, p.price_type, p.price, p.price_min, p.price_max,
       p.unit, p.qty_min, p.qty_max, p.duration_min, p.inclusions, p.exclusions, p.deliverables, p.turnaround_days,
       p.revisions_included, p.raw_files_included, p.usage_rights, p.travel_included_km, true, p.sort_order
  from sg_specs s
  join public.service_packages p on p.provider_service_id = pg_temp.src_sid('service:' || s.slug) and p.active;

-- Social/website link per provider, same kind and stats as the template; URLs and handles use the spec key so
-- every provider is unique (instagram hosts must stay instagram.com; 0030 host/kind check).
insert into public.provider_links (
  id, provider_id, kind, url, handle, verified_method, stats, stats_synced_at, status, reviewed_at, created_at
)
select pg_temp.sg_sid('social:' || s.key), pg_temp.sg_sid('provider:' || s.key), src.kind,
       case when src.kind = 'instagram' then 'https://www.instagram.com/sg_demo_' || replace(s.key, '-', '_')
            else 'https://demo.example/sangareddy/' || s.key end,
       'sg_demo_' || replace(s.key, '-', '_'),
       src.verified_method, src.stats, now(), 'approved', now(), now() - interval '90 days'
  from sg_specs s
  join public.provider_links src on src.id = pg_temp.src_sid('social:' || s.slug)
on conflict (provider_id, kind) do update
set url = excluded.url, handle = excluded.handle, status = 'approved', stats = excluded.stats;

-- Founder and E2E owner: a saved Sangareddy address to pick in "Select location".
insert into public.addresses (id, user_id, label, line1, city, lat, lng, is_default, created_at)
select pg_temp.sg_sid(o.prefix || 'sangareddy-home'), u.id, 'Sangareddy (demo)',
       'H.No 4-12, Sanjeeva Nagar', 'Sangareddy', 17.6255, 78.0890, false, now()
  from (values ('founder:', '919999999999'), ('e2e:', '919000001001')) o(prefix, phone)
  join lateral (
    select id from auth.users where phone in (o.phone, '+' || o.phone) order by created_at limit 1
  ) u on true
on conflict (id) do update set line1 = excluded.line1, city = excluded.city, lat = excluded.lat, lng = excluded.lng;

do $$
begin
  if exists (select 1 from sg_specs where key = 'hc-1')
     and not public._provider_is_live(pg_temp.sg_sid('provider:hc-1')) then
    raise exception 'Sangareddy demo Laxmi Home Cleaning must be live for public package reads';
  end if;
end;
$$;

select 'DEMO ONLY' as dataset,
       (select count(*) from sg_specs) as specs,
       (select count(*) from public.providers where city = 'Sangareddy') as providers,
       (select count(*) from public.provider_services ps join public.providers p on p.id = ps.provider_id where p.city = 'Sangareddy') as services,
       (select count(*) from public.service_packages sp join public.provider_services ps on ps.id = sp.provider_service_id
          join public.providers p on p.id = ps.provider_id where p.city = 'Sangareddy') as packages,
       (select count(distinct ps.category_id) from public.provider_services ps join public.providers p on p.id = ps.provider_id
          where p.city = 'Sangareddy' and ps.active) as categories;

commit;
