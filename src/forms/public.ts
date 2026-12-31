// Public form submission (hosted form page + public API): validate against the form's own elements, store with the
// service role, create/update the contact for contact forms, confirm by email. Returns an error message key
// (+ field) or nothing.
import { deliverSoon } from "@/events/worker"
import type { PublicForm } from "@/app/s/[site]/f/[slug]/data"
import { randomBytes } from "node:crypto"
import { confirmOf, sendsThanks, type ConfirmMail } from "@/forms/confirm"
import { button, renderMail, type Markup } from "@/email/render"
import { CONTACT_INPUTS, createFrom, readSubmission, type Submission } from "@/forms/elements"
import { imageUrlOn } from "@/lib/images"
import { siteUrl } from "@/lib/url"
import { formGate, markLinkUsed } from "@/forms/links"
import { membershipFromSubmission, upsertContact } from "@/forms/server"
import { activationDues, firstPayment, type Interval } from "@/members/dues"
import { periodLabel } from "@/members/server"
import { createOrder, startCheckout } from "@/payments/server"
import type { T } from "@/i18n/translate"
import { orgT } from "@/i18n/server"
import { sendOrgEmail } from "@/lib/org-email"
import { createAdminClient } from "@/lib/supabase/admin"

export async function submitPublicForm(
  org: { id: string; name: string },
  form: PublicForm,
  value: (key: string) => string,
  t: T,
  urls?: { done: string; unpaid: string }, // where the payment provider sends the person back (hosted page)
  linkToken?: string, // personal link (?l=): required on link-only forms, used up by this submission
): Promise<{ error: string; field?: string } | { id: string; mailFailed: boolean; payUrl?: string; cash?: number; signIn?: string }> {
  const gate = await formGate(form.id, linkToken)
  if (!gate.open) return { error: "forms.linkOnly" }
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })
  const r = readSubmission(form.elements, value, {
    purpose: form.purpose,
    customDefs: form.custom_fields.map((d) => ({ ...d, required: false })),
    typeIds: form.types.map((x) => x.id),
    today,
  })
  if ("error" in r) return { error: r.error, field: r.field }

  const db = createAdminClient()
  // A type that goes only once per person: whoever had it (running or ended, known by the email) can't take it again.
  if (r.data.membership && r.data.contact.email) {
    const { data: had } = await db
      .from("memberships")
      .select("id, membership_types!inner(once_per_person), contacts!inner(email)")
      .eq("org_id", org.id)
      .eq("type_id", r.data.membership.type_id)
      .eq("membership_types.once_per_person", true)
      .eq("contacts.email", r.data.contact.email)
      .is("deleted_at", null)
      .limit(1)
    if (had?.length) return { error: "forms.onlyOnce" }
  }
  const { data: f } = await db.from("forms").select("settings").eq("id", form.id).single()
  const tags = ((f?.settings as { tags?: string[] })?.tags ?? []).slice(0, 20)
  // Double opt-in: only the submission waits (pending, with a one-time token) until the person confirms by mail; the
  // contact / membership and form.submitted come with the click (confirmSubmission). Not with a payment step (that
  // needs the person right away) and not without an address.
  const confirm = confirmOf(f?.settings)
  if (confirm && r.data.contact.email && !r.data.payment) {
    const token = randomBytes(16).toString("hex")
    const { data: row, error } = await db
      .from("form_submissions")
      .insert({ org_id: org.id, form_id: form.id, data: r.data as never, email: r.data.contact.email, status: "pending", confirm_token: token })
      .select("id")
      .single()
    if (error) {
      console.error(error)
      return { error: "errors.generic" }
    }
    if (gate.link) await markLinkUsed(gate.link.id, row.id)
    const mailFailed = !(await sendConfirmMail(org.id, form, r.data, confirm, token).catch((e) => (console.error(e), false)))
    return { id: row.id, mailFailed }
  }
  // Membership forms with "Direkt aufnehmen" or a payment step make the member right away (no board acceptance).
  const direct = form.purpose === "membership" && (!!(f?.settings as { auto_accept?: boolean })?.auto_accept || !!r.data.payment)
  let contactId: string | null = null
  // A priced form (not a membership) "ab Zahlung": the contact / tags come once paid (formPaid), the submission waits.
  const price = form.purpose !== "membership" && r.data.payment ? form.elements.find((e): e is Extract<typeof e, { kind: "payment" }> => e.kind === "payment") : undefined
  const waitForPay = !!price && createFrom(form.elements, false) === "payment"
  if (form.purpose === "contact" && !waitForPay) {
    try {
      contactId = await upsertContact(db, org.id, r.data, tags)
    } catch (e) {
      console.error(e)
      return { error: "errors.generic" }
    }
  }
  const { data: row, error } = await db
    .from("form_submissions")
    .insert({
      org_id: org.id,
      form_id: form.id,
      data: r.data as never,
      email: r.data.contact.email,
      contact_id: contactId,
      status: form.purpose === "contact" && !waitForPay ? "accepted" : "new",
    })
    .select("id, created_at")
    .single()
  if (error) {
    console.error(error)
    return { error: "errors.generic" }
  }
  if (gate.link) await markLinkUsed(gate.link.id, row.id)
  let payUrl: string | undefined
  let cash: number | undefined
  if (price?.amount_cents && urls) {
    // Its fixed price (online only); the order points back to the submission.
    try {
      const order = await createOrder({
        orgId: org.id,
        sourceModule: "forms",
        sourceId: row.id,
        customerEmail: r.data.contact.email ?? undefined,
        customerName: [r.data.contact.first_name, r.data.contact.last_name].filter(Boolean).join(" ") || undefined,
        metadata: { submission_id: row.id, ...(waitForPay && { accept: true }) },
        items: [{ description: (price.label || form.title).slice(0, 140), quantity: 1, unitAmount: price.amount_cents }],
      })
      payUrl = await startCheckout(order, { successUrl: `${urls.done}&o=${order}`, cancelUrl: urls.unpaid })
    } catch (e) {
      console.error("form payment", e)
    }
  }
  // "Mitglied ab Zahlung" (the payment element's `from`, by default without a SEPA mandate, e.g. a trial): like the door,
  // the membership only comes into being once the money is in (activate_membership via the order's metadata.activate);
  // an abandoned payment leaves a contact and an unaccepted submission, no member; cash = come and pay at the door.
  // "ab Absenden" (default with a mandate): the member exists at once (below), the first dues paid online or left open.
  if (direct && r.data.payment && createFrom(form.elements, !!r.data.membership?.iban) === "payment") {
    try {
      contactId = await upsertContact(db, org.id, r.data, tags)
      await db.from("form_submissions").update({ contact_id: contactId }).eq("id", row.id)
      const type = form.types.find((x) => x.id === r.data.membership!.type_id)!
      const startsOn = r.data.membership!.starts_on && r.data.membership!.starts_on > today ? r.data.membership!.starts_on : today
      const dues = activationDues(type, startsOn).map((d) => ({
        ...d,
        description: (d.kind === "entry" ? t("membership.entryFeeText", { type: type.name }) : `${type.name} ${periodLabel(type.interval as Interval, d.period_start!)}`).slice(0, 140),
      }))
      const total = dues.reduce((n, d) => n + d.amount_cents, 0)
      if (r.data.payment === "cash" || !urls) {
        if (total > 0) cash = total // no order: the door activates the membership when they pay
      } else {
        const memberNo = (await db.rpc("reserve_member_no", { p_org: org.id, p_contact: contactId, p_day: startsOn })).data ?? null
        const name = [r.data.contact.first_name, r.data.contact.last_name].filter(Boolean).join(" ")
        const order = await createOrder({
          orgId: org.id,
          sourceModule: "members",
          customerEmail: r.data.contact.email ?? undefined,
          customerName: name || undefined,
          metadata: { pos_label: [name, memberNo].filter(Boolean).join(" · "), activate: { contact_id: contactId, type_id: type.id, starts_on: startsOn, dues, member_no: memberNo, submission_id: row.id } },
          items: dues.length ? dues.map((d) => ({ description: d.description, quantity: 1, unitAmount: d.amount_cents })) : [{ description: type.name, quantity: 1, unitAmount: 0 }],
        })
        // o=: the page asks the provider directly if the webhook isn't in yet (the member area needs the membership).
        payUrl = await startCheckout(order, { successUrl: `${urls.done}&o=${order}`, cancelUrl: urls.unpaid })
      }
    } catch (e) {
      console.error("form activation", e)
    }
  } else if (direct) {
    try {
      const m = await membershipFromSubmission(db, org.id, r.data, row.created_at, tags, (type) => t("membership.entryFeeText", { type }))
      await db.from("form_submissions").update({ status: "accepted", contact_id: m.contactId, membership_id: m.membershipId }).eq("id", row.id)
      contactId = m.contactId
      if (r.data.payment) {
        const due = await firstDues(db, org.id, m.membershipId, form, r.data.membership!.type_id)
        if (due.total > 0 && r.data.payment === "cash") cash = due.total
        if (due.total > 0 && r.data.payment === "online" && urls) {
          const order = await createOrder({
            orgId: org.id,
            sourceModule: "members",
            sourceId: m.membershipId,
            customerEmail: r.data.contact.email ?? undefined,
            customerName: [r.data.contact.first_name, r.data.contact.last_name].filter(Boolean).join(" ") || undefined,
            metadata: { due_ids: due.ids },
            items: due.lines,
          })
          payUrl = await startCheckout(order, { successUrl: `${urls.done}&o=${order}`, cancelUrl: urls.unpaid })
        }
      }
    } catch (e) {
      // The submission is stored either way; the board can still accept it by hand under Einsendungen.
      console.error("direct membership", e)
    }
  }
  deliverSoon()
  // Confirmation to the submitter; the submission counts either way, the page says when the mail couldn't go out.
  let mailFailed = false
  if (r.data.contact.email && sendsThanks(f?.settings)) {
    const text = [form.success_text || t("forms.thanks"), "", `— ${org.name}`].join("\n")
    let mail: { subject: string; text: string; html: string } = {
      subject: t("forms.confirmSubject", { form: form.title }),
      text,
      html: text.split("\n").map((l) => `<p style="margin:0 0 4px">${l.replace(/[<>&]/g, (x) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[x]!)}</p>`).join(""),
    }
    // A thank-you template (settings.reply_template_id) replaces the fixed text; a missing one falls back to it.
    const replyId = (f?.settings as { reply_template_id?: string } | null)?.reply_template_id
    const { data: tpl } = replyId ? await db.from("email_templates").select("subject, body, format").eq("id", replyId).eq("org_id", org.id).maybeSingle() : { data: null }
    if (tpl) {
      const { data: o } = await db.from("orgs").select("logo_path, site_domain").eq("id", org.id).single()
      const c = r.data.contact
      const vars = { first_name: c.first_name ?? "", last_name: c.last_name ?? "", name: [c.first_name, c.last_name].filter(Boolean).join(" "), email: c.email ?? "", org: org.name, form: form.title, answers: answerLines(form, r.data, t) }
      mail = renderMail(tpl, vars, { org: org.name, logo: imageUrlOn(o?.logo_path ?? null, o?.site_domain ?? null) })
    }
    mailFailed = !(await sendOrgEmail(org.id, { to: r.data.contact.email, ...mail }, { kind: "form.confirmation", entity: "forms", entityId: form.id }).catch(() => false))
  }
  // A personal link from a mail proves the email: the person is signed in to the member area (when they kept its address).
  const proven = !!gate.link?.email && gate.link.email.toLowerCase() === r.data.contact.email?.toLowerCase()
  return { id: row.id, mailFailed, ...(payUrl && { payUrl }), ...(cash && { cash }), ...(proven && contactId && { signIn: contactId }) }
}

// The first period's (pro-rata) fee as a dues entry due today, plus the entry fee entry membershipFromSubmission made.
async function firstDues(db: ReturnType<typeof createAdminClient>, orgId: string, membershipId: string, form: PublicForm, typeId: string) {
  const type = form.types.find((x) => x.id === typeId)!
  const { data: m } = await db.from("memberships").select("starts_on").eq("id", membershipId).single()
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })
  const p = firstPayment(type, m!.starts_on)
  if (p.period && p.fee > 0)
    await db.from("member_dues").insert({
      org_id: orgId,
      membership_id: membershipId,
      kind: "fee",
      description: `${type.name} ${periodLabel(type.interval as Interval, p.period.start)}`.slice(0, 140),
      amount_cents: p.fee,
      period_start: p.period.start,
      due_on: today,
    })
  const { data: dues } = await db.from("member_dues").select("id, description, amount_cents").eq("membership_id", membershipId).eq("status", "open")
  return {
    ids: (dues ?? []).map((d) => d.id),
    total: (dues ?? []).reduce((n, d) => n + d.amount_cents, 0),
    lines: (dues ?? []).map((d) => ({ description: d.description, quantity: 1, unitAmount: d.amount_cents, sourceId: d.id })),
  }
}

// ---- Double opt-in ----


const escHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!)

/** {answers}: what the person entered, one line each (Name, E-Mail, …, each Ja/Nein question with its answer). */
export function answerLines(form: Pick<PublicForm, "elements" | "custom_fields">, s: Submission, t: T): Markup {
  const lines: [string, string][] = []
  const c = s.contact as Record<string, unknown>
  const name = [c.first_name, c.last_name].filter(Boolean).join(" ")
  if (name) lines.push([t("forms.answerName"), name])
  for (const e of form.elements) {
    if (e.kind === "field" && !["first_name", "last_name"].includes(e.field)) {
      const v = e.field.startsWith("custom.") ? s.custom[e.field.slice(7)] : c[e.field]
      const label = e.label || (e.field.startsWith("custom.") ? form.custom_fields.find((d) => d.key === e.field.slice(7))?.label : CONTACT_INPUTS[e.field] && t.dynamic(CONTACT_INPUTS[e.field].label))
      if (v != null && v !== "" && label) lines.push([label, String(v)])
    }
    if (e.kind === "consent" && e.title) {
      const a = s.consents.find((x) => x.label === e.label && x.title === e.title)
      lines.push([e.title, t(a?.accepted ? "forms.answerYes" : "forms.answerNo")])
    }
  }
  return {
    html: lines.map(([k, v]) => `${escHtml(k)}: <strong>${escHtml(v)}</strong>`).join("<br>"),
    text: lines.map(([k, v]) => `${k}: ${v}`).join("\n"),
  }
}

async function sendConfirmMail(orgId: string, form: PublicForm, s: Submission, mail: ConfirmMail, token: string) {
  const db = createAdminClient()
  const t = await orgT(orgId) // the org's language, like its other mails to people
  const { data: o } = await db.from("orgs").select("name, slug, logo_path, site_domain").eq("id", orgId).single()
  if (!o) return false
  const { data: f } = await db.from("forms").select("slug").eq("id", form.id).single()
  const link = siteUrl(o.slug, `/f/${f!.slug}?c=${token}`, o.site_domain)
  const vars = {
    first_name: s.contact.first_name ?? "",
    last_name: s.contact.last_name ?? "",
    name: [s.contact.first_name, s.contact.last_name].filter(Boolean).join(" "),
    email: s.contact.email ?? "",
    org: o.name,
    form: form.title,
    answers: answerLines(form, s, t),
    confirm_button: button(link, t("forms.confirmButton")),
    confirm_link: link,
  }
  let template: { subject: string; body: string; format: string } = { ...(mail as { subject: string; body: string }), format: "rich" }
  if ("template_id" in mail) {
    const { data: tpl } = await db.from("email_templates").select("subject, body, format").eq("id", mail.template_id).eq("org_id", orgId).maybeSingle()
    if (!tpl) return false // the page tells the person the mail didn't go out
    template = tpl
  }
  const out = renderMail(template, vars, { org: o.name, logo: imageUrlOn(o.logo_path, o.site_domain) })
  return sendOrgEmail(orgId, { to: s.contact.email!, ...out }, { kind: "form.confirm", entity: "forms", entityId: form.id })
}

/**
 * The team confirms in the person's place (the mail got lost, no network at the door): exactly what the person's own
 * click does, the address counts as confirmed too. Only waiting (`pending`) submissions.
 */
export async function confirmForPerson(orgId: string, id: string, canMembers: () => boolean | Promise<boolean>): Promise<"ok" | "not_pending" | "not_allowed" | "failed"> {
  const { data } = await createAdminClient().from("form_submissions").select("confirm_token, forms(purpose, settings)").eq("org_id", orgId).eq("id", id).eq("status", "pending").maybeSingle()
  if (!data?.confirm_token) return "not_pending"
  // A membership form that accepts directly makes a member: that needs the right to, as accepting by hand does.
  if (data.forms?.purpose === "membership" && (data.forms.settings as { auto_accept?: boolean } | null)?.auto_accept && !(await canMembers())) return "not_allowed"
  return (await confirmSubmission(orgId, data.confirm_token)) ? "ok" : "failed"
}

/**
 * The person clicked "confirm" (public, token only): now the form does what it does for its purpose (contact form →
 * contact + tags, membership form with direct acceptance → member, else → waits for the board as "new"), the contact
 * counts as confirmed and form.submitted fires (DB trigger on leaving pending). The link keeps working for 30 days
 * (a later click only signs in again and continues). Returns the contact (if there is one yet), false = unknown,
 * expired or failed.
 */
export async function confirmSubmission(orgId: string, token: string): Promise<{ contactId: string | null } | false> {
  if (!/^[a-f0-9]{32}$/.test(token)) return false
  const db = createAdminClient()
  const t = await orgT(orgId)
  // Claim it: confirmed_at is set once, so a second click (or a mail scanner) can't run it twice.
  const { data: sub } = await db
    .from("form_submissions")
    .update({ confirmed_at: new Date().toISOString() })
    .eq("org_id", orgId)
    .eq("confirm_token", token)
    .eq("status", "pending")
    .is("confirmed_at", null)
    .select("id, data, created_at, forms(purpose, settings)")
    .maybeSingle()
  if (!sub) {
    const { data: done } = await db.from("form_submissions").select("contact_id, confirmed_at").eq("org_id", orgId).eq("confirm_token", token).neq("status", "pending").maybeSingle()
    return done?.confirmed_at && Date.now() - new Date(done.confirmed_at).getTime() < 30 * 86_400_000 ? { contactId: done.contact_id } : false
  }
  const settings = sub.forms?.settings as { tags?: string[]; auto_accept?: boolean } | null
  const tags = (settings?.tags ?? []).slice(0, 20)
  const data = sub.data as unknown as Submission
  let patch: { status: string; contact_id?: string; membership_id?: string }
  try {
    if (sub.forms?.purpose === "membership") {
      if (settings?.auto_accept) {
        const m = await membershipFromSubmission(db, orgId, data, sub.created_at, tags, (type) => t("membership.entryFeeText", { type }))
        patch = { status: "accepted", contact_id: m.contactId, membership_id: m.membershipId }
      } else patch = { status: "new" }
    } else patch = { status: "accepted", contact_id: await upsertContact(db, orgId, data, tags) }
    if (patch.contact_id) await db.from("contacts").update({ email_confirmed_at: new Date().toISOString() }).eq("id", patch.contact_id).eq("org_id", orgId)
    const { error } = await db.from("form_submissions").update(patch).eq("id", sub.id)
    if (error) throw error
  } catch (e) {
    console.error("confirm submission", e)
    await db.from("form_submissions").update({ confirmed_at: null }).eq("id", sub.id) // try again with the same link
    return false
  }
  deliverSoon()
  return { contactId: patch.contact_id ?? null }
}
