// Pay links: /pay/<order> on the org's public pages lets a person pay an order that is still unpaid (the payment
// failed, the tab was closed, the checkout ran out). The order id is the secret (a random UUID).
// ponytail: no extra token; add one if order ids ever show up somewhere public.
import { orgT } from "@/i18n/server"
import { sendOrgEmail } from "@/lib/org-email"
import { createAdminClient } from "@/lib/supabase/admin"
import { siteUrl } from "@/lib/url"
import { canPayLater, PAID_STATES } from "./pay-later"
import { reconcileOrder, startCheckout } from "./server"

export const payLinkUrl = (org: { slug: string; site_domain?: string | null }, orderId: string) => siteUrl(org.slug, `/pay/${orderId}`, org.site_domain)

/** The order as the pay page needs it, after asking the provider once more (a webhook may be late). Null = not this org's. */
export async function payState(orgId: string, orderId: string) {
  if (!/^[0-9a-f-]{36}$/.test(orderId)) return null
  await reconcileOrder(orderId).catch((e) => console.error("reconcile", orderId, e))
  const { data: o } = await createAdminClient()
    .from("pay_orders")
    .select("id, status, source_module, source_id, amount_total, currency, customer_email, customer_name, metadata, pay_order_items(description, quantity, unit_amount)")
    .eq("id", orderId)
    .eq("org_id", orgId)
    .maybeSingle()
  return o && { ...o, paid: PAID_STATES.includes(o.status), payable: canPayLater(o) }
}

/** A fresh checkout for an unpaid order (a failed or expired one is opened again); the provider sends the person back to `returnUrl`. */
export async function payAgain(orgId: string, orderId: string, returnUrl: string): Promise<string> {
  const o = await payState(orgId, orderId)
  if (o?.paid) return returnUrl
  if (!o?.payable) throw new Error("payments.notOpen")
  await createAdminClient().from("pay_orders").update({ status: "open" }).eq("id", orderId).in("status", ["failed", "expired"])
  return startCheckout(orderId, { successUrl: returnUrl, cancelUrl: returnUrl })
}

/** The form a paid order came from (membership / form payments), to go on with that form's next step. */
export async function formOfOrder(orgId: string, o: { source_module: string | null; source_id: string | null; metadata: unknown }) {
  const m = (o.metadata ?? {}) as { submission_id?: string; activate?: { submission_id?: string } }
  const sub = m.activate?.submission_id ?? m.submission_id ?? (o.source_module === "forms" ? o.source_id : null)
  if (!sub || !/^[0-9a-f-]{36}$/.test(sub)) return null
  const { data } = await createAdminClient().from("form_submissions").select("forms(slug)").eq("id", sub).eq("org_id", orgId).maybeSingle()
  return data?.forms?.slug ?? null
}

/** The person's newest unpaid order of a form (they submitted, the payment didn't go through). */
export async function unpaidFormOrder(orgId: string, formId: string, who: string): Promise<string | null> {
  const db = createAdminClient()
  const { data: subs } = await db.from("form_submissions").select("id").eq("org_id", orgId).eq("form_id", formId).neq("status", "accepted").or(who).order("created_at", { ascending: false }).limit(5)
  const ids = (subs ?? []).map((s) => s.id)
  if (!ids.length) return null
  const { data: orders } = await db
    .from("pay_orders")
    .select("id, status, source_module, amount_total, source_id, metadata, created_at")
    .eq("org_id", orgId)
    .in("status", ["open", "failed", "expired"])
    .or(ids.map((id) => `source_id.eq.${id},metadata->activate->>submission_id.eq.${id}`).join(","))
    .order("created_at", { ascending: false })
    .limit(1)
  return orders?.[0] && canPayLater(orders[0]) ? orders[0].id : null
}

/** Mails the pay link to the order's buyer (org's language and sender). False = no address, not payable, or the mail failed. */
export async function sendPayLink(orgId: string, orderId: string) {
  const db = createAdminClient()
  const [{ data: o }, { data: org }] = await Promise.all([
    db.from("pay_orders").select("status, source_module, amount_total, currency, customer_email, customer_name").eq("id", orderId).eq("org_id", orgId).maybeSingle(),
    db.from("orgs").select("name, slug, site_domain").eq("id", orgId).single(),
  ])
  if (!o?.customer_email || !org || !canPayLater(o)) return false
  const t = await orgT(orgId)
  const url = payLinkUrl(org, orderId)
  const vars = { name: o.customer_name?.split(" ")[0] ?? "", org: org.name, amount: t.money(o.amount_total, o.currency) }
  const esc = (x: string) => x.replace(/[&<>"]/g, (y) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[y]!)
  const text = [t("payments.payLink.mailHello", vars), "", t("payments.payLink.mailBody", vars), url, "", `— ${org.name}`].join("\n")
  const html = [
    `<p>${esc(t("payments.payLink.mailHello", vars))}</p>`,
    `<p>${esc(t("payments.payLink.mailBody", vars))}</p>`,
    `<p><a href="${esc(url)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#111;color:#fff;text-decoration:none">${esc(t("payments.payLink.pay", vars))}</a></p>`,
    `<p style="color:#666;font-size:13px;word-break:break-all">${esc(url)}</p>`,
    `<p>— ${esc(org.name)}</p>`,
  ].join("")
  return sendOrgEmail(orgId, { to: o.customer_email, subject: t("payments.payLink.mailSubject", vars), text, html }, { kind: "payment.link", entity: "pay_orders", entityId: orderId }).catch((e) => (console.error(e), false))
}
