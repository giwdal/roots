-- role_within_rights() checks requests of signed-in people (role authenticated); the database itself, the service role
-- and migrations write roles freely, like before (they never act for a person).
create or replace function public.role_within_rights() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p text;
begin
  if new.org_id is null or current_setting('role', true) is distinct from 'authenticated' or public.is_platform_admin() then return new; end if;
  foreach p in array new.permissions loop
    if not public.has_perm(new.org_id, p) then raise exception 'not_allowed'; end if;
  end loop;
  return new;
end $$;
