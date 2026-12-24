import { createAdminClient } from "@/lib/supabase/admin"
import { pickCurrent } from "@/members/assign"
import { orgT } from "@/i18n/server"

type Order = { id: string; org_id: string; source_module: string | null; source_id: string | null; metadata: unknown; customer_name: string | null; customer_email: string | null }

/**
 * One line the payment provider (SumUp) shows for an order instead of the item list; null = keep the item list.
 * Members: "Mitgliedsbeitrag // <member no> // <name> // <email>"; a door activation has no membership yet, so it
 * takes the number of the person's last one (rejoining keeps it). Tickets: "Ticket // <event> // <name> // <email>".
 */
export async function paymentLabel(order: Order) {
  const db = createAdminClient()
  const who = { name: (order.metadata as { pos_label?: string } | null)?.pos_label || order.customer_name || "–", email: order.customer_email || "–" }
  if (order.source_module === "members") {
    const contactId = (order.metadata as { activate?: { contact_id?: string } } | null)?.activate?.contact_id
    const q = db.from("memberships").select("member_no, starts_on, ends_on, paused_from, paused_until, membership_types(additional)").eq("org_id", order.org_id).is("deleted_at", null).not("member_no", "is", null)
    const { data } = await (contactId ? q.eq("contact_id", contactId) : q.eq("id", order.source_id ?? ""))
    const m = pickCurrent((data ?? []).map((r) => ({ ...r, additional: r.membership_types?.additional })), new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }))
    return (await orgT(order.org_id))("membership.paymentLabel", { number: m?.member_no ?? "–", ...who })
  }
  if (order.source_module === "tickets" && order.source_id) {
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })
    const [{ data }, { data: items }, { data: contact }, t] = await Promise.all([
      db.from("events").select("title").eq("id", order.source_id).eq("org_id", order.org_id).maybeSingle(),
      db.from("pay_order_items").select("description, quantity, unit_amount, metadata").eq("order_id", order.id),
      order.customer_email
        ? db.from("contacts").select("memberships(member_no, starts_on, ends_on, paused_from, paused_until, deleted_at, membership_types(additional))").eq("org_id", order.org_id).ilike("email", order.customer_email.replace(/[%_\\]/g, "\\$&")).is("deleted_at", null).limit(1).maybeSingle()
        : { data: null },
      orgT(order.org_id),
    ])
    // Ticket lines carry their VAT rate; the service fee line has none and is left out.
    const lines = (items ?? []).flatMap((i) => {
      const rate = (i.metadata as { vat_rate?: number } | null)?.vat_rate
      return rate == null ? [] : [{ name: i.description.split(" · ").pop()!, quantity: i.quantity, gross: i.quantity * i.unit_amount, rate }]
    })
    const vat = lines.reduce((sum, l) => sum + Math.round((l.gross * l.rate) / (100 + l.rate)), 0)
    const fee = Number((order.metadata as { service_fee?: number } | null)?.service_fee ?? 0)
    const m = pickCurrent((contact?.memberships ?? []).filter((r) => !r.deleted_at && r.member_no != null).map((r) => ({ ...r, additional: r.membership_types?.additional })), today)
    return [
      "Ticket",
      data?.title ?? "–",
      lines.map((l) => (l.quantity > 1 ? `${l.quantity}× ${l.name}` : l.name)).join(", "),
      m?.member_no != null && t("tickets.paymentLabelMember", { number: m.member_no }),
      who.name,
      who.email,
      fee > 0 && t("tickets.paymentLabelFee", { amount: t.money(fee) }),
      vat > 0 && t("tickets.paymentLabelVat", { rates: [...new Set(lines.map((l) => l.rate))].join("/"), amount: t.money(vat) }),
    ]
      .filter(Boolean)
      .join(" // ")
  }
  return null
}
