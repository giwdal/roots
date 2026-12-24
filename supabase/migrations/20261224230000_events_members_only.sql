-- Events only members see: the public page and the event lists show them to people signed in to the member area with a
-- running membership. Anonymous reads (public pages, public API) never get them; the page loads them with the service
-- role after checking the membership.
alter table public.events add column members_only boolean not null default false;

drop policy "public sees published events" on public.events;
create policy "public sees published events" on public.events for select to anon
  using (status in ('published', 'cancelled') and deleted_at is null and not members_only and public.events_public(org_id));

-- Copies keep the visibility (a series of members' nights stays members only).
CREATE OR REPLACE FUNCTION public.copy_event(p_event uuid, p_starts timestamp with time zone[], p_series uuid DEFAULT NULL::uuid, p_status text DEFAULT 'draft'::text, p_copy text[] DEFAULT ARRAY['ticket_types'::text, 'guest_lists'::text])
 RETURNS uuid[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  src public.events; v_start timestamptz; v_d interval; v_id uuid; v_day text; v_slug text; v_base text; n int;
  v_out uuid[] := '{}'; tt record; v_tt uuid; v_map jsonb; gl record; v_gl uuid; v_glmap jsonb;
begin
  select * into src from public.events where id = p_event and deleted_at is null;
  if src.id is null or not public.module_enabled(src.org_id, 'events') or not public.has_perm(src.org_id, 'events.manage') then
    raise exception 'not_allowed';
  end if;
  if ('shifts' = any (p_copy) and not (public.module_enabled(src.org_id, 'shifts') and public.has_perm(src.org_id, 'shifts.manage')))
     or ('codes' = any (p_copy) and not public.has_perm(src.org_id, 'tickets.manage')) then
    raise exception 'not_allowed';
  end if;
  if p_status not in ('draft', 'published') or coalesce(cardinality(p_starts), 0) not between 1 and 60 then
    raise exception 'invalid_input';
  end if;
  if p_series is not null then
    update public.events set series_id = p_series where id = src.id and series_id is null;
  end if;
  v_base := left(regexp_replace(src.slug, '-\d{4}-\d{2}-\d{2}(-\d+)?$', ''), 66);
  foreach v_start in array p_starts loop
    v_d := v_start - src.starts_at;
    v_day := to_char(v_start at time zone 'Europe/Berlin', 'YYYY-MM-DD');
    v_slug := v_base || '-' || v_day; n := 1;
    while exists (select 1 from public.events where org_id = src.org_id and slug = v_slug and deleted_at is null) loop
      n := n + 1; v_slug := v_base || '-' || v_day || '-' || n;
    end loop;
    insert into public.events (org_id, title, slug, status, starts_at, ends_at, venue_name, venue_address, description, image_path,
      capacity, ticket_names, max_tickets_per_order, location_id, custom, email_template_id, links, show_code_field, door,
      event_type_id, waitlist, series_id, listed, members_only, show_lineup, show_times)
    values (src.org_id, src.title, v_slug, p_status, v_start, src.ends_at + v_d, src.venue_name, src.venue_address, src.description,
      src.image_path, src.capacity, src.ticket_names, src.max_tickets_per_order, src.location_id, src.custom, src.email_template_id,
      src.links, src.show_code_field, src.door, src.event_type_id, src.waitlist, coalesce(src.series_id, p_series), src.listed, src.members_only, src.show_lineup, src.show_times)
    returning id into v_id;
    v_map := '{}'; v_glmap := '{}';
    for tt in select * from public.ticket_types where event_id = src.id and guest_list_id is null and 'ticket_types' = any (p_copy) order by position loop
      insert into public.ticket_types (org_id, event_id, name, description, price, currency, quota, sales_start, sales_end, position, active, hidden, for_members, members_only, member_types)
      values (tt.org_id, v_id, tt.name, tt.description, tt.price, tt.currency, tt.quota, tt.sales_start + v_d, tt.sales_end + v_d, tt.position, tt.active, tt.hidden, tt.for_members, tt.members_only, tt.member_types)
      returning id into v_tt;
      v_map := v_map || jsonb_build_object(tt.id::text, v_tt);
      insert into public.ticket_tiers (org_id, type_id, name, price, quota, sales_end, position)
        select org_id, v_tt, name, price, quota, sales_end + v_d, position from public.ticket_tiers where type_id = tt.id;
    end loop;
    if 'guest_lists' = any (p_copy) or 'promoters' = any (p_copy) then
      for gl in select * from public.guest_lists where event_id = src.id and deleted_at is null loop
        insert into public.guest_lists (org_id, event_id, artist_id, name, owner_name, door_price, quota, per_submission, ticket_type_id, notes, is_default, link_closes_at)
        values (gl.org_id, v_id, gl.artist_id, gl.name, gl.owner_name, gl.door_price, gl.quota, gl.per_submission, (v_map ->> gl.ticket_type_id::text)::uuid, gl.notes, gl.is_default, gl.link_closes_at + v_d)
        returning id into v_gl;
        v_glmap := v_glmap || jsonb_build_object(gl.id::text, v_gl);
      end loop;
    end if;
    if 'codes' = any (p_copy) then
      insert into public.ticket_codes (org_id, event_id, code, kind, value, max_uses, valid_from, valid_until, active, type_ids)
        select org_id, v_id, code, kind, value, max_uses, valid_from + v_d, valid_until + v_d, active,
          (select coalesce(array_agg((v_map ->> x::text)::uuid), '{}') from unnest(type_ids) x where v_map ? x::text)
        from public.ticket_codes where event_id = src.id;
    end if;
    if 'shifts' = any (p_copy) then
      insert into public.shifts (org_id, event_id, title, position_id, location_id, starts_at, ends_at, needed, notes, open)
        select org_id, v_id, title, position_id, location_id, starts_at + v_d, ends_at + v_d, needed, notes, open
        from public.shifts where event_id = src.id;
    end if;
    if 'lineup' = any (p_copy) then
      insert into public.event_slots (org_id, event_id, artist_id, title, stage, starts_at, ends_at, public, notes)
        select org_id, v_id, artist_id, title, stage, starts_at + v_d, ends_at + v_d, public, notes
        from public.event_slots where event_id = src.id;
    end if;
    if 'promoters' = any (p_copy) then
      insert into public.event_access (org_id, event_id, contact_id, guest_list_id, can_details, can_image, can_lineup, can_guests, can_stats)
        select org_id, v_id, contact_id, (v_glmap ->> guest_list_id::text)::uuid, can_details, can_image, can_lineup, can_guests, can_stats
        from public.event_access where event_id = src.id;
    end if;
    v_out := v_out || v_id;
  end loop;
  return v_out;
end $function$;
