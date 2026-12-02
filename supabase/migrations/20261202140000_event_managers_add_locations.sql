-- Event managers may add a place while editing an event ("Ort" → „Hall“ anlegen); changing or deleting places stays
-- with the settings managers.
create policy "event managers add locations" on public.locations for insert to authenticated
  with check (public.module_enabled(org_id, 'events') and public.has_perm(org_id, 'events.manage'));
