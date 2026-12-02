// Subscriptions to roots' plans (server side, service role): which plans an org has, what it may use, recording usage
// (and billing the part beyond a plan's included amount through Stripe), and the modules a subscription switches on.
// Writes come from the Stripe webhook (stripe-billing.ts) and platform admins; orgs only read.
import { createAdminClient } from "@/lib/supabase/admin"
import { stripe } from "@/lib/stripe"
import { allowance, METERS, mayUse, overagePart, SEATS, type Meter, type PlanRules } from "./plans"

const db = () => createAdminClient()
export const LIVE = ["active", "trialing", "past_due"] as const

/** Features that need a plan: a meter (usage-based) and/or modules. New gated feature = an entry here; check it with hasFeature(). */
export const FEATURES = { sprout: { meter: "ai_tokens" as Meter } } as const
export type Feature = keyof typeof FEATURES

export async function liveSubscriptions(orgId: string) {
  const { data } = await db()
    .from("org_subscriptions")
    .select("id, status, stripe_subscription_id, current_period_start, current_period_end, cancel_at_period_end, plans(id, key, name, modules, included, overage, interval, price_cents, sales_fee, plan_group, position)")
    .eq("org_id", orgId)
    .in("status", [...LIVE])
  return (data ?? []).filter((s) => s.plans)
}

/** Start of the current usage period: the latest period start of the org's subscriptions, else the first of the month. */
function periodStart(subs: Awaited<ReturnType<typeof liveSubscriptions>>) {
  const starts = subs.map((s) => s.current_period_start).filter((x): x is string => !!x).sort()
  if (starts.length) return starts.at(-1)!
  const d = new Date()
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString()
}

/** How many there are now, for count meters: team members (by seat type, SEATS) and active memberships. */
export async function countNow(orgId: string, meter: Meter) {
  if (meter === "members") {
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })
    const { data } = await db().from("memberships").select("contact_id").eq("org_id", orgId).is("deleted_at", null).lte("starts_on", today).or(`ends_on.is.null,ends_on.gte.${today}`)
    return new Set((data ?? []).map((m) => m.contact_id)).size
  }
  const seat = SEATS[meter]
  if (!seat) return 0
  const { data } = await db().from("org_members").select("roles(permissions, is_owner)").eq("org_id", orgId)
  return (data ?? []).filter((m) => m.roles && seat(m.roles)).length
}

/** A meter's state for the org: what its plans include, what's used (this period's usage, or the count now), whether more may start. */
export async function meterStatus(orgId: string, meter: Meter, subs?: Awaited<ReturnType<typeof liveSubscriptions>>) {
  subs ??= await liveSubscriptions(orgId)
  const a = allowance(subs.map((s) => s.plans as unknown as PlanRules), meter)
  const since = periodStart(subs)
  let used: number
  if (METERS[meter].kind === "count") used = await countNow(orgId, meter)
  else {
    const { data } = await db().from("usage_records").select("quantity").eq("org_id", orgId).eq("meter", meter).gte("at", since)
    used = (data ?? []).reduce((n, r) => n + Number(r.quantity), 0)
  }
  return { ...a, used, since, allowed: mayUse(a, used) }
}

/** roots' fee per order from the org's live plans (the first by position that has one); none without a plan. */
export async function salesFeeFor(orgId: string) {
  const subs = (await liveSubscriptions(orgId)).sort((a, b) => (a.plans?.position ?? 0) - (b.plans?.position ?? 0))
  const fee = subs.map((s) => s.plans?.sales_fee as { percent?: number; fixed_cents?: number } | null).find((f) => f && (f.percent || f.fixed_cents))
  return { sales_percent: Number(fee?.percent ?? 0), sales_fixed_cents: Math.round(Number(fee?.fixed_cents ?? 0)) }
}

/** Does the org have this feature (a plan that includes or bills its meter)? */
export async function hasFeature(orgId: string, feature: Feature) {
  return (await meterStatus(orgId, FEATURES[feature].meter)).available
}

/**
 * Records a use. The part beyond what the plans include goes to Stripe as a meter event (billed with the subscription),
 * when the org has a Stripe customer and an overage price; otherwise it is only counted here.
 */
export async function recordUsage(orgId: string, meter: Meter, quantity: number, info: { userId?: string; note?: string } = {}) {
  if (!(quantity > 0)) return
  const status = await meterStatus(orgId, meter)
  const extra = status.overage !== null ? overagePart(status.included, status.used, quantity) : 0
  const { data: row } = await db().from("usage_records").insert({ org_id: orgId, meter, quantity, user_id: info.userId ?? null, note: info.note?.slice(0, 200) ?? null }).select("id").single()
  if (!extra || !row) return
  const { data: org } = await db().from("orgs").select("stripe_customer_id").eq("id", orgId).single()
  if (!org?.stripe_customer_id || !process.env.STRIPE_SECRET_KEY) return
  try {
    await stripe().billing.meterEvents.create({ event_name: `roots_${meter}`, payload: { stripe_customer_id: org.stripe_customer_id, value: String(Math.round(extra)) }, identifier: row.id })
    await db().from("usage_records").update({ stripe_reported: extra }).eq("id", row.id)
  } catch (e) {
    console.error("meter event", orgId, meter, e) // stays unreported (stripe_reported 0); a resend job can pick it up
  }
}

/** Switches the plan's modules on while the subscription lives, off when it ends (only those it switched on). */
export async function syncModules(subscriptionId: string) {
  const { data: s } = await db().from("org_subscriptions").select("id, org_id, status, plans(modules)").eq("id", subscriptionId).single()
  if (!s) return
  if ((LIVE as readonly string[]).includes(s.status)) {
    const { data: have } = await db().from("org_modules").select("module_key").eq("org_id", s.org_id)
    const missing = (s.plans?.modules ?? []).filter((m) => !have?.some((h) => h.module_key === m))
    if (missing.length) await db().from("org_modules").insert(missing.map((m) => ({ org_id: s.org_id, module_key: m, granted_by: s.id })))
  } else await db().from("org_modules").delete().eq("granted_by", s.id)
}

/** A platform admin gives a plan without payment (no Stripe subscription): for good, or as a trial of `trialDays` days. */
export async function grantPlan(orgId: string, planId: string, trialDays = 0) {
  const now = new Date()
  const row = trialDays > 0
    ? { status: "trialing" as const, current_period_start: now.toISOString(), current_period_end: new Date(now.getTime() + trialDays * 86_400_000).toISOString() }
    : { status: "active" as const }
  const { data, error } = await db().from("org_subscriptions").insert({ org_id: orgId, plan_id: planId, ...row }).select("id").single()
  if (error) throw new Error(error.message)
  await syncModules(data.id)
  return data.id
}

/** Ends a subscription a platform admin gave (Stripe subscriptions end through Stripe). */
export async function endGranted(subscriptionId: string) {
  await db().from("org_subscriptions").update({ status: "canceled", current_period_end: new Date().toISOString() }).eq("id", subscriptionId).is("stripe_subscription_id", null)
  await syncModules(subscriptionId)
}

/** Worker: trials given without payment end on their date (the plan's modules go; a required plan then locks the org). */
export async function expireTrials() {
  const { data } = await db().from("org_subscriptions").update({ status: "canceled" }).is("stripe_subscription_id", null).eq("status", "trialing").lt("current_period_end", new Date().toISOString()).select("id")
  for (const s of data ?? []) await syncModules(s.id)
  return data?.length ?? 0
}

/** The plan group every org needs (platform_settings.require_plan), null = none required. */
export async function requiredGroup() {
  const { data } = await db().from("platform_settings").select("value").eq("key", "require_plan").maybeSingle()
  return typeof data?.value === "string" && data.value ? data.value : null
}

/**
 * Is the org locked (no live plan of the required group, not exempt)? Then the App shows only Settings → Abo.
 * `trialDaysLeft` = days until a trial of the required group ends (a reminder while it runs).
 */
export async function orgAccess(orgId: string) {
  const group = await requiredGroup()
  if (!group) return { locked: false, trialDaysLeft: null as number | null }
  const [{ data: org }, subs] = await Promise.all([db().from("orgs").select("billing_exempt").eq("id", orgId).maybeSingle(), liveSubscriptions(orgId)])
  if (org?.billing_exempt) return { locked: false, trialDaysLeft: null }
  const base = subs.filter((s) => s.plans?.plan_group === group)
  const trial = base.length === 1 ? base.find((s) => s.status === "trialing" && s.current_period_end) : undefined
  return { locked: base.length === 0, trialDaysLeft: trial ? Math.max(0, Math.ceil((new Date(trial.current_period_end!).getTime() - Date.now()) / 86_400_000)) : null }
}
