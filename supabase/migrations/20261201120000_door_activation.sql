-- Door activation (#54): contacts carrying a membership type's door_tag can be activated into that type at the door,
-- once per person and type, after paying. The membership only exists once the door order is paid.

alter table public.membership_types add column door_tag text
  check (door_tag is null or length(trim(door_tag)) between 1 and 50);

-- The door's member search also finds contacts with a door tag (and nobody else): door_types = types the door may
-- activate them into now (no membership of that type outside the trash, no running or future membership at all),
-- door_used = types they already had.
drop function public.member_door_search(uuid, text);
create function public.member_door_search(p_event uuid, p_q text)
returns table (contact_id uuid, name text, member_no text, door_types uuid[], door_used uuid[])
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
    with dt as (select t.id, t.door_tag from public.membership_types t where t.org_id = v_org and t.active and t.door_tag is not null)
    select c.id,
      coalesce(nullif(trim(concat_ws(' ', c.first_name, c.last_name)), ''), c.company, c.email),
      (select m.member_no from public.memberships m where m.contact_id = c.id and m.deleted_at is null order by m.starts_on desc limit 1),
      coalesce((select array_agg(dt.id order by dt.id) from dt where dt.door_tag = any (c.tags)
        and not exists (select 1 from public.memberships m where m.contact_id = c.id and m.type_id = dt.id and m.deleted_at is null)
        and not exists (select 1 from public.memberships m where m.contact_id = c.id and m.deleted_at is null and (m.ends_on is null or m.ends_on >= v_today))), '{}'),
      coalesce((select array_agg(dt.id order by dt.id) from dt where dt.door_tag = any (c.tags)
        and exists (select 1 from public.memberships m where m.contact_id = c.id and m.type_id = dt.id and m.deleted_at is null)), '{}')
    from public.contacts c
    where c.org_id = v_org and c.deleted_at is null
      and (exists (select 1 from public.memberships m where m.contact_id = c.id and m.deleted_at is null)
        or exists (select 1 from dt where dt.door_tag = any (c.tags)))
      and (concat_ws(' ', c.first_name, c.last_name) ilike v_q or c.company ilike v_q or c.email ilike v_q or c.custom_search ilike v_q
        or exists (select 1 from public.memberships m where m.contact_id = c.id and m.deleted_at is null and m.member_no ilike v_q))
    order by c.id
    limit 20;
end $$;
revoke execute on function public.member_door_search(uuid, text) from public, anon;

-- Called by the payment fulfilment (service role) once a door activation order is paid: membership + paid dues + the
-- door tag removed, in one transaction. Idempotent (the order remembers its membership). Returns null when the order
-- isn't a paid activation, or when the person may not be activated (metadata.activate_failed says why).
create function public.activate_membership(p_order uuid) returns uuid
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
  elsif exists (select 1 from public.memberships where contact_id = v_contact and type_id = v_type.id and deleted_at is null) then
    v_fail := 'used';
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
