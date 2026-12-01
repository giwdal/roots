// Door activation (#54): a contact carrying a membership type's door_tag pays at the door and becomes a member of that
// type. This only creates the door order; the membership is created once it is paid (fulfilment → activate_membership()).
// Server side (service role; callers check tickets.scan + the members module). Shared by the door screen and the API.
import { orgT } from "@/i18n/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { activationFailed } from "@/members/door"
import { activationDues, type Interval } from "@/members/dues"
import { periodLabel, today } from "@/members/server"
import { cancelCollect } from "@/payments/pos"
import { createOrder } from "@/payments/server"

const db = () => createAdminClient()

/** Creates the door order for an activation; throws message keys (door.activate.notAllowed / door.activate.used). */
export async function startActivation(a: { orgId: string; eventId: string; contactId: string; typeId: string; soldBy: string | null }): Promise<string> {
  const day = today()
  const [{ data: contact }, { data: type }, { data: memberships }] = await Promise.all([
    db().from("contacts").select("id, first_name, last_name, email, tags").eq("id", a.contactId).eq("org_id", a.orgId).is("deleted_at", null).maybeSingle(),
    db().from("membership_types").select("id, name, fee_cents, interval, prorate, prorate_by, entry_fee_cents, active, door_tag").eq("id", a.typeId).eq("org_id", a.orgId).maybeSingle(),
    db().from("memberships").select("type_id, ends_on").eq("contact_id", a.contactId).eq("org_id", a.orgId).is("deleted_at", null),
  ])
  // Same rules as door_types in member_door_search(): tagged, active type, no running or future membership.
  if (!contact || !type?.active || !type.door_tag || !contact.tags.includes(type.door_tag)) throw new Error("door.activate.notAllowed")
  if (memberships?.some((m) => m.type_id === type.id)) throw new Error("door.activate.used")
  if (memberships?.some((m) => !m.ends_on || m.ends_on >= day)) throw new Error("door.activate.notAllowed")

  // An earlier try for this person (QR left open, page reloaded, second device, API retry) is stopped first, so they
  // can't pay twice for one membership.
  const { data: earlier } = await db().from("pay_orders").select("id").eq("org_id", a.orgId).eq("source_module", "members")
    .in("status", ["open", "failed", "expired"]).eq("metadata->activate->>contact_id", contact.id)
  for (const o of earlier ?? []) await cancelCollect(o.id)

  const t = await orgT(a.orgId)
  const dues = activationDues(type, day).map((d) => ({
    ...d,
    description: (d.kind === "entry" ? t("membership.entryFeeText", { type: type.name }) : `${type.name} ${periodLabel(type.interval as Interval, d.period_start!)}`).slice(0, 140),
  }))
  return createOrder({
    orgId: a.orgId,
    sourceModule: "members",
    sourceId: a.eventId, // payAtDoor() reads the event (methods, cash book) from here
    customerEmail: contact.email ?? undefined,
    customerName: [contact.first_name, contact.last_name].filter(Boolean).join(" ") || undefined,
    metadata: { door: true, sold_by: a.soldBy, activate: { contact_id: contact.id, type_id: type.id, starts_on: day, dues } },
    // A free type still gets a (0 €) order: collect() marks it paid at once, so there is one way to a membership.
    items: dues.length ? dues.map((d) => ({ description: d.description, quantity: 1, unitAmount: d.amount_cents })) : [{ description: type.name, quantity: 1, unitAmount: 0 }],
  })
}

/** The org's membership types the door can activate into, with what an activation costs today (entry + first fee). */
export async function doorActivationTypes(orgId: string) {
  const { data } = await db().from("membership_types").select("id, name, fee_cents, interval, prorate, prorate_by, entry_fee_cents").eq("org_id", orgId).eq("active", true).not("door_tag", "is", null)
  const day = today()
  return (data ?? []).map((x) => ({ id: x.id, name: x.name, total: activationDues(x, day).reduce((s, d) => s + d.amount_cents, 0) }))
}

/** After payment: why a door activation order created no membership (null = it did, or not an activation). */
export async function activationResult(orgId: string, orderId: string) {
  const { data } = await db().from("pay_orders").select("metadata").eq("id", orderId).eq("org_id", orgId).maybeSingle()
  return activationFailed(data?.metadata)
}
