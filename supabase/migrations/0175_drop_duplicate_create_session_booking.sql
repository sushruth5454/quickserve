-- Drop the stale 12-argument overload of _create_session_booking.
--
-- Migration 0030 defined the 12-argument function. Migration 0065 added a 13th
-- argument (p_service_amount_override int default null) with CREATE OR REPLACE,
-- which PostgreSQL treats as a new overload rather than a replacement. Calls with
-- 12 arguments then match both overloads, so PostgreSQL raises 42725
-- ("function ... is not unique") and every time-based booking through
-- public.create_session_booking fails. The 13-argument version (latest body from
-- 0079) is a superset, so dropping the 12-argument version keeps behaviour and
-- 12-argument callers resolve to the 13-argument function via its default.
drop function if exists public._create_session_booking(
  uuid, uuid, uuid, timestamptz, int, text, text, double precision, double precision, text, uuid, uuid
);
