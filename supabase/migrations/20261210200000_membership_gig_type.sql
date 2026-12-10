-- Door → "DJ-Gig": an org marks one membership type as its gig type (e.g. "DJ") with a length in months. A gig at the door
-- gives that type for these months, extends it, or (for paying members) makes the next billing periods fee-free
-- (src/members/gig.ts). One gig type per org.
alter table public.membership_types add column gig_months smallint check (gig_months between 1 and 36);
create unique index membership_types_one_gig_type on public.membership_types (org_id) where gig_months is not null;
