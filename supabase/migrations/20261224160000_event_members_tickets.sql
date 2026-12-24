-- The public event page asks only this: are there tickets for members to buy in the member area? (yes/no; the types
-- and prices stay inside ticket_offer_for.)
create function public.event_members_tickets(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.ticket_types t join public.events e on e.id = t.event_id
    where e.id = p_event and e.status = 'published' and e.deleted_at is null and e.starts_at >= now() - interval '1 day'
      and t.members_only and t.active
      and public.module_enabled(e.org_id, 'tickets') and public.module_enabled(e.org_id, 'members'))
$$;
revoke execute on function public.event_members_tickets(uuid) from public;
grant execute on function public.event_members_tickets(uuid) to anon, authenticated, service_role;
