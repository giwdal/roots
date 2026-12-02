-- Plan groups: plans of one group exclude each other (an org has at most one of them: tiers like Plattform S/M/L; another
-- one = switching, via Stripe's portal); different groups combine (base + add-ons like Sprout). null = its own group.
alter table public.plans add column plan_group text check (plan_group is null or plan_group ~ '^[a-z0-9_-]{2,40}$');
update public.plans set plan_group = 'base' where key = 'platform';
update public.plans set plan_group = 'ai' where key = 'sprout';
