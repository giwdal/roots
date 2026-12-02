-- seed_org copies the template roles before its creator is a member: role_within_rights() lets that one step through.
create or replace function public.role_within_rights() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p text;
begin
  if new.org_id is null or current_setting('role', true) is distinct from 'authenticated' or public.is_platform_admin()
     or current_setting('roots.seeding', true) = 'on' then return new; end if;
  foreach p in array new.permissions loop
    if not public.has_perm(new.org_id, p) then raise exception 'not_allowed'; end if;
  end loop;
  return new;
end $$;

create or replace function public.seed_org(p_name text, p_slug text, p_owner uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  insert into public.orgs (name, slug) values (trim(p_name), lower(trim(p_slug))) returning id into v_org;
  perform set_config('roots.seeding', 'on', true);
  insert into public.roles (org_id, name, permissions, is_owner)
    select v_org, name, permissions, is_owner from public.roles where org_id is null;
  perform set_config('roots.seeding', 'off', true);
  if p_owner is not null then
    insert into public.org_members (org_id, user_id, role_id)
    values (v_org, p_owner, (select id from public.roles where org_id = v_org and is_owner));
  end if;
  return v_org;
end $$;
revoke execute on function public.seed_org(text, text, uuid) from public, anon, authenticated;
