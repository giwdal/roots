-- One pricing system: plans (Stripe subscriptions) replace the hand-set org prices (org_prices, unused: no org had a
-- price; the table is dropped in a later migration once nothing reads it). A plan's components are its meters
-- (included + price beyond: ai_tokens usage, team and members counts) and an optional sales fee per order.
alter table public.plans add column sales_fee jsonb check (sales_fee is null or jsonb_typeof(sales_fee) = 'object'); -- {"percent": 2, "fixed_cents": 30}, null = none
