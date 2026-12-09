// Duplicate / repeat an event and change a series from one date on: shared by the App's actions and the key API.
import type { SupabaseClient } from "@supabase/supabase-js"
import { fromLocalInput, toLocalInput } from "@/lib/time"
import type { Database } from "@/lib/supabase/types"
import { atTime, EVERY, MAX_DATES, nextStarts, type Every, COPY_PARTS } from "./series"

type Db = SupabaseClient<Database>
type Fail = { error: string; db?: { code?: string; message: string } }
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

/** Copies: `first` (local "YYYY-MM-DDTHH:MM") and, with `every`, `count - 1` more dates as one series. */
export async function repeatEvent(db: Db, orgId: string, id: string, input: { first: string; every?: string | null; count?: number; publish?: boolean; copy?: string[] }): Promise<Fail | { ids: string[] }> {
  const every = EVERY.find((e) => e === input.every) as Every | undefined
  if (!fromLocalInput(input.first)) return { error: "errors.invalid_time" }
  const locals = [input.first, ...(every ? nextStarts(input.first, every, Math.min(MAX_DATES, Math.max(1, input.count ?? 1)) - 1) : [])]
  const { data: ev } = await db.from("events").select("series_id").eq("id", id).eq("org_id", orgId).is("deleted_at", null).maybeSingle()
  if (!ev) return { error: "errors.not_allowed" }
  const { data, error } = await db.rpc("copy_event", {
    p_event: id,
    p_starts: locals.map((l) => fromLocalInput(l)!.toISOString()),
    p_series: every ? (ev.series_id ?? crypto.randomUUID()) : undefined,
    p_status: input.publish ? "published" : "draft",
    ...(input.copy && { p_copy: input.copy.filter((c) => (COPY_PARTS as readonly string[]).includes(c)) }),
  })
  return error ? { error: "db", db: error } : { ids: data ?? [] }
}

/** Right after creating an event: `total` dates in all (the new event + `total - 1` copies) as one series. No `every` = nothing. */
export async function repeatNew(db: Db, orgId: string, id: string, startsLocal: string, every: string | null | undefined, total: number, publish = false): Promise<Fail | { ids: string[] }> {
  const e = EVERY.find((x) => x === every)
  const n = Math.min(MAX_DATES, Math.floor(total) || 1)
  if (!e || n < 2) return { ids: [] }
  return repeatEvent(db, orgId, id, { first: nextStarts(startsLocal, e, 1)[0], every: e, count: n - 1, publish })
}

// This date, or this one and every later date of its series.
export async function scoped(db: Db, orgId: string, id: string, following: boolean) {
  const { data: ev } = await db.from("events").select("id, series_id, starts_at, ends_at, custom").eq("id", id).eq("org_id", orgId).is("deleted_at", null).maybeSingle()
  if (!ev) return null
  if (!following || !ev.series_id) return [ev]
  const { data } = await db.from("events").select("id, series_id, starts_at, ends_at, custom").eq("org_id", orgId).eq("series_id", ev.series_id).gte("starts_at", ev.starts_at).is("deleted_at", null)
  return data ?? [ev]
}

type Row = { id: string; starts_at: string; ends_at: string | null; custom: unknown }
const shift = (at: string, ms: number) => new Date(new Date(at).getTime() + ms).toISOString()

/**
 * „Dieses und alle folgenden“ for any change of one date: the later dates of its series get the same `update`
 * (call it before saving this date, it reads the stored times). New times move each date by the same amount
 * (19:00 → 20:00 stays on every date's own day); `customKey` changes only that one custom field on each.
 */
export async function applyToFollowing(db: Db, orgId: string, id: string, update: Record<string, unknown>, customKey?: string): Promise<{ error: unknown } | { count: number }> {
  const rows = (await scoped(db, orgId, id, true)) as Row[] | null
  if (!rows) return { error: "not_allowed" }
  const self = rows.find((r) => r.id === id)!
  const others = rows.filter((r) => r.id !== id)
  const { starts_at, ends_at, custom, ...rest } = update
  const startMs = typeof starts_at === "string" ? new Date(starts_at).getTime() - new Date(self.starts_at).getTime() : 0
  const results = await Promise.all(
    others.map((r) => {
      const row: Record<string, unknown> = { ...rest }
      if (starts_at !== undefined) row.starts_at = shift(r.starts_at, startMs)
      if (ends_at !== undefined) {
        // The end keeps its distance to this date's start.
        const newStart = typeof row.starts_at === "string" ? row.starts_at : r.starts_at
        row.ends_at = typeof ends_at === "string" ? shift(newStart, new Date(ends_at).getTime() - new Date(typeof starts_at === "string" ? starts_at : self.starts_at).getTime()) : null
      } else if (starts_at !== undefined && r.ends_at) row.ends_at = shift(r.ends_at, startMs)
      if (custom !== undefined) row.custom = customKey ? { ...((r.custom as object) ?? {}), [customKey]: (custom as Record<string, unknown>)[customKey] } : custom
      return db.from("events").update(row as never).eq("id", r.id).eq("org_id", orgId)
    }),
  )
  const failed = results.find((x) => x.error)?.error
  return failed ? { error: failed } : { count: rows.length }
}

/** New start (and optional end) time of day, keeping each date; without an end the length stays. */
export async function retimeEvents(db: Db, orgId: string, id: string, input: { following: boolean; start: string; end?: string | null }): Promise<Fail | { count: number }> {
  if (!TIME.test(input.start) || (input.end && !TIME.test(input.end))) return { error: "errors.invalid_time" }
  const rows = await scoped(db, orgId, id, input.following)
  if (!rows) return { error: "errors.not_allowed" }
  const results = await Promise.all(
    rows.map((r) => {
      const local = toLocalInput(r.starts_at)
      const starts = fromLocalInput(atTime(local, input.start))!
      let ends: Date | null = r.ends_at ? new Date(starts.getTime() + (new Date(r.ends_at).getTime() - new Date(r.starts_at).getTime())) : null
      if (input.end) {
        ends = fromLocalInput(atTime(local, input.end))!
        if (ends <= starts) ends = new Date(ends.getTime() + 86_400_000) // ends after midnight
      }
      return db.from("events").update({ starts_at: starts.toISOString(), ends_at: ends?.toISOString() ?? null }).eq("id", r.id).eq("org_id", orgId)
    }),
  )
  const failed = results.find((x) => x.error)?.error
  return failed ? { error: "db", db: failed } : { count: rows.length }
}

/** Cancels this date, or this and every later date of the series (status cancelled: public, marked cancelled). */
export async function cancelEvents(db: Db, orgId: string, id: string, following: boolean): Promise<Fail | { count: number }> {
  const rows = await scoped(db, orgId, id, following)
  if (!rows) return { error: "errors.not_allowed" }
  const { error, count } = await db.from("events").update({ status: "cancelled" }, { count: "exact" }).in("id", rows.map((r) => r.id)).eq("org_id", orgId)
  return error ? { error: "db", db: error } : { count: count ?? 0 }
}
