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
import { checkEvent, createEventOfType, EVENT_STATUSES } from "./fields"
import { readEventType } from "./type-fields"
import { readEventLinks } from "@/site/blocks"
import { cancelEvents, repeatEvent, repeatNew, retimeEvents } from "./series-server"
import { createTypeTemplate as makeTemplate } from "./type-server"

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
    // Only in the form when the org has event types; otherwise left as it is.
    ...(fd.has("event_type") && { event_type_id: /^[0-9a-f-]{36}$/.test(String(fd.get("event_type"))) ? String(fd.get("event_type")) : null }),
    // Only in the form for people who see the email templates; otherwise left as it is.
    ...(fd.has("email_template") && { email_template_id: /^[0-9a-f-]{36}$/.test(String(fd.get("email_template"))) ? String(fd.get("email_template")) : null }),
  }
  const slug = text(fd, "slug")
  const error = checkEvent(row, slug)
  return error ? { error } : { row, slug }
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
  // A type that is gone or inactive is refused; its template (if any) is copied into the new event.
  let template: string | null = null
  if (r.row!.event_type_id) {
    const { data: type } = await ctx.supabase.from("event_types").select("active, template_event_id").eq("id", r.row!.event_type_id).eq("org_id", ctx.org.id).maybeSingle()
    if (!type?.active) back(`${PATH}/new`, { error: t("errors.invalid_input") })
    template = type!.template_event_id
  }
  // With a template an empty end keeps the template's length (copy_event moves its end along); everything else posted wins.
  const row = { ...r.row!, ...(template && !r.row!.ends_at ? { ends_at: undefined } : {}) }
  const res = await createEventOfType(ctx.supabase, { ...row, custom: c.custom, org_id: ctx.org.id }, r.slug ?? null, template)
  if (res.error) back(`${PATH}/new`, { error: res.error.code === "23505" ? t("errors.slug_taken") : dbError(t, res.error) })
  const id = res.data!.id
  // "Wiederholen" on the new form: more dates as one series (the event itself is already stored).
  const rep = await repeatNew(ctx.supabase, ctx.org.id, id, String(fd.get("starts_at")), String(fd.get("every") ?? ""), Number(fd.get("total")))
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
  const { error, count } = await ctx.supabase
    .from("events")
    .update({ ...r.row!, custom: c.custom, ...(r.slug ? { slug: r.slug } : {}) }, { count: "exact" })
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
const PATCH_FIELDS = ["title", "starts_at", "ends_at", "venue_name", "venue_address", "location_id", "capacity", "description", "email_template_id"] as const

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
    else if (f === "location_id" || f === "email_template_id") {
      // Only one of this org's places / templates.
      const { data: own } = value && UUID.test(value) ? await ctx.supabase.from(f === "location_id" ? "locations" : "email_templates").select("id").eq("id", value).eq("org_id", ctx.org.id).maybeSingle() : { data: null }
      if (value && !own) return { error: t("errors.invalid_input") }
      update = { [f]: value || null }
    } else if (f === "title") update = { title: value }
    else update = { [f]: value.slice(0, f === "description" ? 20000 : f === "venue_address" ? 500 : 200) || null }
    const error = checkEvent({ title: ev.title, starts_at: ev.starts_at, ends_at: ev.ends_at, capacity: ev.capacity, ...(update as object) } as Parameters<typeof checkEvent>[0])
    if (error) return { error: t.dynamic(error) }
  } else return { error: t("errors.invalid_input") }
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
  const { error, count } = await ctx.supabase.from("events").update({ status }, { count: "exact" }).eq("id", id).eq("org_id", ctx.org.id)
  // 23514: a type's template stays a draft
  if (error || !count) back(here, { error: error?.code === "23514" ? t("eventTypes.templateDraft") : error ? dbError(t, error) : t("errors.not_allowed") })
  deliverSoon()
  refreshPublic(ctx.org.id) // public pages show this
  back(here, {
    ok: t(status === "published" ? "eventsPage.published" : status === "draft" ? "eventsPage.unpublished" : "eventsPage.cancelledOk"),
  })
}

export async function trashEvent(fd: FormData) {
  const { ctx, t } = await manager()
  const id = idOf(fd)
  const { error } = await ctx.supabase.rpc("soft_delete", { p_table: "public.events", p_id: id })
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
  const r = await repeatEvent(ctx.supabase, ctx.org.id, id, { first: String(fd.get("first") ?? ""), every: String(fd.get("every") ?? ""), count: Number(fd.get("count")), publish: fd.get("publish") === "on" })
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

/** Template picker on an event type: the org's events by title (no templates), upcoming first, else the latest (≤ 20). */
export async function searchEvents(q: string) {
  const { ctx, t } = await manager()
  const clean = q.replace(/[%,()*]/g, "").trim()
  let query = ctx.supabase.from("events").select("id, title, starts_at").eq("org_id", ctx.org.id).is("deleted_at", null).eq("is_template", false).order("starts_at", { ascending: false }).limit(20)
  if (clean) query = query.ilike("title", `%${clean}%`)
  const { data } = await query
  return (data ?? []).map((e) => ({ id: e.id, label: e.title, detail: t.date(e.starts_at, { dateStyle: "medium" }) }))
}

// Settings → Event-Typen.
export async function saveEventType(fd: FormData) {
  const { ctx, t } = await manager()
  const id = String(fd.get("id") ?? "")
  const r = readEventType({
    name: fd.get("name"),
    color: fd.get("color"),
    active: fd.has("active") ? fd.getAll("active").includes("on") : true,
    template_event_id: fd.get("template_event"),
    repeat_every: fd.get("repeat_every"),
    repeat_count: fd.get("repeat_count"),
  })
  const retry = id ? `${SETTINGS}?edit=${id}` : `${SETTINGS}?new=type`
  if ("error" in r) back(retry, { error: t.dynamic(r.error) })
  const { error } = id
    ? await ctx.supabase.from("event_types").update(r.row).eq("id", id).eq("org_id", ctx.org.id)
    : await ctx.supabase.from("event_types").insert({ ...r.row, org_id: ctx.org.id })
  // 23503: the template is not an event of this org
  if (error) back(retry, { error: error.code === "23503" ? t("errors.invalid_input") : dbError(t, error) })
  back(SETTINGS, { ok: t("eventTypes.saved") })
}

/** Event type sheet → "Vorlage anlegen": opens the type's template event (made if needed). */
export async function createTypeTemplate(fd: FormData) {
  const { ctx, t } = await manager()
  const id = idOf(fd)
  const r = await makeTemplate(ctx.supabase, ctx.org.id, id)
  if ("error" in r) back(`${SETTINGS}?edit=${id}`, { error: r.db ? dbError(t, r.db) : t.dynamic(r.error) })
  back(`${PATH}/${r.id}`, { ok: t("eventTypes.templateCreated") })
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
