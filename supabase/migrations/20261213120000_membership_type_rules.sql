-- Membership type rules: who may assign a type (roles), self-service sign-up, a fixed term, additional memberships.
-- gig_months stays until the door code no longer reads it (a later migration drops it).
alter table public.membership_types
  add column assign_roles uuid[],
  add column self_service boolean not null default true,
  add column term_months smallint check (term_months between 1 and 120),
  add column additional boolean not null default false;

-- The door gig becomes a normal type: staff-assigned, runs for its term, comes on top of a running membership.
update public.membership_types set term_months = gig_months, additional = true, self_service = false where gig_months is not null;
update public.memberships set meta = (meta - 'gig_event') || jsonb_build_object('door_event', meta -> 'gig_event') where meta ? 'gig_event';

-- Every role in assign_roles belongs to the type's org.
create function public.membership_types_roles() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.assign_roles is not null and exists (
    select 1 from unnest(new.assign_roles) r where not exists (select 1 from public.roles x where x.id = r and x.org_id = new.org_id)
  ) then raise exception 'role_other_org'; end if;
  return new;
end $$;
create trigger membership_types_roles before insert or update of assign_roles, org_id on public.membership_types
  for each row execute function public.membership_types_roles();

-- A deleted role leaves the lists (an empty list = everyone with the right).
create function public.roles_clean_assign() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.membership_types set assign_roles = nullif(array_remove(assign_roles, old.id), '{}')
  where org_id = old.org_id and old.id = any (assign_roles);
  return old;
end $$;
revoke execute on function public.roles_clean_assign() from public, anon, authenticated;
create trigger roles_clean_assign after delete on public.roles for each row execute function public.roles_clean_assign();

-- May the current caller give this type? Platform admins, owners and types without a list: yes. Else the caller's role must be
-- listed (API key: its creator's role). No person and no key (service role, server checks itself): yes.
create function public.can_assign_type(p_org uuid, p_type uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_roles uuid[]; v_user uuid := (select auth.uid()); v_key public.api_keys;
begin
  select assign_roles into v_roles from public.membership_types where id = p_type and org_id = p_org;
  if v_roles is null then return true; end if;
  v_key := public.request_api_key();
  if v_key.id is not null then v_user := v_key.created_by;
  elsif v_user is null then return true; end if;
  if exists (select 1 from public.platform_admins where user_id = v_user) then return true; end if;
  return exists (
    select 1 from public.org_members m join public.roles r on r.id = m.role_id
    where m.org_id = p_org and m.user_id = v_user and (r.is_owner or r.id = any (v_roles)));
end $$;
revoke execute on function public.can_assign_type(uuid, uuid) from public, anon;
grant execute on function public.can_assign_type(uuid, uuid) to authenticated, service_role;

create function public.memberships_assign_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.can_assign_type(new.org_id, new.type_id) then raise exception 'type_not_assignable'; end if;
  return new;
end $$;
create trigger memberships_assign_guard before insert or update of type_id on public.memberships
  for each row execute function public.memberships_assign_guard();

-- A type with a term sets the end when none is given. Named so it fires before memberships_no_overlap.
create function public.memberships_apply_term() returns trigger language plpgsql set search_path = '' as $$
declare v_term smallint;
begin
  if new.ends_on is null then
    select term_months into v_term from public.membership_types where id = new.type_id;
    if v_term is not null then new.ends_on := (new.starts_on + make_interval(months => v_term) - 1)::date; end if;
  end if;
  return new;
end $$;
create trigger memberships_apply_term before insert on public.memberships
  for each row execute function public.memberships_apply_term();

create or replace function public.public_form(p_org uuid, p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', f.id, 'title', f.title, 'intro', f.intro, 'purpose', f.purpose, 'elements', f.elements, 'success_text', f.success_text,
    'custom_fields', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'label', c.label, 'type', c.type, 'options', c.options))
      from public.custom_fields c where c.org_id = f.org_id and c.entity = 'contacts'
        and exists (select 1 from jsonb_array_elements(f.elements) e where e->>'field' = 'custom.' || c.key)), '[]'),
    'types', case when f.purpose = 'membership' then coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'fee_cents', t.fee_cents, 'interval', t.interval, 'entry_fee_cents', t.entry_fee_cents, 'prorate', t.prorate, 'prorate_by', t.prorate_by) order by t.name)
      from public.membership_types t where t.org_id = f.org_id and t.active and t.self_service), '[]') else '[]' end,
    'creditor', case when f.purpose = 'membership' then (select jsonb_build_object('name', s.creditor_name, 'id', s.creditor_id)
      from public.member_settings s where s.org_id = f.org_id) end
  )
  from public.forms f
  where f.org_id = p_org and f.slug = p_slug and f.status = 'published' and f.deleted_at is null
    and public.module_enabled(f.org_id, 'forms') and public.org_alive(f.org_id)
$$;
