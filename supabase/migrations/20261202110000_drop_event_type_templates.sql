-- Event type templates (20261130120000–140000, PR #53) are dropped: "Duplizieren / Wiederholen" (copy_event) covers
-- them. Their files stay (they ran on prod); this removes what they added. The one template made (a hidden draft in a
-- test org) goes to the trash. copy_event and workflow_runs_from_changes go back to their versions without templates.
update public.events set deleted_at = now() where is_template and deleted_at is null;

drop trigger if exists event_types_template_check on public.event_types;
drop trigger if exists events_template_purged on public.events;
drop function if exists public.event_type_template_check();
drop function if exists public.event_template_purged();
alter table public.event_types drop column template_event_id, drop column repeat_every, drop column repeat_count;
alter table public.events drop constraint events_template_draft;

create or replace function public.workflow_runs_from_changes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare w record; v_type text := 'record:' || new.table_name || ':' || new.action;
begin
  if new.org_id is null or new.table_name in ('workflows', 'workflow_runs', 'audit_log')
    or coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-roots-workflow', '') <> ''
    or current_setting('roots.merging', true) = 'on'
    or not exists (select 1 from public.workflows where org_id = new.org_id and trigger_type = v_type and active and deleted_at is null) then
    return null;
  end if;
  for w in select id from public.workflows where org_id = new.org_id and trigger_type = v_type and active and deleted_at is null loop
    insert into public.workflow_runs (org_id, workflow_id, contact_id, context)
    values (new.org_id, w.id,
      case when new.table_name = 'contacts' and new.row_id ~ '^[0-9a-f-]{36}$' and new.action <> 'delete' then new.row_id::uuid end,
      jsonb_build_object('event', v_type, 'payload', jsonb_build_object(
        'id', new.row_id,
        'changed', (select coalesce(jsonb_agg(k), '[]') from jsonb_object_keys(case when new.action = 'update' then coalesce(new.new, '{}') else '{}' end) k))));
  end loop;
  return null;
end $$;

create or replace function public.copy_event(p_event uuid, p_starts timestamptz[], p_series uuid default null, p_status text default 'draft')
returns uuid[] language plpgsql security definer set search_path = '' as $$
declare
  src public.events; v_start timestamptz; v_d interval; v_id uuid; v_day text; v_slug text; v_base text; n int;
  v_out uuid[] := '{}'; tt record; v_tt uuid; v_map jsonb;
begin
  select * into src from public.events where id = p_event and deleted_at is null;
  if src.id is null or not public.module_enabled(src.org_id, 'events') or not public.has_perm(src.org_id, 'events.manage') then
    raise exception 'not_allowed';
  end if;
  if p_status not in ('draft', 'published') or coalesce(cardinality(p_starts), 0) not between 1 and 60 then
    raise exception 'invalid_input';
  end if;
  if p_series is not null then
    update public.events set series_id = p_series where id = src.id and series_id is null;
  end if;
  v_base := left(regexp_replace(src.slug, '-\d{4}-\d{2}-\d{2}(-\d+)?$', ''), 66);
  foreach v_start in array p_starts loop
    v_d := v_start - src.starts_at;
    v_day := to_char(v_start at time zone 'Europe/Berlin', 'YYYY-MM-DD');
    v_slug := v_base || '-' || v_day; n := 1;
    while exists (select 1 from public.events where org_id = src.org_id and slug = v_slug and deleted_at is null) loop
      n := n + 1; v_slug := v_base || '-' || v_day || '-' || n;
    end loop;
    insert into public.events (org_id, title, slug, status, starts_at, ends_at, venue_name, venue_address, description, image_path,
      capacity, ticket_names, max_tickets_per_order, location_id, custom, email_template_id, links, show_code_field, door,
      event_type_id, waitlist, series_id)
    values (src.org_id, src.title, v_slug, p_status, v_start, src.ends_at + v_d, src.venue_name, src.venue_address, src.description,
      src.image_path, src.capacity, src.ticket_names, src.max_tickets_per_order, src.location_id, src.custom, src.email_template_id,
      src.links, src.show_code_field, src.door, src.event_type_id, src.waitlist, coalesce(src.series_id, p_series))
    returning id into v_id;
    v_map := '{}';
    for tt in select * from public.ticket_types where event_id = src.id and guest_list_id is null order by position loop
      insert into public.ticket_types (org_id, event_id, name, description, price, currency, quota, sales_start, sales_end, position, active, hidden, for_members, members_only)
      values (tt.org_id, v_id, tt.name, tt.description, tt.price, tt.currency, tt.quota, tt.sales_start + v_d, tt.sales_end + v_d, tt.position, tt.active, tt.hidden, tt.for_members, tt.members_only)
      returning id into v_tt;
      v_map := v_map || jsonb_build_object(tt.id::text, v_tt);
      insert into public.ticket_tiers (org_id, type_id, name, price, quota, sales_end, position)
        select org_id, v_tt, name, price, quota, sales_end + v_d, position from public.ticket_tiers where type_id = tt.id;
    end loop;
    insert into public.guest_lists (org_id, event_id, artist_id, name, door_price, quota, per_submission, ticket_type_id, notes, is_default, link_closes_at)
      select org_id, v_id, artist_id, name, door_price, quota, per_submission, (v_map ->> ticket_type_id::text)::uuid, notes, is_default, link_closes_at + v_d
      from public.guest_lists where event_id = src.id and deleted_at is null;
    v_out := v_out || v_id;
  end loop;
  return v_out;
end $$;

alter table public.events drop column is_template;
