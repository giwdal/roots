-- Fix of memberships_apply_term(): date + interval is a timestamp, so cast before subtracting the day.
create or replace function public.memberships_apply_term() returns trigger language plpgsql set search_path = '' as $$
declare v_term smallint;
begin
  if new.ends_on is null then
    select term_months into v_term from public.membership_types where id = new.type_id;
    if v_term is not null then new.ends_on := (new.starts_on + make_interval(months => v_term))::date - 1; end if;
  end if;
  return new;
end $$;
