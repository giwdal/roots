-- Door → Kontakte: without a search up to 500 contacts (active members first, then A–Z; the page shows 50 + "more"),
-- with a search (2+ letters) the 20 best matches as before.
create or replace function public.member_door_search(p_event uuid, p_q text)
returns table (contact_id uuid, name text, member_no text, active_type text, tags text[])
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid; v_term text := trim(coalesce(p_q, ''));
  v_q text := '%' || replace(replace(replace(trim(coalesce(p_q, '')), '\', ''), '%', ''), '_', '') || '%';
  v_today date := (now() at time zone 'Europe/Berlin')::date;
begin
  select e.org_id into v_org from public.events e where e.id = p_event and e.deleted_at is null;
  if v_org is null or not public.module_enabled(v_org, 'members') or not public.has_perm(v_org, 'tickets.scan') then
    raise exception 'not_allowed';
  end if;
  if length(v_term) = 1 then return; end if;
  return query
    select c.id, coalesce(nullif(trim(concat_ws(' ', c.first_name, c.last_name)), ''), c.company, c.email), m.member_no, m.active_type, c.tags
    from public.contacts c
    left join lateral (
      select x.member_no, case when x.starts_on <= v_today and (x.ends_on is null or x.ends_on >= v_today) then y.name end as active_type
      from public.memberships x left join public.membership_types y on y.id = x.type_id
      where x.contact_id = c.id and x.org_id = v_org and x.deleted_at is null
      order by (x.starts_on <= v_today and (x.ends_on is null or x.ends_on >= v_today)) desc, x.starts_on desc
      limit 1) m on true
    where c.org_id = v_org and c.deleted_at is null
      and (v_term = '' or concat_ws(' ', c.first_name, c.last_name) ilike v_q or c.company ilike v_q or c.email ilike v_q or c.custom_search ilike v_q
        or exists (select 1 from public.memberships x where x.contact_id = c.id and x.deleted_at is null and x.member_no ilike v_q))
    order by (m.active_type is not null) desc, 2
    limit case when v_term = '' then 500 else 20 end;
end $$;
