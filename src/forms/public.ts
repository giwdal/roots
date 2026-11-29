// Public form submission (hosted form page + public API): validate against the form's own elements, store with the
// service role, create/update the contact for contact forms, confirm by email. Returns an error message key
// (+ field) or nothing.
import { deliverSoon } from "@/events/worker"
import type { PublicForm } from "@/app/s/[site]/f/[slug]/data"
import { readSubmission } from "@/forms/elements"
import { formGate, markLinkUsed } from "@/forms/links"
import { membershipFromSubmission, upsertContact } from "@/forms/server"
import { firstPayment, type Interval } from "@/members/dues"
import { periodLabel } from "@/members/server"
import { createOrder, startCheckout } from "@/payments/server"
import type { T } from "@/i18n/translate"
import { sendOrgEmail } from "@/lib/org-email"
import { createAdminClient } from "@/lib/supabase/admin"

export async function submitPublicForm(
  org: { id: string; name: string },
  form: PublicForm,
  value: (key: string) => string,
  t: T,
  urls?: { done: string; unpaid: string }, // where the payment provider sends the person back (hosted page)
  linkToken?: string, // personal link (?l=): required on link-only forms, used up by this submission
): Promise<{ error: string; field?: string } | { id: string; mailFailed: boolean; payUrl?: string; cash?: number }> {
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
  const { data: f } = await db.from("forms").select("settings").eq("id", form.id).single()
  const tags = ((f?.settings as { tags?: string[] })?.tags ?? []).slice(0, 20)
  // Membership forms with "Direkt aufnehmen" or a payment step make the member right away (no board acceptance).
  const direct = form.purpose === "membership" && (!!(f?.settings as { auto_accept?: boolean })?.auto_accept || !!r.data.payment)
  let contactId: string | null = null
  if (form.purpose === "contact") {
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
      status: form.purpose === "contact" ? "accepted" : "new",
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
  if (direct) {
    try {
      const m = await membershipFromSubmission(db, org.id, r.data, row.created_at, tags, (type) => t("membership.entryFeeText", { type }))
      await db.from("form_submissions").update({ status: "accepted", contact_id: m.contactId, membership_id: m.membershipId }).eq("id", row.id)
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
          payUrl = await startCheckout(order, { successUrl: urls.done, cancelUrl: urls.unpaid })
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
  if (r.data.contact.email) {
    const text = [form.success_text || t("forms.thanks"), "", `— ${org.name}`].join("\n")
    mailFailed = !(await sendOrgEmail(org.id, {
      to: r.data.contact.email,
      subject: t("forms.confirmSubject", { form: form.title }),
      text,
      html: text.split("\n").map((l) => `<p style="margin:0 0 4px">${l.replace(/[<>&]/g, (x) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[x]!)}</p>`).join(""),
    }, { kind: "form.confirmation", entity: "forms", entityId: form.id }).catch(() => false))
  }
  return { id: row.id, mailFailed, ...(payUrl && { payUrl }), ...(cash && { cash }) }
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
