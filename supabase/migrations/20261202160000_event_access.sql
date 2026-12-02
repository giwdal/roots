-- Promoter access: a contact may change parts of one event from the member area (/portal → Events): title + description,
-- image, line-up, a guest list (up to its quota), and optionally see basic numbers. The team grants it per event and
-- right on the event page. Promoters are no App users: the member area writes with the service role after checking the
-- row here, so people only read/manage the rows (events permissions).
create table public.event_access (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  event_id uuid not null references public.events on delete cascade,
  contact_id uuid not null references public.contacts on delete cascade,
  guest_list_id uuid references public.guest_lists on delete set null,
  can_details boolean not null default true,
  can_image boolean not null default true,
  can_lineup boolean not null default true,
  can_guests boolean not null default true,
  can_stats boolean not null default false,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  unique (event_id, contact_id)
);
create index event_access_org on public.event_access (org_id);
create index event_access_contact on public.event_access (contact_id);
create index event_access_list on public.event_access (guest_list_id);
select public.enable_audit('public.event_access');

-- Event, contact and guest list of the same org; the list belongs to this event.
create function public.event_access_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.events where id = new.event_id and org_id = new.org_id)
     or not exists (select 1 from public.contacts where id = new.contact_id and org_id = new.org_id)
     or (new.guest_list_id is not null and not exists (select 1 from public.guest_lists where id = new.guest_list_id and org_id = new.org_id and event_id = new.event_id)) then
    raise exception 'invalid_reference';
  end if;
  return new;
end $$;
revoke execute on function public.event_access_guard() from public, anon, authenticated;
create trigger event_access_guard before insert or update on public.event_access for each row execute function public.event_access_guard();

alter table public.event_access enable row level security;
revoke all on public.event_access from anon;
create policy "members see event access" on public.event_access for select to authenticated
  using (public.module_enabled(org_id, 'events') and public.has_perm(org_id, 'events.view'));
create policy "managers grant event access" on public.event_access for insert to authenticated
  with check (public.module_enabled(org_id, 'events') and public.has_perm(org_id, 'events.manage'));
create policy "managers change event access" on public.event_access for update to authenticated
  using (public.module_enabled(org_id, 'events') and public.has_perm(org_id, 'events.manage'))
  with check (public.module_enabled(org_id, 'events') and public.has_perm(org_id, 'events.manage'));
create policy "managers remove event access" on public.event_access for delete to authenticated
  using (public.module_enabled(org_id, 'events') and public.has_perm(org_id, 'events.manage'));

-- Guest list names entered by a promoter in the member area.
alter table public.guest_entries drop constraint guest_entries_added_via_check;
alter table public.guest_entries add constraint guest_entries_added_via_check check (added_via in ('app', 'link', 'api', 'automation', 'portal'));
