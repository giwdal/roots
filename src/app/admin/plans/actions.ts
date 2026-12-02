"use server"

import { billingReady, syncPlan } from "@/billing/stripe-billing"
import { endGranted, grantPlan } from "@/billing/subscriptions"
import { getT } from "@/i18n/server"
import { moneyCents } from "@/lib/inputs"
import { requirePlatformAdmin } from "@/lib/context"
import { back } from "@/lib/url"
import { modules } from "@/modules/registry"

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
  const tokensIncluded = Math.max(0, Math.floor(Number(String(fd.get("ai_included_m") ?? "0").replace(",", ".")) * 1_000_000) || 0)
  const overPerM = moneyCents(String(fd.get("ai_overage_per_m") ?? "").trim()) ?? 0 // cents per 1 M tokens beyond what's included; empty or 0 = blocked (never free unlimited)
  const row = {
    key,
    name: { de: nameDe, en: str(fd, "name_en", 80) || nameDe },
    description: { de: str(fd, "description_de", 300), en: str(fd, "description_en", 300) || str(fd, "description_de", 300) },
    active: fd.get("active") === "on",
    interval: fd.get("interval") === "year" ? "year" : "month",
    price_cents: moneyCents(String(fd.get("price") ?? "0")) ?? 0,
    modules: fd.getAll("modules").map(String).filter((m) => known.has(m)),
    included: tokensIncluded ? { ai_tokens: tokensIncluded } : {},
    overage: overPerM > 0 ? { ai_tokens: { cents_per_unit: overPerM / 1_000_000 } } : {},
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
    await grantPlan(str(fd, "org", 36), plan)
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
