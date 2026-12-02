-- What roots sells to orgs, generically (plan: docs in AGENTS.md › Subscriptions). A plan unlocks modules and/or
-- metered features and costs a fixed price per interval and/or usage beyond what it includes. Billing runs through
-- roots' own Stripe account (Stripe Billing): Checkout to subscribe, the customer portal to manage, webhooks set the
-- org's subscription here. Platform admins manage plans and can give a plan without payment (stripe ids null).

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9_-]{2,40}$'),
  name jsonb not null,                                      -- {"de","en"}
  description jsonb not null default '{}',
  active boolean not null default true,                     -- offered to orgs
  position int not null default 0,
  interval text not null default 'month' check (interval in ('month', 'year')),
  price_cents int not null default 0 check (price_cents >= 0),      -- fixed price per interval (0 = none)
  currency text not null default 'eur',
  modules text[] not null default '{}',                     -- module keys this plan switches on
  included jsonb not null default '{}',                     -- per meter: quantity included per period, {"ai_tokens": 2000000}
  overage jsonb not null default '{}',                      -- per meter: price per unit beyond it, {"ai_tokens": {"cents_per_unit": 0.0005}} (missing = blocked at the limit)
  stripe_product_id text,
  stripe_price_id text,                                     -- the fixed price
  stripe_meter_prices jsonb not null default '{}',          -- per meter: Stripe price id of its overage
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
select public.enable_audit('public.plans');
alter table public.plans enable row level security;
revoke all on public.plans from anon;
create policy "everyone signed in sees plans" on public.plans for select to authenticated using (true);
create policy "platform admins manage plans" on public.plans for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

-- An org's subscription to a plan (Stripe or given by a platform admin). Written by the server (webhook / admin), read by the org.
create table public.org_subscriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  plan_id uuid not null references public.plans on delete restrict,
  status text not null check (status in ('incomplete', 'trialing', 'active', 'past_due', 'canceled', 'unpaid')),
  stripe_subscription_id text unique,                       -- null = given by a platform admin
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
create index org_subscriptions_org on public.org_subscriptions (org_id);
create index org_subscriptions_plan on public.org_subscriptions (plan_id);
select public.enable_audit('public.org_subscriptions');
alter table public.org_subscriptions enable row level security;
revoke all on public.org_subscriptions from anon;
create policy "settings managers see subscriptions" on public.org_subscriptions for select to authenticated
  using (public.has_perm(org_id, 'org.settings.manage'));
create policy "platform admins manage subscriptions" on public.org_subscriptions for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

-- Metered usage (e.g. AI tokens), one row per use; the server writes it, the org reads its own.
create table public.usage_records (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  meter text not null check (meter ~ '^[a-z0-9_]{2,40}$'),
  quantity numeric not null check (quantity >= 0),
  at timestamptz not null default now(),
  user_id uuid,
  note text check (length(note) <= 200),
  stripe_reported numeric not null default 0,               -- part of the quantity already sent to Stripe as overage
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
create index usage_records_org_meter on public.usage_records (org_id, meter, at);
select public.enable_audit('public.usage_records');
alter table public.usage_records enable row level security;
revoke all on public.usage_records from anon;
create policy "settings managers see usage" on public.usage_records for select to authenticated
  using (public.has_perm(org_id, 'org.settings.manage'));

-- roots' Stripe customer for the org (its subscriptions); server-only.
alter table public.orgs add column stripe_customer_id text unique;
revoke update (stripe_customer_id) on public.orgs from authenticated;

-- Modules a subscription switched on go away with it; null = switched on by a platform admin.
alter table public.org_modules add column granted_by uuid references public.org_subscriptions on delete cascade;
create index org_modules_granted_by on public.org_modules (granted_by);
