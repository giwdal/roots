// An event type's own template: a draft event marked is_template (never published, hidden from lists, calendar,
// search and GET /events), edited with the normal event pages. Shared by the App's action and the key API.
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/lib/supabase/types"
import { fromLocalInput, toLocalInput } from "@/lib/time"
import { insertEvent } from "./fields"
import { templateSlug } from "./type-fields"

type Db = SupabaseClient<Database>

/** The type's template event: the linked live one, else a live template of this type, else a new one (tomorrow 20:00). */
export async function createTypeTemplate(db: Db, orgId: string, typeId: string): Promise<{ id: string } | { error: string; db?: PostgrestError }> {
  const { data: type } = await db.from("event_types").select("id, name, template_event_id").eq("id", typeId).eq("org_id", orgId).maybeSingle()
  if (!type) return { error: "errors.not_allowed" }
  // Reuse a live template (linked, or one made earlier and unlinked in the picker) instead of piling up hidden drafts.
  const { data: live } = await db
    .from("events")
    .select("id, is_template")
    .eq("org_id", orgId)
    .is("deleted_at", null)
    .or(`id.eq.${type.template_event_id ?? "00000000-0000-0000-0000-000000000000"},and(event_type_id.eq.${type.id},is_template.eq.true)`)
    .order("is_template")
    .limit(1)
    .maybeSingle()
  let id = live?.id
  if (!id) {
    const tomorrow = toLocalInput(new Date(Date.now() + 86_400_000).toISOString()).slice(0, 10)
    const res = await insertEvent(db, { org_id: orgId, title: type.name, starts_at: fromLocalInput(`${tomorrow}T20:00`)!.toISOString(), status: "draft", is_template: true, event_type_id: type.id }, templateSlug())
    if (res.error) return { error: "db", db: res.error }
    id = res.data.id
  }
  if (id !== type.template_event_id) {
    const { error } = await db.from("event_types").update({ template_event_id: id }).eq("id", type.id).eq("org_id", orgId)
    if (error) return { error: "db", db: error }
  }
  return { id }
}
