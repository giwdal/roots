import { createAdminClient } from "@/lib/supabase/admin"
import { pickCurrent } from "@/members/assign"
import { orgT } from "@/i18n/server"

type Order = { org_id: string; source_module: string | null; source_id: string | null; metadata: unknown; customer_name: string | null; customer_email: string | null }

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
    const { data } = await db.from("events").select("title").eq("id", order.source_id).eq("org_id", order.org_id).maybeSingle()
    return (await orgT(order.org_id))("tickets.paymentLabel", { event: data?.title ?? "–", ...who })
  }
  return null
}
