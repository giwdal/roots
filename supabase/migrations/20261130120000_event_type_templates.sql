-- Event types prefill new events: a template event (copied with copy_event: settings, ticket types, guest lists) and a
-- repeat rhythm. The event stays the source of truth: changing the type or its template later changes no event.
-- A template is either an existing event or one made on the type (is_template): it always stays a draft and starts no
-- workflows; the App's lists, calendar, search and GET /events leave it out. copy_event does not copy is_template.

alter table public.events add constraint events_id_org unique (id, org_id);
alter table public.events add column is_template boolean not null default false;
alter table public.events add constraint events_template_draft check (not is_template or status = 'draft');

alter table public.event_types
  add column template_event_id uuid,
  add column repeat_every text check (repeat_every in ('week', '2weeks', 'month')),
  add column repeat_count int check (repeat_count between 2 and 52),
  add constraint event_types_template_event foreign key (template_event_id, org_id)
    references public.events (id, org_id) on delete set null (template_event_id);
create index event_types_template on public.event_types (template_event_id) where template_event_id is not null;

-- Same as in 20261117090000_contact_merge.sql, plus: template events start no runs.
create or replace function public.workflow_runs_from_changes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare w record; v_type text := 'record:' || new.table_name || ':' || new.action;
begin
  if new.org_id is null or new.table_name in ('workflows', 'workflow_runs', 'audit_log')
    or coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-roots-workflow', '') <> ''
    or current_setting('roots.merging', true) = 'on'
    or not exists (select 1 from public.workflows where org_id = new.org_id and trigger_type = v_type and active and deleted_at is null)
    or (new.table_name = 'events' and exists (select 1 from public.events where id::text = new.row_id and is_template)) then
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
