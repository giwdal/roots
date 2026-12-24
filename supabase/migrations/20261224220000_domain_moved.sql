-- Earlier addresses of an org's site (after moving to another domain): they forward to the org's domain with the same
-- path, so printed and mailed links keep working. Set by hand for now (plus the domain on the Vercel project).
alter table public.org_domains add column redirects text[] not null default '{}';

create function public.host_moved(p_host text) returns text
language sql stable security definer set search_path = '' as $$
  select d.domain from public.org_domains d join public.orgs o on o.id = d.org_id
  where lower(p_host) = any(d.redirects) and d.status = 'active' and o.deleted_at is null
  limit 1
$$;
revoke execute on function public.host_moved(text) from public;
grant execute on function public.host_moved(text) to anon, authenticated;
