import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/lib/supabase/types"
import { confirmFormName, usageOf, type Usage } from "./usage"

/**
 * Where each of the org's templates is used, in one round. With the person's client it shows what they may see; the
 * delete/save checks pass the service role (filtered by org) so a reference they can't see still counts.
 */
export async function templateUsage(db: SupabaseClient<Database>, orgId: string): Promise<Map<string, Usage[]>> {
  const [templates, workflows, forms, shop, events] = await Promise.all([
    db.from("email_templates").select("id, is_default").eq("org_id", orgId),
    db.from("workflows").select("id, name, active, deleted_at, graph").eq("org_id", orgId).is("deleted_at", null),
    db.from("forms").select("id, title, deleted_at, settings").eq("org_id", orgId).is("deleted_at", null),
    db.from("shop_settings").select("mails").eq("org_id", orgId).maybeSingle(),
    db.from("events").select("id, title, email_template_id, deleted_at").eq("org_id", orgId).is("deleted_at", null).not("email_template_id", "is", null),
  ])
  const rows = { workflows: workflows.data ?? [], forms: forms.data ?? [], shop: shop.data?.mails ?? null, events: events.data ?? [] }
  return new Map((templates.data ?? []).map((x) => [x.id, usageOf(x.id, { ...rows, isDefault: x.is_default })]))
}

/** Name of the form that sends this template as its double opt-in mail (it must keep a confirm link), if any. */
export async function confirmFormOf(db: SupabaseClient<Database>, orgId: string, templateId: string) {
  return confirmFormName((await templateUsage(db, orgId)).get(templateId) ?? [])
}
