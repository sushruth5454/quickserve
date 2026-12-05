-- WP5 / UX-PRO-006: provider replies to customer reviews.
--
-- Rollback (forward-only migration; run manually only if the feature must be removed):
--   drop function if exists public.reply_to_review(uuid, text);
--   alter table public.reviews drop column if exists provider_reply_at;
--   delete from public.feature_flags where key = 'review_replies';
-- Turning the `review_replies` switch OFF is the normal, non-destructive revert: the RPC refuses
-- every call and the app hides the reply UI. Stored replies are kept and stay readable.

alter table public.reviews add column if not exists provider_reply_at timestamptz;

insert into public.feature_flags (key, enabled, label, description, group_name, sort_order)
values
  ('review_replies', false, 'Provider review replies', 'Providers cannot reply to reviews and the reply UI is hidden; stored replies stay readable', 'Marketplace', 86)
on conflict (key) do nothing;

create or replace function public.reply_to_review(p_review_id uuid, p_reply text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._require_uid();
  v_reply text := regexp_replace(coalesce(p_reply, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_review public.reviews%rowtype;
  v_first_at timestamptz;
begin
  if not public._feature_enabled('review_replies') then
    raise exception 'Review replies are not available' using errcode = 'P0001';
  end if;
  if char_length(v_reply) < 1 or char_length(v_reply) > 1000 then
    raise exception 'Reply must be between 1 and 1000 characters' using errcode = 'P0001';
  end if;

  select * into v_review from public.reviews where id = p_review_id for update;
  -- Unknown review and not-your-review are indistinguishable on purpose.
  if not found or v_review.provider_id <> v_uid then
    raise exception 'You cannot reply to this review' using errcode = '42501';
  end if;

  if v_review.provider_reply is not null and v_review.provider_reply_at is null then
    raise exception 'This review already has a reply' using errcode = 'P0001';
  end if;
  if v_review.provider_reply_at is not null
     and now() > v_review.provider_reply_at + interval '7 days' then
    raise exception 'The 7-day window to edit this reply has ended' using errcode = 'P0001';
  end if;

  -- provider_reply_at anchors the edit window, so an edit never moves it.
  v_first_at := coalesce(v_review.provider_reply_at, now());
  update public.reviews
     set provider_reply = v_reply,
         provider_reply_at = v_first_at
   where id = p_review_id;

  return jsonb_build_object(
    'id', p_review_id,
    'provider_reply', v_reply,
    'provider_reply_at', v_first_at,
    'editable_until', v_first_at + interval '7 days'
  );
end;
$$;

revoke all on function public.reply_to_review(uuid, text) from public, anon;
grant execute on function public.reply_to_review(uuid, text) to authenticated;
