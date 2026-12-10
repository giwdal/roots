"use server"

import { parseTags } from "@/app/(app)/contacts/fields"
import { builtInTemplate, saveTemplate, testEventMail } from "@/email/event-mail"
import { AUTOMATION_EVENTS } from "@/email/events"
import { contactVars, FORMATS, renderMail } from "@/email/render"
import { queueCampaign, sendProblem, type Audience } from "@/email/server"
import { getT } from "@/i18n/server"
import { dbError } from "@/i18n/translate"
import { requirePerm } from "@/lib/context"
import { sendOrgEmail } from "@/lib/org-email"
import { fromLocalInput } from "@/lib/time"
import { back } from "@/lib/back"
import { APP_URL } from "@/lib/url"

const PATH = "/email"
const AUTO = "/email/automations"
const formatOf = (fd: FormData) => FORMATS.find((f) => f === fd.get("format")) ?? "text"
const str = (fd: FormData, key: string, max: number) => String(fd.get(key) ?? "").trim().slice(0, max)

async function manager(path = PATH) {
  const ctx = await requirePerm("email.manage")
  const t = await getT()
  if (!ctx.modules.has("email")) back(path, { error: t("errors.not_allowed") })
  return { ctx, t }
}

const UUID = /^[0-9a-f-]{36}$/

async function readCampaign(ctx: Awaited<ReturnType<typeof requirePerm>>, fd: FormData) {
  const eventRaw = String(fd.get("event") ?? "")
  // Event buyers only for an event of this org (RLS scopes the lookup) and with the tickets module.
  const event = UUID.test(eventRaw) && ctx.modules.has("tickets") ? ((await ctx.supabase.from("events").select("id").eq("id", eventRaw).eq("org_id", ctx.org.id).maybeSingle()).data?.id ?? null) : null
  const audience: Audience = {
    tags: parseTags(String(fd.get("tags") ?? "")).slice(0, 20),
    members: ctx.modules.has("members") && fd.get("members") === "active" ? "active" : null,
    event,
  }
  return { name: str(fd, "name", 200), subject: str(fd, "subject", 300), body: String(fd.get("body") ?? "").slice(0, 200000), format: formatOf(fd), audience }
}

/**
 * Create (no id: /email/new) or save; the submit button decides what else happens: "test" (to me), "send" (now),
 * "schedule" (at send_at).
 */
export async function saveCampaign(fd: FormData) {
  const { ctx, t } = await manager()
  const c = await readCampaign(ctx, fd)
  let id = str(fd, "id", 36)
  if (!id) {
    const retry = `${PATH}/new${c.audience.event ? `?event=${c.audience.event}` : ""}`
    if (!c.name) back(retry, { error: t("email.nameRequired") })
    const { data, error } = await ctx.supabase
      .from("email_campaigns")
      .insert({ org_id: ctx.org.id, ...c, subject: c.subject || c.name, audience: c.audience as never })
      .select("id")
      .single()
    if (error || !data) back(retry, { error: dbError(t, error) })
    id = data.id
    if (!fd.get("intent")) back(`${PATH}/${id}`, { ok: t("email.created") })
  }
  const here = `${PATH}/${id}`
  if (!c.name) back(here, { error: t("email.nameRequired") })
  const { data: current } = await ctx.supabase.from("email_campaigns").select("status").eq("id", id).eq("org_id", ctx.org.id).single()
  if (!current || current.status === "sending" || current.status === "sent") back(here, { error: t("email.alreadySent") })
  const { error } = await ctx.supabase.from("email_campaigns").update({ ...c, audience: c.audience as never }).eq("id", id).eq("org_id", ctx.org.id)
  if (error) back(here, { error: dbError(t, error) })

  const intent = fd.get("intent")
  if (intent === "test") {
    const mail = renderMail(c, contactVars({ first_name: t("email.testFirstName"), last_name: null, company: null, email: ctx.email }, ctx.org.name), {
      org: ctx.org.name,
      unsubscribeUrl: `${APP_URL}/u/test`,
      unsubscribeLabel: t("email.unsubscribe"),
    })
    const ok = await sendOrgEmail(ctx.org.id, { to: ctx.email, ...mail, subject: `[Test] ${mail.subject}` }, false).catch(() => false)
    back(here, ok ? { ok: t("email.testSent", { email: ctx.email }) } : { error: t("email.noProvider") })
  }
  if (intent === "send" || intent === "schedule") {
    const problem = sendProblem(c)
    if (problem) back(here, { error: t(problem) })
    if (intent === "schedule") {
      const at = fromLocalInput(str(fd, "send_at", 20))
      if (!at || at <= new Date()) back(here, { error: t("email.scheduleInvalid") })
      await ctx.supabase.from("email_campaigns").update({ status: "scheduled", send_at: at.toISOString() }).eq("id", id).eq("org_id", ctx.org.id)
      back(here, { ok: t("email.scheduled") })
    }
    let n = 0
    try {
      n = await queueCampaign(ctx.supabase, ctx.org.id, id, c.audience)
    } catch (e) {
      back(here, { error: dbError(t, e as { message?: string }) })
    }
    back(here, { ok: t("email.queued", { count: n }) })
  }
  back(here, { ok: t("email.saved") })
}

export async function unscheduleCampaign(fd: FormData) {
  const { ctx, t } = await manager()
  const id = str(fd, "id", 36)
  await ctx.supabase.from("email_campaigns").update({ status: "draft", send_at: null }).eq("id", id).eq("org_id", ctx.org.id).eq("status", "scheduled")
  back(`${PATH}/${id}`, { ok: t("email.unscheduled") })
}

export async function trashCampaign(fd: FormData) {
  const { ctx, t } = await manager()
  const { error } = await ctx.supabase.rpc("soft_delete", { p_table: "public.email_campaigns", p_id: str(fd, "id", 36) })
  back(PATH, error ? { error: dbError(t, error) } : { ok: t("email.trashed") })
}

export async function restoreCampaign(fd: FormData) {
  const { ctx, t } = await manager()
  const { error } = await ctx.supabase.rpc("restore_deleted", { p_table: "public.email_campaigns", p_id: str(fd, "id", 36) })
  back(`${PATH}?trash=1`, error ? { error: dbError(t, error) } : { ok: t("email.restored") })
}

/** Event picker of the audience (campaign to an event's buyers): the org's events by title, newest first (≤ 20). */
export async function searchEvents(q: string) {
  const ctx = await requirePerm("email.manage")
  const t = await getT()
  const clean = q.replace(/[%,()*]/g, "").trim()
  let query = ctx.supabase.from("events").select("id, title, starts_at").eq("org_id", ctx.org.id).is("deleted_at", null).order("starts_at", { ascending: false }).limit(20)
  if (clean) query = query.ilike("title", `%${clean}%`)
  const { data } = await query
  return (data ?? []).map((e) => ({ id: e.id, label: e.title, detail: t.date(e.starts_at, { dateStyle: "medium" }) }))
}

export async function saveAutomation(fd: FormData) {
  const { ctx, t } = await manager(AUTO)
  const id = str(fd, "id", 36)
  const event = AUTOMATION_EVENTS.find((e) => e.type === fd.get("event_type"))
  const unit = ({ minutes: 1, hours: 60, days: 1440 } as Record<string, number>)[String(fd.get("unit"))] ?? 1440
  const row = {
    name: str(fd, "name", 200),
    event_type: event?.type ?? "",
    delay_minutes: Math.min(525600, Math.max(0, Math.round(Number(fd.get("delay")) || 0) * unit)),
    subject: str(fd, "subject", 300),
    body: String(fd.get("body") ?? "").slice(0, 200000),
    format: formatOf(fd),
    active: fd.get("active") === "on",
  }
  const retry = id ? `${AUTO}?edit=${id}` : `${AUTO}?new=1`
  if (!row.name || !event || !row.subject || !row.body.replace(/<[^>]+>/g, "").trim()) back(retry, { error: t("email.automationInvalid") })
  if (event.module && !ctx.modules.has(event.module)) back(retry, { error: t("errors.not_allowed") })
  const { error } = id
    ? await ctx.supabase.from("email_automations").update(row).eq("id", id).eq("org_id", ctx.org.id)
    : await ctx.supabase.from("email_automations").insert({ ...row, org_id: ctx.org.id })
  back(error ? retry : AUTO, error ? { error: dbError(t, error) } : { ok: t("email.saved") })
}

export async function deleteAutomation(fd: FormData) {
  const { ctx, t } = await manager(AUTO)
  const { error } = await ctx.supabase.from("email_automations").delete().eq("id", str(fd, "id", 36)).eq("org_id", ctx.org.id)
  back(AUTO, error ? { error: dbError(t, error) } : { ok: t("email.deleted") })
}

const TPL = "/email/settings"

export async function saveTemplateAction(fd: FormData) {
  const { ctx, t } = await manager(TPL)
  const id = str(fd, "id", 36) || null
  const row = { name: str(fd, "name", 200), subject: str(fd, "subject", 300), body: String(fd.get("body") ?? "").slice(0, 200000), format: formatOf(fd), is_default: fd.get("is_default") === "on" }
  const back_ = id ? `${TPL}?edit=${id}` : `${TPL}?new=1`
  if (!row.name || !row.subject || !row.body.replace(/<[^>]+>/g, "").trim()) back(back_, { error: t("email.templates.invalid") })
  const { data, error } = await saveTemplate(ctx.supabase, ctx.org.id, id, row)
  if (error || !data) back(back_, { error: error ? dbError(t, error) : t("errors.not_allowed") })
  back(`${TPL}?edit=${data.id}`, { ok: t("email.saved") })
}

export async function testTemplate(fd: FormData) {
  const { ctx, t } = await manager(TPL)
  const id = str(fd, "id", 36)
  const [{ data: x }, { data: org }] = await Promise.all([
    ctx.supabase.from("email_templates").select("subject, body, format").eq("id", id).eq("org_id", ctx.org.id).maybeSingle(),
    ctx.supabase.from("orgs").select("name, slug, logo_path, site_domain").eq("id", ctx.org.id).single(),
  ])
  if (!x || !org) back(TPL, { error: t("errors.not_allowed") })
  const ok = await testEventMail(ctx.org.id, org, x, ctx.email, t("email.testFirstName")).catch(() => false)
  back(`${TPL}?edit=${id}`, ok ? { ok: t("email.testSent", { email: ctx.email }) } : { error: t("email.noProvider") })
}

export async function deleteTemplate(fd: FormData) {
  const { ctx, t } = await manager(TPL)
  const { error } = await ctx.supabase.from("email_templates").delete().eq("id", str(fd, "id", 36)).eq("org_id", ctx.org.id)
  back(TPL, error ? { error: dbError(t, error) } : { ok: t("email.deleted") })
}

/** The built-in mail as the org's own (default) template, ready to change. */
export async function copyBuiltInTemplate() {
  const { ctx, t } = await manager(TPL)
  const { data, error } = await saveTemplate(ctx.supabase, ctx.org.id, null, { ...builtInTemplate(t), name: t("email.templates.copyName"), is_default: true })
  if (error || !data) back(TPL, { error: error ? dbError(t, error) : t("errors.not_allowed") })
  back(`${TPL}?edit=${data.id}`, { ok: t("email.saved") })
}
