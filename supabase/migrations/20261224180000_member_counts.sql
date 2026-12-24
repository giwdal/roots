-- The member list's counts (active, ended, all) per membership type, in one call that checks the right once. Counting
-- through RLS calls the permission functions for every row, which took seconds in an org with thousands of memberships.
create function public.member_counts(p_org uuid) returns table (type_id uuid, active bigint, ended bigint, total bigint)
language sql stable security definer set search_path = '' as $$
  select m.type_id, count(*) filter (where m.starts_on <= x.d and (m.ends_on is null or m.ends_on >= x.d)), count(*) filter (where m.ends_on < x.d), count(*)
  from public.memberships m, (select (now() at time zone 'Europe/Berlin')::date as d) x
  where m.org_id = p_org and m.deleted_at is null
    and public.module_enabled(p_org, 'members') and public.has_perm(p_org, 'members.view')
  group by m.type_id
$$;
revoke execute on function public.member_counts(uuid) from public, anon;
grant execute on function public.member_counts(uuid) to authenticated, service_role;
