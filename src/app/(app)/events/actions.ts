"use server"

import { pickedIds, restoreMany, trashMany } from "@/lib/bulk"
import { revalidatePath } from "next/cache"
import { deliverSoon } from "@/events/worker"
import { getT } from "@/i18n/server"
import { dbError } from "@/i18n/translate"
import { requirePerm } from "@/lib/context"
import { removeImage, replaceImage } from "@/lib/images"
import { fromLocalInput } from "@/lib/time"
import { loadFields, patchCustom, readCustom } from "@/lib/custom-fields"
import type { TablesUpdate } from "@/lib/supabase/types"
import { refreshPublic } from "@/lib/public-cache"
import { back } from "@/lib/url"
import { checkEvent, EVENT_STATUSES, insertEvent } from "./fields"
import { readEventType } from "./type-fields"
import { readEventLinks } from "@/site/blocks"
import { applyToFollowing, scoped, cancelEvents, repeatEvent, repeatNew, retimeEvents } from "./series-server"

const PATH = "/events"
const SETTINGS = "/events/settings"

async function manager() {
  const ctx = await requirePerm("events.manage")
  const t = await getT()
  if (!ctx.modules.has("events")) back(PATH, { error: t("errors.not_allowed") })
  return { ctx, t }
}

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim() || null
// Record id comes in as a hidden field (works without JS and is callable by plain form posts).
const idOf = (fd: FormData) => String(fd.get("id") ?? "")

// Validates the form; returns the row or an errors.* key.
function readEvent(fd: FormData) {
  const starts = fromLocalInput(String(fd.get("starts_at") ?? ""))
  if (!starts) return { error: "errors.invalid_time" }
  const endsRaw = text(fd, "ends_at")
  const ends = endsRaw ? fromLocalInput(endsRaw) : null
  if (endsRaw && !ends) return { error: "errors.invalid_time" }
  const capRaw = text(fd, "capacity")
  const row = {
    title: text(fd, "title") ?? "",
    starts_at: starts.toISOString(),
    ends_at: ends?.toISOString() ?? null,
    location_id: /^[0-9a-f-]{36}$/.test(String(fd.get("location") ?? "")) ? String(fd.get("location")) : null,
    venue_name: text(fd, "venue_name")?.slice(0, 200) ?? null,
    venue_address: text(fd, "venue_address")?.slice(0, 500) ?? null,
    description: text(fd, "description")?.slice(0, 20000) ?? null,
    capacity: capRaw ? Number(capRaw) : null,
    links: readEventLinks([0, 1, 2].map((i) => ({ label: fd.get(`link_label_${i}`), url: fd.get(`link_url_${i}`) }))) as never,
    // Shown on the public page: only when the form has the switches (unticked = off).
    ...(fd.has("display_present") && { listed: fd.get("listed") === "on", show_lineup: fd.get("show_lineup") === "on", show_times: fd.get("show_times") === "on" }),
    // New events: „Gleich veröffentlichen“ (the series' further dates follow it).
    ...(fd.get("publish") === "on" && { status: "published" as const }),
    // Only in the form when the org has event types; otherwise left as it is.
    ...(fd.has("event_type") && { event_type_id: /^[0-9a-f-]{36}$/.test(String(fd.get("event_type"))) ? String(fd.get("event_type")) : null }),
    // Only in the form for people who see the email templates; otherwise left as it is.
    ...(fd.has("email_template") && { email_template_id: /^[0-9a-f-]{36}$/.test(String(fd.get("email_template"))) ? String(fd.get("email_template")) : null }),
  }
  const slug = text(fd, "slug")
  const error = checkEvent(row, slug)
  return error ? { error } : { row, slug }
}

// "„x“ als Ort anlegen" in the Wo field (`location=new`): the place is saved with the address and capacity typed there
// and the event links it. Without the right to add places the event keeps the name only.
async function newPlace<R extends { venue_name: string | null; venue_address: string | null; capacity: number | null; location_id: string | null }>(ctx: Awaited<ReturnType<typeof manager>>["ctx"], fd: FormData, row: R): Promise<R> {
  if (fd.get("location") !== "new" || !row.venue_name) return row
  const { data } = await ctx.supabase.from("locations").insert({ org_id: ctx.org.id, name: row.venue_name, address: row.venue_address, capacity: row.capacity }).select("id").single()
  return data ? { ...row, location_id: data.id } : row
}

// The org's custom fields for events (names "custom.<key>").
async function readEventCustom(ctx: Awaited<ReturnType<typeof manager>>["ctx"], fd: FormData) {
  return readCustom(await loadFields(ctx.supabase, ctx.org.id, "events"), (k) => String(fd.get(`custom.${k}`) ?? ""))
}

export async function createEvent(fd: FormData) {
  const { ctx, t } = await manager()
  const r = readEvent(fd)
  if ("error" in r) back(`${PATH}/new`, { error: t.dynamic(r.error!) })
  const c = await readEventCustom(ctx, fd)
  if ("error" in c) back(`${PATH}/new`, { error: `${c.field}: ${t.dynamic(c.error)}` })
  // A type that is gone or inactive is refused.
  if (r.row!.event_type_id) {
    const { data: type } = await ctx.supabase.from("event_types").select("active").eq("id", r.row!.event_type_id).eq("org_id", ctx.org.id).maybeSingle()
    if (!type?.active) back(`${PATH}/new`, { error: t("errors.invalid_input") })
  }
  const row = await newPlace(ctx, fd, r.row!)
  const res = await insertEvent(ctx.supabase, { ...row, custom: c.custom, org_id: ctx.org.id }, r.slug ?? null)
  if (res.error) back(`${PATH}/new`, { error: res.error.code === "23505" ? t("errors.slug_taken") : dbError(t, res.error) })
  const id = res.data!.id
  // "Wiederholen" on the new form: more dates as one series (the event itself is already stored).
  const rep = await repeatNew(ctx.supabase, ctx.org.id, id, String(fd.get("starts_at")), String(fd.get("every") ?? ""), Number(fd.get("total")), fd.get("publish") === "on")
  refreshPublic(ctx.org.id) // public pages show this
  if ("error" in rep) back(`${PATH}/${id}`, { error: rep.db ? dbError(t, rep.db) : t.dynamic(rep.error) })
  back(`${PATH}/${id}`, { ok: rep.ids.length ? t("eventsPage.series.created", { count: rep.ids.length + 1 }) : t("eventsPage.created") })
}

export async function updateEvent(fd: FormData) {
  const { ctx, t } = await manager()
  const id = idOf(fd)
  const r = readEvent(fd)
  const here = `${PATH}/${id}`
  const retry = `${here}?edit=${id}` // errors keep the edit sheet open
  if ("error" in r) back(retry, { error: t.dynamic(r.error!) })
  const c = await readEventCustom(ctx, fd)
  if ("error" in c) back(retry, { error: `${c.field}: ${t.dynamic(c.error)}` })
  const row = await newPlace(ctx, fd, r.row!)
  if (fd.get("scope") === "following") {
    // Every field of the form (each date keeps its own address slug); times move by the same amount.
    const f = await applyToFollowing(ctx.supabase, ctx.org.id, id, { ...row, custom: c.custom })
    if ("error" in f) back(retry, { error: typeof f.error === "string" ? t("errors.not_allowed") : dbError(t, f.error as never) })
  }
  const { error, count } = await ctx.supabase
    .from("events")
    .update({ ...row, custom: c.custom, ...(r.slug ? { slug: r.slug } : {}) }, { count: "exact" })
    .eq("id", id)
    .eq("org_id", ctx.org.id)
  if (error || !count)
    back(retry, { error: error?.code === "23505" ? t("errors.slug_taken") : error ? dbError(t, error) : t("errors.not_allowed") })
  deliverSoon()
  refreshPublic(ctx.org.id) // public pages show this
  back(here, { ok: t("eventsPage.saved") })
}

const UUID = /^[0-9a-f-]{36}$/
// Fields the event page edits in place; each is checked together with the stored event (checkEvent).
const PATCH_FIELDS = ["title", "starts_at", "ends_at", "venue_name", "venue_address", "location_id", "capacity", "description", "email_template_id", "listed", "show_lineup", "show_times"] as const

/** One property of an event (InlineField / InlineTitle on the event page): validated like the form, only that column saved. */
export async function patchEvent(fd: FormData): Promise<{ error?: string }> {
  const ctx = await requirePerm("events.manage")
  const t = await getT()
  const id = idOf(fd)
  const field = String(fd.get("field") ?? "")
  const value = String(fd.get("value") ?? "").trim()
  if (!UUID.test(id) || !ctx.modules.has("events")) return { error: t("errors.invalid_input") }
  const { data: ev } = await ctx.supabase.from("events").select("title, starts_at, ends_at, capacity, custom").eq("id", id).eq("org_id", ctx.org.id).maybeSingle()
  if (!ev) return { error: t("errors.not_allowed") }
  let update: TablesUpdate<"events">
  if (/^custom\.[a-z0-9_]+$/.test(field)) {
    const c = patchCustom(await loadFields(ctx.supabase, ctx.org.id, "events"), ev.custom, field.slice(7), value)
    if ("error" in c) return { error: `${c.field}: ${t.dynamic(c.error)}` }
    update = { custom: c.custom as TablesUpdate<"events">["custom"] }
  } else if ((PATCH_FIELDS as readonly string[]).includes(field)) {
    const f = field as (typeof PATCH_FIELDS)[number]
    if (f === "starts_at" || f === "ends_at") {
      const at = value ? fromLocalInput(value) : null
      if ((value || f === "starts_at") && !at) return { error: t("errors.invalid_time") }
      update = { [f]: at?.toISOString() ?? null }
    } else if (f === "capacity") update = { capacity: value ? Number(value.replace(/\./g, "")) : null }
    else if (f === "listed" || f === "show_lineup" || f === "show_times") update = { [f]: value !== "false" }
    else if (f === "location_id" && value) {
      // A saved place (or a new one by name: "new:<name>"): the event links it and copies its name, address, capacity.
      const { data: loc } = value.startsWith("new:")
        ? await ctx.supabase.from("locations").insert({ org_id: ctx.org.id, name: value.slice(4).trim().slice(0, 200) }).select("id, name, address, capacity").single()
        : UUID.test(value)
          ? await ctx.supabase.from("locations").select("id, name, address, capacity").eq("id", value).eq("org_id", ctx.org.id).maybeSingle()
          : { data: null }
      if (!loc) return { error: t("errors.invalid_input") }
      update = { location_id: loc.id, venue_name: loc.name, ...(loc.address && { venue_address: loc.address }), ...(loc.capacity && { capacity: loc.capacity }) }
    } else if (f === "location_id" || f === "email_template_id") {
      // Only one of this org's places / templates.
      const { data: own } = value && UUID.test(value) ? await ctx.supabase.from(f === "location_id" ? "locations" : "email_templates").select("id").eq("id", value).eq("org_id", ctx.org.id).maybeSingle() : { data: null }
      if (value && !own) return { error: t("errors.invalid_input") }
      update = { [f]: value || null }
    } else if (f === "title") update = { title: value }
    else update = { [f]: value.slice(0, f === "description" ? 20000 : f === "venue_address" ? 500 : 200) || null }
    const error = checkEvent({ title: ev.title, starts_at: ev.starts_at, ends_at: ev.ends_at, capacity: ev.capacity, ...(update as object) } as Parameters<typeof checkEvent>[0])
    if (error) return { error: t.dynamic(error) }
  } else return { error: t("errors.invalid_input") }
  if (fd.get("scope") === "following") {
    const r = await applyToFollowing(ctx.supabase, ctx.org.id, id, update as Record<string, unknown>, field.startsWith("custom.") ? field.slice(7) : undefined)
    if ("error" in r) return { error: typeof r.error === "string" ? t("errors.not_allowed") : dbError(t, r.error as never) }
  }
  const { error } = await ctx.supabase.from("events").update(update).eq("id", id).eq("org_id", ctx.org.id)
  if (error) return { error: dbError(t, error) }
  deliverSoon()
  refreshPublic(ctx.org.id) // public pages show this
  revalidatePath(`${PATH}/${id}`, "layout")
  return {}
}

export async function setEventStatus(fd: FormData) {
  const { ctx, t } = await manager()
  const id = idOf(fd)
  const status = fd.get("status") as (typeof EVENT_STATUSES)[number]
  // Stay on the event's tab the button was pressed on (Tickets, Gästeliste …).
  const from = String(fd.get("back") ?? "")
  const here = from === `${PATH}/${id}` || from.startsWith(`${PATH}/${id}/`) ? from : `${PATH}/${id}`
  if (!EVENT_STATUSES.includes(status)) back(here, { error: t("errors.invalid_input") })
  if (fd.get("scope") === "following") {
    const r = await applyToFollowing(ctx.supabase, ctx.org.id, id, { status })
    if ("error" in r) back(here, { error: typeof r.error === "string" ? t("errors.not_allowed") : dbError(t, r.error as never) })
  }
  const { error, count } = await ctx.supabase.from("events").update({ status }, { count: "exact" }).eq("id", id).eq("org_id", ctx.org.id)
  if (error || !count) back(here, { error: error ? dbError(t, error) : t("errors.not_allowed") })
  deliverSoon()
  refreshPublic(ctx.org.id) // public pages show this
  back(here, {
    ok: t(status === "published" ? "eventsPage.published" : status === "draft" ? "eventsPage.unpublished" : "eventsPage.cancelledOk"),
  })
}

export async function trashEvent(fd: FormData) {
  const { ctx, t } = await manager()
  const id = idOf(fd)
  // „Dieses und alle folgenden“ on a series date: the later dates go to the trash too.
  const ids = fd.get("scope") === "following" ? ((await scoped(ctx.supabase, ctx.org.id, id, true)) ?? []).map((r) => r.id) : [id]
  const results = await Promise.all(ids.map((x) => ctx.supabase.rpc("soft_delete", { p_table: "public.events", p_id: x })))
  const error = results.find((r) => r.error)?.error
  if (error) back(`${PATH}/${id}`, { error: dbError(t, error) })
  refreshPublic(ctx.org.id) // public pages show this
  back(PATH, { ok: t("eventsPage.trashed") })
}

export async function restoreEvent(fd: FormData) {
  const { ctx, t } = await manager()
  const id = idOf(fd)
  const { error } = await ctx.supabase.rpc("restore_deleted", { p_table: "public.events", p_id: id })
  // A live event took the address meanwhile → unique violation.
  if (error) back(`${PATH}/${id}`, { error: error.code === "23505" ? t("errors.slug_taken") : dbError(t, error) })
  refreshPublic(ctx.org.id) // public pages show this
  back(`${PATH}/${id}`, { ok: t("eventsPage.restored") })
}

export async function updateEventImage(fd: FormData) {
  const { ctx, t } = await manager()
  const id = idOf(fd)
  const here = `${PATH}/${id}`
  const { data: ev } = await ctx.supabase.from("events").select("image_path").eq("id", id).eq("org_id", ctx.org.id).maybeSingle()
  if (!ev) back(here, { error: t("errors.not_allowed") })
  let image_path: string | null = null
  // Copies of an event share its picture: the file goes only when no other event uses it.
  const { count: shared } = ev.image_path ? await ctx.supabase.from("events").select("id", { count: "exact", head: true }).eq("org_id", ctx.org.id).eq("image_path", ev.image_path).neq("id", id) : { count: 0 }
  const previous = shared ? null : ev.image_path
  if (fd.get("remove") === "1") await removeImage(ctx.supabase, previous)
  else {
    const res = await replaceImage(ctx.supabase, `orgs/${ctx.org.id}/events/${id}`, fd.get("file"), previous)
    if ("error" in res) back(here, { error: t.dynamic(`errors.${res.error}`) })
    image_path = res.path!
  }
  const { error } = await ctx.supabase.from("events").update({ image_path }).eq("id", id)
  if (error) back(here, { error: dbError(t, error) })
  revalidatePath(PATH)
  refreshPublic(ctx.org.id) // public pages show this
  back(here, { ok: t("eventsPage.saved") })
}

// Duplicate (one date) or repeat (a series) from the event page's sheet ?new=repeat.
export async function repeatEventAction(fd: FormData) {
  const { ctx, t } = await manager()
  const id = idOf(fd)
  const here = `${PATH}/${id}`
  const r = await repeatEvent(ctx.supabase, ctx.org.id, id, { first: String(fd.get("first") ?? ""), every: String(fd.get("every") ?? ""), count: Number(fd.get("count")), publish: fd.get("publish") === "on", copy: fd.has("copy_present") ? fd.getAll("copy").map(String) : undefined })
  if ("error" in r) back(`${here}?new=repeat`, { error: r.db ? dbError(t, r.db) : t.dynamic(r.error) })
  refreshPublic(ctx.org.id)
  // One copy: open it to adjust; a series: stay here, the series section lists the dates.
  if (r.ids.length === 1) back(`${PATH}/${r.ids[0]}?edit=${r.ids[0]}`, { ok: t("eventsPage.series.copied") })
  back(here, { ok: t("eventsPage.series.created", { count: r.ids.length }) })
}

// Series section: new time of day / cancel, for this date or this and all following (?edit=time, ?edit=cancel).
export async function retimeEventAction(fd: FormData) {
  const { ctx, t } = await manager()
  const id = idOf(fd)
  const r = await retimeEvents(ctx.supabase, ctx.org.id, id, { following: fd.get("scope") === "following", start: String(fd.get("start") ?? ""), end: String(fd.get("end") ?? "") || null })
  if ("error" in r) back(`${PATH}/${id}?edit=time`, { error: r.db ? dbError(t, r.db) : t.dynamic(r.error) })
  deliverSoon()
  refreshPublic(ctx.org.id)
  back(`${PATH}/${id}`, { ok: t("eventsPage.series.retimed", { count: r.count }) })
}

export async function cancelEventsAction(fd: FormData) {
  const { ctx, t } = await manager()
  const id = idOf(fd)
  const r = await cancelEvents(ctx.supabase, ctx.org.id, id, fd.get("scope") === "following")
  if ("error" in r) back(`${PATH}/${id}?edit=cancel`, { error: r.db ? dbError(t, r.db) : t.dynamic(r.error) })
  deliverSoon()
  refreshPublic(ctx.org.id)
  back(`${PATH}/${id}`, { ok: t("eventsPage.series.cancelled", { count: r.count }) })
}

/** Bulk bar on the list: publish the ticked drafts (cancelled ones stay cancelled). */
export async function bulkPublishEvents(fd: FormData) {
  const { ctx, t } = await manager()
  const ids = pickedIds(fd)
  const { error, count } = ids.length ? await ctx.supabase.from("events").update({ status: "published" }, { count: "exact" }).in("id", ids).eq("org_id", ctx.org.id).eq("status", "draft") : { error: null, count: 0 }
  deliverSoon()
  refreshPublic(ctx.org.id)
  back(PATH, error ? { error: dbError(t, error) } : { ok: t("eventsPage.publishedMany", { count: count ?? 0 }) })
}

/** Bulk bar on the list: cancel the ticked events (status cancelled: public, marked cancelled, no entry). */
export async function bulkCancelEvents(fd: FormData) {
  const { ctx, t } = await manager()
  const ids = pickedIds(fd)
  const { error, count } = ids.length ? await ctx.supabase.from("events").update({ status: "cancelled" }, { count: "exact" }).in("id", ids).eq("org_id", ctx.org.id) : { error: null, count: 0 }
  deliverSoon()
  refreshPublic(ctx.org.id)
  back(PATH, error ? { error: dbError(t, error) } : { ok: t("eventsPage.series.cancelled", { count: count ?? 0 }) })
}

/** Bulk bar on the list: move the ticked events to the trash. */
export async function bulkTrashEvents(fd: FormData) {
  const { ctx, t } = await manager()
  const ids = pickedIds(fd)
  const error = ids.length ? await trashMany(ctx, "public.events", ids) : null
  refreshPublic(ctx.org.id)
  back(PATH, error ? { error: dbError(t, error) } : { ok: t("common.bulkTrashed", { count: ids.length }) })
}

// Settings → Event-Typen.
export async function saveEventType(fd: FormData) {
  const { ctx, t } = await manager()
  const id = String(fd.get("id") ?? "")
  const r = readEventType({ name: fd.get("name"), color: fd.get("color"), active: fd.has("active") ? fd.getAll("active").includes("on") : true })
  if ("error" in r) back(SETTINGS, { error: t.dynamic(r.error) })
  const { error } = id
    ? await ctx.supabase.from("event_types").update(r.row).eq("id", id).eq("org_id", ctx.org.id)
    : await ctx.supabase.from("event_types").insert({ ...r.row, org_id: ctx.org.id })
  if (error) back(SETTINGS, { error: dbError(t, error) })
  back(SETTINGS, { ok: t("eventTypes.saved") })
}

export async function deleteEventType(fd: FormData) {
  const { ctx, t } = await manager()
  const { error } = await ctx.supabase.from("event_types").delete().eq("id", String(fd.get("id") ?? "")).eq("org_id", ctx.org.id)
  // Still used by an event (a trashed one too) or counted by a membership type → foreign key violation: deactivate instead.
  if (error) back(SETTINGS, { error: error.code === "23503" ? t("eventTypes.inUse") : dbError(t, error) })
  back(SETTINGS, { ok: t("eventTypes.deleted") })
}

/** Bulk bar in the trash: restore the ticked events. */
export async function bulkRestoreEvents(fd: FormData) {
  const { ctx, t } = await manager()
  const ids = pickedIds(fd)
  const error = ids.length ? await restoreMany(ctx, "public.events", ids) : null
  refreshPublic(ctx.org.id)
  back(`${PATH}?trash=1`, error ? { error: error.code === "23505" ? t("errors.slug_taken") : dbError(t, error) } : { ok: t("common.bulkRestored", { count: ids.length }) })
}
