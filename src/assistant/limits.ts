// roots KI (Sprout on roots' own model, via the Vercel AI Gateway): which model, and the brakes so no org burns tokens.
// Model: ROOTS_AI_MODEL (gateway id "provider/model"), Haiku by default. Limits: the defaults below, overridable as JSON
// in ROOTS_AI_LIMITS (e.g. {"userDayTokens": 500000}). The org's monthly amount comes from its plan (meter ai_tokens).
// Own keys (bring your own key) are not limited here: the person pays their provider.
import { gateway } from "ai"
import { createAdminClient } from "@/lib/supabase/admin"

export const ROOTS_MODEL = process.env.ROOTS_AI_MODEL || "anthropic/claude-haiku-5.5"
export const rootsModel = () => gateway(ROOTS_MODEL)

const DEFAULTS = {
  userDayTokens: 400_000, // per person and day
  userMinuteRequests: 6, // per person and minute (a loop or a script stops here)
  maxOutputTokens: 4_000, // per answer
  maxSteps: 12, // tool steps per answer (own keys: 25)
}
export type AiLimits = typeof DEFAULTS
export function aiLimits(): AiLimits {
  try {
    return { ...DEFAULTS, ...(JSON.parse(process.env.ROOTS_AI_LIMITS || "{}") as Partial<AiLimits>) }
  } catch {
    return DEFAULTS
  }
}

/** Why this person may not start a roots KI request now (a message key), or null. Counts the starts and tokens recorded. */
export async function personLimit(orgId: string, userId: string) {
  const l = aiLimits()
  const db = createAdminClient()
  const [{ count: recent }, { data: today }] = await Promise.all([
    db.from("usage_records").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("user_id", userId).eq("meter", "ai_tokens").eq("note", "start").gte("at", new Date(Date.now() - 60_000).toISOString()),
    db.from("usage_records").select("quantity").eq("user_id", userId).eq("meter", "ai_tokens").gte("at", new Date(Date.now() - 86_400_000).toISOString()),
  ])
  if ((recent ?? 0) >= l.userMinuteRequests) return "sprout.limitMinute"
  if ((today ?? []).reduce((n, r) => n + Number(r.quantity), 0) >= l.userDayTokens) return "sprout.limitDay"
  return null
}

/** Marks a request start (quantity 0) for the per-minute brake. */
export const markStart = (orgId: string, userId: string) => createAdminClient().from("usage_records").insert({ org_id: orgId, meter: "ai_tokens", quantity: 0, user_id: userId, note: "start" })
