"use server"

import { grantAccess, inviteUntil, readRights, type ListChoice } from "@/events/access"
import { getT, orgT } from "@/i18n/server"
import { requirePerm } from "@/lib/context"
import { back } from "@/lib/back"
import { sendLoginLink } from "@/portal/login"

const UUID = /^[0-9a-f-]{36}$/

async function manager(fd: FormData) {
  const ctx = await requirePerm("events.manage")
  const t = await getT()
  const eventId = String(fd.get("event") ?? "")
  const here = `/events/${eventId}`
  if (!ctx.modules.has("events") || !UUID.test(eventId)) back("/events", { error: t("errors.not_allowed") })
  return { ctx, t, eventId, here }
}

// Guest list from the sheet: none, one of the event's lists, or a new one (name + quota).
function readList(fd: FormData, fallbackName: string): ListChoice {
  const v = String(fd.get("list") ?? "")
  if (v === "new") {
    const q = Math.floor(Number(fd.get("quota")))
    return { name: String(fd.get("list_name") ?? "").trim() || fallbackName, quota: q >= 1 ? Math.min(q, 10000) : null }
  }
  return UUID.test(v) ? { id: v } : null
}

/** Mails the member-area login link to the promoter (their events are under "Events" there), valid until the day after the event. */
async function mailLink(ctx: Awaited<ReturnType<typeof requirePerm>>, contactId: string, eventId: string) {
  const [{ data: c }, { data: ev }] = await Promise.all([
    ctx.supabase.from("contacts").select("email").eq("id", contactId).eq("org_id", ctx.org.id).maybeSingle(),
    ctx.supabase.from("events").select("starts_at").eq("id", eventId).eq("org_id", ctx.org.id).maybeSingle(),
  ])
  if (!c?.email) return false
  return sendLoginLink(ctx.org, ctx.org.slug, c.email.toLowerCase(), await orgT(ctx.org.id), { until: ev ? inviteUntil(ev.starts_at) : undefined, tab: "events" })
}

export async function invitePromoter(fd: FormData) {
  const { ctx, t, eventId, here } = await manager(fd)
  const contactId = String(fd.get("contact_id") ?? "")
  if (!UUID.test(contactId)) back(`${here}?new=promoter`, { error: t("eventsPage.promoters.pickContact") })
  const { data: c } = await ctx.supabase.from("contacts").select("first_name, last_name, company, email").eq("id", contactId).eq("org_id", ctx.org.id).maybeSingle()
  const name = [c?.first_name, c?.last_name].filter(Boolean).join(" ") || c?.company || c?.email || ""
  try {
    await grantAccess(ctx.supabase, ctx.org.id, eventId, contactId, readList(fd, `GL ${name}`.trim()), readRights((k) => fd.get(k) === "on"))
  } catch (e) {
    back(`${here}?new=promoter`, { error: t.dynamic(e instanceof Error ? e.message : "errors.generic") })
  }
  const sent = await mailLink(ctx, contactId, eventId)
  back(here, sent ? { ok: t("eventsPage.promoters.invited", { name }) } : { error: t("eventsPage.promoters.invitedNoMail", { name }) })
}

export async function updatePromoter(fd: FormData) {
  const { ctx, t, eventId, here } = await manager(fd)
  const id = String(fd.get("id") ?? "")
  const { data: a } = await ctx.supabase.from("event_access").select("contact_id").eq("id", id).eq("org_id", ctx.org.id).eq("event_id", eventId).maybeSingle()
  if (!a) back(here, { error: t("errors.not_allowed") })
  try {
    await grantAccess(ctx.supabase, ctx.org.id, eventId, a.contact_id, readList(fd, t("eventsPage.promoters.listName")), readRights((k) => fd.get(k) === "on"))
  } catch (e) {
    back(`${here}?edit=${id}`, { error: t.dynamic(e instanceof Error ? e.message : "errors.generic") })
  }
  back(here, { ok: t("eventsPage.promoters.saved") })
}

export async function removePromoter(fd: FormData) {
  const { ctx, t, eventId, here } = await manager(fd)
  const { error } = await ctx.supabase.from("event_access").delete().eq("id", String(fd.get("id") ?? "")).eq("org_id", ctx.org.id).eq("event_id", eventId)
  back(here, error ? { error: t("errors.not_allowed") } : { ok: t("eventsPage.promoters.removed") })
}

export async function resendPromoterLink(fd: FormData) {
  const { ctx, t, eventId, here } = await manager(fd)
  const { data: a } = await ctx.supabase.from("event_access").select("contact_id").eq("id", String(fd.get("id") ?? "")).eq("org_id", ctx.org.id).eq("event_id", eventId).maybeSingle()
  if (!a) back(here, { error: t("errors.not_allowed") })
  back(here, (await mailLink(ctx, a.contact_id, eventId)) ? { ok: t("eventsPage.promoters.linkSent") } : { error: t("eventsPage.promoters.noMail") })
}
