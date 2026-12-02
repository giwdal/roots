// Promoter access (event_access): a contact may change parts of one event from the member area. The team grants it on
// the event page or via the API (grantAccess, with the caller's client so their permissions apply). The member area
// changes the event with the service role, always after accessOf() found the person's row and the right is on.
import type { SupabaseClient } from "@supabase/supabase-js"
import { syncTickets } from "@/guestlists/server"
import { replaceImage } from "@/lib/images"
import { createAdminClient } from "@/lib/supabase/admin"
import { fromLocalInput } from "@/lib/time"
import type { Database } from "@/lib/supabase/types"

type Db = SupabaseClient<Database>
const db = () => createAdminClient()

export const RIGHTS = ["details", "image", "lineup", "guests", "stats"] as const
export type Right = (typeof RIGHTS)[number]
export type Rights = Record<`can_${Right}`, boolean>
/** Rights from a form (checkboxes named can_<right>); stats is off unless ticked, the rest on. */
export const readRights = (has: (key: string) => boolean): Rights => Object.fromEntries(RIGHTS.map((r) => [`can_${r}`, has(`can_${r}`)])) as Rights

export type ListChoice = { id: string } | { name: string; quota: number | null } | null

/** Grants (or updates) one contact's access to an event. A new guest list is created for this event. Throws message keys. */
export async function grantAccess(sb: Db, orgId: string, eventId: string, contactId: string, list: ListChoice, rights: Rights) {
  let listId: string | null = null
  if (list && "id" in list) listId = list.id
  else if (list) {
    const { data, error } = await sb.from("guest_lists").insert({ org_id: orgId, event_id: eventId, name: list.name.slice(0, 100), quota: list.quota }).select("id").single()
    if (error) throw new Error("errors.not_allowed")
    listId = data.id
  }
  const { data, error } = await sb
    .from("event_access")
    .upsert({ org_id: orgId, event_id: eventId, contact_id: contactId, guest_list_id: listId, ...rights }, { onConflict: "event_id,contact_id" })
    .select("id")
    .single()
  if (error) throw new Error(error.message.includes("invalid_reference") ? "errors.invalid_input" : "errors.not_allowed")
  return data.id
}

const EVENT_COLS = "id, title, description, image_path, starts_at, ends_at, status, slug, venue_name"
const ACCESS_COLS = `id, event_id, guest_list_id, can_details, can_image, can_lineup, can_guests, can_stats, events!inner(${EVENT_COLS}, deleted_at), guest_lists(id, name, quota)`

/** The events this contact may work on: drafts and published ones, from yesterday on. */
export async function myEvents(orgId: string, contactId: string) {
  const { data } = await db()
    .from("event_access")
    .select(ACCESS_COLS)
    .eq("org_id", orgId)
    .eq("contact_id", contactId)
    .is("events.deleted_at", null)
    .in("events.status", ["draft", "published"])
    .gte("events.starts_at", new Date(Date.now() - 86_400_000).toISOString())
  return (data ?? []).sort((a, b) => a.events.starts_at.localeCompare(b.events.starts_at))
}
export const hasEvents = async (orgId: string, contactId: string) => (await myEvents(orgId, contactId)).length > 0

/** This contact's access to this event (the check before every change), or null. */
export async function accessOf(orgId: string, contactId: string, eventId: string) {
  const { data } = await db().from("event_access").select(ACCESS_COLS).eq("org_id", orgId).eq("contact_id", contactId).eq("event_id", eventId).is("events.deleted_at", null).in("events.status", ["draft", "published"]).maybeSingle()
  return data
}
export type Access = NonNullable<Awaited<ReturnType<typeof accessOf>>>

/** What the promoter sees on their event: line-up, their guest list's names, and (with the right) the numbers. */
export async function promoterView(orgId: string, a: Access) {
  const [{ data: slots }, { data: guests }, stats] = await Promise.all([
    a.can_lineup ? db().from("event_slots").select("id, title, starts_at, artists(name)").eq("org_id", orgId).eq("event_id", a.event_id).order("starts_at") : Promise.resolve({ data: null }),
    a.can_guests && a.guest_list_id ? db().from("guest_entries").select("id, name, guest_checkins(id)").eq("org_id", orgId).eq("list_id", a.guest_list_id).order("created_at") : Promise.resolve({ data: null }),
    a.can_stats ? eventStats(orgId, a.event_id) : Promise.resolve(null),
  ])
  return { slots: slots ?? [], guests: guests ?? [], stats }
}

/** Basic numbers: tickets sold (valid + checked in), checked in, guest list names. */
export async function eventStats(orgId: string, eventId: string) {
  const [{ count: sold }, { count: checkedIn }, { count: guests }] = await Promise.all([
    db().from("tickets").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("event_id", eventId).in("status", ["valid", "used"]),
    db().from("tickets").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("event_id", eventId).eq("status", "used"),
    db().from("guest_entries").select("id, guest_lists!inner(event_id)", { count: "exact", head: true }).eq("org_id", orgId).eq("guest_lists.event_id", eventId),
  ])
  return { sold: sold ?? 0, checkedIn: checkedIn ?? 0, guests: guests ?? 0 }
}

// ---------- changes from the member area (service role, after accessOf) ----------

export async function saveDetails(orgId: string, a: Access, title: string, description: string) {
  if (!a.can_details) throw new Error("errors.not_allowed")
  const t = title.trim().slice(0, 200)
  if (!t) throw new Error("errors.invalid_input")
  const { error } = await db().from("events").update({ title: t, description: description.trim().slice(0, 20000) || null }).eq("id", a.event_id).eq("org_id", orgId)
  if (error) throw new Error("errors.generic")
}

export async function saveImage(orgId: string, a: Access, file: unknown) {
  if (!a.can_image) throw new Error("errors.not_allowed")
  const res = await replaceImage(db(), `orgs/${orgId}/events/${a.event_id}`, file, a.events.image_path)
  if ("error" in res) throw new Error(`errors.${res.error}`)
  await db().from("events").update({ image_path: res.path }).eq("id", a.event_id).eq("org_id", orgId)
}

/** A line-up entry by name; the time defaults to the event's start. */
export async function addSlot(orgId: string, a: Access, title: string, startsAt: string | null) {
  if (!a.can_lineup) throw new Error("errors.not_allowed")
  const name = title.trim().slice(0, 200)
  if (!name) throw new Error("errors.invalid_input")
  const { error } = await db().from("event_slots").insert({ org_id: orgId, event_id: a.event_id, title: name, starts_at: startsAt ?? a.events.starts_at })
  if (error) throw new Error("errors.invalid_input")
}

export async function removeSlot(orgId: string, a: Access, slotId: string) {
  if (!a.can_lineup) throw new Error("errors.not_allowed")
  await db().from("event_slots").delete().eq("id", slotId).eq("event_id", a.event_id).eq("org_id", orgId)
}

// ponytail: the quota is checked, then names are inserted; two promoters of one list adding at the same second can pass
// it by a few. A locked function like guest_link_add() if that ever matters.
export async function addGuests(orgId: string, a: Access, names: string[], by: string) {
  if (!a.can_guests || !a.guest_list_id) throw new Error("errors.not_allowed")
  const clean = names.map((n) => n.trim().slice(0, 200)).filter(Boolean).slice(0, 50)
  if (!clean.length) throw new Error("errors.invalid_input")
  if (a.guest_lists?.quota) {
    const { count } = await db().from("guest_entries").select("id", { count: "exact", head: true }).eq("list_id", a.guest_list_id)
    if ((count ?? 0) + clean.length > a.guest_lists.quota) throw new Error("guestlists.full")
  }
  const { error } = await db().from("guest_entries").insert(clean.map((name) => ({ org_id: orgId, list_id: a.guest_list_id!, name, added_via: "portal", submitted_by: by.slice(0, 200) })))
  if (error) throw new Error("errors.invalid_input")
  await syncTickets(a.guest_list_id)
}

/** Removes a name from their list unless it was already let in. */
export async function removeGuest(orgId: string, a: Access, entryId: string) {
  if (!a.can_guests || !a.guest_list_id) throw new Error("errors.not_allowed")
  const { data: e } = await db().from("guest_entries").select("id, guest_checkins(id)").eq("id", entryId).eq("list_id", a.guest_list_id).eq("org_id", orgId).maybeSingle()
  if (!e || e.guest_checkins.length) throw new Error("errors.not_allowed")
  await db().from("guest_entries").delete().eq("id", entryId)
  await syncTickets(a.guest_list_id)
}

/** How long a promoter's invitation link works: to the end of the day after the event (Berlin); null = over already. */
export function inviteUntil(startsAt: string) {
  const day = new Date(new Date(startsAt).getTime() + 86_400_000).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })
  const until = fromLocalInput(`${day}T23:59`)
  return until && until.getTime() > Date.now() ? until : undefined
}
