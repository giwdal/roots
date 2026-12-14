-- Pause rules, refined: the additional membership running today pauses first (else the next upcoming one, else the
-- latest past one); a hand pause only blocks the automatic one while it overlaps that membership's window.
create or replace function public.sync_membership_pauses(p_contact uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m record; z_id uuid; z_from date; z_until date; z_start date;
  v_today date := (now() at time zone 'Europe/Berlin')::date;
begin
  for m in
    select x.id, x.starts_on, x.ends_on, x.paused_by, x.paused_from, x.paused_until,
      coalesce(x.fee_cents, t.fee_cents) > 0 and coalesce(x.fee_interval, t.interval) <> 'none' as paying
    from public.memberships x join public.membership_types t on t.id = x.type_id
    where x.contact_id = p_contact and x.deleted_at is null
  loop
    z_id := null;
    if m.paying then
      select z.id, greatest(z.starts_on, m.starts_on), z.ends_on, z.starts_on into z_id, z_from, z_until, z_start
      from public.memberships z join public.membership_types zt on zt.id = z.type_id
      where z.contact_id = p_contact and z.deleted_at is null and zt.additional and z.id <> m.id
        and daterange(z.starts_on, z.ends_on, '[]') && daterange(m.starts_on, m.ends_on, '[]')
      order by case when z.starts_on <= v_today and coalesce(z.ends_on, 'infinity') >= v_today then 0 when z.starts_on > v_today then 1 else 2 end,
        case when z.starts_on > v_today then z.starts_on end asc nulls last, z.ends_on desc nulls first
      limit 1;
    end if;
    if m.paused_from is not null and m.paused_by is null then -- a hand pause
      if z_id is null or daterange(m.paused_from, m.paused_until, '[]') && daterange(z_start, z_until, '[]') then continue; end if;
    end if;
    if z_id is not null then
      if (m.paused_by, m.paused_from, m.paused_until) is distinct from (z_id, z_from, z_until) then
        update public.memberships set paused_from = z_from, paused_until = z_until, paused_by = z_id, pause_reason = null where id = m.id;
      end if;
    elsif m.paused_by is not null then
      update public.memberships set paused_from = null, paused_until = null, paused_by = null, pause_reason = null where id = m.id;
    end if;
  end loop;
end $$;

drop trigger memberships_sync_pauses on public.memberships;
-- Only writes paused_* of the rows, which are not in this column list: no loop.
create trigger memberships_sync_pauses after insert or update of starts_on, ends_on, deleted_at, type_id, contact_id, fee_cents, fee_interval on public.memberships
  for each row execute function public.memberships_sync_pauses();

select public.sync_membership_pauses(c) from (
  select distinct m.contact_id c from public.memberships m join public.membership_types t on t.id = m.type_id
  where t.additional and m.deleted_at is null) x;
