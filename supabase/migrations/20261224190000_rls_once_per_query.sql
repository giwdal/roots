-- Row policies asked has_perm / module_enabled / is_member for every row (0.4 ms each: seconds for a list or a count
-- over thousands of rows). They now ask once per statement: "org_id in (select perm_orgs('x'))" is computed once and
-- the rows are only compared with the result. Same rules, same functions underneath.

-- The orgs a check can be true for at all: the request's org (x-org-id), else the person's orgs (all for platform
-- admins) and an API key's org.
create function public.candidate_orgs() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select o.id from public.orgs o
  where case
    when public.request_org() is not null then o.id = public.request_org()
    else public.is_platform_admin()
      or o.id in (select m.org_id from public.org_members m where m.user_id = (select auth.uid()))
      or o.id in (select k.org_id from public.request_api_key() k where k.id is not null)
  end
$$;

create function public.perm_orgs(p_perm text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  with c as materialized (select id from public.candidate_orgs() as id)
  select c.id from c where public.has_perm(c.id, p_perm)
$$;

create function public.member_orgs() returns setof uuid
language sql stable security definer set search_path = '' as $$
  with c as materialized (select id from public.candidate_orgs() as id)
  select c.id from c where public.is_member(c.id)
$$;

create function public.module_orgs(p_key text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.org_id from public.org_modules m
  where m.module_key = p_key and (public.request_org() is null or m.org_id = public.request_org())
$$;

revoke execute on function public.candidate_orgs(), public.perm_orgs(text), public.member_orgs(), public.module_orgs(text) from public, anon;
grant execute on function public.candidate_orgs(), public.perm_orgs(text), public.member_orgs(), public.module_orgs(text) to authenticated, service_role;

-- Every policy that checks the row's own org_id with a fixed permission / module is rewritten in place.
do $$
declare p record; q text; w text;
  function_call constant text[] := array[
    'has_perm\(org_id, (''[^'']+''::text)\)', '(org_id IN ( SELECT public.perm_orgs(\1)))',
    'module_enabled\(org_id, (''[^'']+''::text)\)', '(org_id IN ( SELECT public.module_orgs(\1)))',
    'is_member\(org_id\)', '(org_id IN ( SELECT public.member_orgs()))'];
begin
  for p in select tablename, policyname, qual, with_check from pg_policies where schemaname = 'public'
             and (coalesce(qual, '') || coalesce(with_check, '')) ~ '(has_perm\(org_id, ''|module_enabled\(org_id, ''|is_member\(org_id\))' loop
    q := p.qual; w := p.with_check;
    for i in 1..3 loop
      q := regexp_replace(q, function_call[i * 2 - 1], function_call[i * 2], 'g');
      w := regexp_replace(w, function_call[i * 2 - 1], function_call[i * 2], 'g');
    end loop;
    if q is distinct from p.qual then execute format('alter policy %I on public.%I using (%s)', p.policyname, p.tablename, q); end if;
    if w is distinct from p.with_check then execute format('alter policy %I on public.%I with check (%s)', p.policyname, p.tablename, w); end if;
  end loop;
end $$;
