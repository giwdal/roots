-- Guards for the mail-template migration (20261210120000 stays as applied).
-- 1) A send queued by the hub-event trigger must not land on an automation that is being migrated: the trigger now
--    takes a share lock, waits for the migration's FOR UPDATE and then re-checks `active` on the committed row.
create or replace function public.email_automations_queue() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a record; v_contact uuid; v_email text;
begin
  if new.org_id is null or not public.module_enabled(new.org_id, 'email') then return null; end if;
  for a in select * from public.email_automations where org_id = new.org_id and event_type = new.type and active for share loop
    v_contact := case when new.payload->>'contact_id' ~ '^[0-9a-f-]{36}$' then (new.payload->>'contact_id')::uuid end;
    if v_contact is not null then
      select c.email into v_email from public.contacts c where c.id = v_contact and c.org_id = new.org_id and c.deleted_at is null and c.unsubscribed_at is null;
    else
      v_email := nullif(lower(new.payload->>'email'), '');
      select c.id into v_contact from public.contacts c where c.org_id = new.org_id and c.email = v_email and c.deleted_at is null;
      if exists (select 1 from public.contacts c where c.id = v_contact and c.unsubscribed_at is not null) then v_email := null; end if;
    end if;
    if v_email is not null then
      insert into public.email_sends (org_id, automation_id, contact_id, to_email, vars, send_after)
      values (new.org_id, a.id, v_contact, v_email, new.payload, now() + make_interval(mins => a.delay_minutes));
    end if;
  end loop;
  return null;
end $$;

-- 2) Moved once = moved for good, even after the new workflow is purged (workflow_id then goes null).
alter table public.email_automations add column migrated_at timestamptz;

create or replace function public.migrate_email_automation(p_automation uuid, p_template jsonb, p_graph jsonb, p_node text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare a public.email_automations; wf uuid;
begin
  select * into a from public.email_automations where id = p_automation for update;
  if not found then raise exception 'not_found'; end if;
  if a.migrated_at is not null or a.workflow_id is not null then return a.workflow_id; end if;
  if not public.module_enabled(a.org_id, 'automations') then return null; end if;

  insert into public.email_templates (id, org_id, name, subject, body, format)
  values ((p_template ->> 'id')::uuid, a.org_id, p_template ->> 'name', p_template ->> 'subject', p_template ->> 'body',
          coalesce(p_template ->> 'format', 'rich'));
  insert into public.workflows (org_id, name, trigger_type, graph, active)
  values (a.org_id, a.name, a.event_type, p_graph, a.active) returning id into wf;
  update public.email_automations set active = false, workflow_id = wf, migrated_at = now() where id = a.id;
  update public.email_sends set automation_id = null, workflow_id = wf, workflow_node = p_node
   where automation_id = a.id and status in ('queued', 'sending');
  return wf;
end $$;
revoke execute on function public.migrate_email_automation(uuid, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.migrate_email_automation(uuid, jsonb, jsonb, text) to service_role;
