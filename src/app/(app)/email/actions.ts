"use server"

import { parseTags } from "@/app/(app)/contacts/fields"
import { saveTemplate } from "@/email/event-mail"
import { contactVars, FORMATS, renderMail } from "@/email/render"
import { renderSample, sampleContext, samples } from "@/email/samples"
import { queueCampaign, sendProblem, type Audience } from "@/email/server"
import { templateUsage } from "@/email/usage-server"
import { confirmProblem } from "@/forms/confirm"
import { getT } from "@/i18n/server"
import { dbError } from "@/i18n/translate"
import { requirePerm } from "@/lib/context"
import { imageUrlOn } from "@/lib/images"
import { sendOrgEmail } from "@/lib/org-email"
import { createAdminClient } from "@/lib/supabase/admin"
import { fromLocalInput } from "@/lib/time"
import { back } from "@/lib/back"
import { APP_URL, siteUrl } from "@/lib/url"

const PATH = "/email"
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

// ---------- E-Mail-Vorlagen (/email/templates) ----------

const TPL = "/email/templates"
const hasText = (body: string) => !!body.replace(/<[^>]+>/g, "").trim()

/**
 * Create (no id, /email/templates/new) or save a template. A template a form sends as its double opt-in mail must keep
 * {confirm_button} / {confirm_link}, else a later edit would leave that form's sign-ups unconfirmed for good.
 */
export async function saveTemplateAction(fd: FormData) {
  const { ctx, t } = await manager(TPL)
  const id = str(fd, "id", 36) || null
  const row = { name: str(fd, "name", 200), subject: str(fd, "subject", 300), body: String(fd.get("body") ?? "").slice(0, 200000), format: formatOf(fd) }
  const retry = id ? `${TPL}/${id}` : `${TPL}/new?context=${sampleContext(fd.get("context"))}`
  if (!row.name || !row.subject || !hasText(row.body)) back(retry, { error: t("email.templates.invalid") })
  if (id) {
    // Service role (org-filtered): a form the person can't see still needs its link.
    const form = ((await templateUsage(createAdminClient(), ctx.org.id)).get(id) ?? []).flatMap((u) => (u.kind === "form" && u.field === "confirm" ? [u.name] : []))[0]
    if (form && confirmProblem(row)) back(retry, { error: t("email.templates.confirmNeedsLink", { form }) })
  }
  const { data, error } = await saveTemplate(ctx.supabase, ctx.org.id, id, row)
  if (error || !data) back(retry, { error: error ? dbError(t, error) : t("errors.not_allowed") })
  back(`${TPL}/${data.id}`, { ok: t(id ? "email.saved" : "email.templates.created") })
}

/** "Test senden" from the editor: what is on screen (saved or not), filled with the chosen sample, to one address. */
export async function testTemplate(fd: FormData): Promise<{ ok: boolean; message: string }> {
  const { ctx, t } = await manager(TPL)
  const to = str(fd, "to", 320)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { ok: false, message: t("email.templates.testInvalid") }
  const tpl = { subject: str(fd, "subject", 300), body: String(fd.get("body") ?? "").slice(0, 200000), format: formatOf(fd) }
  if (!tpl.subject || !hasText(tpl.body)) return { ok: false, message: t("email.templates.invalid") }
  const context = sampleContext(fd.get("context"))
  const { data: org } = await ctx.supabase.from("orgs").select("name, slug, logo_path, site_domain").eq("id", ctx.org.id).single()
  if (!org) return { ok: false, message: t("errors.not_allowed") }
  const vars = samples(t, org.name, to, siteUrl(org.slug, "", org.site_domain))[context]
  const mail = renderSample(context, tpl, vars, { name: org.name, logo: imageUrlOn(org.logo_path, org.site_domain) })
  const ok = await sendOrgEmail(ctx.org.id, { to, ...mail, subject: `[Test] ${mail.subject}` }, false).catch(() => false)
  return ok ? { ok, message: t("email.testSent", { email: to }) } : { ok, message: t("email.noProvider") }
}

/** Blocked while anything uses the template (Verwendet in); the service role sees references the person can't. */
export async function deleteTemplate(fd: FormData) {
  const { ctx, t } = await manager(TPL)
  const id = str(fd, "id", 36)
  if ((await templateUsage(createAdminClient(), ctx.org.id)).get(id)?.length) back(`${TPL}/${id}`, { error: t("email.templates.inUse") })
  const { error } = await ctx.supabase.from("email_templates").delete().eq("id", id).eq("org_id", ctx.org.id)
  back(error ? `${TPL}/${id}` : TPL, error ? { error: dbError(t, error) } : { ok: t("email.deleted") })
}

export async function duplicateTemplate(fd: FormData) {
  const { ctx, t } = await manager(TPL)
  const id = str(fd, "id", 36)
  const { data: x } = await ctx.supabase.from("email_templates").select("name, subject, body, format").eq("id", id).eq("org_id", ctx.org.id).maybeSingle()
  if (!x) back(TPL, { error: t("errors.not_allowed") })
  const { data, error } = await saveTemplate(ctx.supabase, ctx.org.id, null, { ...x, name: t("email.templates.copyOf", { name: x.name }).slice(0, 200), is_default: false })
  if (error || !data) back(`${TPL}/${id}`, { error: error ? dbError(t, error) : t("errors.not_allowed") })
  back(`${TPL}/${data.id}`, { ok: t("email.templates.created") })
}

/** Makes it the org's default for event (and shop) mails, or takes that back (then roots' built-in mail applies). */
export async function defaultTemplate(fd: FormData) {
  const { ctx, t } = await manager(TPL)
  const id = str(fd, "id", 36)
  const on = fd.get("on") === "1"
  const { error } = await saveTemplate(ctx.supabase, ctx.org.id, id, { is_default: on })
  back(`${TPL}/${id}`, error ? { error: dbError(t, error) } : { ok: t(on ? "email.templates.defaultSet" : "email.templates.defaultUnset") })
}
