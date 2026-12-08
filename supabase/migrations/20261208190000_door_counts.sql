-- Door numbers (test run 08.12.):
-- 1. ticket_availability: a type without quota came out as 0 left, because greatest(null, 0) is 0 in Postgres
--    (null = unlimited since 20261012230000). Shown as "noch 0 frei" / "ausverkauft" in the event, door and key API.
-- 2. door_stats: "davon Abendkasse" counted member check-ins, which write a door order of the members module.
--    Only door sales count (module tickets, free door tickets too).

create or replace function public.ticket_availability(p_event uuid) returns table (type_id uuid, remaining int)
language sql stable security definer set search_path = '' as $$
  select t.id, nullif(least(
    case when t.quota is null then 2147483647
      else greatest(t.quota - (select count(*) from public.tickets k where k.type_id = t.id and public.ticket_live(k))::int, 0) end,
    case when t.guest_list_id is null then coalesce(public.event_left(p_event), 2147483647) else 2147483647 end), 2147483647)
  from public.ticket_types t where t.event_id = p_event and t.active;
$$;

create or replace function public.door_stats(p_event uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with t as (
    select k.type_id, k.status, coalesce(o.metadata->>'door', '') = 'true' and o.source_module = 'tickets' as door,
      k.guest_entry_id is not null and exists (select 1 from public.guest_checkins c where c.entry_id = k.guest_entry_id and c.event_id = p_event) as listed_in
    from public.tickets k left join public.pay_orders o on o.id = k.order_id
    where k.event_id = p_event and k.status in ('valid', 'used')
  ), a as (select * from public.ticket_availability(p_event))
  select jsonb_build_object(
    'types', coalesce((
      select jsonb_agg(jsonb_build_object('id', y.id, 'name', y.name,
          'kind', case when y.guest_list_id is not null then 'guests' when y.for_members then 'members' else 'shop' end,
          'expected', (select count(*) from t where t.type_id = y.id),
          'checked_in', (select count(*) from t where t.type_id = y.id and (t.status = 'used' or t.listed_in)),
          'left', (select a.remaining from a where a.type_id = y.id))
        order by y.position, y.created_at)
      from public.ticket_types y
      where y.event_id = p_event and (y.active or exists (select 1 from t where t.type_id = y.id))), '[]'::jsonb),
    'permanent_in', (select count(*) from public.guest_checkins c join public.guest_entries g on g.id = c.entry_id
                     join public.guest_lists l on l.id = g.list_id where c.event_id = p_event and l.event_id is null),
    'door_in', (select count(*) from t where t.door and t.status = 'used'),
    'left', public.event_left(p_event));
$$;
