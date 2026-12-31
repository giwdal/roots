import { z } from "zod"
import { slugify } from "@/app/(app)/events/slug"
import { parseTags } from "@/app/(app)/contacts/fields"
import { deliverSoon } from "@/events/worker"
import { checkElements, type Element } from "@/forms/elements"
import { CONFIRM_PLACEHOLDERS, confirmOf, confirmProblem, sendsThanks } from "@/forms/confirm"
import { accessOf, nextOf, createFormLink, formLinkUrl, LINK_COLS, sendFormLink } from "@/forms/links"
import { confirmForPerson } from "@/forms/public"
import { acceptSubmission, insertForm } from "@/forms/server"
import { defaultLocale, messages } from "@/i18n/config"
import { createT } from "@/i18n/translate"
import { loadFields } from "@/lib/custom-fields"
import { refreshPublicFromApi } from "@/lib/public-cache"
import type { Database } from "@/lib/supabase/types"
import { ApiError, dbError, endpoint, list, notFound, page, paged, uuid, type Endpoint } from "../core"
import { ts, type Db } from "./shared"

// Default texts (form templates, entry fee description) in the org's language: German for now.
const t = createT(defaultLocale, messages[defaultLocale])

const Status = z.enum(["draft", "published", "closed"])
const Form = z.object({ id: uuid, title: z.string(), slug: z.string(), purpose: z.enum(["contact", "membership"]), status: Status, created_at: ts, updated_at: ts })
const FORM_COLS = "id, title, slug, purpose, status, created_at, updated_at"

// Elements: what the public form shows, in order. Fields are platform fields ("first_name", "email", …,
// "membership.type", "membership.starts_on" on membership forms) or the org's custom contact fields ("custom.<key>").
const elementId = z.string().regex(/^[A-Za-z0-9_-]{1,20}$/)
const elementSchemas = (id: z.ZodType<string | undefined>) =>
  z.discriminatedUnion("kind", [
    z.object({ id, kind: z.literal("field"), field: z.string().max(80), label: z.string().max(200).optional(), help: z.string().max(500).optional(), required: z.boolean().default(false), options: z.array(z.string().max(200)).max(100).optional().describe("Choice fields (membership.type = type ids, the org's select fields = their options): only these are offered; omit for all") }).strict(),
    z.object({ id, kind: z.literal("text"), body: z.string().max(5000) }).strict(),
    z.object({ id, kind: z.literal("consent"), label: z.string().min(1).max(1000), required: z.boolean().default(true), tag: z.string().max(40).optional().describe("Tag the contact gets when this is ticked e.g. Newsletter"), title: z.string().max(200).optional().describe("Short name, shown bold before the text; a 'title: Yes/No' line in the confirmation mail's {answers}") }).strict(),
    z.object({ id, kind: z.literal("mandate").describe("SEPA direct debit mandate (membership forms only, once)") }).strict(),
    z.object({ id, kind: z.literal("step").describe("Starts a new step: the public form shows one step at a time"), title: z.string().max(200).default("") }).strict(),
    z.object({ id, kind: z.literal("payment").describe("Once per form: pay right away. Membership forms: the type's first (pro-rata) amount, online or in cash when `cash` is true; other forms: the fixed `amount_cents` with `label` (both required there), online only"), cash: z.boolean().default(false), amount_cents: z.number().int().min(1).max(10_000_000).optional(), label: z.string().max(140).optional(), from: z.enum(["submit", "payment"]).optional().describe("When the form does what it does (membership: the member; contact form: contact + tags): submit = at once, the amount open until paid; payment = only once paid online (membership cash = at the door). Unset: submit with a SEPA mandate filled in, else payment") }).strict(),
  ])
const ElementOut = elementSchemas(elementId)
const ElementIn = elementSchemas(elementId.optional().describe("Keep existing ids; omit for new elements"))

const ConfirmMail = z.union([
  z.object({ template_id: uuid.describe("An email template of this org (GET /email/templates); it must contain {confirm_button} or {confirm_link}") }).strict(),
  z.object({
    subject: z.string().trim().min(1).max(200),
    body: z.string().min(1).max(100_000).describe(`Quick reply: rich text (HTML). Placeholders: ${CONFIRM_PLACEHOLDERS.map((p) => `{${p}}`).join(", ")}; must contain {confirm_button} or {confirm_link}`),
  }).strict(),
])
const Next = z
  .string()
  .max(2000)
  .refine((v) => !!nextOf({ next: v }), "portal, form:<id> or an http(s) URL")
  .nullable()
  .describe("Where the person goes after submitting (after confirming, with double opt-in; after paying): 'portal' = the member area (only when it has something for them), 'form:<form id>' = that form as a personal prefilled link (when the person is known: personal link / confirmed email), or an http(s) URL. null = the form's thank-you text. A personal link or confirmation link also signs the person in to the member area.")
const FormDetail = Form.extend({
  intro: z.string().nullable(),
  success_text: z.string().nullable(),
  tags: z.array(z.string()).describe("Tags added to contacts created from submissions"),
  auto_accept: z.boolean().describe("Membership forms: submissions become members right away (no acceptance under submissions); always the case with a payment element"),
  access: z.enum(["public", "link"]).describe("public = anyone with the address; link = only through personal links (POST /forms/{id}/links)"),
  confirm: ConfirmMail.nullable().describe("Double opt-in: submissions wait (status pending) until the person clicks the link in this mail; then the contact / membership is made and form.submitted fires. The link works for 30 days. Either { template_id } (an email template with the link) or { subject, body } (quick reply). null = off"),
  reply_template_id: uuid.nullable().describe("Email template for the thank-you mail sent after submitting (placeholders: first_name, last_name, name, email, org, form, answers). null = the standard text"),
  reply_mail: z.boolean().describe("Whether the thank-you mail goes out after submitting (false = no thank-you mail; the page still shows success_text)"),
  next: Next,
  elements: z.array(ElementOut),
  deleted_at: ts.nullable(),
})
const DETAIL_COLS = "id, title, slug, purpose, status, created_at, updated_at, intro, success_text, settings, elements, deleted_at"
type FormRow = { settings: unknown; elements: unknown } & Record<string, unknown>
const formOut = ({ settings, elements, ...f }: FormRow) => ({ ...f, tags: (settings as { tags?: string[] })?.tags ?? [], auto_accept: !!(settings as { auto_accept?: boolean })?.auto_accept, access: accessOf(settings), confirm: confirmOf(settings), reply_template_id: (settings as { reply_template_id?: string })?.reply_template_id ?? null, reply_mail: sendsThanks(settings), next: (settings as { next?: string })?.next ?? null, elements: elements as Element[] })

const Submission = z.object({
  id: uuid,
  form_id: uuid,
  status: z.enum(["pending", "new", "accepted", "rejected"]),
  email: z.string().nullable(),
  data: z.record(z.string(), z.unknown()).describe("{ contact, custom, membership, consents } as submitted (IBAN masked)"),
  contact_id: uuid.nullable(),
  membership_id: uuid.nullable(),
  created_at: ts,
})
const SUB_COLS = "id, form_id, status, email, data, contact_id, membership_id, created_at"
const maskIban = (d: unknown) => {
  const m = (d as { membership?: { iban?: string | null } })?.membership
  return m?.iban ? { ...(d as object), membership: { ...m, iban: `${m.iban.slice(0, 4)}…${m.iban.slice(-4)}` } } : d
}
const subOut = <S extends { data: unknown }>(s: S) => ({ ...s, data: maskIban(s.data) })

async function getForm(db: Db, orgId: string, id: string, deleted = false) {
  let q = db.from("forms").select(DETAIL_COLS).eq("id", id).eq("org_id", orgId)
  q = deleted ? q.not("deleted_at", "is", null) : q.is("deleted_at", null)
  const { data } = await q.maybeSingle()
  if (!data) throw notFound()
  return data
}
async function getSubmission(db: Db, orgId: string, id: string) {
  const { data } = await db.from("form_submissions").select(SUB_COLS).eq("id", id).eq("org_id", orgId).maybeSingle()
  if (!data) throw notFound()
  return data
}
const Link = z.object({
  id: uuid,
  form_id: uuid,
  url: z.string().describe("The personal link to hand out"),
  email: z.string().nullable(),
  first_name: z.string().nullable(),
  last_name: z.string().nullable(),
  contact_id: uuid.nullable(),
  expires_at: ts,
  used_at: ts.nullable(),
  submission_id: uuid.nullable(),
  created_at: ts,
})
type LinkRow = { token: string } & Omit<z.infer<typeof Link>, "url">
async function linkOut(db: Db, orgId: string, rows: LinkRow[], formSlug?: string) {
  const [{ data: org }, { data: forms }] = await Promise.all([
    db.from("orgs").select("slug, site_domain").eq("id", orgId).single(),
    formSlug ? Promise.resolve({ data: null }) : db.from("forms").select("id, slug").eq("org_id", orgId).in("id", [...new Set(rows.map((r) => r.form_id))]),
  ])
  return rows.map(({ token, ...r }) => ({ ...r, url: formLinkUrl(org!, formSlug ?? forms?.find((f) => f.id === r.form_id)?.slug ?? "", token) }))
}

const slugTaken = (e: { code?: string; message: string }) => (e.code === "23505" ? new ApiError(409, "slug_taken", "Another form already uses this slug.") : dbError(e))

export const endpoints: Endpoint[] = [
  endpoint({
    method: "GET",
    path: "/forms",
    permission: "forms.view",
    tag: "Forms",
    summary: "List forms",
    description: "`deleted=true` lists the trash instead (restorable for 30 days).",
    query: z.object({ deleted: z.stringbool().default(false) }),
    response: z.object({ data: z.array(Form) }),
    async handler({ db, orgId, query }) {
      let q = db.from("forms").select(FORM_COLS).eq("org_id", orgId).order("created_at")
      q = query.deleted ? q.not("deleted_at", "is", null) : q.is("deleted_at", null)
      const { data } = await q
      return { data: data ?? [] }
    },
  }),
  endpoint({
    method: "GET",
    path: "/forms/{id}",
    permission: "forms.view",
    tag: "Forms",
    summary: "Get a form",
    description: "With its settings and elements. The public page is `/f/<slug>` on the org's site (only while `published`).",
    response: FormDetail,
    async handler({ db, orgId, params }) {
      return formOut(await getForm(db, orgId, params.id))
    },
  }),
  endpoint({
    method: "POST",
    path: "/forms",
    permission: "forms.manage",
    tag: "Forms",
    summary: "Create a form",
    description:
      "Starts as a draft from the purpose's template (fields, consents, for membership forms the type, start date and SEPA mandate). The slug is derived from the title. `membership` needs the members module; its submissions become members once accepted.",
    body: z.object({ title: z.string().trim().min(1).max(200), purpose: z.enum(["contact", "membership"]).default("contact") }).strict(),
    response: FormDetail,
    status: 201,
    async handler({ db, orgId, body }) {
      const [{ data: org }, { data: members }] = await Promise.all([
        db.from("orgs").select("id, name").eq("id", orgId).single(),
        body.purpose === "membership" ? db.rpc("module_enabled", { p_org: orgId, p_key: "members" }) : Promise.resolve({ data: true }),
      ])
      if (!org) throw notFound()
      if (!members) throw new ApiError(422, "module_disabled", "Membership forms need the members module.")
      const { data, error } = await insertForm(db, org, body.title, body.purpose, t)
      if (error || !data) throw error ? dbError(error) : notFound()
      refreshPublicFromApi(orgId)
      return formOut(await getForm(db, orgId, data.id))
    },
  }),
  endpoint({
    method: "PATCH",
    path: "/forms/{id}",
    permission: "forms.manage",
    tag: "Forms",
    summary: "Change a form",
    description:
      "Publish (`status: published`), close or move back to draft; change texts, slug, tags; `confirm` (double opt-in mail: an email template or a quick reply) `reply_template_id` (thank-you mail template) and `reply_mail` (false = no thank-you mail); `elements` replaces the whole element list (same rules as the form builder: known fields only, each once, the mandate only on membership forms). Keep the `id` of existing elements.",
    body: z
      .object({
        title: z.string().trim().min(1).max(200),
        slug: z.string().trim().min(1).max(80).describe("Normalised to lowercase letters, digits and dashes"),
        status: Status,
        intro: z.string().max(5000).nullable(),
        success_text: z.string().max(2000).nullable(),
        tags: z.array(z.string().max(40)).max(20),
        auto_accept: z.boolean(),
        access: z.enum(["public", "link"]),
        confirm: ConfirmMail.nullable(),
        reply_template_id: uuid.nullable(),
        reply_mail: z.boolean(),
        next: Next,
        elements: z.array(ElementIn).max(100),
      })
      .partial()
      .strict(),
    response: FormDetail,
    async handler({ db, orgId, params, body }) {
      const form = await getForm(db, orgId, params.id)
      const { tags, auto_accept, access, confirm, reply_template_id, reply_mail, next, elements: els, slug, intro, success_text, ...rest } = body
      const template = async (id: string) => {
        const { data } = await db.from("email_templates").select("body").eq("id", id).eq("org_id", orgId).maybeSingle()
        if (!data) throw new ApiError(400, "unknown_template", "Unknown template")
        return data
      }
      if (confirm && "template_id" in confirm) {
        if (confirmProblem(await template(confirm.template_id))) throw new ApiError(400, "invalid_confirm", "The confirmation template needs {confirm_button} or {confirm_link}.")
      } else if (confirm && !confirm.body.includes("{confirm_")) throw new ApiError(422, "invalid_confirm", "The confirmation mail needs {confirm_button} or {confirm_link}.")
      if (reply_template_id) await template(reply_template_id)
      const patch: Database["public"]["Tables"]["forms"]["Update"] = { ...rest }
      if (slug !== undefined) patch.slug = slugify(slug)
      if (intro !== undefined) patch.intro = intro?.trim() || null
      if (success_text !== undefined) patch.success_text = success_text?.trim() || null
      if (next) {
        const f = nextOf({ next })
        if (f && "form" in f && !(await db.from("forms").select("id").eq("id", f.form).eq("org_id", orgId).maybeSingle()).data) throw new ApiError(422, "invalid_next", "The next form is not in this org.")
      }
      if (tags || auto_accept !== undefined || access || confirm !== undefined || reply_template_id !== undefined || reply_mail !== undefined || next !== undefined) {
        const { data: old } = await db.from("forms").select("settings").eq("id", params.id).eq("org_id", orgId).single()
        patch.settings = { ...(old?.settings as object), ...(tags && { tags: parseTags(tags.join(",")).slice(0, 20) }), ...(auto_accept !== undefined && { auto_accept }), ...(access && { access }), ...(confirm !== undefined && { confirm: confirm ?? undefined }), ...(reply_template_id !== undefined && { reply_template_id: reply_template_id ?? undefined }), ...(reply_mail !== undefined && { reply_off: reply_mail ? undefined : true }), ...(next !== undefined && { next: next ?? undefined }) }
      }
      if (els) {
        const elements = els.map((e) => ({ ...e, id: e.id ?? Math.random().toString(36).slice(2, 10) }) as Element)
        const custom = (await loadFields(db, orgId, "contacts")).map((d) => d.key)
        if (checkElements(elements, form.purpose as "contact" | "membership", custom))
          throw new ApiError(422, "invalid_elements", "Invalid elements: unknown or repeated field, duplicate id, or a mandate outside a membership form.")
        patch.elements = elements as never
      }
      const { error } = await db.from("forms").update(patch).eq("id", params.id).eq("org_id", orgId)
      if (error) throw slugTaken(error)
      refreshPublicFromApi(orgId)
      return formOut(await getForm(db, orgId, params.id))
    },
  }),
  endpoint({
    method: "DELETE",
    path: "/forms/{id}",
    permission: "forms.manage",
    tag: "Forms",
    summary: "Move a form to the trash",
    description: "Its public page goes offline. Restorable for 30 days, then purged with its submissions.",
    response: z.object({ ok: z.literal(true) }),
    async handler({ db, orgId, params }) {
      await getForm(db, orgId, params.id)
      const { error } = await db.rpc("soft_delete", { p_table: "public.forms", p_id: params.id })
      if (error) throw dbError(error)
      refreshPublicFromApi(orgId)
      return { ok: true as const }
    },
  }),
  endpoint({
    method: "POST",
    path: "/forms/{id}/restore",
    permission: "forms.manage",
    tag: "Forms",
    summary: "Restore a form from the trash",
    response: FormDetail,
    async handler({ db, orgId, params }) {
      await getForm(db, orgId, params.id, true)
      const { error } = await db.rpc("restore_deleted", { p_table: "public.forms", p_id: params.id })
      if (error) throw slugTaken(error) // another live form took the slug meanwhile
      refreshPublicFromApi(orgId)
      return formOut(await getForm(db, orgId, params.id))
    },
  }),
  endpoint({
    method: "GET",
    path: "/forms/{id}/links",
    permission: "forms.view",
    tag: "Forms",
    summary: "Personal links of a form",
    description: "Newest first. A link opens the form for one person (prefilled), works once and for 30 days; forms with `access: link` open only through one.",
    query: page,
    response: list(Link),
    async handler({ db, orgId, params, query }) {
      const form = await getForm(db, orgId, params.id)
      const { data } = await db.from("form_links").select(LINK_COLS).eq("org_id", orgId).eq("form_id", params.id).order("created_at", { ascending: false }).range(query.offset, query.offset + query.limit)
      return paged(await linkOut(db, orgId, data ?? [], form.slug as string), query)
    },
  }),
  endpoint({
    method: "POST",
    path: "/forms/{id}/links",
    permission: "forms.manage",
    tag: "Forms",
    summary: "Make a personal link to a form",
    description: "For one person: `contact_id` and/or email + name (they prefill the form; a contact fills in what's missing). Nothing is sent: hand out `url` yourself or send it with POST /form-links/{id}/send.",
    body: z.object({ contact_id: uuid.optional(), email: z.email().max(320).optional(), first_name: z.string().max(100).optional(), last_name: z.string().max(100).optional() }).strict(),
    response: Link,
    status: 201,
    async handler({ db, orgId, params, body }) {
      const form = await getForm(db, orgId, params.id)
      try {
        const row = await createFormLink(db, orgId, params.id, body)
        return (await linkOut(db, orgId, [row], form.slug as string))[0]
      } catch (e) {
        if (e instanceof Error && e.message === "not_found") throw notFound()
        throw e
      }
    },
  }),
  endpoint({
    method: "POST",
    path: "/form-links/{id}/send",
    permission: "forms.manage",
    tag: "Forms",
    summary: "Email a personal form link to its person",
    description: "Sends the link to the link's email address in the org's name (org's language and email integration).",
    response: z.object({ sent: z.boolean() }),
    async handler({ db, orgId, params }) {
      const { data } = await db.from("form_links").select("id, email, used_at").eq("id", params.id).eq("org_id", orgId).maybeSingle()
      if (!data) throw notFound()
      if (!data.email) throw new ApiError(422, "no_email", "This link has no email address.")
      if (data.used_at) throw new ApiError(422, "used", "This link was already used.")
      return { sent: await sendFormLink(orgId, data.id) }
    },
  }),
  endpoint({
    method: "DELETE",
    path: "/form-links/{id}",
    permission: "forms.manage",
    tag: "Forms",
    summary: "Delete a personal form link",
    description: "The link stops working at once.",
    response: z.object({ ok: z.literal(true) }),
    async handler({ db, orgId, params }) {
      const { data, error } = await db.from("form_links").delete().eq("id", params.id).eq("org_id", orgId).select("id")
      if (error) throw dbError(error)
      if (!data?.length) throw notFound()
      return { ok: true as const }
    },
  }),
  endpoint({
    method: "GET",
    path: "/forms/{id}/submissions",
    permission: "forms.view",
    tag: "Forms",
    summary: "Submissions of a form",
    description: "Newest first. Poll with `since` to pick up new ones.",
    query: page.extend({ status: z.enum(["pending", "new", "accepted", "rejected"]).optional(), since: z.iso.datetime({ offset: true }).optional() }),
    response: list(Submission),
    async handler({ db, orgId, params, query }) {
      let q = db
        .from("form_submissions")
        .select(SUB_COLS)
        .eq("org_id", orgId)
        .eq("form_id", params.id)
        .order("created_at", { ascending: false })
        .range(query.offset, query.offset + query.limit)
      if (query.status) q = q.eq("status", query.status)
      if (query.since) q = q.gt("created_at", query.since)
      const { data } = await q
      return paged(data?.map(subOut) ?? [], query)
    },
  }),
  endpoint({
    method: "GET",
    path: "/form-submissions/{id}",
    permission: "forms.view",
    tag: "Forms",
    summary: "Get a submission",
    response: Submission,
    async handler({ db, orgId, params }) {
      return subOut(await getSubmission(db, orgId, params.id))
    },
  }),
  endpoint({
    method: "POST",
    path: "/form-submissions/{id}/accept",
    permission: "forms.manage",
    tag: "Forms",
    summary: "Accept a submission",
    description:
      "Only `new` submissions. The submitter becomes a contact (an existing contact with the same email gets its empty fields filled and the form's tags). Membership applications also create the membership (+ entry fee due); that needs `members.manage` too.",
    response: Submission,
    async handler({ db, orgId, params }) {
      const sub = await getSubmission(db, orgId, params.id)
      if (sub.status !== "new") throw new ApiError(409, "not_new", "This submission was already accepted or rejected.")
      let r: Awaited<ReturnType<typeof acceptSubmission>>
      try {
        r = await acceptSubmission(db, orgId, params.id, {
          canMembers: async () => (await db.rpc("has_perm", { p_org: orgId, p_perm: "members.manage" })).data === true,
          t,
        })
      } catch (e) {
        const err = e as { code?: string; message: string }
        throw err.message === "errors.invalid_input" ? new ApiError(422, "invalid_input", "The submission has no membership data.") : dbError(err)
      }
      if (r === "not_allowed") throw new ApiError(403, "forbidden", 'Accepting a membership application also needs the permission "members.manage".')
      deliverSoon()
      return subOut(await getSubmission(db, orgId, params.id))
    },
  }),
  endpoint({
    method: "POST",
    path: "/form-submissions/{id}/confirm",
    permission: "forms.manage",
    tag: "Forms",
    summary: "Confirm a waiting submission for the person",
    description:
      "Only `pending` submissions (double opt-in, the person has not clicked the link in the mail). Does what their click does: a contact form creates/updates the contact with the form's tags, a membership form that accepts directly creates the member (needs `members.manage` too), other membership forms move to `new`. The contact's email counts as confirmed and `form.submitted` fires, so automations start.",
    response: Submission,
    async handler({ db, orgId, params }) {
      await getSubmission(db, orgId, params.id)
      const r = await confirmForPerson(orgId, params.id, async () => (await db.rpc("has_perm", { p_org: orgId, p_perm: "members.manage" })).data === true)
      if (r === "not_pending") throw new ApiError(409, "not_pending", "This submission is not waiting for confirmation.")
      if (r === "not_allowed") throw new ApiError(403, "forbidden", 'Confirming this membership application also needs the permission "members.manage".')
      if (r === "failed") throw new ApiError(422, "invalid_input", "The submission could not be processed.")
      return subOut(await getSubmission(db, orgId, params.id))
    },
  }),
  endpoint({
    method: "POST",
    path: "/form-submissions/{id}/reject",
    permission: "forms.manage",
    tag: "Forms",
    summary: "Reject a submission",
    description: "Only `new` submissions. Nothing is created; the submission stays for the record.",
    response: Submission,
    async handler({ db, orgId, params }) {
      const sub = await getSubmission(db, orgId, params.id)
      if (sub.status !== "new") throw new ApiError(409, "not_new", "This submission was already accepted or rejected.")
      const { data, error } = await db.from("form_submissions").update({ status: "rejected" }).eq("id", params.id).eq("org_id", orgId).eq("status", "new").select(SUB_COLS).maybeSingle()
      if (error) throw dbError(error)
      if (!data) throw new ApiError(409, "not_new", "This submission was already accepted or rejected.")
      return subOut(data)
    },
  }),
]
