-- Migration of email automations, two fixes (20261210130000 stays as applied):
-- 1) An inactive automation's waiting sends are skipped (what the queue did before), not moved to the workflow.
-- 2) The workflow is only active when the email module is on too (the old trigger required it).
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
  values (a.org_id, a.name, a.event_type, p_graph, a.active and public.module_enabled(a.org_id, 'email')) returning id into wf;
  update public.email_automations set active = false, workflow_id = wf, migrated_at = now() where id = a.id;
  if a.active then
    update public.email_sends set automation_id = null, workflow_id = wf, workflow_node = p_node
     where automation_id = a.id and status in ('queued', 'sending');
  else
    update public.email_sends set status = 'skipped' where automation_id = a.id and status in ('queued', 'sending');
  end if;
  return wf;
end $$;
revoke execute on function public.migrate_email_automation(uuid, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.migrate_email_automation(uuid, jsonb, jsonb, text) to service_role;
