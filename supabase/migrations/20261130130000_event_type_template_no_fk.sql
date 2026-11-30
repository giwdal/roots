-- Hotfix for 20261130120000: a second foreign key between event_types and events made every PostgREST embed
-- (events → event_types(name), event_types → events(count)) ambiguous (PGRST201). The template link keeps its rules
-- through triggers instead: same org only (foreign_key_violation, like a FK) and cleared when the event is purged.

alter table public.event_types drop constraint event_types_template_event;
alter table public.events drop constraint events_id_org;

create or replace function public.event_type_template_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.template_event_id is not null
     and not exists (select 1 from public.events where id = new.template_event_id and org_id = new.org_id) then
    raise foreign_key_violation using message = 'invalid_reference';
  end if;
  return new;
end $$;
revoke execute on function public.event_type_template_check() from public, anon, authenticated;
create trigger event_types_template_check before insert or update of template_event_id, org_id on public.event_types
  for each row execute function public.event_type_template_check();

create or replace function public.event_template_purged() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.event_types set template_event_id = null where template_event_id = old.id;
  return old;
end $$;
revoke execute on function public.event_template_purged() from public, anon, authenticated;
create trigger events_template_purged after delete on public.events
  for each row execute function public.event_template_purged();
