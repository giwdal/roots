-- Membership type guards (final review).
-- 1) The list of roles that may give a type (assign_roles) only changes by someone who may give the type now
--    (spec §2: only admins set Ehrenmitglied). A role delete cleans the lists from its own trigger (depth > 1): allowed.
create function public.membership_types_assign_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.assign_roles is distinct from new.assign_roles and pg_trigger_depth() = 1
    and not public.can_assign_type(old.org_id, old.id) then raise exception 'type_not_assignable'; end if;
  return new;
end $$;
create trigger membership_types_assign_guard before update of assign_roles on public.membership_types
  for each row execute function public.membership_types_assign_guard();

-- 2) A type's fee, interval or additional flag changes: the pauses of its people follow (the App/API reprice the dues).
create function public.membership_types_sync_pauses() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.sync_membership_pauses(c) from (
    select distinct m.contact_id c from public.memberships m where m.type_id = new.id and m.deleted_at is null) x;
  return null;
end $$;
revoke execute on function public.membership_types_sync_pauses() from public, anon, authenticated;
create trigger membership_types_sync_pauses after update of fee_cents, interval, additional on public.membership_types
  for each row when (old.fee_cents is distinct from new.fee_cents or old.interval is distinct from new.interval or old.additional is distinct from new.additional)
  execute function public.membership_types_sync_pauses();

-- 3) Door: an additional membership ranks first only while it runs; when nothing runs, the newest start counts.
create or replace function public.member_door_rows(p_org uuid, p_event uuid, p_contact uuid default null) returns setof jsonb
language sql stable security definer set search_path = '' as $$
  with t as (select (now() at time zone 'Europe/Berlin')::date as d),
  cur as (
    select distinct on (x.contact_id) x.id, x.contact_id, x.member_no, x.starts_on, x.ends_on, x.paused_from, x.paused_until, y.name as type_name, y.visit_limit,
      y.visit_event_types
    from public.memberships x join public.membership_types y on y.id = x.type_id cross join t
    where x.org_id = p_org and x.deleted_at is null and (p_contact is null or x.contact_id = p_contact)
    order by x.contact_id, (x.starts_on <= t.d and (x.ends_on is null or x.ends_on >= t.d)) desc,
      (y.additional and x.starts_on <= t.d and (x.ends_on is null or x.ends_on >= t.d)) desc,
      not coalesce(x.paused_from <= t.d and (x.paused_until is null or x.paused_until >= t.d), false) desc, x.starts_on desc),
  v as (
    select k.contact_id,
      count(*) filter (where (cur.visit_event_types is null or e.event_type_id = any(cur.visit_event_types))
                         and (k.checked_in_at at time zone 'Europe/Berlin')::date >= cur.starts_on
                         and not exists (select 1 from public.memberships z join public.membership_types zt on zt.id = z.type_id
                           where z.contact_id = k.contact_id and z.deleted_at is null and zt.additional
                             and z.starts_on <= (k.checked_in_at at time zone 'Europe/Berlin')::date
                             and (z.ends_on is null or z.ends_on >= (k.checked_in_at at time zone 'Europe/Berlin')::date))) as n,
      max(k.checked_in_at) as last_visit, max(k.checked_in_at) filter (where k.event_id = p_event) as here
    from public.tickets k join public.ticket_types y on y.id = k.type_id
      join public.events e on e.id = k.event_id join cur on cur.contact_id = k.contact_id
    where k.org_id = p_org and y.for_members and k.status = 'used' and e.deleted_at is null and (p_contact is null or k.contact_id = p_contact)
    group by 1),
  d as (
    select u.membership_id, count(*) as n, sum(u.amount_cents) as cents
    from public.member_dues u cross join t
    where u.org_id = p_org and u.status = 'open' and u.due_on < t.d
    group by 1)
  select jsonb_build_object(
    'contact_id', c.id, 'code', c.member_code,
    'number', nullif(upper(regexp_replace(coalesce(cur.member_no, ''), '[^A-Za-z0-9]', '', 'g')), ''),
    'name', coalesce(nullif(trim(concat_ws(' ', c.first_name, c.last_name)), ''), c.company, c.email),
    'membership_id', cur.id, 'member_no', cur.member_no, 'type', cur.type_name,
    'state', case when cur.starts_on > t.d then 'upcoming' when cur.ends_on < t.d then 'ended' else 'active' end,
    'ends_on', cur.ends_on,
    'paused', coalesce(cur.paused_from <= t.d and (cur.paused_until is null or cur.paused_until >= t.d), false),
    'paused_until', cur.paused_until,
    'overdue_count', coalesce(d.n, 0), 'overdue_cents', coalesce(d.cents, 0),
    'visits', coalesce(v.n, 0), 'visit_limit', cur.visit_limit,
    -- no list: every event counts; with a list an event without a type does not count
    'event_counts', cur.visit_event_types is null
      or coalesce((select e.event_type_id = any(cur.visit_event_types) from public.events e where e.id = p_event), false),
    'last_visit', v.last_visit, 'checked_in_at', v.here)
  from cur join public.contacts c on c.id = cur.contact_id and c.deleted_at is null cross join t
  left join v on v.contact_id = c.id left join d on d.membership_id = cur.id;
$$;
