import { issueTickets, voidTickets } from "@/tickets/server"
import { shopPaid, shopRefunded } from "@/shop/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { formPaid } from "@/forms/server"

// Sign-up payments (form payment step): the order carries the dues it pays.
const dueIds = (o: PaidOrder) => ((o.metadata as { due_ids?: string[] } | null)?.due_ids ?? []).filter((x) => /^[0-9a-f-]{36}$/.test(x))
async function duesPaid(o: PaidOrder) {
  const ids = dueIds(o)
  if (!ids.length) return
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })
  await createAdminClient().from("member_dues").update({ status: "paid", paid_on: today }).eq("org_id", o.org_id).eq("status", "open").in("id", ids)
}
// Door activation (src/members/door-activate.ts): the membership + its paid dues come into being now, once.
const isActivation = (o: PaidOrder) => !!(o.metadata as { activate?: unknown } | null)?.activate
async function activate(o: PaidOrder) {
  const db = createAdminClient()
  const { data, error } = await db.rpc("activate_membership", { p_order: o.id })
  if (error) throw error
  const meta = o.metadata as { door?: boolean; activate?: { contact_id?: string } }
  if (!data) return
  // Door activation: remember the event (sourceId of the door order), so a second tap the same evening changes nothing.
  if (meta.door && o.source_id) {
    const { data: m } = await db.from("memberships").select("meta").eq("id", data).eq("org_id", o.org_id).maybeSingle()
    await db.from("memberships").update({ meta: { ...((m?.meta ?? {}) as Record<string, unknown>), door_event: o.source_id } }).eq("id", data).eq("org_id", o.org_id)
  }
  // A new membership can start or end a pause (additional types): open dues of the person follow.
  const contact = meta.activate?.contact_id
  if (!contact) return
  const r = await (await import("@/members/server")).applyPauseToDues(db, o.org_id, contact)
  if ("error" in r) console.error("activate: applyPauseToDues failed", { orgId: o.org_id, contactId: contact, error: r })
}
// Money back for an activation: the membership ends today, its dues are cancelled (not reopened: no reminders).
async function refundActivation(o: PaidOrder) {
  const { error } = await createAdminClient().rpc("refund_activation", { p_order: o.id })
  if (error) throw error
}
async function duesRefunded(o: PaidOrder) {
  const ids = dueIds(o)
  if (ids.length) await createAdminClient().from("member_dues").update({ status: "open", paid_on: null }).eq("org_id", o.org_id).eq("status", "paid").in("id", ids)
}

// What happens when an order is paid or refunded, per selling module (pay_orders.source_module).
// Handlers must be idempotent: a webhook can be delivered more than once.
export type PaidOrder = {
  id: string
  org_id: string
  source_module: string
  source_id: string | null
  customer_email: string | null
  metadata: unknown
}

type Handlers = { onPaid?(order: PaidOrder): Promise<void>; onRefunded?(order: PaidOrder): Promise<void> }

export const fulfilment: Record<string, Handlers> = {
  test: {}, // test payments from /payments: nothing to deliver
  tickets: { onPaid: (o) => issueTickets(o), onRefunded: (o) => voidTickets(o) },
  shop: { onPaid: (o) => shopPaid(o), onRefunded: (o) => shopRefunded(o) },
  forms: { onPaid: (o) => formPaid(o) }, // priced forms (not memberships): src/forms/server.ts
  members: { onPaid: (o) => (isActivation(o) ? activate(o) : duesPaid(o)), onRefunded: (o) => (isActivation(o) ? refundActivation(o) : duesRefunded(o)) },
}
