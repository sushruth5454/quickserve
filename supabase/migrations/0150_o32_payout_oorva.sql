create or replace function public.complete_transfer(p_transfer_id uuid, p_razorpay_transfer_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payout uuid;
  v_booking uuid;
  v_recipient uuid;
  v_amount int;
  v_sports_booking uuid;
begin
  update public.payout_transfers
     set status = 'transferred', razorpay_transfer_id = p_razorpay_transfer_id, transferred_at = now(), last_error = null
   where id = p_transfer_id and status = 'processing'
  returning payout_id into v_payout;
  if v_payout is null then
    return;
  end if;
  if not exists (select 1 from public.payout_transfers where payout_id = v_payout and status <> 'transferred') then
    -- Never overwrite a frozen (disputed) or otherwise non-pending payout.
    update public.payouts
       set status = 'transferred', transferred_at = now()
     where id = v_payout and status = 'pending'
    returning booking_id, coalesce(provider_id, payee_id), amount, sports_booking_id
         into v_booking, v_recipient, v_amount, v_sports_booking;
    if v_booking is not null and exists (select 1 from public.bookings where id = v_booking and status = 'completed') then
      perform public._set_status(v_booking, 'closed', null, 'payout transferred');
    end if;
    if v_recipient is not null then
      begin
        perform public._queue_notification(
          v_recipient, 'payout_sent', v_booking, 'Transfer recorded',
          '₹' || to_char(v_amount::numeric / 100, 'FM9999999990.00') || ' was recorded for transfer or offset. Bank confirmation is not available here.',
          jsonb_build_object(
            'url', '/earnings',
            'booking_id', v_booking,
            'sports_booking_id', v_sports_booking,
            'payout_id', v_payout,
            'transfer_id', p_transfer_id,
            'amount_paise', v_amount
          ),
          'payout-sent:' || v_payout::text
        );
      exception when others then
        raise warning 'payout notification skipped: %', sqlerrm;
      end;
    end if;
  end if;
end;
$$;
