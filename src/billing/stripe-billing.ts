// roots' own Stripe account sells plans to orgs (Stripe Billing): a product per plan, a recurring price for its fixed
// part, a metered price per overage meter (Stripe Billing Meter "roots_<meter>"), Checkout to subscribe, the customer
// portal to manage, and the webhook (/api/webhooks/stripe-billing) that writes org_subscriptions. Server-only.
import Stripe from "stripe"
import { createAdminClient } from "@/lib/supabase/admin"
import { stripe } from "@/lib/stripe"
import { METERS, type Meter } from "./plans"
import { countNow, syncModules } from "./subscriptions"

const db = () => createAdminClient()
export const billingReady = () => !!process.env.STRIPE_SECRET_KEY

async function meterId(meter: Meter) {
  const name = `roots_${meter}`
  const list = await stripe().billing.meters.list({ status: "active", limit: 100 })
  const found = list.data.find((m) => m.event_name === name)
  if (found) return found.id
  // Usage adds up over the period; a count (team, members) is reported daily and its last value is billed.
  const created = await stripe().billing.meters.create({ display_name: `roots ${meter}`, event_name: name, default_aggregation: { formula: METERS[meter].kind === "count" ? "last" : "sum" } })
  return created.id
}

/** Creates/updates the plan's product and prices in Stripe (prices are immutable: a changed amount gets a new price). */
export async function syncPlan(planId: string) {
  const { data: p } = await db().from("plans").select("*").eq("id", planId).single()
  if (!p) throw new Error("not_found")
  const s = stripe()
  const name = (p.name as { de?: string; en?: string }).de ?? p.key
  const product = p.stripe_product_id ? await s.products.update(p.stripe_product_id, { name, active: p.active }) : await s.products.create({ name, metadata: { plan_id: p.id, plan_key: p.key } })

  let priceId = p.stripe_price_id
  const current = priceId ? await s.prices.retrieve(priceId) : null
  if (p.price_cents > 0 && (!current || current.unit_amount !== p.price_cents || current.recurring?.interval !== p.interval || !current.active)) {
    priceId = (await s.prices.create({ product: product.id, currency: p.currency, unit_amount: p.price_cents, recurring: { interval: p.interval as "month" | "year" } })).id
    if (current?.active) await s.prices.update(current.id, { active: false })
  } else if (p.price_cents === 0 && current?.active) {
    await s.prices.update(current.id, { active: false })
    priceId = null
  }

  const meterPrices: Record<string, string> = { ...(p.stripe_meter_prices as Record<string, string>) }
  const overage = p.overage as Record<string, { cents_per_unit: number }>
  for (const meter of Object.keys(METERS) as Meter[]) {
    const want = overage?.[meter]?.cents_per_unit
    const old = meterPrices[meter] ? await s.prices.retrieve(meterPrices[meter]) : null
    if (typeof want !== "number") {
      if (old?.active) await s.prices.update(old.id, { active: false })
      delete meterPrices[meter]
      continue
    }
    if (old?.active && Number(String(old.unit_amount_decimal)) === want && old.recurring?.interval === p.interval) continue
    const price = await s.prices.create({ product: product.id, currency: p.currency, unit_amount_decimal: Stripe.Decimal.from(String(want)), recurring: { interval: p.interval as "month" | "year", usage_type: "metered", meter: await meterId(meter) } })
    if (old?.active) await s.prices.update(old.id, { active: false })
    meterPrices[meter] = price.id
  }
  await db().from("plans").update({ stripe_product_id: product.id, stripe_price_id: priceId, stripe_meter_prices: meterPrices }).eq("id", p.id)
}

/** roots' Stripe customer for the org (created once). */
async function customerFor(orgId: string, email: string | null) {
  const { data: org } = await db().from("orgs").select("id, name, stripe_customer_id").eq("id", orgId).single()
  if (org!.stripe_customer_id) return org!.stripe_customer_id
  const c = await stripe().customers.create({ name: org!.name, email: email ?? undefined, metadata: { org_id: orgId } })
  await db().from("orgs").update({ stripe_customer_id: c.id }).eq("id", orgId)
  return c.id
}

/** Stripe Checkout for a plan; returns the URL to send the person to. Throws message keys. */
export async function checkoutUrl(orgId: string, planId: string, email: string | null, urls: { success: string; cancel: string }) {
  const { data: p } = await db().from("plans").select("id, active, plan_group, trial_days, stripe_price_id, stripe_meter_prices").eq("id", planId).single()
  if (!p?.active) throw new Error("billing.planUnavailable")
  // One plan per group (tiers exclude each other): another one of the group is a switch, through Stripe's portal.
  const { data: live } = await db().from("org_subscriptions").select("plan_id, plans(plan_group)").eq("org_id", orgId).in("status", ["active", "trialing", "past_due"])
  if (live?.some((s) => s.plan_id === p.id || (p.plan_group && s.plans?.plan_group === p.plan_group))) throw new Error("billing.sameGroup")
  // Trial days only for a first subscription of this plan (no second free trial after cancelling).
  const { count: before } = await db().from("org_subscriptions").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("plan_id", p.id).not("stripe_subscription_id", "is", null)
  const trial = p.trial_days > 0 && !before ? p.trial_days : 0
  const items = [...(p.stripe_price_id ? [{ price: p.stripe_price_id, quantity: 1 }] : []), ...Object.values(p.stripe_meter_prices as Record<string, string>).map((price) => ({ price }))]
  if (!items.length) throw new Error("billing.planNotSynced")
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    customer: await customerFor(orgId, email),
    line_items: items,
    success_url: urls.success,
    cancel_url: urls.cancel,
    allow_promotion_codes: true,
    billing_address_collection: "required",
    tax_id_collection: { enabled: true },
    customer_update: { name: "auto", address: "auto" },
    metadata: { org_id: orgId, plan_id: planId },
    subscription_data: { metadata: { org_id: orgId, plan_id: planId }, ...(trial && { trial_period_days: trial }) },
  })
  return session.url!
}

/** Stripe's customer portal (invoices, payment method, cancel). Null when the org never subscribed. */
export async function portalUrl(orgId: string, returnUrl: string) {
  const { data: org } = await db().from("orgs").select("stripe_customer_id").eq("id", orgId).single()
  if (!org?.stripe_customer_id) return null
  return (await stripe().billingPortal.sessions.create({ customer: org.stripe_customer_id, return_url: returnUrl })).url
}

const STATUSES = ["incomplete", "trialing", "active", "past_due", "canceled", "unpaid"] as const
const iso = (s?: number | null) => (s ? new Date(s * 1000).toISOString() : null)

/** Webhook: a Stripe subscription → org_subscriptions (by its id), then the plan's modules on/off. */
export async function applySubscription(sub: Stripe.Subscription) {
  const orgId = sub.metadata?.org_id
  const planId = sub.metadata?.plan_id
  if (!orgId || !planId) return
  const status = (STATUSES as readonly string[]).includes(sub.status) ? (sub.status as (typeof STATUSES)[number]) : sub.status === "incomplete_expired" ? "canceled" : "incomplete"
  const item = sub.items.data[0]
  const { data } = await db()
    .from("org_subscriptions")
    .upsert(
      { org_id: orgId, plan_id: planId, stripe_subscription_id: sub.id, status, current_period_start: iso(item?.current_period_start), current_period_end: iso(item?.current_period_end), cancel_at_period_end: sub.cancel_at_period_end },
      { onConflict: "stripe_subscription_id" },
    )
    .select("id")
    .single()
  if (data) await syncModules(data.id)
}

/**
 * Daily (worker): for every Stripe subscription whose plan prices a count (team, members) beyond what it includes, the
 * number beyond it goes to Stripe (meter with "last": the period's last value is billed). One event per org, meter and day.
 */
export async function reportCounts() {
  if (!billingReady()) return 0
  const { data: subs } = await db().from("org_subscriptions").select("org_id, plans(included, overage), orgs(stripe_customer_id)").not("stripe_subscription_id", "is", null).in("status", ["active", "trialing", "past_due"])
  const day = new Date().toISOString().slice(0, 10)
  let sent = 0
  for (const s of subs ?? []) {
    const customer = s.orgs?.stripe_customer_id
    const overage = (s.plans?.overage ?? {}) as Record<string, unknown>
    if (!customer) continue
    for (const meter of (Object.keys(METERS) as Meter[]).filter((m) => METERS[m].kind === "count" && overage[m])) {
      const included = Number((s.plans?.included as Record<string, number> | null)?.[meter] ?? 0)
      const beyond = Math.max(0, (await countNow(s.org_id, meter)) - included)
      try {
        await stripe().billing.meterEvents.create({ event_name: `roots_${meter}`, payload: { stripe_customer_id: customer, value: String(beyond) }, identifier: `${s.org_id}-${meter}-${day}` })
        sent++
      } catch (e) {
        console.error("count meter", s.org_id, meter, e)
      }
    }
  }
  return sent
}
