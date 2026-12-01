-- Door activation (#54): a fully refunded activation order ends its membership today and cancels its dues, so nobody
-- is reminded of money they got back. Called by the payment fulfilment (service role); idempotent. The membership stays
-- in the history (and still counts for "once per person and type"); a new one is made by hand if wanted.
create function public.refund_activation(p_order uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.pay_orders; v_m uuid; v_today date := (now() at time zone 'Europe/Berlin')::date;
begin
  select * into o from public.pay_orders where id = p_order;
  if o.id is null or o.status <> 'refunded' or not coalesce(o.metadata ? 'membership_id', false) then return; end if;
  v_m := (o.metadata->>'membership_id')::uuid;
  update public.member_dues set status = 'cancelled', paid_on = null
    where org_id = o.org_id and membership_id = v_m and status <> 'cancelled'
      and id in (select (x #>> '{}')::uuid from jsonb_array_elements(coalesce(o.metadata->'due_ids', '[]')) x);
  update public.memberships set ends_on = greatest(starts_on, v_today)
    where id = v_m and org_id = o.org_id and (ends_on is null or ends_on > greatest(starts_on, v_today));
end $$;
revoke execute on function public.refund_activation(uuid) from public, anon, authenticated;
