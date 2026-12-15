-- An additional membership (DJ) no longer pauses the paying ones: fee relief is an automation (fee_free_until).
-- Pauses the sync set so far stay as hand pauses (same dates, reason = the additional type's name), so no amount changes.
update public.memberships m set
  pause_reason = coalesce(m.pause_reason, (select t.name from public.memberships z join public.membership_types t on t.id = z.type_id where z.id = m.paused_by)),
  paused_by = null
where m.paused_by is not null;

drop trigger memberships_sync_pauses on public.memberships;
drop trigger membership_types_sync_pauses on public.membership_types;
drop function public.memberships_sync_pauses();
drop function public.membership_types_sync_pauses();
drop function public.sync_membership_pauses(uuid);
