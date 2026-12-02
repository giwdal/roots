-- Trials and the required plan. A plan can start with trial days in Stripe (card first, charged after); a platform
-- admin can also give a trial without payment (org_subscriptions status trialing until current_period_end, ended by the
-- worker). platform_settings.require_plan = the plan group every org needs (e.g. "base"); orgs without a live plan of it
-- are locked (only Settings → Abo), except orgs marked billing_exempt (pilots).
alter table public.plans add column trial_days int not null default 0 check (trial_days between 0 and 365);
alter table public.orgs add column billing_exempt boolean not null default false;
revoke update (billing_exempt) on public.orgs from authenticated;

create table public.platform_settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9_]{2,40}$'),
  value jsonb not null,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
select public.enable_audit('public.platform_settings');
alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from anon;
create policy "platform admins manage platform settings" on public.platform_settings for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
