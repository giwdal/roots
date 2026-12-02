-- Roles per org: every org owns its roles and its owners/admins edit them (Settings → Rollen). The global roles
-- (org_id null) are only templates for new orgs: Inhaber + Admin. Each org gets copies of the templates; the other old
-- global roles (Mitglied, Einlass) are copied only where something uses them, then removed. Members, invites and wiki
-- role lists move to the copies.

-- 1. Copies: templates for every org, other global roles where a member, invite or wiki page uses them
create temporary table role_map (old_id uuid, org_id uuid, new_id uuid) on commit drop;
with needed as (
  select r.id, o.id as org_id from public.roles r cross join public.orgs o
  where r.org_id is null and (r.is_owner or r.permissions = array['*']
    or exists (select 1 from public.org_members m where m.role_id = r.id and m.org_id = o.id)
    or exists (select 1 from public.invites i where i.role_id = r.id and i.org_id = o.id)
    or exists (select 1 from public.wiki_pages w where r.id = any (w.role_ids) and w.org_id = o.id))
)
insert into role_map (old_id, org_id, new_id) select id, org_id, gen_random_uuid() from needed;
insert into public.roles (id, org_id, name, permissions, is_owner)
  select m.new_id, m.org_id, r.name, r.permissions, r.is_owner from role_map m join public.roles r on r.id = m.old_id;

-- 2. Everything that pointed at a global role points at the org's copy
update public.org_members x set role_id = m.new_id from role_map m where x.role_id = m.old_id and x.org_id = m.org_id;
update public.invites x set role_id = m.new_id from role_map m where x.role_id = m.old_id and x.org_id = m.org_id;
update public.wiki_pages w set role_ids = (
  select coalesce(array_agg(coalesce(m.new_id, x) order by i), '{}') from unnest(w.role_ids) with ordinality u(x, i)
  left join role_map m on m.old_id = x and m.org_id = w.org_id)
where cardinality(w.role_ids) > 0;

-- 3. Only Inhaber + Admin stay as templates
delete from public.roles r where r.org_id is null and not r.is_owner and r.permissions <> array['*'];

-- 4. New orgs get copies of the templates; the creator gets the copied owner role
create or replace function public.seed_org(p_name text, p_slug text, p_owner uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  insert into public.orgs (name, slug) values (trim(p_name), lower(trim(p_slug))) returning id into v_org;
  insert into public.roles (org_id, name, permissions, is_owner)
    select v_org, name, permissions, is_owner from public.roles where org_id is null;
  if p_owner is not null then
    insert into public.org_members (org_id, user_id, role_id)
    values (v_org, p_owner, (select id from public.roles where org_id = v_org and is_owner));
  end if;
  return v_org;
end $$;
revoke execute on function public.seed_org(text, text, uuid) from public, anon, authenticated;

-- 5. People who manage the team edit their org's roles (never the owner role, never the templates), and a role can only
--    get permissions the editor has (no granting yourself more). Platform admins keep editing everything.
create policy "team managers create roles" on public.roles for insert to authenticated
  with check (org_id is not null and not is_owner and public.has_perm(org_id, 'org.members.manage'));
create policy "team managers edit roles" on public.roles for update to authenticated
  using (org_id is not null and not is_owner and public.has_perm(org_id, 'org.members.manage'))
  with check (org_id is not null and not is_owner and public.has_perm(org_id, 'org.members.manage'));
create policy "team managers delete roles" on public.roles for delete to authenticated
  using (org_id is not null and not is_owner and public.has_perm(org_id, 'org.members.manage'));

create function public.role_within_rights() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p text;
begin
  if new.org_id is null or auth.uid() is null or public.is_platform_admin() then return new; end if;
  foreach p in array new.permissions loop
    if not public.has_perm(new.org_id, p) then raise exception 'not_allowed'; end if;
  end loop;
  return new;
end $$;
revoke execute on function public.role_within_rights() from public, anon, authenticated;
create trigger roles_within_rights before insert or update of permissions on public.roles
  for each row execute function public.role_within_rights();
