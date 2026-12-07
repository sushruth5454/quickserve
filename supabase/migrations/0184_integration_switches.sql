-- 0184: kill switches for the three external integrations (SMS OTP hook, push delivery, RazorpayX payouts).
-- push_delivery and payouts_automatic default ON to keep current hosted behaviour; sms_provider_hook defaults OFF.
-- The Auth SMS hook is inert until the owner turns this on AND sets the MSG91 secrets (see docs/29).
-- Edge functions treat a missing row as OFF (supabase/functions/_shared/feature-switch.ts), so this seed must apply.

insert into public.feature_flags (key, enabled, label, description, group_name, sort_order)
values
  ('sms_provider_hook', false, 'SMS OTP via MSG91 (Auth hook)', 'Delivers Supabase Auth phone OTPs through MSG91 with a DLT template. Off = send-sms-hook returns an error and no SMS is sent. Keep off until MSG91, DLT and hook secrets are configured.', 'Platform', 910),
  ('push_delivery', true, 'Push notification delivery', 'Sends queued notifications through the Expo push API. Off = outbox rows wait (not dropped) until switched on.', 'Platform', 920),
  ('payouts_automatic', true, 'Automatic provider payouts', 'Releases due provider payouts to RazorpayX/Route. Off = no new releases; reversals and reconciliation keep running. Held rows wait for the rail.', 'Payments', 930)
on conflict (key) do nothing;
