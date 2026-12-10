"use server"

import { billingReady, syncPlan } from "@/billing/stripe-billing"
import { endGranted, grantPlan } from "@/billing/subscriptions"
import { getT } from "@/i18n/server"
import { moneyCents } from "@/lib/inputs"
import { requirePlatformAdmin } from "@/lib/context"
import { back } from "@/lib/back"
import { modules } from "@/modules/registry"
import { METERS } from "@/billing/plans"

const PATH = "/admin/plans"
const str = (fd: FormData, k: string, max: number) => String(fd.get(k) ?? "").trim().slice(0, max)

/** Create/edit a plan; then its product and prices are created/updated in Stripe (when Stripe is set up). */
export async function savePlan(fd: FormData) {
  const { supabase } = await requirePlatformAdmin()
  const t = await getT()
  const id = str(fd, "id", 36)
  const retry = id ? `${PATH}?edit=${id}` : `${PATH}?new=plan`
  const key = str(fd, "key", 40).toLowerCase()
  const nameDe = str(fd, "name_de", 80)
  if (!/^[a-z0-9_-]{2,40}$/.test(key) || !nameDe) back(retry, { error: t("admin.plans.invalid") })
  const known = new Set(modules.map((m) => m.key))
  // Per component (meter): included amount and price beyond it, both entered per `per` units (AI: per 1 M tokens).
  // Empty or 0 beyond = blocked at the included amount (never free unlimited); nothing entered = the plan doesn't use it.
  const included: Record<string, number> = {}
  const overage: Record<string, { cents_per_unit: number }> = {}
  for (const [m, def] of Object.entries(METERS)) {
    const inc = Math.max(0, Math.floor(Number(String(fd.get(`inc_${m}`) ?? "").replace(",", ".")) * def.per) || 0)
    const over = moneyCents(String(fd.get(`over_${m}`) ?? "").trim()) ?? 0
    if (inc) included[m] = inc
    if (over > 0) overage[m] = { cents_per_unit: over / def.per }
  }
  const pct = Number(String(fd.get("fee_percent") ?? "").replace(",", ".")) || 0
  const fixed = moneyCents(String(fd.get("fee_fixed") ?? "")) ?? 0
  const group = str(fd, "plan_group", 40).toLowerCase()
  const row = {
    key,
    name: { de: nameDe, en: str(fd, "name_en", 80) || nameDe },
    description: { de: str(fd, "description_de", 300), en: str(fd, "description_en", 300) || str(fd, "description_de", 300) },
    active: fd.get("active") === "on",
    interval: fd.get("interval") === "year" ? "year" : "month",
    price_cents: moneyCents(String(fd.get("price") ?? "0")) ?? 0,
    modules: fd.getAll("modules").map(String).filter((m) => known.has(m)),
    included,
    overage,
    sales_fee: fd.get("fee_on") === "on" && (pct > 0 || fixed > 0) ? { percent: Math.min(pct, 50), fixed_cents: fixed } : null,
    plan_group: /^[a-z0-9_-]{2,40}$/.test(group) ? group : null,
    trial_days: Math.min(365, Math.max(0, Math.floor(Number(fd.get("trial_days")) || 0))),
  }
  const { data, error } = id ? await supabase.from("plans").update(row).eq("id", id).select("id").single() : await supabase.from("plans").insert(row).select("id").single()
  if (error) back(retry, { error: error.code === "23505" ? t("admin.plans.keyTaken") : error.message })
  if (billingReady()) {
    try {
      await syncPlan(data.id)
    } catch (e) {
      back(`${PATH}?edit=${data.id}`, { error: t("admin.plans.stripeFailed", { reason: e instanceof Error ? e.message : "" }) })
    }
  }
  back(PATH, { ok: t(billingReady() ? "admin.plans.saved" : "admin.plans.savedNoStripe") })
}

/** Give a plan to an org without payment (e.g. a pilot customer). */
export async function grant(fd: FormData) {
  await requirePlatformAdmin()
  const t = await getT()
  const plan = str(fd, "plan", 36)
  try {
    await grantPlan(str(fd, "org", 36), plan, Math.min(365, Math.max(0, Math.floor(Number(fd.get("trial_days")) || 0))))
  } catch {
    back(`${PATH}?edit=${plan}`, { error: t("errors.generic") })
  }
  back(`${PATH}?edit=${plan}`, { ok: t("admin.plans.granted") })
}

export async function endGrant(fd: FormData) {
  await requirePlatformAdmin()
  const t = await getT()
  await endGranted(str(fd, "subscription", 36))
  back(`${PATH}?edit=${str(fd, "plan", 36)}`, { ok: t("admin.plans.ended") })
}

/** The plan group every org needs (locked without a live plan of it, except exempt orgs); empty = none required. */
export async function setRequired(fd: FormData) {
  const { supabase } = await requirePlatformAdmin()
  const t = await getT()
  const group = str(fd, "group", 40)
  const { error } = group
    ? await supabase.from("platform_settings").upsert({ key: "require_plan", value: group }, { onConflict: "key" })
    : await supabase.from("platform_settings").delete().eq("key", "require_plan")
  back(PATH, error ? { error: error.message } : { ok: t(group ? "admin.plans.requiredOn" : "admin.plans.requiredOff", { group }) })
}
