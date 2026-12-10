-- Mail templates in one place: helpers that move old email automations and shop texts into templates (called by the
-- App with the service role). email_automations.workflow_id set = moved (the old row stays, inactive).
alter table public.email_automations add column workflow_id uuid references public.workflows on delete set null;

-- p_template = { id, name, subject, body, format }; p_graph = the workflow graph; p_node = its send_email node.
-- Returns the workflow id (the existing one when already moved), null when the org's automations module is off.
create function public.migrate_email_automation(p_automation uuid, p_template jsonb, p_graph jsonb, p_node text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare a public.email_automations; wf uuid;
begin
  select * into a from public.email_automations where id = p_automation for update;
  if not found then raise exception 'not_found'; end if;
  if a.workflow_id is not null then return a.workflow_id; end if;
  if not public.module_enabled(a.org_id, 'automations') then return null; end if;

  insert into public.email_templates (id, org_id, name, subject, body, format)
  values ((p_template ->> 'id')::uuid, a.org_id, p_template ->> 'name', p_template ->> 'subject', p_template ->> 'body',
          coalesce(p_template ->> 'format', 'rich'));
  insert into public.workflows (org_id, name, trigger_type, graph, active)
  values (a.org_id, a.name, a.event_type, p_graph, a.active) returning id into wf;
  update public.email_automations set active = false, workflow_id = wf where id = a.id;
  update public.email_sends set automation_id = null, workflow_id = wf, workflow_node = p_node
   where automation_id = a.id and status in ('queued', 'sending');
  return wf;
end $$;
revoke execute on function public.migrate_email_automation(uuid, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.migrate_email_automation(uuid, jsonb, jsonb, text) to service_role;

-- p_templates = [{ id, name, subject, body, format }]; p_mails = the new shop_settings.mails.
-- Returns the number of templates added; 0 (nothing changed) when no entry has a `message` any more.
create function public.migrate_shop_mails(p_org uuid, p_templates jsonb, p_mails jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare s public.shop_settings; t jsonb; n int := 0;
begin
  select * into s from public.shop_settings where org_id = p_org for update;
  if not found then return 0; end if;
  if not exists (select 1 from jsonb_each(s.mails) e
                  where jsonb_typeof(e.value) = 'object' and coalesce(e.value ->> 'message', '') <> '') then
    return 0;
  end if;
  for t in select * from jsonb_array_elements(p_templates) loop
    insert into public.email_templates (id, org_id, name, subject, body, format)
    values ((t ->> 'id')::uuid, p_org, t ->> 'name', t ->> 'subject', t ->> 'body', coalesce(t ->> 'format', 'rich'));
    n := n + 1;
  end loop;
  update public.shop_settings set mails = p_mails where id = s.id;
  return n;
end $$;
revoke execute on function public.migrate_shop_mails(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.migrate_shop_mails(uuid, jsonb, jsonb) to service_role;
