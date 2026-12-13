-- The door sets any membership type from a list now (term_months + additional replace the gig type, copied in
-- 20261213120000_membership_type_rules.sql); no code reads gig_months any more.
drop index if exists public.membership_types_one_gig_type;
alter table public.membership_types drop column if exists gig_months;
