-- Door, generic (#54): the search finds every contact (members first, with their tags), any active membership type
-- can be added at the door, and there is no "once per person and type" block: the door card shows the person's earlier
-- memberships and the box office decides. A type's door_tag only says which tag comes off once the membership exists.
drop function public.member_door_search(uuid, text);
create function public.member_door_search(p_event uuid, p_q text)
returns table (contact_id uuid, name text, member_no text, active_type text, tags text[])
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid; v_q text := '%' || replace(replace(replace(trim(coalesce(p_q, '')), '\', ''), '%', ''), '_', '') || '%';
  v_today date := (now() at time zone 'Europe/Berlin')::date;
begin
  select e.org_id into v_org from public.events e where e.id = p_event and e.deleted_at is null;
  if v_org is null or not public.module_enabled(v_org, 'members') or not public.has_perm(v_org, 'tickets.scan') then
    raise exception 'not_allowed';
  end if;
  if length(trim(coalesce(p_q, ''))) < 2 then return; end if;
  return query
    select c.id, coalesce(nullif(trim(concat_ws(' ', c.first_name, c.last_name)), ''), c.company, c.email), m.member_no, m.active_type, c.tags
    from public.contacts c
    left join lateral (
      select x.member_no, case when x.starts_on <= v_today and (x.ends_on is null or x.ends_on >= v_today) then y.name end as active_type
      from public.memberships x left join public.membership_types y on y.id = x.type_id
      where x.contact_id = c.id and x.org_id = v_org and x.deleted_at is null
      order by (x.starts_on <= v_today and (x.ends_on is null or x.ends_on >= v_today)) desc, x.starts_on desc
      limit 1) m on true
    where c.org_id = v_org and c.deleted_at is null
      and (concat_ws(' ', c.first_name, c.last_name) ilike v_q or c.company ilike v_q or c.email ilike v_q or c.custom_search ilike v_q
        or exists (select 1 from public.memberships x where x.contact_id = c.id and x.deleted_at is null and x.member_no ilike v_q))
    order by (m.active_type is not null) desc, 2
    limit 20;
end $$;
revoke execute on function public.member_door_search(uuid, text) from public, anon;

-- As before, without the "had this type before" block: only a running or future membership stops it.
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
  if v_type.door_tag is not null then
    update public.contacts set tags = array_remove(tags, v_type.door_tag) where id = v_contact;
  end if;
  update public.pay_orders set metadata = metadata || jsonb_build_object('membership_id', v_m, 'due_ids', to_jsonb(v_ids)) where id = p_order;
  return v_m;
end $$;
revoke execute on function public.activate_membership(uuid) from public, anon, authenticated;
