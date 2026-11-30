// Event fields: the rules the App form and the API share, plus the insert with its automatic address.
import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database, TablesInsert } from "@/lib/supabase/types"
import { slugify } from "./slug.ts" // with .ts so node --test can load this file too

export const EVENT_STATUSES = ["draft", "published", "cancelled"] as const
export const TICKET_NAMES = ["off", "optional", "required"] as const
export const EVENT_SLUG = /^[a-z0-9][a-z0-9-]{0,78}[a-z0-9]$/

type EventFields = { title: string | null; starts_at: string; ends_at: string | null; capacity: number | null }

/** Returns an errors.* key, or null when the event is valid. Times are ISO strings. */
export function checkEvent(e: EventFields, slug?: string | null) {
  if (!e.title || e.title.length > 200) return "errors.invalid_input"
  if (e.ends_at && Date.parse(e.ends_at) <= Date.parse(e.starts_at)) return "errors.end_before_start"
  if (e.capacity !== null && !(Number.isInteger(e.capacity) && e.capacity > 0)) return "errors.invalid_input"
  if (slug && !EVENT_SLUG.test(slug)) return "errors.invalid_input"
  return null
}

/** Insert an event. Without a slug the title gives one; if that's taken (same title), a short suffix is added once. */
export async function insertEvent(db: SupabaseClient<Database>, row: Omit<TablesInsert<"events">, "slug">, slug: string | null) {
  const insert = (s: string) => db.from("events").insert({ ...row, slug: s }).select("*").single()
  let res = await insert(slug ?? slugify(row.title))
  if (res.error?.code === "23505" && !slug) res = await insert(`${slugify(row.title).slice(0, 74)}-${crypto.randomUUID().slice(0, 4)}`)
  return res
}

/** The keys that are set: `undefined` = "not given" (the template's value stays), `null` is a value. */
export function pickDefined<T extends object>(row: T): Partial<T> {
  return Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined)) as Partial<T>
}

/**
 * A new event, or with a live template a copy of it (copy_event: settings, ticket types, guest lists, image, door) that
 * the given values then overwrite. The copy is a draft, never in the template's series, and never a template itself.
 */
export async function createEventOfType(db: SupabaseClient<Database>, row: Omit<TablesInsert<"events">, "slug">, slug: string | null, templateId: string | null) {
  const { data: tpl } = templateId
    ? await db.from("events").select("id").eq("id", templateId).eq("org_id", row.org_id).is("deleted_at", null).maybeSingle()
    : { data: null }
  if (!tpl) return insertEvent(db, row, slug) // no template, or it is in the trash: a plain new event
  const { data: ids, error } = await db.rpc("copy_event", { p_event: tpl.id, p_starts: [row.starts_at] })
  if (error || !ids?.[0]) return { data: null, error: error ?? { code: "", message: "copy_failed", details: "", hint: "", name: "PostgrestError" } }
  const update = (s: string) => db.from("events").update({ ...pickDefined(row), series_id: null, slug: s }).eq("id", ids[0]).select("*").single()
  let res = await update(slug ?? slugify(row.title))
  if (res.error?.code === "23505" && !slug) res = await update(`${slugify(row.title).slice(0, 74)}-${crypto.randomUUID().slice(0, 4)}`)
  if (res.error) await db.rpc("soft_delete", { p_table: "public.events", p_id: ids[0] }) // e.g. a taken slug: no half-made copy stays
  return res
}
