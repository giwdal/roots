// Money helpers of roots' own pricing (pure, tested). What orgs pay comes from their plans (plans.ts, subscriptions.ts).

export type SalesFee = { sales_percent: number; sales_fixed_cents: number }

/** A month "YYYY-MM" as [from, to): the first of the month and the first of the next. */
export function monthRange(month: string) {
  const [y, m] = month.split("-").map(Number)
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`
  return { from: `${month}-01`, to: `${next}-01` }
}

/** roots' fee on one sale, in cents: % of the total + fixed, never more than the sale. */
export function salesFee(amountCents: number, p: SalesFee) {
  if (amountCents <= 0) return 0
  const fee = Math.round((amountCents * Number(p.sales_percent)) / 100) + p.sales_fixed_cents
  return Math.min(Math.max(fee, 0), amountCents)
}
