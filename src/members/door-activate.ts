// Door activation (#54): any contact without a running membership pays at the door and becomes a member of any active
// type (the card shows their history, the box office decides). This only creates the door order; the membership is
// created once it is paid (fulfilment → activate_membership()). Removing a sign-up tag (e.g. Pre-Trial) is an automation.
// Server side (service role; callers check tickets.scan + the members module). Shared by the door screen and the API.
import { orgT } from "@/i18n/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { activationFailed } from "@/members/door"
import { activationDues, firstPayment, type Interval } from "@/members/dues"
import { gigPlan, type GigMembership } from "@/members/gig"
import { periodLabel, today } from "@/members/server"
import { cancelCollect } from "@/payments/pos"
import { createOrder } from "@/payments/server"

const db = () => createAdminClient()

/** Creates the door order for an activation; throws message keys (door.activate.notAllowed). */
export async function startActivation(a: { orgId: string; eventId: string; contactId: string; typeId: string; soldBy: string | null }): Promise<string> {
  const day = today()
  const [{ data: contact }, { data: type }, { data: memberships }] = await Promise.all([
    db().from("contacts").select("id, first_name, last_name, email").eq("id", a.contactId).eq("org_id", a.orgId).is("deleted_at", null).maybeSingle(),
    db().from("membership_types").select("id, name, fee_cents, interval, prorate, prorate_by, entry_fee_cents, active").eq("id", a.typeId).eq("org_id", a.orgId).maybeSingle(),
    db().from("memberships").select("type_id, ends_on").eq("contact_id", a.contactId).eq("org_id", a.orgId).is("deleted_at", null),
  ])
  // Same rule as activate_membership(): an active type, no running or future membership.
  if (!contact || !type?.active || memberships?.some((m) => !m.ends_on || m.ends_on >= day)) throw new Error("door.activate.notAllowed")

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
  const dues = activationDues(type, day).map((d) => ({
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

/** The org's membership types the door can activate into, with what an activation costs today (entry + first fee). */
export async function doorActivationTypes(orgId: string) {
  const { data } = await db().from("membership_types").select("id, name, fee_cents, interval, prorate, prorate_by, entry_fee_cents").eq("org_id", orgId).eq("active", true).order("name")
  const day = today()
  // What makes up the amount, for the button and the line above: entry fee, first (pro-rata) fee up to the period's
  // end, then the regular fee per interval.
  return (data ?? []).map((x) => {
    const p = firstPayment(x, day)
    return { id: x.id, name: x.name, total: activationDues(x, day).reduce((s, d) => s + d.amount_cents, 0), entry: p.entry, fee: p.fee, until: p.fee > 0 ? (p.period?.end ?? null) : null, regular: x.fee_cents, interval: x.interval }
  })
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

// ---------- Door → "DJ-Gig" (rules in src/members/gig.ts) ----------

/** What a gig would do for this contact today (null = the org has no gig type). Service role; callers check tickets.scan. */
export async function gigPreview(orgId: string, eventId: string, contactId: string) {
  const [{ data: type }, { data: ms }] = await Promise.all([
    db().from("membership_types").select("id, name, gig_months").eq("org_id", orgId).eq("active", true).not("gig_months", "is", null).maybeSingle(),
    db().from("memberships").select("id, type_id, starts_on, ends_on, fee_cents, fee_interval, fee_free_until, meta, types:membership_types(fee_cents, interval)").eq("org_id", orgId).eq("contact_id", contactId).is("deleted_at", null),
  ])
  if (!type?.gig_months) return null
  const day = today()
  const r = (ms ?? []).find((m) => m.starts_on <= day && (!m.ends_on || m.ends_on >= day))
  const running: GigMembership | null = r
    ? {
        id: r.id,
        type_id: r.type_id,
        starts_on: r.starts_on,
        ends_on: r.ends_on,
        interval: (r.fee_interval ?? r.types?.interval ?? "none") as Interval,
        fee_cents: r.fee_cents ?? r.types?.fee_cents ?? 0,
        fee_free_until: r.fee_free_until,
        gig_event: (r.meta as { gig_event?: string } | null)?.gig_event ?? null,
      }
    : null
  const upcoming = (ms ?? []).some((m) => m.starts_on > day)
  const plan = gigPlan({ today: day, eventId, gigTypeId: type.id, months: type.gig_months, running, upcoming })
  return { type: { id: type.id, name: type.name, months: type.gig_months }, meta: (r?.meta ?? {}) as Record<string, unknown>, plan }
}

/** Books the gig (throws door.gig.* keys) and returns what it did. The same event's gig twice changes nothing. */
export async function bookGig(orgId: string, eventId: string, contactId: string) {
  const p = await gigPreview(orgId, eventId, contactId)
  if (!p) throw new Error("door.gig.noType")
  const { plan } = p
  if (plan.kind === "blocked") throw new Error("door.gig.blocked")
  const meta = { ...p.meta, gig_event: eventId } // remembers the event, so a second tap doesn't add another gig
  const check = ({ error }: { error: { message: string } | null }) => {
    if (error) throw new Error(error.message.includes("membership_overlap") ? "door.gig.blocked" : error.message)
  }
  const m = () => db().from("memberships")
  if (plan.kind === "pause") check(await m().update({ fee_free_until: plan.fee_free_until, meta }).eq("id", plan.id).eq("org_id", orgId))
  if (plan.kind === "extend") check(await m().update({ ends_on: plan.ends_on, meta }).eq("id", plan.id).eq("org_id", orgId))
  if (plan.kind === "switch") check(await m().update({ ends_on: plan.end_on }).eq("id", plan.end_id).eq("org_id", orgId))
  if (plan.kind === "new" || plan.kind === "switch")
    check(await m().insert({ org_id: orgId, contact_id: contactId, type_id: p.type.id, starts_on: plan.starts_on, ends_on: plan.ends_on, meta: { gig_event: eventId } }))
  return p
}
