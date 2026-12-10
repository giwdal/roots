// Hourly, idempotent move of old email automations and own shop texts into templates + workflows.
// Never throws: a failing automation / org is logged and the rest goes on (retried next hour).
import { orgT } from "@/i18n/server"
import { createAdminClient } from "@/lib/supabase/admin"
import type { Json } from "@/lib/supabase/types"
import { builtInTemplate } from "./event-mail"
import { automationGraph, shopTemplates } from "./migrate"

export async function migrateMails() {
  const db = createAdminClient()
  const report: string[] = []
  let automations = 0
  let shop = 0

  const { data: rows } = await db.from("email_automations").select("id, org_id, name, event_type, delay_minutes, subject, body, format, active").is("migrated_at", null).order("created_at").limit(200)
  for (const a of rows ?? []) {
    try {
      const templateId = crypto.randomUUID()
      const { graph, node } = automationGraph(a, templateId)
      const template = { id: templateId, name: a.name, subject: a.subject, body: a.body, format: a.format }
      const { data: wf, error } = await db.rpc("migrate_email_automation", { p_automation: a.id, p_template: template, p_graph: graph as unknown as Json, p_node: node })
      if (error) throw error
      if (!wf) { report.push(`${a.org_id}: "${a.name}" skipped (automations module off)`); continue }
      automations++
      report.push(`${a.org_id}: "${a.name}" → workflow ${wf}, template ${templateId}, active ${a.active ? "yes" : "no"}`)
    } catch (e) {
      console.error("migrateMails automation", a.id, e)
    }
  }

  const { data: settings } = await db.from("shop_settings").select("org_id, mails")
  for (const s of settings ?? []) {
    const mails = (s.mails ?? {}) as Record<string, { off?: boolean; message?: string; template_id?: string } | null>
    if (!Object.values(mails).some((m) => m && typeof m === "object" && m.message)) continue
    try {
      const t = await orgT(s.org_id)
      const { data: def, error: frameError } = await db.from("email_templates").select("subject, body, format").eq("org_id", s.org_id).eq("is_default", true).maybeSingle()
      if (frameError) throw frameError // retried next run; never fall back to the built-in frame by mistake
      const clean = Object.fromEntries(Object.entries(mails).filter(([, m]) => m && typeof m === "object")) as Record<string, { off?: boolean; message?: string; template_id?: string }>
      const r = shopTemplates(clean, def ?? builtInTemplate(t), (k) => t.dynamic(`store.mailKinds.${k}`), () => crypto.randomUUID())
      const { data: n, error } = await db.rpc("migrate_shop_mails", { p_org: s.org_id, p_templates: r.templates, p_mails: r.mails })
      if (error) throw error
      shop += n ?? 0
      for (const x of r.templates) report.push(`${s.org_id}: shop text → template "${x.name}" (${x.id})`)
    } catch (e) {
      console.error("migrateMails shop", s.org_id, e)
    }
  }

  if (report.length) console.log("migrateMails:\n" + report.join("\n"))
  return { automations, shopTemplates: shop, report }
}
