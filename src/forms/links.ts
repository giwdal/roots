// Personal form links (/f/<slug>?l=<token>): a form with settings.access = "link" opens only through one; on an open
// form a link still prefills the person. Made by the team (form page), the API or an automation step (e.g. after a
// purchase); one per person, valid 30 days, used up by the first submission.
import { orgT } from "@/i18n/server"
import { sendOrgEmail } from "@/lib/org-email"
import { createAdminClient } from "@/lib/supabase/admin"
import type { createClient } from "@/lib/supabase/server"
import { siteActionPath, siteUrl } from "@/lib/url"

type Db = ReturnType<typeof createAdminClient> | Awaited<ReturnType<typeof createClient>>
export type FormAccess = "public" | "link"
export const accessOf = (settings: unknown): FormAccess => ((settings as { access?: string } | null)?.access === "link" ? "link" : "public")
export type LinkPerson = { email?: string | null; first_name?: string | null; last_name?: string | null; contact_id?: string | null }
export const LINK_COLS = "id, form_id, token, email, first_name, last_name, contact_id, expires_at, used_at, submission_id, created_at"

const clean = (v: string | null | undefined, max: number) => v?.trim().slice(0, max) || null

/** A new link for one person. A contact fills in what's missing (email, name). Throws on a foreign form/contact. */
export async function createFormLink(db: Db, orgId: string, formId: string, p: LinkPerson) {
  const { data: form } = await db.from("forms").select("id").eq("id", formId).eq("org_id", orgId).is("deleted_at", null).maybeSingle()
  if (!form) throw new Error("not_found")
  let person = { email: clean(p.email, 320), first_name: clean(p.first_name, 100), last_name: clean(p.last_name, 100), contact_id: p.contact_id || null }
  if (person.contact_id) {
    const { data: c } = await db.from("contacts").select("email, first_name, last_name").eq("id", person.contact_id).eq("org_id", orgId).maybeSingle()
    if (!c) throw new Error("not_found")
    person = { ...person, email: person.email ?? c.email, first_name: person.first_name ?? c.first_name, last_name: person.last_name ?? c.last_name }
  }
  const { data, error } = await db.from("form_links").insert({ org_id: orgId, form_id: formId, ...person }).select(LINK_COLS).single()
  if (error) throw new Error(error.message)
  return data
}

export const formLinkUrl = (org: { slug: string; site_domain: string | null }, formSlug: string, token: string) => siteUrl(org.slug, `/f/${formSlug}?l=${token}`, org.site_domain)

/** Mails the link to its person (org's language and email integration). False = no address or the mail failed. */
export async function sendFormLink(orgId: string, linkId: string) {
  const db = createAdminClient()
  const { data: l } = await db.from("form_links").select("token, email, first_name, expires_at, used_at, forms(title, slug), orgs(name, slug, site_domain)").eq("id", linkId).eq("org_id", orgId).maybeSingle()
  if (!l?.email || l.used_at || !l.forms || !l.orgs) return false
  const t = await orgT(orgId)
  const url = formLinkUrl(l.orgs, l.forms.slug, l.token)
  const vars = { name: l.first_name ?? "", form: l.forms.title, org: l.orgs.name, until: t.date(l.expires_at, { dateStyle: "medium" }) }
  const esc = (x: string) => x.replace(/[&<>"]/g, (y) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[y]!)
  const text = [t("forms.linkMail.greeting", vars), "", t("forms.linkMail.body", vars), url, "", t("forms.linkMail.note", vars), "", `— ${l.orgs.name}`].join("\n")
  const html = [
    `<p>${esc(t("forms.linkMail.greeting", vars))}</p>`,
    `<p>${esc(t("forms.linkMail.body", vars))}</p>`,
    `<p><a href="${esc(url)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#111;color:#fff;text-decoration:none">${esc(t("forms.linkMail.button"))}</a></p>`,
    `<p style="color:#666;font-size:13px">${esc(t("forms.linkMail.note", vars))}</p>`,
    `<p>— ${esc(l.orgs.name)}</p>`,
  ].join("")
  return sendOrgEmail(orgId, { to: l.email, subject: t("forms.linkMail.subject", vars), text, html }, { kind: "form.link", entity: "forms", entityId: linkId }).catch(() => false)
}

/** Public: may this form be filled in with this token? `link` = a live (unused, unexpired) link of this form. */
export async function formGate(formId: string, token: string | null | undefined) {
  const db = createAdminClient()
  const tok = token && /^[a-f0-9]{32}$/.test(token) ? token : null
  const [{ data: f }, { data: link }] = await Promise.all([
    db.from("forms").select("settings").eq("id", formId).single(),
    tok
      ? db.from("form_links").select("id, email, first_name, last_name, contact_id").eq("form_id", formId).eq("token", tok).is("used_at", null).gt("expires_at", new Date().toISOString()).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  return { open: accessOf(f?.settings) === "public" || !!link, link: link ?? null }
}

// ponytail: marked after the submission is stored, so two parallel submits with one token can both pass; claim it first if that ever matters.
export async function markLinkUsed(linkId: string, submissionId: string) {
  await createAdminClient().from("form_links").update({ used_at: new Date().toISOString(), submission_id: submissionId }).eq("id", linkId).is("used_at", null)
}

// ---- What comes after a form (settings.next) ----

/** settings.next: "portal" (the member area), "form:<id>" (another form, as a personal link when we know the person)
 * or an http(s) URL. Pure. */
export type Next = { portal: true } | { form: string } | { url: string }
export function nextOf(settings: unknown): Next | null {
  const n = (settings as { next?: unknown } | null)?.next
  if (typeof n !== "string") return null
  if (n === "portal") return { portal: true }
  if (/^form:[0-9a-f-]{36}$/.test(n)) return { form: n.slice(5) }
  return /^https?:\/\/\S+$/.test(n) && n.length <= 2000 ? { url: n } : null
}
export const readNext = (v: string) => {
  const n = v.trim()
  return nextOf({ next: n }) ? n : undefined
}

/**
 * Where a person goes after a form (submitted, confirmed, paid), or null (= the form's own thank-you text). `contact`
 * = the person signed in to the member area (proven email), else unknown. The next form: a personal, prefilled link
 * (an unused one is reused); when they already sent it, the member area if it has something for them.
 */
export async function nextUrl(orgId: string, site: string, settings: unknown, contact: { id: string; email: string | null } | null): Promise<string | null> {
  const n = nextOf(settings)
  if (!n) return null
  if ("url" in n) return n.url
  const { portalHasContent } = await import("@/portal/sections")
  const portal = async () => (contact && (await portalHasContent(orgId, contact.id)) ? siteActionPath(site, "/portal") : null)
  if ("portal" in n) return portal()
  const db = createAdminClient()
  const { data: f } = await db.from("forms").select("id, slug, settings").eq("id", n.form).eq("org_id", orgId).eq("status", "published").is("deleted_at", null).maybeSingle()
  if (!f) return null
  // An unknown person can only go on to an open form (a link-only one needs their personal link).
  if (!contact) return accessOf(f.settings) === "public" ? siteActionPath(site, `/f/${f.slug}`) : null
  const who = contact.email ? `contact_id.eq.${contact.id},email.eq."${contact.email.replace(/"/g, "")}"` : `contact_id.eq.${contact.id}`
  const { count } = await db.from("form_submissions").select("id", { count: "exact", head: true }).eq("form_id", f.id).neq("status", "pending").or(who)
  if (count) {
    // Submitted, but the payment didn't go through: on to paying it, not to a member area with nothing in it.
    const { unpaidFormOrder } = await import("@/payments/pay-link")
    const unpaid = await unpaidFormOrder(orgId, f.id, who)
    return unpaid ? siteActionPath(site, `/pay/${unpaid}`) : portal()
  }
  const { data: open } = await db.from("form_links").select("token").eq("form_id", f.id).eq("contact_id", contact.id).is("used_at", null).gt("expires_at", new Date().toISOString()).limit(1).maybeSingle()
  const token = open?.token ?? (await createFormLink(db, orgId, f.id, { contact_id: contact.id })).token
  return siteActionPath(site, `/f/${f.slug}?l=${token}`)
}

/** What a form can prefill for a known contact (a personal link to them, or signed in to the member area): every
 * contact field the form may ask for and its custom fields, as the form's input names. */
export async function prefillFor(orgId: string, contactId: string): Promise<Record<string, string>> {
  const { CONTACT_INPUTS } = await import("@/forms/elements")
  const { data: c } = await createAdminClient().from("contacts").select("*").eq("id", contactId).eq("org_id", orgId).is("deleted_at", null).maybeSingle()
  if (!c) return {}
  const row = c as unknown as Record<string, unknown>
  const out: Record<string, string> = {}
  for (const k of Object.keys(CONTACT_INPUTS)) if (row[k] != null && row[k] !== "") out[k] = String(row[k])
  for (const [k, v] of Object.entries((c.custom ?? {}) as Record<string, unknown>)) if (v != null && v !== "") out[`custom.${k}`] = String(v)
  return out
}
