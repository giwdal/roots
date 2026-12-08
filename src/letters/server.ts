// Server side of letters: letterhead, the contact's placeholder values, and the finished DocView for PDF/save/send.
import { pdfLogo } from "@/documents/load"
import { buildLetterView, type Seller } from "@/documents/model"
import { renderPdf } from "@/documents/pdf"
import type { Db } from "@/documents/drafts"
import { createT, type T } from "@/i18n/translate"
import { defaultLocale, isLocale, messages } from "@/i18n/config"
import { imageUrl } from "@/lib/images"
import { fieldVars, fillHtml, fillText, readFields, signVars, type Vars } from "./model"

// The App's context or the API's (key-scoped client + org): only what letters need.
export type LetterCtx = { supabase: Db; org: { id: string; name: string; logo_path: string | null } }
type Ctx = LetterCtx
export type LetterTemplate = { id: string; org_id: string | null; name: string; title: string; body: string; fields: unknown; letterhead: boolean; sign: boolean; locale: string }

/** A template's language: dates, amounts and term sentences in a letter follow it, never the viewer's language. */
export const letterT = (locale: string) => {
  const l = isLocale(locale) ? locale : defaultLocale
  return createT(l, messages[l])
}

const berlin = (ts: string) => new Date(ts).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })
export const longDate = (t: T, iso: string) => t.date(`${iso}T12:00:00Z`, { dateStyle: "long" })
const span = (t: T, months: number) => (months % 12 === 0 ? t("letters.years", { count: months / 12 }) : t("rentals.noticeMonthsText", { count: months }))

/** The rental's term as a sentence for contracts: renews by …, fixed until …, or open-ended (+ notice). */
function durationText(t: T, r: { ends_at: string | null; renew_months: number | null; notice_months: number | null }) {
  const notice = r.notice_months != null ? span(t, r.notice_months) : null
  if (r.renew_months) return t(notice ? "letters.duration.renew" : "letters.duration.renewNoNotice", { renew: span(t, r.renew_months), notice: notice ?? "" })
  if (r.ends_at) return t("letters.duration.fixed", { end: longDate(t, berlin(r.ends_at)) })
  return t(notice ? "letters.duration.open" : "letters.duration.openNoNotice", { notice: notice ?? "" })
}

/** Seller (invoice settings) + logo for the letterhead (falls back to the org's name) + the org's signature for auto-signed templates. */
export async function letterhead(ctx: Ctx) {
  const [{ data }, { data: org }] = await Promise.all([
    ctx.supabase.from("org_billing").select("*").eq("org_id", ctx.org.id).maybeSingle(),
    ctx.supabase.from("orgs").select("signature_path").eq("id", ctx.org.id).maybeSingle(),
  ])
  const seller = (data ?? { legal_name: ctx.org.name, tax_mode: "standard" }) as Seller
  if (!seller.legal_name) seller.legal_name = ctx.org.name
  const signature = org?.signature_path
  return { seller, logoUrl: (ctx.org.logo_path && imageUrl(ctx.org.logo_path)) || null, signatureUrl: (signature && imageUrl(signature)) || null }
}

/** Placeholder values + address lines for a contact of the active org (latest membership; `rentalId` = that rental of theirs, else their newest). */
export async function contactVars(ctx: Ctx, t: T, contactId: string, rentalId?: string | null): Promise<{ vars: Vars; recipient: string[]; rentalId: string | null } | null> {
  if (!/^[0-9a-f-]{36}$/.test(contactId)) return null
  const { data: c } = await ctx.supabase
    .from("contacts")
    .select(
      "first_name, last_name, company, email, street, postal_code, city, memberships(member_no, starts_on, ends_on, deleted_at, membership_types(name)), rental_contacts(rentals(id, starts_at, ends_at, status, price_cents, unit, deposit_cents, notice_months, renew_months, deleted_at, rental_objects(name), rental_contacts(role, contacts(first_name, last_name, company))))",
    )
    .eq("id", contactId)
    .eq("org_id", ctx.org.id)
    .maybeSingle()
  if (!c) return null
  const m = c.memberships.filter((x) => !x.deleted_at).sort((a, b) => b.starts_on.localeCompare(a.starts_on))[0]
  // Contract letters: the given rental of this contact, else their newest live one.
  const live = (c.rental_contacts ?? [])
    .map((x) => x.rentals)
    .filter((x): x is NonNullable<typeof x> => !!x && !x.deleted_at && x.status !== "cancelled")
    .sort((a, b) => b.starts_at.localeCompare(a.starts_at))
  const r = (rentalId ? live.find((x) => x.id === rentalId) : null) ?? live[0]
  // Rent as amounts: the rental's price counts as net (commercial rentals); gross adds 19 % VAT, none for Kleinunternehmer.
  const { data: tax } = r?.price_cents != null ? await ctx.supabase.from("org_billing").select("tax_mode").eq("org_id", ctx.org.id).maybeSingle() : { data: null }
  const gross = r?.price_cents != null ? (tax?.tax_mode === "small_business" ? r.price_cents : Math.round(r.price_cents * 1.19)) : null
  const person = (p: { first_name: string | null; last_name: string | null; company: string | null } | null) => (p ? [p.first_name, p.last_name].filter(Boolean).join(" ") || p.company || "" : "")
  const name = [c.first_name, c.last_name].filter(Boolean).join(" ") || c.company || ""
  const mains = (r?.rental_contacts ?? []).filter((p) => p.role === "main").map((p) => person(p.contacts)).filter(Boolean)
  // One signature block (name, place/date line, signature line) per main tenant, for contracts.
  const line = "________________________________"
  const signatures = mains.map((n) => `${n}\n\n\n${line}\n${t("letters.signPlace")}\n\n\n${line}\n${t("letters.signName")}`).join("\n\n\n")
  const place = [c.postal_code, c.city].filter(Boolean).join(" ")
  return {
    vars: {
      name,
      first_name: c.first_name ?? "",
      last_name: c.last_name ?? "",
      company: c.company ?? "",
      email: c.email ?? "",
      street: c.street ?? "",
      postal_code: c.postal_code ?? "",
      city: c.city ?? "",
      member_number: m?.member_no ?? "",
      member_since: m ? longDate(t, m.starts_on) : "",
      member_until: m?.ends_on ? longDate(t, m.ends_on) : "",
      member_type: m?.membership_types?.name ?? "",
      rental_object: r?.rental_objects?.name ?? "",
      rental_start: r ? longDate(t, berlin(r.starts_at)) : "",
      rental_end: r?.ends_at ? longDate(t, berlin(r.ends_at)) : "",
      rental_rent: r?.price_cents != null ? `${t.money(r.price_cents)}${r.unit ? ` ${t.dynamic(`rentals.units.${r.unit}`)}` : ""}` : "",
      rental_duration: r ? durationText(t, r) : "",
      rental_net: r?.price_cents != null ? t.money(r.price_cents) : "",
      rental_gross: gross != null ? t.money(gross) : "",
      rental_deposit: r?.deposit_cents != null ? t.money(r.deposit_cents) : "",
      rental_notice: r?.notice_months != null ? t("rentals.noticeMonthsText", { count: r.notice_months }) : "",
      rental_people: mains.join(", "),
      rental_signatures: signatures,
    },
    recipient: [c.company && name !== c.company ? c.company : "", name, c.street ?? "", place],
    rentalId: rentalId && r?.id === rentalId ? rentalId : null,
  }
}

/** Read a template the active org may use (its own or a default). */
export async function loadTemplate(ctx: Ctx, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null
  const { data } = await ctx.supabase.from("letter_templates").select("id, org_id, name, title, body, fields, letterhead, sign, locale").eq("id", id).is("deleted_at", null).maybeSingle()
  return data && (data.org_id === null || data.org_id === ctx.org.id) ? (data as LetterTemplate) : null
}

/** The filled letter from a posted form (template id, contact, date, f.<key> values), everything re-read on the server. */
export async function letterFromForm(ctx: Ctx, fd: FormData) {
  const template = await loadTemplate(ctx, String(fd.get("template") ?? ""))
  if (!template) return null
  const values = Object.fromEntries(readFields(template.fields).map((f) => [f.key, String(fd.get(`f.${f.key}`) ?? "")]))
  return fillLetter(ctx, template, { contactId: String(fd.get("contact") ?? ""), rentalId: String(fd.get("rental") ?? "") || null, date: String(fd.get("date") ?? ""), values })
}

/** The filled letter: template + contact's placeholder values + date (YYYY-MM-DD, default today) + field values. */
export async function fillLetter(ctx: Ctx, template: LetterTemplate, input: { contactId?: string | null; rentalId?: string | null; date?: string | null; values: Record<string, string> }) {
  const t = letterT(template.locale)
  const contactId = input.contactId ?? ""
  const [head, contact] = await Promise.all([letterhead(ctx), contactId ? contactVars(ctx, t, contactId, input.rentalId) : Promise.resolve(null)])
  const fields = readFields(template.fields)
  const values = Object.fromEntries(fields.map((f) => [f.key, input.values[f.key] ?? ""]))
  const iso = input.date ?? ""
  const date = longDate(t, /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : new Date().toISOString().slice(0, 10))
  const vars: Vars = { ...contact?.vars, org: head.seller.legal_name ?? ctx.org.name, today: date, ...signVars(template.sign ? head.signatureUrl : null, head.seller.city, date), ...fieldVars(fields, values, (d) => longDate(t, d)) }
  const title = fillText(template.title, vars) || template.name
  const view = buildLetterView({ title, body: fillHtml(template.body, vars), recipient: contact?.recipient ?? [], date, plain: !template.letterhead, signatureUrl: template.sign ? head.signatureUrl : null }, head.seller, head.logoUrl, t)
  return { template, view, title, vars, contactId: contact ? contactId : null, rentalId: contact?.rentalId ?? null, email: contact?.vars.email ?? "" }
}
export type Letter = NonNullable<Awaited<ReturnType<typeof fillLetter>>>

export const letterPdf = async (letter: Letter) => {
  const [logo, signature] = await Promise.all([letter.view.plain ? null : pdfLogo(letter.view.logoUrl), pdfLogo(letter.view.signatureUrl ?? null)])
  return renderPdf(letter.view, logo, signature)
}

/**
 * Stores the letter PDF in Dateien: attached to the contact (else in the given folder, "Briefe") and, for a rental's
 * letter (contract), also on the rental, shared with the tenant's member area. Returns the contact's file id.
 */
export async function storeLetter(ctx: Ctx, letter: Letter, bytes: Uint8Array, folder: string): Promise<{ id: string; error?: undefined } | { error: { code?: string; message: string }; id?: undefined }> {
  const put = async (target: { entity: string | null; entity_id: string | null; folder: string | null; meta?: Record<string, unknown> }): Promise<{ id: string } | { error: { code?: string; message: string } }> => {
    const path = `orgs/${ctx.org.id}/${crypto.randomUUID()}.pdf`
    const { error: upload } = await ctx.supabase.storage.from("files").upload(path, bytes, { contentType: "application/pdf" })
    if (upload) return { error: { message: upload.message } }
    const { data, error } = await ctx.supabase
      .from("files")
      .insert({ org_id: ctx.org.id, name: letterFileName(letter.title, letter.vars.name ?? ""), path, mime: "application/pdf", size: bytes.length, ...target, meta: (target.meta ?? {}) as never })
      .select("id")
      .single()
    return error ? { error } : { id: data.id }
  }
  // ponytail: two copies (contact + rental) so removing one never breaks the other
  const main = await put(letter.contactId ? { entity: "contacts", entity_id: letter.contactId, folder: null } : { entity: null, entity_id: null, folder })
  if ("error" in main || !letter.rentalId) return main
  const onRental = await put({ entity: "rentals", entity_id: letter.rentalId, folder: null, meta: { portal: true } })
  return "error" in onRental ? onRental : main
}

/** Plain text → simple HTML paragraphs (escaped), for mails with a PDF attachment. */
export const textHtml = (text: string) =>
  text
    .split("\n\n")
    .map((p) => `<p>${p.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/\n/g, "<br>")}</p>`)
    .join("")

/** "Mitgliedsbescheinigung – Erika Muster.pdf" */
export const letterFileName = (title: string, name: string) =>
  `${[title, name]
    .filter(Boolean)
    .join(" – ")
    .replace(/[\\/:*?"<>|]+/g, "")
    .slice(0, 150)}.pdf`
