-- A membership with a visit limit ends on the day its last visit is used (door check-in).
create or replace function public.member_door(p_event uuid, p_code text, p_contact uuid default null, p_admit boolean default false, p_override boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid; v_title text; v_q text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  c record; v_info jsonb; v_type uuid; v_order uuid; v_ticket uuid; v_code text; v_visits int;
begin
  select org_id, title into v_org, v_title from public.events where id = p_event and deleted_at is null;
  if v_org is null or not public.module_enabled(v_org, 'tickets') or not public.module_enabled(v_org, 'members')
     or not public.has_perm(v_org, 'tickets.scan') then
    raise exception 'not_allowed';
  end if;
  select x.id, x.first_name, x.last_name, x.company, x.email into c from public.contacts x
    where x.org_id = v_org and x.deleted_at is null
      and (x.id = p_contact or (v_q <> '' and (x.member_code = v_q or exists (
        select 1 from public.memberships m where m.contact_id = x.id and m.org_id = v_org and m.deleted_at is null
          and upper(regexp_replace(coalesce(m.member_no, ''), '[^A-Za-z0-9]', '', 'g')) = v_q))))
    order by (x.member_code = v_q) desc nulls last
    limit 1;
  if c.id is null then return jsonb_build_object('result', 'invalid'); end if;

  perform pg_advisory_xact_lock(hashtext(p_event::text || c.id::text)); -- two scanners, one person
  select r into v_info from public.member_door_rows(v_org, p_event, c.id) r;
  if v_info is null then
    return jsonb_build_object('result', 'not_member', 'contact_id', c.id,
      'name', coalesce(nullif(trim(concat_ws(' ', c.first_name, c.last_name)), ''), c.company, c.email));
  end if;
  v_info := v_info || jsonb_build_object('full', coalesce(public.event_left(p_event) = 0, false));
  if v_info->>'checked_in_at' is not null then return v_info || jsonb_build_object('result', 'already'); end if;
  -- Limit reached at an event that counts: blocked until someone lets them in on purpose.
  if (v_info->>'visit_limit') is not null and (v_info->>'event_counts')::boolean
     and (v_info->>'visits')::int >= (v_info->>'visit_limit')::int and not p_override then
    return v_info || jsonb_build_object('result', 'limit');
  end if;
  if not p_admit then return v_info || jsonb_build_object('result', 'member'); end if;

  insert into public.ticket_types (org_id, event_id, name, price, active, for_members)
    values (v_org, p_event, 'Mitglieder', 0, false, true) on conflict do nothing;
  select id into v_type from public.ticket_types where event_id = p_event and for_members;
  insert into public.pay_orders (org_id, source_module, source_id, amount_total, status, paid_at, fulfilled_at, customer_name, customer_email, metadata)
    values (v_org, 'members', v_info->>'membership_id', 0, 'paid', now(), now(), v_info->>'name', c.email, jsonb_build_object('door', true, 'override', p_override))
    returning id into v_order;
  loop
    v_code := (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, n) % 32), 1), '')
               from extensions.gen_random_bytes(10) b, generate_series(0, 9) n);
    exit when not exists (select 1 from public.tickets where code = v_code);
  end loop;
  insert into public.tickets (org_id, event_id, type_id, order_id, contact_id, code, holder_name, status, price, checked_in_at, checked_in_by)
    values (v_org, p_event, v_type, v_order, c.id, v_code, v_info->>'name', 'used', 0, now(), auth.uid())
    returning id into v_ticket;
  v_visits := (v_info->>'visits')::int + case when (v_info->>'event_counts')::boolean then 1 else 0 end;
  -- The visit that fills the limit uses the membership up: it ends today (still valid for the rest of the day).
  if (v_info->>'visit_limit') is not null and v_visits >= (v_info->>'visit_limit')::int then
    update public.memberships set ends_on = (now() at time zone 'Europe/Berlin')::date
      where id = (v_info->>'membership_id')::uuid and (ends_on is null or ends_on > (now() at time zone 'Europe/Berlin')::date);
  end if;
  perform public.emit_event(v_org, 'membership.checked_in', jsonb_build_object('contact_id', c.id, 'membership_id', v_info->>'membership_id',
    'event_id', p_event, 'name', v_info->>'name', 'number', v_info->>'member_no', 'title', v_title, 'visits', v_visits),
    'tickets', v_ticket::text);
  return v_info || jsonb_build_object('result', 'ok', 'checked_in_at', now(), 'visits', v_visits);
end $$;
