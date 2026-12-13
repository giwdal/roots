-- The assign guard only matters when the type changes: the App and API re-send type_id on every save, and a
-- members.manage user outside assign_roles must still be able to edit such a membership.
drop trigger memberships_assign_guard on public.memberships;
create trigger memberships_assign_guard before insert on public.memberships
  for each row execute function public.memberships_assign_guard();
create trigger memberships_assign_guard_update before update of type_id on public.memberships
  for each row when (old.type_id is distinct from new.type_id) execute function public.memberships_assign_guard();
