-- Additional memberships (membership_types.additional, e.g. DJ) may run next to a normal one. Two normal ones or two
-- additional ones still must not overlap. While an additional one runs, the person's paying memberships are paused
-- (paused_by = the additional one); hand-set pauses (paused_by null) are never touched.

create or replace function public.memberships_no_overlap() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_add boolean;
begin
  if new.deleted_at is not null then return new; end if;
  if tg_op = 'UPDATE' and new.contact_id = old.contact_id and new.starts_on = old.starts_on and new.ends_on is not distinct from old.ends_on
     and new.type_id = old.type_id and old.deleted_at is null then return new; end if;
  perform pg_advisory_xact_lock(hashtext('membership:' || new.contact_id::text)); -- two saves at once can't both pass
  select additional into v_add from public.membership_types where id = new.type_id;
  if exists (
    select 1 from public.memberships m join public.membership_types t on t.id = m.type_id
    where m.contact_id = new.contact_id and m.id <> new.id and m.deleted_at is null
      and t.additional = v_add -- a normal and an additional membership may overlap
      and daterange(m.starts_on, m.ends_on, '[]') && daterange(new.starts_on, new.ends_on, '[]')
  ) then
    raise exception 'membership_overlap';
  end if;
  return new;
end $$;
drop trigger memberships_no_overlap on public.memberships;
create trigger memberships_no_overlap before insert or update of contact_id, starts_on, ends_on, deleted_at, type_id on public.memberships
  for each row execute function public.memberships_no_overlap();

alter table public.memberships add column paused_by uuid references public.memberships on delete set null;
grant select (paused_by) on public.memberships to authenticated;

create function public.sync_membership_pauses(p_contact uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m record; z_id uuid; z_from date; z_until date;
begin
  for m in
    select x.id, x.starts_on, x.ends_on, x.paused_by, x.paused_from, x.paused_until,
      coalesce(x.fee_cents, t.fee_cents) > 0 and coalesce(x.fee_interval, t.interval) <> 'none' as paying
    from public.memberships x join public.membership_types t on t.id = x.type_id
    where x.contact_id = p_contact and x.deleted_at is null and (x.paused_from is null or x.paused_by is not null) -- not a hand pause
  loop
    z_id := null;
    if m.paying then
      select z.id, greatest(z.starts_on, m.starts_on), z.ends_on into z_id, z_from, z_until
      from public.memberships z join public.membership_types zt on zt.id = z.type_id
      where z.contact_id = p_contact and z.deleted_at is null and zt.additional and z.id <> m.id
        and daterange(z.starts_on, z.ends_on, '[]') && daterange(m.starts_on, m.ends_on, '[]')
      order by z.ends_on desc nulls first limit 1;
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
revoke execute on function public.sync_membership_pauses(uuid) from public, anon, authenticated;

create function public.memberships_sync_pauses() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.sync_membership_pauses(new.contact_id);
  if tg_op = 'UPDATE' and old.contact_id <> new.contact_id then perform public.sync_membership_pauses(old.contact_id); end if;
  return null;
end $$;
revoke execute on function public.memberships_sync_pauses() from public, anon, authenticated;
-- Only writes paused_* of the rows, which are not in this column list: no loop.
create trigger memberships_sync_pauses after insert or update of starts_on, ends_on, deleted_at, type_id, contact_id on public.memberships
  for each row execute function public.memberships_sync_pauses();

-- A cancelled fee no longer blocks a new one for the same period.
drop index public.member_dues_period;
create unique index member_dues_period on public.member_dues (membership_id, period_start) where kind = 'fee' and status <> 'cancelled';

create or replace function public.activate_membership(p_order uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.pay_orders; a jsonb; d jsonb; v_type public.membership_types; v_contact uuid; v_start date; v_m uuid; v_id uuid;
  v_ids uuid[] := '{}'; v_fail text; v_sub public.form_submissions; v_today date := (now() at time zone 'Europe/Berlin')::date;
begin
  select * into o from public.pay_orders where id = p_order for update;
  if o.id is null or o.status <> 'paid' or o.source_module <> 'members' or not coalesce(o.metadata ? 'activate', false) then return null; end if;
  if o.metadata ? 'membership_id' then return (o.metadata->>'membership_id')::uuid; end if;
  a := o.metadata->'activate';
  v_contact := (a->>'contact_id')::uuid;
  v_start := (a->>'starts_on')::date;
  select * into v_type from public.membership_types where id = (a->>'type_id')::uuid and org_id = o.org_id;
  if v_type.id is null or not exists (select 1 from public.contacts where id = v_contact and org_id = o.org_id and deleted_at is null) then
    v_fail := 'invalid';
  elsif exists (select 1 from public.memberships x join public.membership_types xt on xt.id = x.type_id where x.contact_id = v_contact and x.deleted_at is null and (x.ends_on is null or x.ends_on >= v_start) and xt.additional = v_type.additional) then
    v_fail := 'overlap';
  end if;
  if v_fail is not null then
    update public.pay_orders set metadata = metadata || jsonb_build_object('activate_failed', v_fail) where id = p_order;
    return null;
  end if;
  -- The number reserved for this payment (sent to the provider with it); none = the trigger picks one.
  -- From a form: the bank details / mandate come from the stored submission (never through the order).
  if a ? 'submission_id' then
    select * into v_sub from public.form_submissions where id = (a->>'submission_id')::uuid and org_id = o.org_id;
  end if;
  insert into public.memberships (org_id, contact_id, type_id, starts_on, member_no, account_holder, iban, bic, mandate_signed_on)
  values (o.org_id, v_contact, v_type.id, v_start, nullif(a->>'member_no', ''),
    nullif(v_sub.data->'membership'->>'account_holder', ''), nullif(v_sub.data->'membership'->>'iban', ''), nullif(v_sub.data->'membership'->>'bic', ''),
    case when nullif(v_sub.data->'membership'->>'iban', '') is not null then v_sub.created_at::date end)
  returning id into v_m;
  if v_sub.id is not null then
    update public.form_submissions set status = 'accepted', contact_id = v_contact, membership_id = v_m where id = v_sub.id;
  end if;
  for d in select * from jsonb_array_elements(coalesce(a->'dues', '[]')) loop
    insert into public.member_dues (org_id, membership_id, kind, description, amount_cents, period_start, due_on, status, paid_on)
    values (o.org_id, v_m, d->>'kind', d->>'description', (d->>'amount_cents')::int, (d->>'period_start')::date, v_start, 'paid', v_today)
    returning id into v_id;
    v_ids := v_ids || v_id;
  end loop;
  update public.pay_orders set metadata = metadata || jsonb_build_object('membership_id', v_m, 'due_ids', to_jsonb(v_ids)) where id = p_order;
  return v_m;
end $$;
revoke execute on function public.activate_membership(uuid) from public, anon, authenticated;
