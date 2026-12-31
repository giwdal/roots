"use server"

import { readNext } from "@/forms/links"

import { slugify } from "@/app/(app)/events/slug"
import { parseTags } from "@/app/(app)/contacts/fields"
import { deliverSoon } from "@/events/worker"
import { checkElements, PURPOSES, readElements, type Purpose } from "@/forms/elements"
import { confirmProblem } from "@/forms/confirm"
import { saveTemplate } from "@/email/event-mail"
import { createFormLink, sendFormLink } from "@/forms/links"
import { confirmForPerson } from "@/forms/public"
import { acceptSubmission as accept, insertForm } from "@/forms/server"
import { getT } from "@/i18n/server"
import { dbError } from "@/i18n/translate"
import { requirePerm } from "@/lib/context"
import { loadFields } from "@/lib/custom-fields"
import { refreshPublic } from "@/lib/public-cache"
import { back } from "@/lib/back"

const PATH = "/forms"
const str = (fd: FormData, key: string, max: number) => String(fd.get(key) ?? "").trim().slice(0, max) || null

async function manager(path = PATH) {
  const ctx = await requirePerm("forms.manage")
  const t = await getT()
  if (!ctx.modules.has("forms")) back(path, { error: t("errors.not_allowed") })
  return { ctx, t }
}

export async function createForm(fd: FormData) {
  const { ctx, t } = await manager()
  const title = str(fd, "title", 200)
  const purpose = PURPOSES.find((p) => p === fd.get("purpose")) ?? "contact"
  if (!title) back(`${PATH}?new=1`, { error: t("forms.titleRequired") })
  if (purpose === "membership" && !ctx.modules.has("members")) back(`${PATH}?new=1`, { error: t("forms.needsMembers") })
  const { data, error } = await insertForm(ctx.supabase, ctx.org, title, purpose, t)
  if (error || !data) back(`${PATH}?new=1`, { error: dbError(t, error) })
  back(`${PATH}/${data.id}`, { ok: t("forms.created") })
}

/**
 * The builder's one form: settings (title, slug, status, texts, tags) and the element list (JSON from <ElementRows>,
 * same rules as the API). `publish` (the header's "Veröffentlichen") saves and publishes in one go.
 */
export async function saveForm(fd: FormData) {
  const { ctx, t } = await manager()
  const id = str(fd, "id", 36) ?? ""
  const here = `${PATH}/${id}`
  const title = str(fd, "title", 200)
  const slug = slugify(str(fd, "slug", 80) ?? "")
  if (!title || !slug) back(here, { error: t("forms.titleRequired") })
  const { data: form } = await ctx.supabase.from("forms").select("purpose, status").eq("id", id).eq("org_id", ctx.org.id).is("deleted_at", null).maybeSingle()
  if (!form) back(PATH, { error: t("errors.not_allowed") })
  const elements = readElements(String(fd.get("elements") ?? ""))
  const custom = (await loadFields(ctx.supabase, ctx.org.id, "contacts")).map((d) => d.key)
  if (!elements || checkElements(elements, form.purpose as Purpose, custom)) back(here, { error: t("forms.elementsInvalid") })
  // Double opt-in: a template of the org (must contain the link) or the quick reply (subject + rich text).
  const UUID = /^[0-9a-f-]{36}$/
  const tplOf = async (tid: string | null) => (tid && UUID.test(tid) ? (await ctx.supabase.from("email_templates").select("id, body").eq("id", tid).eq("org_id", ctx.org.id).maybeSingle()).data : null)
  let confirm: { template_id: string } | { subject: string; body: string } | null = null
  if (fd.get("confirm") === "on") {
    if (fd.get("confirm_mode") === "template") {
      const tpl = await tplOf(str(fd, "confirm_template", 36))
      if (!tpl) back(here, { error: t("forms.confirmMissing") })
      const problem = confirmProblem(tpl)
      if (problem) back(here, { error: t(problem) })
      confirm = { template_id: tpl.id }
    } else {
      confirm = { subject: str(fd, "confirm_subject", 200) ?? "", body: String(fd.get("confirm_body") ?? "").slice(0, 100_000) }
      if (!confirm.subject || !confirm.body.replace(/<[^>]+>/g, "").trim()) back(here, { error: t("forms.confirmMissing") })
      if (!confirm.body.includes("confirm_")) back(here, { error: t("forms.confirmNoLink") })
    }
  }
  const replyOn = fd.get("reply_on") === "on"
  const reply = replyOn && fd.get("reply_mode") === "template" ? await tplOf(str(fd, "reply_template", 36)) : null
  // The status changes through the header's actions (Veröffentlichen, ⋯ Schließen, Wieder öffnen), not the settings.
  const status = fd.get("publish") ? "published" : form.status
  const { error } = await ctx.supabase
    .from("forms")
    .update({
      title,
      slug,
      status,
      intro: str(fd, "intro", 5000),
      success_text: str(fd, "success_text", 2000),
      settings: {
        tags: parseTags(String(fd.get("tags") ?? "")).slice(0, 20),
        auto_accept: fd.get("auto_accept") === "on",
        access: fd.get("access") === "link" ? "link" : "public",
        ...(confirm && { confirm }),
        ...(reply && { reply_template_id: reply.id }),
        ...(!replyOn && { reply_off: true }),
        next: readNext(fd.get("next") === "url" ? String(fd.get("next_url") ?? "") : String(fd.get("next") ?? "")),
      },
      elements: elements as never,
    })
    .eq("id", id)
    .eq("org_id", ctx.org.id)
  if (error) back(here, { error: error.code === "23505" ? t("errors.slug_taken") : dbError(t, error) })
  refreshPublic(ctx.org.id) // public pages show this
  back(here, { ok: t(fd.get("publish") ? "forms.published" : "forms.saved") })
}

/** Header actions of a live or closed form: close it (the public page says so) or open it again. */
export async function setFormStatus(fd: FormData) {
  const { ctx, t } = await manager()
  const id = str(fd, "id", 36) ?? ""
  const status = fd.get("status") === "closed" ? "closed" : "published"
  const { error } = await ctx.supabase.from("forms").update({ status }).eq("id", id).eq("org_id", ctx.org.id).is("deleted_at", null)
  if (error) back(`${PATH}/${id}`, { error: dbError(t, error) })
  refreshPublic(ctx.org.id) // public pages show this
  back(`${PATH}/${id}`, { ok: t(status === "closed" ? "forms.formClosed" : "forms.formReopened") })
}

export async function trashForm(fd: FormData) {
  const { ctx, t } = await manager()
  const id = str(fd, "id", 36) ?? ""
  const { error } = await ctx.supabase.rpc("soft_delete", { p_table: "public.forms", p_id: id })
  if (error) back(`${PATH}/${id}`, { error: dbError(t, error) })
  refreshPublic(ctx.org.id) // public pages show this
  back(PATH, { ok: t("forms.trashed") })
}

export async function restoreForm(fd: FormData) {
  const { ctx, t } = await manager()
  const { error } = await ctx.supabase.rpc("restore_deleted", { p_table: "public.forms", p_id: str(fd, "id", 36) ?? "" })
  // Another live form took the slug meanwhile → unique violation.
  refreshPublic(ctx.org.id) // public pages show this
  back(`${PATH}?trash=1`, error ? { error: error.code === "23505" ? t("errors.slug_taken") : dbError(t, error) } : { ok: t("forms.restored") })
}

/** Membership application → member (contact + membership); contact form submissions are already in. */
export async function acceptSubmission(fd: FormData) {
  const { ctx, t } = await manager()
  const id = str(fd, "id", 36) ?? ""
  const back_ = String(fd.get("back") ?? "")
  const here = back_.startsWith("/forms/") ? back_ : PATH
  let r: Awaited<ReturnType<typeof accept>> | undefined
  try {
    r = await accept(ctx.supabase, ctx.org.id, id, { canMembers: () => ctx.can("members.manage"), t })
  } catch (e) {
    back(here, { error: dbError(t, e as { message?: string; code?: string }) })
  }
  if (r === "not_allowed") back(here, { error: t("errors.not_allowed") })
  deliverSoon()
  back(here, { ok: t("forms.accepted") })
}

/** "Übernehmen" on an unconfirmed submission: the team confirms in the person's place. */
export async function confirmForPersonAction(fd: FormData) {
  const { ctx, t } = await manager()
  const back_ = String(fd.get("back") ?? "")
  const here = back_.startsWith("/forms/") ? back_ : PATH
  const r = await confirmForPerson(ctx.org.id, str(fd, "id", 36) ?? "", () => ctx.can("members.manage"))
  back(here, r === "ok" ? { ok: t("forms.takenOver") } : { error: t(r === "not_allowed" ? "errors.not_allowed" : "forms.takeOverFailed") })
}

export async function rejectSubmission(fd: FormData) {
  const { ctx, t } = await manager()
  const back_ = String(fd.get("back") ?? "")
  const here = back_.startsWith("/forms/") ? back_ : PATH
  const { error } = await ctx.supabase.from("form_submissions").update({ status: "rejected" }).eq("id", str(fd, "id", 36) ?? "").eq("org_id", ctx.org.id).eq("status", "new")
  back(here, error ? { error: dbError(t, error) } : { ok: t("forms.rejected") })
}

/** "Persönlicher Link": one person's link to this form (a contact, or email + name, prefill it). Mailing it is a button in the list. */
export async function createLink(fd: FormData) {
  const { ctx, t } = await manager()
  const id = str(fd, "id", 36) ?? ""
  const here = `${PATH}/${id}?new=link`
  const email = str(fd, "email", 320)
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) back(here, { error: t("errors.invalid_email") })
  try {
    const contact = str(fd, "contact_id", 36)
    await createFormLink(ctx.supabase, ctx.org.id, id, { contact_id: contact && /^[0-9a-f-]{36}$/.test(contact) ? contact : null, email, first_name: str(fd, "first_name", 100), last_name: str(fd, "last_name", 100) })
  } catch {
    back(here, { error: t("errors.not_allowed") })
  }
  back(here, { ok: t("forms.linkCreated") })
}

export async function deleteLink(fd: FormData) {
  const { ctx, t } = await manager()
  const form = str(fd, "form", 36) ?? ""
  const { error } = await ctx.supabase.from("form_links").delete().eq("id", str(fd, "id", 36) ?? "").eq("org_id", ctx.org.id)
  back(`${PATH}/${form}?new=link`, error ? { error: dbError(t, error) } : { ok: t("forms.linkDeleted") })
}

/** Mails an open personal link to its person. */
export async function sendLink(fd: FormData) {
  const { ctx, t } = await manager()
  const form = str(fd, "form", 36) ?? ""
  const { data: l } = await ctx.supabase.from("form_links").select("id, email").eq("id", str(fd, "id", 36) ?? "").eq("org_id", ctx.org.id).maybeSingle()
  const here = `${PATH}/${form}?new=link`
  if (!l?.email) back(here, { error: t("errors.not_allowed") })
  back(here, (await sendFormLink(ctx.org.id, l.id)) ? { ok: t("forms.linkSent", { email: l.email }) } : { error: t("forms.linkSendFailed") })
}

/** "Als Vorlage speichern": the quick confirmation reply becomes an email template and replaces it in this form. */
export async function saveConfirmAsTemplate(fd: FormData) {
  const { ctx, t } = await manager()
  if (!ctx.can("email.manage")) back(PATH, { error: t("errors.not_allowed") })
  const id = str(fd, "id", 36) ?? ""
  const here = `${PATH}/${id}#confirm`
  const { data: f } = await ctx.supabase.from("forms").select("title, settings").eq("id", id).eq("org_id", ctx.org.id).is("deleted_at", null).maybeSingle()
  const c = { subject: str(fd, "confirm_subject", 200) ?? "", body: String(fd.get("confirm_body") ?? "").slice(0, 100_000) }
  if (!f || !c.subject || !c.body.replace(/<[^>]+>/g, "").trim()) back(here, { error: t("forms.confirmMissing") })
  const problem = confirmProblem(c)
  if (problem) back(here, { error: t(problem) })
  const { data, error } = await saveTemplate(ctx.supabase, ctx.org.id, null, { name: f.title.slice(0, 200), subject: c.subject, body: c.body, format: "rich", is_default: false })
  if (error || !data) back(here, { error: error ? dbError(t, error) : t("errors.not_allowed") })
  const { error: e2 } = await ctx.supabase.from("forms").update({ settings: { ...(f.settings as object), confirm: { template_id: data.id } } }).eq("id", id).eq("org_id", ctx.org.id)
  refreshPublic(ctx.org.id)
  back(here, e2 ? { error: dbError(t, e2) } : { ok: t("forms.confirmSavedAsTemplate") })
}
