-- Door activations: the member number is known before the payment (so it can go to SumUp with the payment and be
-- found there later). reserve_member_no() gives a returning member their old number, else takes the next one of the
-- org's member range; activate_membership() then stores the membership with it. An abandoned payment leaves a gap
-- in the member numbers (a later try for the same person reuses the reserved number).
create or replace function public.reserve_member_no(p_org uuid, p_contact uuid, p_day date) returns text
language plpgsql security definer set search_path = '' as $$
declare v_no text; v_format text; v_birth date; v_n int;
begin
  perform pg_advisory_xact_lock(hashtextextended('memberships:' || p_org, 0));
  select m.member_no into v_no from public.memberships m
    where m.org_id = p_org and m.contact_id = p_contact and m.member_no is not null order by m.starts_on desc limit 1;
  if v_no is not null then return v_no; end if;
  insert into public.number_ranges (org_id, kind, format, next_number, yearly_reset)
    values (p_org, 'member', '{N}', coalesce((select max(m.number) + 1 from public.memberships m where m.org_id = p_org), 1), false)
    on conflict (org_id, kind) do nothing;
  select format into v_format from public.number_ranges where org_id = p_org and kind = 'member';
  select birthday into v_birth from public.contacts where id = p_contact;
  loop
    v_n := public.take_number(p_org, 'member', p_day);
    v_no := public.format_document_number(v_format, v_n, p_day, v_birth);
    exit when not exists (select 1 from public.memberships m where m.org_id = p_org and m.member_no = v_no);
  end loop;
  return v_no;
end $$;
revoke execute on function public.reserve_member_no(uuid, uuid, date) from public, anon, authenticated;

create or replace function public.activate_membership(p_order uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.pay_orders; a jsonb; d jsonb; v_type public.membership_types; v_contact uuid; v_start date; v_m uuid; v_id uuid;
  v_ids uuid[] := '{}'; v_fail text; v_today date := (now() at time zone 'Europe/Berlin')::date;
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
  insert into public.memberships (org_id, contact_id, type_id, starts_on, member_no)
  values (o.org_id, v_contact, v_type.id, v_start, nullif(a->>'member_no', '')) returning id into v_m;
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
