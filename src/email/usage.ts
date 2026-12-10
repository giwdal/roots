// Where an email template is used (pure, tested): workflow send steps, forms (double opt-in / thank-you mail), shop
// buyer mails, events, and the org's default. The template page lists it; deleting is blocked while anything uses it.
import { confirmOf } from "../forms/confirm.ts"

export type Usage =
  | { kind: "workflow"; id: string; name: string; active: boolean; node: string }
  | { kind: "form"; id: string; name: string; field: "confirm" | "reply" }
  | { kind: "shop"; mailKind: string }
  | { kind: "event"; id: string; name: string }
  | { kind: "default" }

type Node = { id: string; type: string; data?: Record<string, unknown> }
export type UsageRows = {
  workflows: { id: string; name: string; active: boolean; deleted_at: string | null; graph: unknown }[]
  forms: { id: string; title: string; deleted_at: string | null; settings: unknown }[]
  /** shop_settings.mails: { [kind]: { template_id?, off? } } */
  shop: unknown
  events: { id: string; title: string; email_template_id: string | null; deleted_at: string | null }[]
  isDefault: boolean
}

export const confirmFormName = (usage: Usage[]) => usage.flatMap((u) => (u.kind === "form" && u.field === "confirm" ? [u.name] : []))[0]

export function usageOf(templateId: string, rows: UsageRows): Usage[] {
  const out: Usage[] = []
  for (const w of rows.workflows) {
    if (w.deleted_at) continue
    const node = ((w.graph as { nodes?: Node[] } | null)?.nodes ?? []).find((n) => n.type === "send_email" && n.data?.template_id === templateId)
    if (node) out.push({ kind: "workflow", id: w.id, name: w.name, active: w.active, node: node.id })
  }
  for (const f of rows.forms) {
    if (f.deleted_at) continue
    const c = confirmOf(f.settings)
    if (c && "template_id" in c && c.template_id === templateId) out.push({ kind: "form", id: f.id, name: f.title, field: "confirm" })
    if ((f.settings as { reply_template_id?: string } | null)?.reply_template_id === templateId) out.push({ kind: "form", id: f.id, name: f.title, field: "reply" })
  }
  for (const [mailKind, conf] of Object.entries((rows.shop ?? {}) as Record<string, { template_id?: string } | null>))
    if (conf?.template_id === templateId) out.push({ kind: "shop", mailKind })
  for (const e of rows.events) if (!e.deleted_at && e.email_template_id === templateId) out.push({ kind: "event", id: e.id, name: e.title })
  if (rows.isDefault) out.push({ kind: "default" })
  return out
}
