// Plans roots sells (pure, tested): which meters exist, what a set of plans allows, and how much of a use is billable
// beyond what the plans include. Server code (subscriptions.ts) feeds it the org's active plans and usage.

/**
 * What a plan can price beyond its fixed amount. `sum` = usage that adds up over the period (recordUsage() where it's
 * used); `count` = how many there are now (counted daily, the last value of the period is billed). `per` = prices are
 * entered per that many units. New component = a key here (+ `billing.meters.<key>` texts) and, for a count, its counter
 * in subscriptions.ts. Team = team members of the seat types in `SEATS` (one type for now; more = a rule per type).
 */
export const METERS = {
  ai_tokens: { kind: "sum", per: 1_000_000 },
  team: { kind: "count", per: 1 },
  members: { kind: "count", per: 1 },
} as const
/** Which team members count as which seat (by their role). One seat type for now: every team member counts as "team". */
export const SEATS: Record<string, (role: { permissions: string[]; is_owner: boolean }) => boolean> = { team: () => true }
export type Meter = keyof typeof METERS
export const isMeter = (m: string): m is Meter => m in METERS

export type PlanRules = { included: Record<string, number>; overage: Record<string, { cents_per_unit: number }> }

/** What the org's plans allow for a meter: included per period (summed) and the overage price (cheapest), null = blocked at the limit. */
export function allowance(plans: PlanRules[], meter: Meter) {
  const included = plans.reduce((n, p) => n + Math.max(0, Number(p.included?.[meter] ?? 0)), 0)
  const prices = plans.map((p) => p.overage?.[meter]?.cents_per_unit).filter((x): x is number => typeof x === "number" && x >= 0)
  return { included, overage: prices.length ? Math.min(...prices) : null, available: included > 0 || prices.length > 0 }
}

/** May one more use start? Yes while below what's included, or always when overage is billed. */
export const mayUse = (a: ReturnType<typeof allowance>, used: number) => a.available && (a.overage !== null || used < a.included)

/** Of a new use of `quantity`, the part beyond what's included (to bill as overage), given what was used before it. */
export const overagePart = (included: number, usedBefore: number, quantity: number) => Math.max(0, usedBefore + quantity - Math.max(included, usedBefore))
