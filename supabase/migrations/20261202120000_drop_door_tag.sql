-- No door_tag on membership types: which tag (if any) comes off once someone becomes a member is an automation
-- ("Mitgliedschaft angelegt → Tag entfernen"), so every org names its own tags. activate_membership() as before, without it.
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
  insert into public.memberships (org_id, contact_id, type_id, starts_on) values (o.org_id, v_contact, v_type.id, v_start) returning id into v_m;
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
alter table public.membership_types drop column door_tag;
