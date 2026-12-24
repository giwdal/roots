-- Per event, events.door.member_entry says which membership types get in on their membership alone: missing = all,
-- [] = none (members need a ticket), [ids] = those types. Others show their card and the door checks in their ticket.

-- One row per person let in, whatever the way: on their membership (via member, written by member_door()), with a
-- ticket (via ticket) or from a guest list (via guest). Tickets and guest lists keep their own state (tickets.status,
-- guest_checkins); triggers mirror them here, so this table answers "who came in, when and how" for every event.
create table public.checkins (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  event_id uuid not null references public.events on delete cascade,
  via text not null check (via in ('member', 'ticket', 'guest')),
  contact_id uuid references public.contacts on delete cascade,
  membership_id uuid references public.memberships on delete set null,
  ticket_id uuid references public.tickets on delete cascade,
  guest_entry_id uuid references public.guest_entries on delete cascade,
  override boolean not null default false,
  checked_in_at timestamptz not null default now(),
  checked_in_by uuid,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  check ((via = 'member' and contact_id is not null) or (via = 'ticket' and ticket_id is not null) or (via = 'guest' and guest_entry_id is not null))
);
create unique index checkins_member on public.checkins (event_id, contact_id) where via = 'member';
create unique index checkins_ticket on public.checkins (ticket_id) where via = 'ticket';
create unique index checkins_guest on public.checkins (event_id, guest_entry_id) where via = 'guest';
create index checkins_event on public.checkins (event_id, checked_in_at desc);
create index checkins_contact on public.checkins (contact_id);
create index checkins_org on public.checkins (org_id);
select public.enable_audit('public.checkins');
alter table public.checkins enable row level security;
revoke all on public.checkins from anon;
revoke insert, update on public.checkins from authenticated; -- written by member_door() and the triggers below
create policy "view checkins" on public.checkins for select to authenticated
  using (org_id in (select public.perm_orgs('tickets.scan')) or org_id in (select public.perm_orgs('tickets.view'))
    or org_id in (select public.perm_orgs('members.view')) or org_id in (select public.perm_orgs('guestlists.view')));
create policy "undo member checkin" on public.checkins for delete to authenticated
  using (via = 'member' and org_id in (select public.module_orgs('members')) and org_id in (select public.perm_orgs('tickets.scan')));

-- The free "Mitglieder" tickets the door used to write become check-ins; the tickets, their 0 € orders and types go.
insert into public.checkins (org_id, event_id, via, contact_id, membership_id, override, checked_in_at, checked_in_by, created_at)
  select k.org_id, k.event_id, 'member', k.contact_id, (select m.id from public.memberships m where m.id::text = o.source_id),
    coalesce(o.metadata->>'override', '') = 'true', k.checked_in_at, k.checked_in_by, k.checked_in_at
  from public.tickets k join public.ticket_types y on y.id = k.type_id left join public.pay_orders o on o.id = k.order_id
  where y.for_members and k.status = 'used' and k.contact_id is not null and k.checked_in_at is not null
  on conflict do nothing;
create temp table old_member_orders on commit drop as
  select k.order_id as id from public.tickets k join public.ticket_types y on y.id = k.type_id where y.for_members and k.order_id is not null;
delete from public.tickets k using public.ticket_types y where y.id = k.type_id and y.for_members;
delete from public.pay_orders o where o.id in (select id from old_member_orders) and o.amount_total = 0 and o.source_module = 'members'
  and not exists (select 1 from public.tickets k where k.order_id = o.id);
delete from public.ticket_types where for_members;

CREATE OR REPLACE FUNCTION public.member_door_rows(p_org uuid, p_event uuid, p_contact uuid DEFAULT NULL::uuid)
 RETURNS SETOF jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $fn$
  with t as (select (now() at time zone 'Europe/Berlin')::date as d),
  cur as (
    select distinct on (x.contact_id) x.id, x.type_id, x.contact_id, x.member_no, x.starts_on, x.ends_on, x.paused_from, x.paused_until, y.name as type_name, y.visit_limit,
      y.visit_event_types, coalesce((x.meta ->> 'visits_before')::int, 0) as visits_before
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
    from public.checkins k
      join public.events e on e.id = k.event_id join cur on cur.contact_id = k.contact_id
    where k.org_id = p_org and k.via = 'member' and e.deleted_at is null and (p_contact is null or k.contact_id = p_contact)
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
    'visits', coalesce(v.n, 0) + cur.visits_before, 'visit_limit', cur.visit_limit,
    -- no list: every event counts; with a list an event without a type does not count
    'event_counts', cur.visit_event_types is null
      or coalesce((select e.event_type_id = any(cur.visit_event_types) from public.events e where e.id = p_event), false),
    'last_visit', v.last_visit,
    -- entry: does the membership itself let them in here? If not, their ticket for this event does (ticket_code).
    'type_id', cur.type_id, 'entry', en.ok, 'ticket_code', tk.code,
    'checked_in_at', case when en.ok then v.here when tk.status = 'used' then tk.checked_in_at end)
  from cur join public.contacts c on c.id = cur.contact_id and c.deleted_at is null cross join t
  left join v on v.contact_id = c.id left join d on d.membership_id = cur.id
  cross join (select (select e.door -> 'member_entry' from public.events e where e.id = p_event) as list) ev
  cross join lateral (select coalesce(jsonb_typeof(ev.list) <> 'array' or ev.list ? cur.type_id::text, true) as ok) en
  left join lateral (
    select k.code, k.status, k.checked_in_at from public.tickets k left join public.pay_orders o on o.id = k.order_id
    where k.event_id = p_event and k.status in ('valid', 'used') and k.guest_entry_id is null
      and (k.contact_id = c.id or (c.email is not null and lower(o.customer_email) = lower(c.email)))
    order by (k.status = 'valid') desc, k.created_at limit 1) tk on not en.ok;
$fn$;

CREATE OR REPLACE FUNCTION public.member_door(p_event uuid, p_code text, p_contact uuid DEFAULT NULL::uuid, p_admit boolean DEFAULT false, p_override boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $fn$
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
  -- This event needs a ticket from this membership type: the card stands for the person's ticket.
  if not (v_info->>'entry')::boolean then
    if v_info->>'ticket_code' is null then return v_info || jsonb_build_object('result', 'no_ticket'); end if;
    if not p_admit then return v_info || jsonb_build_object('result', 'member'); end if;
    perform public.check_in_ticket(p_event, v_info->>'ticket_code');
    return v_info || jsonb_build_object('result', 'ok', 'checked_in_at', now());
  end if;
  -- Limit reached at an event that counts: blocked until someone lets them in on purpose.
  if (v_info->>'visit_limit') is not null and (v_info->>'event_counts')::boolean
     and (v_info->>'visits')::int >= (v_info->>'visit_limit')::int and not p_override then
    return v_info || jsonb_build_object('result', 'limit');
  end if;
  if not p_admit then return v_info || jsonb_build_object('result', 'member'); end if;

  insert into public.checkins (org_id, event_id, via, contact_id, membership_id, override, checked_in_by)
    values (v_org, p_event, 'member', c.id, (v_info->>'membership_id')::uuid, p_override, auth.uid())
    returning id into v_ticket;
  v_visits := (v_info->>'visits')::int + case when (v_info->>'event_counts')::boolean then 1 else 0 end;
  perform public.emit_event(v_org, 'membership.checked_in', jsonb_build_object('contact_id', c.id, 'membership_id', v_info->>'membership_id',
    'event_id', p_event, 'name', v_info->>'name', 'number', v_info->>'member_no', 'title', v_title, 'visits', v_visits),
    'tickets', v_ticket::text);
  return v_info || jsonb_build_object('result', 'ok', 'checked_in_at', now(), 'visits', v_visits);
end $fn$;

CREATE OR REPLACE FUNCTION public.door_stats(p_event uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $fn$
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
    'members_in', (select count(*) from public.checkins m where m.event_id = p_event and m.via = 'member'),
    'door_in', (select count(*) from t where t.door and t.status = 'used'),
    'left', public.event_left(p_event));
$fn$;

CREATE OR REPLACE FUNCTION public.event_left(p_event uuid, p_token text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $fn$
  select case when e.capacity is null then null else greatest(e.capacity
    - (select count(*) from public.tickets k where k.event_id = e.id and k.guest_entry_id is null and public.ticket_live(k))::int
    - (select count(*) from public.checkins m where m.event_id = e.id and m.via = 'member')::int
    - (select coalesce(sum(w.quantity), 0) from public.event_waitlist w
       where w.event_id = e.id and w.status = 'offered' and w.offered_until > now() and w.token is distinct from p_token)::int, 0) end
  from public.events e where e.id = p_event;
$fn$;

CREATE OR REPLACE FUNCTION public.report_kpis(p_org uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $fn$
declare
  v_today date := (now() at time zone 'Europe/Berlin')::date;
  f timestamptz := p_from::timestamp at time zone 'Europe/Berlin';
  t timestamptz := (p_to + 1)::timestamp at time zone 'Europe/Berlin';
  out jsonb := jsonb_build_object('from', p_from, 'to', p_to);
  v_members boolean := public.report_can(p_org, 'members');
  v_tickets boolean := public.report_can(p_org, 'tickets');
  v_guests boolean := public.report_can(p_org, 'guestlists');
begin
  if not public.module_enabled(p_org, 'reports') or not public.has_perm(p_org, 'reports.view') then raise exception 'not_allowed'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 3660 then raise exception 'invalid_input'; end if;

  if public.report_can(p_org, 'crm') then
    out := out || jsonb_build_object('contacts', jsonb_build_object(
      'total', (select count(*) from public.contacts where org_id = p_org and deleted_at is null),
      'new', (select count(*) from public.contacts where org_id = p_org and deleted_at is null and created_at >= f and created_at < t)));
  end if;

  if v_members then
    out := out || jsonb_build_object('members', (
      with m as (
        select x.*, y.name as type_name,
          x.starts_on <= v_today and (x.ends_on is null or x.ends_on >= v_today) as active
        from public.memberships x join public.membership_types y on y.id = x.type_id
        where x.org_id = p_org and x.deleted_at is null),
      d as (select * from public.member_dues where org_id = p_org)
      select jsonb_build_object(
        'active', (select count(*) from m where active),
        'joined', (select count(*) from m where starts_on between p_from and p_to),
        'left', (select count(*) from m where ends_on between p_from and p_to),
        'paused', (select count(*) from m where active and paused_from <= v_today and (paused_until is null or paused_until >= v_today)),
        'fee_free', (select count(*) from m where active and fee_free_until >= v_today),
        'by_type', coalesce((select jsonb_agg(jsonb_build_object('type', type_name, 'active', n) order by n desc)
          from (select type_name, count(*) as n from m where active group by type_name) s), '[]'),
        'months', coalesce((select jsonb_agg(jsonb_build_object('month', to_char(mo, 'YYYY-MM'),
            'joined', (select count(*) from m where date_trunc('month', starts_on) = mo),
            'left', (select count(*) from m where date_trunc('month', ends_on) = mo)) order by mo)
          from generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') mo), '[]'),
        'dues_open_cents', (select coalesce(sum(amount_cents), 0) from d where status = 'open'),
        'dues_overdue_cents', (select coalesce(sum(amount_cents), 0) from d where status = 'open' and due_on < v_today),
        'dues_overdue_people', (select count(distinct membership_id) from d where status = 'open' and due_on < v_today),
        'dues_paid_cents', (select coalesce(sum(amount_cents), 0) from d where status = 'paid' and paid_on between p_from and p_to))));
  end if;

  if public.report_can(p_org, 'events') then
    out := out || jsonb_build_object('events', (
      with e as (
        select id, title, starts_at, capacity from public.events
        where org_id = p_org and deleted_at is null and status <> 'draft' and starts_at >= f and starts_at < t),
      k as (
        select k.event_id, k.status, k.price, y.for_members, k.guest_entry_id, mt.name as member_type
        from public.tickets k join public.ticket_types y on y.id = k.type_id
        left join public.pay_orders o on y.for_members and o.id = k.order_id
        left join public.memberships ms on y.for_members and ms.id::text = o.source_id
        left join public.membership_types mt on mt.id = ms.type_id
        where v_tickets and k.org_id = p_org and k.event_id in (select id from e) and k.status in ('valid', 'used')),
      g as (select event_id, count(*) as n from public.guest_checkins where v_guests and org_id = p_org and event_id in (select id from e) group by event_id),
      rows as (
        select e.id, e.title, e.starts_at, e.capacity,
          (select count(*) from k where k.event_id = e.id and not k.for_members) as sold,
          (select coalesce(sum(k.price), 0) from k where k.event_id = e.id and not k.for_members) as revenue_cents,
          (select count(*) from k where k.event_id = e.id and not k.for_members and k.status = 'used' and (k.guest_entry_id is null or not v_guests)) as tickets_in,
          (select count(*) from public.checkins mc where mc.event_id = e.id and mc.via = 'member') as members_in,
          coalesce((select n from g where g.event_id = e.id), 0) as guests_in,
          (select coalesce(jsonb_object_agg(member_type, n), '{}') from (select coalesce(mt.name, '–') as member_type, count(*) as n
            from public.checkins mc left join public.memberships ms on ms.id = mc.membership_id left join public.membership_types mt on mt.id = ms.type_id
            where v_members and mc.via = 'member' and mc.event_id = e.id group by 1) s) as members_by_type
        from e)
      select jsonb_build_object(
        'count', (select count(*) from rows),
        'sold', (select coalesce(sum(sold), 0) from rows),
        'revenue_cents', (select coalesce(sum(revenue_cents), 0) from rows),
        'tickets_in', (select coalesce(sum(tickets_in), 0) from rows),
        'members_in', (select coalesce(sum(members_in), 0) from rows),
        'guests_in', (select coalesce(sum(guests_in), 0) from rows),
        'members_by_type', (select coalesce(jsonb_object_agg(member_type, n), '{}') from (select coalesce(mt.name, '–') as member_type, count(*) as n
          from public.checkins mc left join public.memberships ms on ms.id = mc.membership_id left join public.membership_types mt on mt.id = ms.type_id
          where v_members and mc.via = 'member' and mc.event_id in (select id from e) group by 1) s),
        'list', coalesce((select jsonb_agg(to_jsonb(rows) order by starts_at desc) from (select * from rows order by starts_at desc limit 100) rows), '[]'),
        'tickets', v_tickets, 'guests', v_guests)));
  end if;

  if public.report_can(p_org, 'payments') then
    out := out || jsonb_build_object('payments', (
      with o as (
        select source_module, amount_total from public.pay_orders
        where org_id = p_org and amount_total > 0 and paid_at >= f and paid_at < t and status in ('paid', 'partially_refunded', 'refunded'))
      select jsonb_build_object('orders', (select count(*) from o), 'gross_cents', (select coalesce(sum(amount_total), 0) from o),
        'by_source', (select coalesce(jsonb_object_agg(source_module, cents), '{}') from (select source_module, sum(amount_total) as cents from o group by 1) s))));
  end if;

  if public.report_can(p_org, 'shifts') then
    out := out || jsonb_build_object('shifts', jsonb_build_object(
      'count', (select count(*) from public.shifts where org_id = p_org and starts_at >= f and starts_at < t),
      'needed', (select coalesce(sum(needed), 0) from public.shifts where org_id = p_org and starts_at >= f and starts_at < t),
      'assigned', (select count(*) from public.shift_assignments a join public.shifts s on s.id = a.shift_id
        where a.org_id = p_org and a.status = 'assigned' and s.starts_at >= f and s.starts_at < t),
      'worked_minutes', (select coalesce(round(sum(extract(epoch from ended_at - started_at) / 60 - coalesce(break_minutes, 0))), 0)
        from public.time_entries where org_id = p_org and ended_at is not null and started_at >= f and started_at < t)));
  end if;

  if public.report_can(p_org, 'forms') then
    out := out || jsonb_build_object('forms', jsonb_build_object(
      'submissions', (select count(*) from public.form_submissions where org_id = p_org and created_at >= f and created_at < t)));
  end if;

  if public.report_can(p_org, 'invoices') then
    out := out || jsonb_build_object('invoices', jsonb_build_object(
      'issued', (select count(*) from public.documents where org_id = p_org and kind = 'invoice' and status <> 'draft' and issue_date between p_from and p_to),
      'issued_cents', (select coalesce(sum(gross_total), 0) from public.documents where org_id = p_org and kind = 'invoice' and status <> 'draft' and issue_date between p_from and p_to),
      'paid_cents', (select coalesce(sum(gross_total), 0) from public.documents where org_id = p_org and kind = 'invoice' and status = 'paid' and paid_at >= f and paid_at < t),
      'open_cents', (select coalesce(sum(gross_total), 0) from public.documents where org_id = p_org and kind = 'invoice' and status = 'sent'),
      'overdue_cents', (select coalesce(sum(gross_total), 0) from public.documents where org_id = p_org and kind = 'invoice' and status = 'sent' and due_date < v_today)));
  end if;

  if public.report_can(p_org, 'courses') then
    out := out || jsonb_build_object('courses', jsonb_build_object(
      'courses', (select count(*) from public.courses where org_id = p_org and deleted_at is null),
      'enrolled', (select count(*) from public.course_participants where org_id = p_org and status = 'enrolled'),
      'waiting', (select count(*) from public.course_participants where org_id = p_org and status = 'waiting')));
  end if;

  if public.report_can(p_org, 'email') then
    out := out || jsonb_build_object('email', (
      select jsonb_build_object('sent', count(*), 'delivered', count(*) filter (where delivery = 'delivered'),
        'bounced', count(*) filter (where delivery = 'bounced'), 'complained', count(*) filter (where delivery = 'complained'))
      from public.email_sends where org_id = p_org and sent_at >= f and sent_at < t));
  end if;

  if public.report_can(p_org, 'cashbook') then
    out := out || jsonb_build_object('cashbook', (
      with e as (select * from public.cash_entries where org_id = p_org and booked_on between p_from and p_to)
      select jsonb_build_object(
        'income_cents', (select coalesce(sum(amount_cents), 0) from e where amount_cents > 0),
        'expense_cents', (select coalesce(-sum(amount_cents), 0) from e where amount_cents < 0),
        'entries', (select count(*) from e),
        'by_sphere', (select coalesce(jsonb_object_agg(coalesce(sphere, '–'), jsonb_build_object('income_cents', inc, 'expense_cents', exp)), '{}')
          from (select sphere, coalesce(sum(amount_cents) filter (where amount_cents > 0), 0) as inc, coalesce(-sum(amount_cents) filter (where amount_cents < 0), 0) as exp
                from e group by sphere) s),
        'accounts', (select coalesce(jsonb_agg(jsonb_build_object('name', a.name, 'balance_cents',
            a.opening_cents + coalesce((select sum(x.amount_cents) from public.cash_entries x where x.account_id = a.id and x.booked_on <= p_to), 0)) order by a.name), '[]')
          from public.cash_accounts a where a.org_id = p_org and a.active))));
  end if;

  return out;
end $fn$;

-- Tickets: used = let in. A guest's own ticket is not tracked here, the guest check-in is.
create function public.tickets_track_checkin() returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  if tg_op = 'UPDATE' and old.status = 'used' and new.status <> 'used' then
    delete from public.checkins where ticket_id = old.id;
  end if;
  if new.status = 'used' and new.guest_entry_id is null and (tg_op = 'INSERT' or old.status <> 'used') then
    insert into public.checkins (org_id, event_id, via, ticket_id, contact_id, checked_in_at, checked_in_by)
      values (new.org_id, new.event_id, 'ticket', new.id, new.contact_id, coalesce(new.checked_in_at, now()), new.checked_in_by)
      on conflict do nothing;
  end if;
  return null;
end $fn$;
create trigger tickets_track_checkin after insert or update of status on public.tickets
  for each row execute function public.tickets_track_checkin();

create function public.guests_track_checkin() returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  if tg_op = 'DELETE' then
    delete from public.checkins where via = 'guest' and event_id = old.event_id and guest_entry_id = old.entry_id;
  else
    insert into public.checkins (org_id, event_id, via, guest_entry_id, checked_in_at, checked_in_by)
      values (new.org_id, new.event_id, 'guest', new.entry_id, new.checked_in_at, new.checked_in_by)
      on conflict do nothing;
  end if;
  return null;
end $fn$;
create trigger guests_track_checkin after insert or delete on public.guest_checkins
  for each row execute function public.guests_track_checkin();

insert into public.checkins (org_id, event_id, via, ticket_id, contact_id, checked_in_at, checked_in_by, created_at)
  select k.org_id, k.event_id, 'ticket', k.id, k.contact_id, k.checked_in_at, k.checked_in_by, k.checked_in_at
  from public.tickets k where k.status = 'used' and k.checked_in_at is not null and k.guest_entry_id is null
  on conflict do nothing;
insert into public.checkins (org_id, event_id, via, guest_entry_id, checked_in_at, checked_in_by, created_at)
  select g.org_id, g.event_id, 'guest', g.entry_id, g.checked_in_at, g.checked_in_by, g.checked_in_at from public.guest_checkins g
  on conflict do nothing;
