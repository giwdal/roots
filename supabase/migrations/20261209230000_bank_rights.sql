-- #37: bank data, card codes and the door's offline list only for the people who need them.

-- 1. Members' bank details (IBAN, BIC, account holder) are readable only through membership_bank(), for people with
-- members.manage. Everyone else who may see memberships still sees whether a mandate exists (has_mandate) and the
-- mandate reference. Writing is unchanged. Note: SELECT on memberships is now granted per column, so a NEW column of
-- memberships needs its own `grant select (<column>) on public.memberships to authenticated`.
alter table public.memberships add column has_mandate boolean generated always as (iban is not null) stored;

revoke select on public.memberships from authenticated;
do $$
declare v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ') into v_cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'memberships' and column_name not in ('account_holder', 'iban', 'bic');
  execute format('grant select (%s) on public.memberships to authenticated', v_cols);
end $$;

create function public.membership_bank(p_ids uuid[]) returns table (id uuid, account_holder text, iban text, bic text)
language sql stable security definer set search_path = '' as $$
  select m.id, m.account_holder, m.iban, m.bic
  from public.memberships m
  where m.id = any(p_ids) and public.module_enabled(m.org_id, 'members') and public.has_perm(m.org_id, 'members.manage')
$$;
revoke execute on function public.membership_bank(uuid[]) from public, anon;
grant execute on function public.membership_bank(uuid[]) to authenticated, service_role;

-- 2. A contact's history never shows card codes (old codes still work on offline door devices until they sync).
create or replace function public.contact_changes(p_contact uuid) returns table (at timestamptz, actor_id uuid, old jsonb, new jsonb, via text)
language sql stable security definer set search_path = '' as $$
  select a.at, a.actor_id, a.old - 'member_code', a.new - 'member_code', a.via
  from public.audit_log a
  join public.contacts c on c.id = p_contact
  where a.table_name = 'contacts' and a.row_id = p_contact::text and a.action = 'update'
    and a.org_id = c.org_id and public.has_perm(c.org_id, 'crm.view')
  order by a.at desc
  limit 100
$$;

-- 3. The door's offline list carries a SHA-256 hash of each card code instead of the code: a copied device list
-- can't be turned into working member cards. The scanner hashes what it scans and compares.
create or replace function public.member_door_list(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid;
begin
  select org_id into v_org from public.events where id = p_event and deleted_at is null;
  if v_org is null or not public.module_enabled(v_org, 'tickets') or not public.module_enabled(v_org, 'members')
     or not public.has_perm(v_org, 'tickets.scan') then
    raise exception 'not_allowed';
  end if;
  return (
    select coalesce(jsonb_agg((r - 'code') || jsonb_build_object('code_hash', encode(sha256(convert_to(r ->> 'code', 'UTF8')), 'hex'))), '[]'::jsonb)
    from public.member_door_rows(v_org, p_event) r
  );
end $$;
