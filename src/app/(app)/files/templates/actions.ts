"use server"

import { getT } from "@/i18n/server"
import { dbError } from "@/i18n/translate"
import { getContext, requirePerm } from "@/lib/context"
import { createAdminClient } from "@/lib/supabase/admin"
import { sendOrgEmail } from "@/lib/org-email"
import { back } from "@/lib/back"
import { cleanHtml, readFields } from "@/letters/model"
import { contactVars, letterFileName, letterFromForm, letterPdf, letterT, loadTemplate, storeLetter, textHtml } from "@/letters/server"
import { fill } from "@/email/render"

const PATH = "/files/templates"
const text = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim()

export async function createTemplate(fd: FormData) {
  const ctx = await getContext()
  const t = await getT()
  const name = text(fd, "name").slice(0, 120)
  if (!ctx.can("org.files.manage")) back(PATH, { error: t("errors.not_allowed") })
  if (!name) back(`${PATH}?new=template`, { error: t("letters.nameRequired") })
  const { data, error } = await ctx.supabase.from("letter_templates").insert({ org_id: ctx.org.id, name, title: name }).select("id").single()
  if (error) back(`${PATH}?new=template`, { error: dbError(t, error) })
  back(`${PATH}/${data!.id}?edit=1`, {})
}

export async function saveTemplate(fd: FormData) {
  const ctx = await getContext()
  const t = await getT()
  const id = text(fd, "id")
  const here = `${PATH}/${id}?edit=1`
  const name = text(fd, "name").slice(0, 120)
  if (!name) back(here, { error: t("letters.nameRequired") })
  let fields: unknown = []
  try {
    fields = JSON.parse(text(fd, "fields") || "[]")
  } catch {}
  const { error } = await ctx.supabase
    .from("letter_templates")
    .update({ name, title: text(fd, "title").slice(0, 200), body: cleanHtml(String(fd.get("body") ?? "")).slice(0, 100000), fields: readFields(fields), letterhead: fd.get("letterhead") === "on", sign: fd.get("sign") === "on", locale: fd.get("locale") === "en" ? "en" : "de" })
    .eq("id", id)
    .eq("org_id", ctx.org.id)
  if (error) back(here, { error: dbError(t, error) })
  back(here, { ok: t("letters.saved") })
}

/** A default (or own) template as a new own one, to adapt. */
export async function copyTemplate(fd: FormData) {
  const ctx = await getContext()
  const t = await getT()
  const src = await loadTemplate(ctx, text(fd, "id"))
  if (!src || !ctx.can("org.files.manage")) back(PATH, { error: t("errors.not_allowed") })
  const { data, error } = await ctx.supabase
    .from("letter_templates")
    .insert({
      org_id: ctx.org.id,
      name: src!.org_id ? `${src!.name} ${t("letters.copySuffix")}`.slice(0, 120) : src!.name,
      title: src!.title,
      body: src!.body,
      fields: readFields(src!.fields),
      letterhead: src!.letterhead,
      sign: src!.sign,
      locale: src!.locale,
    })
    .select("id")
    .single()
  if (error) back(`${PATH}/${src!.id}`, { error: dbError(t, error) })
  back(`${PATH}/${data!.id}?edit=1`, { ok: t("letters.copied") })
}

export async function trashTemplate(fd: FormData) {
  const ctx = await getContext()
  const t = await getT()
  const { error } = await ctx.supabase.rpc("soft_delete", { p_table: "public.letter_templates", p_id: text(fd, "id") })
  if (error) back(`${PATH}/${text(fd, "id")}?edit=1`, { error: dbError(t, error) })
  back(PATH, { ok: t("letters.trashed") })
}

export async function restoreTemplate(fd: FormData) {
  const ctx = await getContext()
  const t = await getT()
  const { error } = await ctx.supabase.rpc("restore_deleted", { p_table: "public.letter_templates", p_id: text(fd, "id") })
  back(`${PATH}?trash=1`, error ? { error: dbError(t, error) } : { ok: t("letters.restored") })
}

/** Placeholder values + address of a contact, for the live preview. */
export async function letterContact(contactId: string, rentalId?: string | null, locale = "de") {
  const ctx = await getContext()
  if (!ctx.can("org.files.view") || !ctx.can("crm.view")) return null
  return contactVars(ctx, letterT(String(locale)), String(contactId), rentalId ? String(rentalId) : null)
}

async function pdfFromForm(fd: FormData) {
  const ctx = await getContext()
  const t = await getT()
  const letter = await letterFromForm(ctx, fd) // in the template's language
  if (!letter) return { ctx, t, letter: null, bytes: null }
  return { ctx, t, letter, bytes: await letterPdf(letter) }
}

/** The letter as a PDF in Dateien: attached to the contact, else in the "Briefe" folder. Called from the composer. */
export async function saveLetter(fd: FormData): Promise<{ ok?: string; error?: string; fileId?: string }> {
  const { ctx, t, letter, bytes } = await pdfFromForm(fd)
  if (!letter || !bytes) return { error: t("errors.not_allowed") }
  if (!ctx.can("org.files.manage")) return { error: t("errors.not_allowed") }
  const stored = await storeLetter(ctx, letter, bytes, t("letters.folder"))
  return stored.error ? { error: "code" in stored.error ? dbError(t, stored.error) : stored.error.message } : { ok: t("letters.savedFile"), fileId: stored.id }
}

/** The letter as a PDF attachment to the contact's email address (org's email provider or roots' fallback). */
export async function sendLetter(fd: FormData): Promise<{ ok?: string; error?: string }> {
  const { ctx, t, letter, bytes } = await pdfFromForm(fd)
  if (!letter || !bytes) return { error: t("errors.not_allowed") }
  if (!ctx.can("org.files.manage")) return { error: t("errors.not_allowed") }
  if (!letter.contactId) return { error: t("letters.needContact") }
  if (!letter.email) return { error: t("letters.noEmail") }
  const message = fill(letterT(letter.template.locale)("letters.mailText"), { name: letter.vars.name || "", document: letter.title, org: ctx.org.name })
  try {
    const sent = await sendOrgEmail(ctx.org.id, {
      to: letter.email,
      subject: letter.title,
      text: message,
      html: textHtml(message),
      attachments: [{ filename: letterFileName(letter.title, letter.vars.name ?? ""), content: bytes }],
    }, { kind: "letter", entity: "contacts", entityId: letter.contactId })
    if (!sent) return { error: t("email.noProvider") }
    // A sent contract also goes into the rental's (and the contact's) documents.
    if (letter.rentalId) await storeLetter(ctx, letter, bytes, t("letters.folder"))
    return { ok: t(letter.rentalId ? "letters.sentAndSaved" : "letters.sent") }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
}

/**
 * The org's signature for auto-signed letters (templates with "Unterschrift automatisch einsetzen"), stored on the org: any photo or scan
 * of a signature on light paper becomes a transparent PNG (dark = ink), trimmed, in the images bucket. `remove` deletes it.
 */
export async function saveSignature(fd: FormData) {
  const ctx = await requirePerm("org.files.manage")
  const t = await getT()
  const here = "/files/templates?edit=signature"
  const admin = createAdminClient() // after the permission check: orgs and the images bucket are writable for org settings managers only
  const { data: b } = await admin.from("orgs").select("signature_path").eq("id", ctx.org.id).single()
  let signature_path: string | null = null
  if (fd.get("remove") !== "1") {
    const file = fd.get("file")
    if (!(file instanceof File) || !file.size) back(here, { error: t("errors.image_missing") })
    if ((file as File).size > 5_000_000) back(here, { error: t("errors.image_too_large") })
    const sharp = (await import("sharp")).default
    const { data, info } = await sharp(Buffer.from(await (file as File).arrayBuffer())).rotate().flatten({ background: "#ffffff" }).greyscale().resize({ width: 1200, withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true }).catch(() => ({ data: null, info: null }))
    if (!data || !info) back(here, { error: t("errors.image_type") })
    const rgba = Buffer.alloc(info!.width * info!.height * 4)
    for (let i = 0; i < info!.width * info!.height; i++) rgba[i * 4 + 3] = Math.max(0, Math.min(255, Math.round(((200 - data![i]) * 255) / 170)))
    const png = await sharp(rgba, { raw: { width: info!.width, height: info!.height, channels: 4 } }).trim({ threshold: 1 }).png().toBuffer().catch(() => null)
    if (!png) back(here, { error: t("errors.image_type") })
    signature_path = `orgs/${ctx.org.id}/signature-${crypto.randomUUID()}.png`
    const { error } = await admin.storage.from("images").upload(signature_path, png!, { contentType: "image/png", cacheControl: "31536000" })
    if (error) back(here, { error: t("errors.not_allowed") })
  }
  const { error } = await admin.from("orgs").update({ signature_path }).eq("id", ctx.org.id)
  if (error) back(here, { error: dbError(t, error) })
  if (b?.signature_path) await admin.storage.from("images").remove([b.signature_path])
  back(here, { ok: t(signature_path ? "letters.signatureSaved" : "letters.signatureRemoved") })
}
