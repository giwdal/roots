// Pure part of the move of old email automations + own shop texts into templates (see migrate-server.ts).
import { layout, type Graph } from "../automations/graph.ts"

type Conf = { off?: boolean; message?: string; template_id?: string }
type Frame = { subject: string; body: string; format: string }

/** A delay in minutes as a wait step; the amount is at most 100 000, so huge ones are rounded up to hours. */
export function waitFor(minutes: number): { mode: "for"; amount: number; unit: "minutes" | "hours" | "days" } {
  if (minutes % 1440 === 0) return { mode: "for", amount: minutes / 1440, unit: "days" }
  if (minutes % 60 === 0) return { mode: "for", amount: minutes / 60, unit: "hours" }
  if (minutes <= 100_000) return { mode: "for", amount: minutes, unit: "minutes" }
  return { mode: "for", amount: Math.ceil(minutes / 60), unit: "hours" }
}

/** Trigger → (wait) → send the template; `node` is the send step (where waiting mails are re-pointed). */
export function automationGraph(a: { event_type: string; delay_minutes: number }, templateId: string): { graph: Graph; node: string } {
  const nodes: { id: string; type: "trigger" | "wait" | "send_email"; data: Record<string, unknown> }[] = [{ id: "trigger", type: "trigger", data: { event: a.event_type } }]
  if (a.delay_minutes > 0) nodes.push({ id: "wait", type: "wait", data: waitFor(a.delay_minutes) })
  nodes.push({ id: "send", type: "send_email", data: { to: "{email}", template_id: templateId, subject: "", body: "" } })
  const edges = nodes.slice(1).map((n, i) => ({ id: `e${i}`, source: nodes[i].id, target: n.id }))
  return { graph: layout({ nodes, edges }), node: "send" }
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/**
 * Own shop texts (`mails[kind].message`) → one template each: the org's frame with the text in front of `{details}`
 * (a frame without `{message}` never showed the text, so it stays as it is). Kinds with a template just lose the old text.
 */
export function shopTemplates(mails: Record<string, Conf>, frame: Frame, label: (kind: string) => string, newId: () => string) {
  const templates: { id: string; name: string; subject: string; body: string; format: string }[] = []
  const out: Record<string, { off?: boolean; template_id?: string }> = {}
  for (const [kind, conf] of Object.entries(mails)) {
    const { message, ...rest } = conf ?? {}
    out[kind] = rest
    if (!message?.trim() || rest.template_id) continue
    const own = frame.format === "text" ? `${message}\n\n{details}` : `<p>${esc(message).replace(/\r?\n/g, "<br>")}</p>{details}`
    const id = newId()
    templates.push({ id, name: `Shop: ${label(kind)}`, subject: frame.subject, body: frame.body.replaceAll("{message}", () => own), format: frame.format })
    out[kind] = { ...rest, template_id: id }
  }
  return { templates, mails: out }
}
