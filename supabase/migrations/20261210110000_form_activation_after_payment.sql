-- Membership forms with online payment: like the door, the membership comes into being once the payment is in
-- (activate_membership), not before. The order's metadata.activate carries submission_id; bank details come from the
-- stored submission, which is accepted and linked here.
create or replace function public.activate_membership(p_order uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.pay_orders; a jsonb; d jsonb; v_type public.membership_types; v_contact uuid; v_start date; v_m uuid; v_id uuid;
  v_ids uuid[] := '{}'; v_fail text; v_sub public.form_submissions; v_today date := (now() at time zone 'Europe/Berlin')::date;
begin
  select * into o from public.pay_orders where id = p_order for update;
  if o.id is null or o.status <> 'paid' or o.source_module <> 'members' or not coalesce(o.metadata ? 'activate', false) then return null; end if;
  if o.metadata ? 'membership_id' then return (o.metadata->>'membership_id')::uuid; end if;
  a := o.metadata->'activate';
  v_contact := (a->>'contact_id')::uuid;
  v_start := (a->>'starts_on')::date;
  select * into v_type from public.membership_types where id = (a->>'type_id')::uuid and org_id = o.org_id;
  if v_type.id is null or not exists (select 1 from public.contacts where id = v_contact and org_id = o.org_id and deleted_at is null) then
    v_fail := 'invalid';
  elsif exists (select 1 from public.memberships where contact_id = v_contact and deleted_at is null and (ends_on is null or ends_on >= v_start)) then
    v_fail := 'overlap';
  end if;
  if v_fail is not null then
    update public.pay_orders set metadata = metadata || jsonb_build_object('activate_failed', v_fail) where id = p_order;
    return null;
  end if;
  -- The number reserved for this payment (sent to the provider with it); none = the trigger picks one.
  -- From a form: the bank details / mandate come from the stored submission (never through the order).
  if a ? 'submission_id' then
    select * into v_sub from public.form_submissions where id = (a->>'submission_id')::uuid and org_id = o.org_id;
  end if;
  insert into public.memberships (org_id, contact_id, type_id, starts_on, member_no, account_holder, iban, bic, mandate_signed_on)
  values (o.org_id, v_contact, v_type.id, v_start, nullif(a->>'member_no', ''),
    nullif(v_sub.data->'membership'->>'account_holder', ''), nullif(v_sub.data->'membership'->>'iban', ''), nullif(v_sub.data->'membership'->>'bic', ''),
    case when nullif(v_sub.data->'membership'->>'iban', '') is not null then v_sub.created_at::date end)
  returning id into v_m;
  if v_sub.id is not null then
    update public.form_submissions set status = 'accepted', contact_id = v_contact, membership_id = v_m where id = v_sub.id;
  end if;
  for d in select * from jsonb_array_elements(coalesce(a->'dues', '[]')) loop
    insert into public.member_dues (org_id, membership_id, kind, description, amount_cents, period_start, due_on, status, paid_on)
    values (o.org_id, v_m, d->>'kind', d->>'description', (d->>'amount_cents')::int, (d->>'period_start')::date, v_start, 'paid', v_today)
    returning id into v_id;
    v_ids := v_ids || v_id;
  end loop;
  update public.pay_orders set metadata = metadata || jsonb_build_object('membership_id', v_m, 'due_ids', to_jsonb(v_ids)) where id = p_order;
  return v_m;
end $$;
revoke execute on function public.activate_membership(uuid) from public, anon, authenticated;
