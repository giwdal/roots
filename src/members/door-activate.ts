// Door → "Mitgliedschaft setzen" (#54): the person's card lists every active type the signed-in person may assign
// (membership_types.assign_roles), with what setting it does (rules in src/members/assign.ts). A type that costs
// something today is paid at the door: startActivation() only creates the door order, the membership is created once it
// is paid (fulfilment → activate_membership()). A free one is created or extended at once (assignAtDoor()).
// Server side (service role; callers check tickets.scan + the members module). Shared by the door screen and the API.
import { orgT } from "@/i18n/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { activationFailed } from "@/members/door"
import { activationDues, firstPayment, type Interval } from "@/members/dues"
import { assignPlan, type AssignMembership, type AssignPlan } from "@/members/assign"
import { applyPauseToDues, periodLabel, today } from "@/members/server"
import { cancelCollect } from "@/payments/pos"
import { createOrder } from "@/payments/server"

const db = () => createAdminClient()

const TYPE_COLS = "id, name, fee_cents, interval, prorate, prorate_by, entry_fee_cents, term_months, additional, assign_roles, active"
type Type = { id: string; name: string; fee_cents: number; interval: string; prorate: boolean; prorate_by: string; entry_fee_cents: number; term_months: number | null; additional: boolean; assign_roles: string[] | null }

/** Which types `userId` may assign: same rule as can_assign_type() (the service role has no person, so it is checked here). */
async function assigner(orgId: string, userId: string | null) {
  const [{ data: admin }, { data: me }] = await Promise.all([
    db().from("platform_admins").select("user_id").eq("user_id", userId ?? "").maybeSingle(),
    db().from("org_members").select("role_id, roles(is_owner)").eq("org_id", orgId).eq("user_id", userId ?? "").maybeSingle(),
  ])
  return (t: { assign_roles: string[] | null }) => !t.assign_roles || !!admin || !!me?.roles?.is_owner || (!!me?.role_id && t.assign_roles.includes(me.role_id))
}

/** The contact's memberships for assignPlan(), plus the running additional one (it pauses a paying type set now). */
async function contactMemberships(orgId: string, contactId: string) {
  const { data } = await db().from("memberships").select("id, type_id, starts_on, ends_on, fee_cents, fee_interval, meta, types:membership_types(additional, fee_cents, interval)").eq("org_id", orgId).eq("contact_id", contactId).is("deleted_at", null)
  const day = today()
  const ms: AssignMembership[] = (data ?? []).map((m) => ({
    id: m.id,
    type_id: m.type_id,
    starts_on: m.starts_on,
    ends_on: m.ends_on,
    additional: !!m.types?.additional,
    paying: (m.fee_cents ?? m.types?.fee_cents ?? 0) > 0 && (m.fee_interval ?? m.types?.interval ?? "none") !== "none",
    door_event: (m.meta as { door_event?: string } | null)?.door_event ?? null,
  }))
  const add = ms.find((m) => m.additional && m.starts_on <= day && (!m.ends_on || m.ends_on >= day))
  return { day, ms, meta: (id: string) => ((data ?? []).find((m) => m.id === id)?.meta ?? {}) as Record<string, unknown>, add }
}

/** What setting `type` costs today (entry + first fee; a paying type set while an additional one runs starts paused). */
/** Costs something (fee with an interval, or an entry fee): paid at the door, never extended there. */
const paid = (t: Type) => (t.fee_cents > 0 && t.interval !== "none") || t.entry_fee_cents > 0

const duesOf = (type: Type, day: string, add?: AssignMembership) =>
  activationDues(type, day, add && !type.additional ? { paused_from: add.starts_on, paused_until: add.ends_on, paused_by: add.id } : undefined)

/** Creates the door order for an activation; throws message keys (door.activate.notAllowed). */
export async function startActivation(a: { orgId: string; eventId: string; contactId: string; typeId: string; soldBy: string | null }): Promise<string> {
  const [{ data: contact }, { data: type }, { day, ms, add }, may] = await Promise.all([
    db().from("contacts").select("id, first_name, last_name, email").eq("id", a.contactId).eq("org_id", a.orgId).is("deleted_at", null).maybeSingle(),
    db().from("membership_types").select(TYPE_COLS).eq("id", a.typeId).eq("org_id", a.orgId).maybeSingle(),
    contactMemberships(a.orgId, a.contactId),
    assigner(a.orgId, a.soldBy),
  ])
  // Same rule as activate_membership(): an active type, no overlap (only with exactly one additional type).
  if (!contact || !type?.active || !may(type) || assignPlan({ today: day, eventId: a.eventId, type: { ...type, paid: paid(type) }, memberships: ms }).kind !== "new") throw new Error("door.activate.notAllowed")

  // An earlier try for this person (QR left open, page reloaded, second device, API retry) is stopped first, so they
  // can't pay twice for one membership.
  const { data: earlier } = await db().from("pay_orders").select("id, metadata").eq("org_id", a.orgId).eq("source_module", "members")
    .in("status", ["open", "failed", "expired"]).eq("metadata->activate->>contact_id", contact.id)
  for (const o of earlier ?? []) await cancelCollect(o.id)

  // The member number is fixed now, so it goes to the payment provider with the payment (found there later); an
  // earlier try's number is reused.
  // Any unpaid try counts, a cancelled one too (staff pressed Abbrechen, the buyer walked off and came back).
  const { data: tries } = await db().from("pay_orders").select("metadata").eq("org_id", a.orgId).eq("source_module", "members")
    .neq("status", "paid").eq("metadata->activate->>contact_id", contact.id).order("created_at", { ascending: false }).limit(5)
  const reserved = (tries ?? []).map((o) => (o.metadata as { activate?: { member_no?: string } } | null)?.activate?.member_no).find(Boolean)
  const memberNo = reserved ?? (await db().rpc("reserve_member_no", { p_org: a.orgId, p_contact: contact.id, p_day: day })).data ?? null
  const name = [contact.first_name, contact.last_name].filter(Boolean).join(" ")

  const t = await orgT(a.orgId)
  const dues = duesOf(type, day, add).map((d) => ({
    ...d,
    description: (d.kind === "entry" ? t("membership.entryFeeText", { type: type.name }) : `${type.name} ${periodLabel(type.interval as Interval, d.period_start!)}`).slice(0, 140),
  }))
  return createOrder({
    orgId: a.orgId,
    sourceModule: "members",
    sourceId: a.eventId, // payAtDoor() reads the event (methods, cash book) from here
    customerEmail: contact.email ?? undefined,
    customerName: name || undefined,
    // pos_label: added to what the provider shows for the payment (SumUp's transaction description).
    metadata: { door: true, sold_by: a.soldBy, pos_label: [name, memberNo].filter(Boolean).join(" · "), activate: { contact_id: contact.id, type_id: type.id, starts_on: day, dues, member_no: memberNo } },
    // A free type still gets a (0 €) order: collect() marks it paid at once, so there is one way to a membership.
    items: dues.length ? dues.map((d) => ({ description: d.description, quantity: 1, unitAmount: d.amount_cents })) : [{ description: type.name, quantity: 1, unitAmount: 0 }],
  })
}

/** The active types `userId` may assign, each with what setting it does today and what it costs (entry + first fee). */
export async function doorAssignTypes(orgId: string, userId: string | null, eventId: string, contactId: string) {
  const [{ data }, { day, ms, add }, may] = await Promise.all([
    db().from("membership_types").select(TYPE_COLS).eq("org_id", orgId).eq("active", true).order("name"),
    contactMemberships(orgId, contactId),
    assigner(orgId, userId),
  ])
  return (data ?? []).filter(may).map((x) => {
    const plan: AssignPlan = assignPlan({ today: day, eventId, type: { ...x, paid: paid(x) }, memberships: ms })
    const dues = plan.kind === "new" ? duesOf(x, day, add) : []
    const p = firstPayment(x, day)
    const fee = dues.find((d) => d.kind === "fee")?.amount_cents ?? 0
    // For the line above the pay buttons: entry fee, first (pro-rata) fee up to the period's end, then the regular fee.
    return { id: x.id, name: x.name, total: dues.reduce((s, d) => s + d.amount_cents, 0), entry: x.entry_fee_cents, fee, until: fee > 0 ? (p.period?.end ?? null) : null, regular: x.fee_cents, interval: x.interval, plan }
  })
}

/**
 * Sets a type for the contact at this event (throws door.assign.* / door.activate.* keys). Costs something today: the
 * door order (startActivation), paid like a sale. Else the membership is created or extended at once, marked with the
 * event (`meta.door_event`: a second tap the same evening changes nothing), and open dues follow a pause it starts.
 */
export async function assignAtDoor(a: { orgId: string; userId: string | null; eventId: string; contactId: string; typeId: string }): Promise<{ orderId: string } | { membershipId: string }> {
  const [{ data: type }, { day, ms, meta, add }, may] = await Promise.all([
    db().from("membership_types").select(TYPE_COLS).eq("id", a.typeId).eq("org_id", a.orgId).eq("active", true).maybeSingle(),
    contactMemberships(a.orgId, a.contactId),
    assigner(a.orgId, a.userId),
  ])
  if (!type || !may(type)) throw new Error("door.assign.notAllowed")
  const plan = assignPlan({ today: day, eventId: a.eventId, type: { ...type, paid: paid(type) }, memberships: ms })
  if (plan.kind === "blocked") throw new Error("door.assign.blocked")
  if (plan.kind === "done") return { membershipId: ms.find((m) => m.type_id === type.id && m.door_event === a.eventId)!.id }
  if (plan.kind === "new" && duesOf(type, day, add).length) return { orderId: await startActivation({ orgId: a.orgId, eventId: a.eventId, contactId: a.contactId, typeId: type.id, soldBy: a.userId }) }
  const check = ({ data, error }: { data: { id: string } | null; error: { message: string } | null }) => {
    if (error || !data) throw new Error(error?.message.includes("membership_overlap") ? "door.assign.blocked" : error?.message.includes("type_not_assignable") ? "door.assign.notAllowed" : (error?.message ?? "errors.generic"))
    return data
  }
  const m = () => db().from("memberships")
  const id =
    plan.kind === "extend"
      ? check(await m().update({ ends_on: plan.ends_on, meta: { ...meta(plan.id), door_event: a.eventId } }).eq("id", plan.id).eq("org_id", a.orgId).select("id").single()).id
      : check(await m().insert({ org_id: a.orgId, contact_id: a.contactId, type_id: type.id, starts_on: plan.starts_on, ends_on: plan.ends_on, meta: { door_event: a.eventId } }).select("id").single()).id
  const r = await applyPauseToDues(db(), a.orgId, a.contactId)
  if ("error" in r) console.error("assignAtDoor: applyPauseToDues failed", { orgId: a.orgId, contactId: a.contactId, error: r })
  return { membershipId: id }
}

/** After payment: why a door activation order created no membership (null = it did, or not an activation). */
export async function activationResult(orgId: string, orderId: string) {
  const { data } = await db().from("pay_orders").select("metadata").eq("id", orderId).eq("org_id", orgId).maybeSingle()
  return activationFailed(data?.metadata)
}

export type DoorHistoryItem = { kind: "membership" | "ticket" | "order"; date: string; label: string; detail?: string | null }

/**
 * A short version of the contact for the door card: email, phone, tags and what happened with them (memberships,
 * tickets, shop orders), newest first. Service role; callers check tickets.scan. Never bank details or notes.
 */
export async function doorHistory(orgId: string, contactId: string) {
  // ponytail: newest 10 per kind; a "show more" when the box office needs it
  const [{ data: c }, { data: ms }, { data: ts }, { data: os }] = await Promise.all([
    db().from("contacts").select("email, phone, tags, created_at").eq("id", contactId).eq("org_id", orgId).is("deleted_at", null).maybeSingle(),
    db().from("memberships").select("starts_on, ends_on, member_no, types:membership_types(name)").eq("contact_id", contactId).eq("org_id", orgId).is("deleted_at", null).order("starts_on", { ascending: false }).limit(10),
    db().from("tickets").select("status, checked_in_at, created_at, events!inner(title, starts_at), ticket_types(name)").eq("contact_id", contactId).eq("org_id", orgId).is("events.deleted_at", null).order("created_at", { ascending: false }).limit(10),
    db().from("shop_orders").select("number, status, placed_at, created_at, pay_orders(amount_total)").eq("contact_id", contactId).eq("org_id", orgId).not("placed_at", "is", null).order("created_at", { ascending: false }).limit(10),
  ])
  if (!c) return null
  const items: DoorHistoryItem[] = [
    ...(ms ?? []).map((m) => ({ kind: "membership" as const, date: m.starts_on, label: m.types?.name ?? "–", detail: m.ends_on })),
    ...(ts ?? []).map((x) => ({ kind: "ticket" as const, date: x.events?.starts_at ?? x.created_at, label: x.events?.title ?? "–", detail: x.checked_in_at ? "in" : x.status })),
    ...(os ?? []).map((o) => ({ kind: "order" as const, date: o.placed_at ?? o.created_at, label: `#${o.number}`, detail: o.status })),
  ].sort((a, b) => b.date.localeCompare(a.date))
  return { email: c.email, phone: c.phone, tags: c.tags, since: c.created_at, items: items.slice(0, 12) }
}
