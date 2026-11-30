-- Ticket types: "nur für Mitglieder" (sold only in the member area to people with an active membership) and a VAT rate
-- (0 / 7 / 19 %, shown in the shop and kept on the order items; Kleinunternehmer show none). The public offer never shows
-- members-only types; the member area asks ticket_offer_for(…, true) through the service role.
alter table public.ticket_types
  add column members_only boolean not null default false,
  add column vat_rate smallint not null default 19 check (vat_rate in (0, 7, 19));

drop function public.ticket_offer(uuid, text, text);
create function public.ticket_offer_for(p_event uuid, p_code text, p_waitlist text, p_member boolean)
returns table (type_id uuid, name text, description text, currency text, hidden boolean, tier_id uuid, tier_name text,
  price int, final_price int, remaining int, sales_start timestamptz, sales_end timestamptz, code_id uuid, code_applies boolean,
  vat_rate int, members_only boolean)
language plpgsql stable security definer set search_path = '' as $$
declare c public.ticket_codes; v_code_left int; v_event_left int;
begin
  if not public.ticket_event_public(p_event) then return; end if;
  v_event_left := public.event_left(p_event, nullif(trim(coalesce(p_waitlist, '')), ''));
  if p_code is not null and length(trim(p_code)) > 0 then
    select * into c from public.ticket_codes x where x.event_id = p_event and x.code = upper(trim(p_code)) and x.active
      and (x.valid_from is null or x.valid_from <= now()) and (x.valid_until is null or x.valid_until > now());
    if c.id is not null and c.max_uses is not null then
      select c.max_uses - count(*) into v_code_left from public.tickets k where k.code_id = c.id and public.ticket_live(k);
    end if;
  end if;
  return query
  with types as (
    select t.* from public.ticket_types t
    where t.event_id = p_event and t.active and (not t.members_only or p_member)
      and (not t.hidden or (c.id is not null and t.id = any (c.type_ids)))
      and (c.id is null or cardinality(c.type_ids) = 0 or t.id = any (c.type_ids))
  ), tier as (
    select distinct on (r.type_id) r.type_id, r.id, r.name, r.price,
      case when r.quota is null then null else r.quota - (select count(*) from public.tickets k where k.tier_id = r.id and public.ticket_live(k))::int end as left_
    from public.ticket_tiers r join types t on t.id = r.type_id
    where (r.sales_end is null or r.sales_end > now())
      and (r.quota is null or r.quota > (select count(*) from public.tickets k where k.tier_id = r.id and public.ticket_live(k)))
    order by r.type_id, r.position, r.created_at
  )
  select t.id, t.name, t.description, t.currency, t.hidden, tier.id, tier.name,
    coalesce(tier.price, t.price),
    case when c.id is not null and (cardinality(c.type_ids) = 0 or t.id = any (c.type_ids)) then
      case c.kind when 'percent' then round(coalesce(tier.price, t.price) * (100 - c.value) / 100.0)::int
                  when 'amount' then greatest(coalesce(tier.price, t.price) - c.value, 0)
                  else coalesce(tier.price, t.price) end
    else coalesce(tier.price, t.price) end,
    case when exists (select 1 from public.ticket_tiers r where r.type_id = t.id) and tier.id is null then 0
    else nullif(greatest(least(
      coalesce(t.quota - (select count(*) from public.tickets k where k.type_id = t.id and public.ticket_live(k))::int, 2147483647),
      coalesce(tier.left_, 2147483647),
      coalesce(v_event_left, 2147483647),
      case when c.id is not null and (cardinality(c.type_ids) = 0 or t.id = any (c.type_ids)) then coalesce(v_code_left, 2147483647) else 2147483647 end
    ), 0), 2147483647) end,
    t.sales_start, t.sales_end, c.id,
    c.id is not null and (cardinality(c.type_ids) = 0 or t.id = any (c.type_ids)),
    t.vat_rate::int, t.members_only
  from types t left join tier on tier.type_id = t.id
  order by t.position, t.created_at;
end $$;
revoke execute on function public.ticket_offer_for(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.ticket_offer_for(uuid, text, text, boolean) to service_role;

-- The public offer (anon, shop, worker): same rows without members-only types.
create function public.ticket_offer(p_event uuid, p_code text default null, p_waitlist text default null)
returns table (type_id uuid, name text, description text, currency text, hidden boolean, tier_id uuid, tier_name text,
  price int, final_price int, remaining int, sales_start timestamptz, sales_end timestamptz, code_id uuid, code_applies boolean,
  vat_rate int, members_only boolean)
language sql stable security definer set search_path = '' as $$
  select * from public.ticket_offer_for(p_event, p_code, p_waitlist, false);
$$;
grant execute on function public.ticket_offer(uuid, text, text) to anon, authenticated;

drop function public.reserve_tickets(uuid, uuid, jsonb, int, text, text);
create function public.reserve_tickets(p_order uuid, p_event uuid, p_items jsonb, p_minutes int, p_code text default null, p_waitlist text default null, p_member boolean default false)
returns setof public.tickets
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
  o record;
  r record;
  v_code text;
  v_left int;
  v_token text := nullif(trim(coalesce(p_waitlist, '')), '');
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  select org_id into v_org from public.events where id = p_event and status = 'published' and deleted_at is null for update;
  if v_org is null then raise exception 'not_on_sale'; end if;
  perform 1 from public.ticket_types where event_id = p_event order by id for update;
  perform 1 from public.ticket_tiers tr join public.ticket_types tt on tt.id = tr.type_id where tt.event_id = p_event order by tr.id for update of tr;
  if p_code is not null then perform 1 from public.ticket_codes where event_id = p_event and code = upper(trim(p_code)) for update; end if;
  if v_token is not null and not exists (select 1 from public.event_waitlist w where w.event_id = p_event and w.token = v_token and w.status = 'offered' and w.offered_until > now()) then
    v_token := null; -- expired or already used: buy like everyone else
  end if;

  for r in select (i->>'type_id')::uuid as type_id, count(*)::int as n from jsonb_array_elements(p_items) i group by 1 loop
    select * into o from public.ticket_offer_for(p_event, p_code, v_token, p_member) x where x.type_id = r.type_id;
    if o.type_id is null or (o.sales_start is not null and o.sales_start > now()) or (o.sales_end is not null and o.sales_end < now()) then
      raise exception 'not_on_sale';
    end if;
    if o.remaining is not null and o.remaining < r.n then raise exception 'sold_out'; end if;
  end loop;
  v_left := public.event_left(p_event, v_token);
  if v_left is not null and v_left < jsonb_array_length(p_items) then raise exception 'sold_out'; end if;
  if p_code is not null and exists (select 1 from public.ticket_codes where event_id = p_event and code = upper(trim(p_code)) and max_uses is not null) then
    if (select count(*) from jsonb_array_elements(p_items) i join public.ticket_offer_for(p_event, p_code, v_token, p_member) x on x.type_id = (i->>'type_id')::uuid where x.code_applies)
       > coalesce((select min(x.remaining) from public.ticket_offer_for(p_event, p_code, v_token, p_member) x where x.code_applies), 2147483647) then
      raise exception 'sold_out';
    end if;
  end if;

  for r in select i, x.* from jsonb_array_elements(p_items) i join public.ticket_offer_for(p_event, p_code, v_token, p_member) x on x.type_id = (i->>'type_id')::uuid loop
    loop
      v_code := (select string_agg(substr(v_alphabet, 1 + (get_byte(b, n) % 32), 1), '')
                 from extensions.gen_random_bytes(10) b, generate_series(0, 9) n);
      exit when not exists (select 1 from public.tickets where code = v_code);
    end loop;
    return query insert into public.tickets (org_id, event_id, type_id, tier_id, code_id, price, order_id, code, holder_name, status, expires_at)
      values (v_org, p_event, r.type_id, r.tier_id, case when r.code_applies then r.code_id end, r.final_price, p_order, v_code,
              nullif(trim(r.i->>'holder_name'), ''), 'reserved', now() + make_interval(mins => p_minutes))
      returning *;
  end loop;
  if v_token is not null then
    update public.event_waitlist set status = 'claimed', updated_at = now() where event_id = p_event and token = v_token;
  end if;
end $$;
revoke execute on function public.reserve_tickets(uuid, uuid, jsonb, int, text, text, boolean) from public, anon, authenticated;
grant execute on function public.reserve_tickets(uuid, uuid, jsonb, int, text, text, boolean) to service_role;

-- Copies keep both new settings.
create or replace function public.copy_event(p_event uuid, p_starts timestamptz[], p_series uuid default null, p_status text default 'draft')
returns uuid[] language plpgsql security definer set search_path = '' as $$
declare
  src public.events; v_start timestamptz; v_d interval; v_id uuid; v_day text; v_slug text; v_base text; n int;
  v_out uuid[] := '{}'; tt record; v_tt uuid; v_map jsonb;
begin
  select * into src from public.events where id = p_event and deleted_at is null;
  if src.id is null or not public.module_enabled(src.org_id, 'events') or not public.has_perm(src.org_id, 'events.manage') then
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
      event_type_id, waitlist, series_id)
    values (src.org_id, src.title, v_slug, p_status, v_start, src.ends_at + v_d, src.venue_name, src.venue_address, src.description,
      src.image_path, src.capacity, src.ticket_names, src.max_tickets_per_order, src.location_id, src.custom, src.email_template_id,
      src.links, src.show_code_field, src.door, src.event_type_id, src.waitlist, coalesce(src.series_id, p_series))
    returning id into v_id;
    v_map := '{}';
    for tt in select * from public.ticket_types where event_id = src.id and guest_list_id is null order by position loop
      insert into public.ticket_types (org_id, event_id, name, description, price, currency, quota, sales_start, sales_end, position, active, hidden, for_members, members_only, vat_rate)
      values (tt.org_id, v_id, tt.name, tt.description, tt.price, tt.currency, tt.quota, tt.sales_start + v_d, tt.sales_end + v_d, tt.position, tt.active, tt.hidden, tt.for_members, tt.members_only, tt.vat_rate)
      returning id into v_tt;
      v_map := v_map || jsonb_build_object(tt.id::text, v_tt);
      insert into public.ticket_tiers (org_id, type_id, name, price, quota, sales_end, position)
        select org_id, v_tt, name, price, quota, sales_end + v_d, position from public.ticket_tiers where type_id = tt.id;
    end loop;
    insert into public.guest_lists (org_id, event_id, artist_id, name, door_price, quota, per_submission, ticket_type_id, notes, is_default, link_closes_at)
      select org_id, v_id, artist_id, name, door_price, quota, per_submission, (v_map ->> ticket_type_id::text)::uuid, notes, is_default, link_closes_at + v_d
      from public.guest_lists where event_id = src.id and deleted_at is null;
    v_out := v_out || v_id;
  end loop;
  return v_out;
end $$;
