// Which subject/body/format a queued send renders. Pure (tested).
type Content = { subject: string; body: string; format: string }
type Node = { id: string; data: { subject?: string; body?: string; template_id?: string } }

/** null = nothing to send (campaign/workflow/automation gone or off), "missing" = the node's template is gone. */
export function sendSource(
  s: { org_id: string; campaign_id?: string | null; workflow_id?: string | null; workflow_node?: string | null; automation_id?: string | null },
  rows: {
    campaigns?: (Content & { id: string; deleted_at: string | null })[] | null
    automations?: (Content & { id: string; active: boolean })[] | null
    workflows?: { id: string; graph: unknown; deleted_at: string | null }[] | null
    templates?: (Content & { id: string; org_id: string })[] | null
  },
): Content | "missing" | null {
  if (s.campaign_id) return rows.campaigns?.find((c) => c.id === s.campaign_id && !c.deleted_at) ?? null
  if (s.workflow_id) {
    const g = rows.workflows?.find((w) => w.id === s.workflow_id && !w.deleted_at)?.graph as { nodes?: Node[] } | undefined
    const d = g?.nodes?.find((n) => n.id === s.workflow_node)?.data
    if (!d) return null
    if (d.template_id) {
      const t = rows.templates?.find((t) => t.id === d.template_id && t.org_id === s.org_id)
      return t ? { subject: t.subject, body: t.body, format: t.format } : "missing"
    }
    return { subject: d.subject ?? "", body: d.body ?? "", format: "rich" }
  }
  return rows.automations?.find((a) => a.id === s.automation_id && a.active) ?? null
}
