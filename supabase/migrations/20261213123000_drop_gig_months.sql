-- The door sets any membership type from a list now (term_months + additional replace the gig type, copied in
-- 20261213120000_membership_type_rules.sql); no code reads gig_months any more.
-- Copy again first (idempotent): a gig type or a gig check-in made by the old code after that copy still carries over.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'membership_types' and column_name = 'gig_months') then
    update public.membership_types set term_months = gig_months, additional = true, self_service = false
    where gig_months is not null and term_months is null;
  end if;
end $$;
update public.memberships set meta = (meta - 'gig_event') || jsonb_build_object('door_event', meta -> 'gig_event')
where meta ? 'gig_event' and not meta ? 'door_event';
update public.memberships set meta = meta - 'gig_event' where meta ? 'gig_event';
drop index if exists public.membership_types_one_gig_type;
alter table public.membership_types drop column if exists gig_months;
