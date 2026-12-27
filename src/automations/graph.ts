// Automations: the workflow graph (React Flow's shape: nodes with id/type/position/data, edges source→target),
// the node catalog, validation and walking the graph. Pure (node --test: graph.test.mjs); the canvas, the server
// actions, the API and the worker all use it, and export/import is just this JSON.
import { z } from "zod"
import type { T } from "../i18n/translate.ts"
import { berlinDay, resolveDate } from "./schedule.ts"

export const DATA_STEPS = ["find_record", "aggregate", "for_each"] as const // read only: they put a result into the run (for_each: one run per record)
export const ACTIONS = ["send_email", "add_tag", "remove_tag", "set_field", "create_record", "delete_record", "notify_team", "telegram", "send_form_link", "webhook"] as const
export const NODE_TYPES = ["trigger", "condition", "wait", ...DATA_STEPS, ...ACTIONS] as const
export type NodeType = (typeof NODE_TYPES)[number]
export const OPS = ["eq", "neq", "contains", "not_contains", "gt", "gte", "lt", "lte", "empty", "not_empty"] as const
export const MAX_EACH = 1000 // records one "for each" may start runs for
export const WAIT_UNITS = ["minutes", "hours", "days"] as const

const text = (max: number) => z.string().max(max)
// What each node type stores in `data` (also what the inspector edits and the API accepts).
export const NODE_DATA = {
  trigger: z.object({
    event: text(100), // hub event, "record:<table>:<action>" or "schedule"
    fields: z.array(text(100)).max(50).optional(), // record changed → only when one of these changed
    // schedule: when, and optionally for each record of an object (filtered by rules and/or a date field)
    every: z.enum(["day", "week", "month"]).optional(),
    time: text(5).optional(),
    weekday: z.number().int().min(1).max(7).optional(),
    monthday: z.number().int().min(1).max(28).optional(),
    object: text(40).optional(),
    rules: z.array(z.object({ field: text(100), op: z.enum(OPS), value: text(500).default("") })).max(20).optional(),
    date_field: text(100).optional(),
    offset: z.number().int().min(-3650).max(3650).optional(), // days: negative = before the date
    yearly: z.boolean().optional(),
    date: z.boolean().optional(), // shown as "Datum erreicht": a daily schedule that needs an object + date field
    // Only once: per person or per record (the trigger's), optionally again after N days.
    once: z.enum(["", "contact", "record"]).optional(),
    again_after_days: z.number().int().min(0).max(3650).optional(),
  }),
  condition: z.object({
    match: z.enum(["all", "any"]).default("all"),
    rules: z.array(z.object({ field: text(100), op: z.enum(OPS), value: text(500).default("") })).max(20),
  }),
  // mode "for": a duration; "until": a date (fixed or calculated, optional " HH:MM"), e.g. "{event.starts_at}-1d 18:00"
  wait: z.object({ mode: z.enum(["for", "until"]).default("for"), amount: z.number().int().min(1).max(100_000).default(1), unit: z.enum(WAIT_UNITS).default("days"), until: text(200).default("") }),
  // Search records of an object (conditions may use run values: "{contact.id}", dates "today-90"), sorted, first one.
  find_record: z.object({
    object: text(40),
    rules: z.array(z.object({ field: text(100), op: z.enum(OPS), value: text(500).default("") })).max(20).default([]),
    sort: text(100).default(""),
    dir: z.enum(["asc", "desc"]).default("desc"),
    label: text(60).default(""),
  }),
  // For each matching record (sorted, at most `limit`, max 1000): its own run from the next step on, the record as this
  // step's result. The current run ends here; no "for each" inside such a run (no loops in loops).
  for_each: z.object({
    object: text(40),
    rules: z.array(z.object({ field: text(100), op: z.enum(OPS), value: text(500).default("") })).max(20).default([]),
    sort: text(100).default(""),
    dir: z.enum(["asc", "desc"]).default("asc"),
    limit: z.number().int().min(1).max(MAX_EACH).default(50),
    label: text(60).default(""),
  }),
  // Count / sum / average / min / max over the records that match.
  aggregate: z.object({
    object: text(40),
    rules: z.array(z.object({ field: text(100), op: z.enum(OPS), value: text(500).default("") })).max(20).default([]),
    op: z.enum(["count", "sum", "avg", "min", "max"]).default("count"),
    field: text(100).default(""),
    label: text(60).default(""),
  }),
  send_email: z.object({ to: text(320).default("{contact.email}"), subject: text(200), body: text(100_000), template_id: z.string().uuid().optional() }), // to: an address or a placeholder
  add_tag: z.object({ tag: text(40) }),
  remove_tag: z.object({ tag: text(40) }),
  set_field: z.object({ field: text(100), value: text(2000) }),
  webhook: z.object({ url: text(2000) }),
  notify_team: z.object({ text: text(500) }),
  telegram: z.object({ chat_id: text(40), text: text(4000) }),
  send_form_link: z.object({ form_id: text(36) }), // the run's person gets a personal link to this form
  create_record: z.object({ object: text(40), values: z.record(z.string().max(100), text(2000)).default({}) }),
  delete_record: z.object({ object: text(80) }), // an object of the run or a found record (step_…)
} satisfies Record<NodeType, z.ZodType>
export type NodeData<T extends NodeType> = z.infer<(typeof NODE_DATA)[T]>

export const Graph = z.object({
  nodes: z
    .array(
      z.object({
        id: text(64),
        type: z.enum(NODE_TYPES),
        position: z.object({ x: z.number(), y: z.number() }),
        data: z.record(z.string(), z.unknown()),
      }),
    )
    .max(200),
  edges: z.array(z.object({ id: text(64), source: text(64), target: text(64), sourceHandle: z.enum(["yes", "no"]).nullish() })).max(400),
})
export type Graph = z.infer<typeof Graph>

/**
 * Nodes without a position get one (API / LLM drafts): rows by distance from the trigger, side by side within a row,
 * 140 px apart like the editor. Nodes with a position keep it.
 */
export function layout(g: { nodes: (Omit<Graph["nodes"][number], "position"> & { position?: { x: number; y: number } | null })[]; edges: Graph["edges"] }): Graph {
  const depth = new Map<string, number>()
  const start = g.nodes.find((n) => n.type === "trigger")?.id ?? g.nodes[0]?.id
  const queue = start ? [start] : []
  if (start) depth.set(start, 0)
  while (queue.length) {
    const id = queue.shift()!
    for (const e of g.edges.filter((x) => x.source === id && !depth.has(x.target))) {
      depth.set(e.target, depth.get(id)! + 1)
      queue.push(e.target)
    }
  }
  const maxDepth = Math.max(0, ...depth.values())
  const rowCount = new Map<number, number>()
  return {
    edges: g.edges,
    nodes: g.nodes.map((n) => {
      if (n.position) return { ...n, position: n.position }
      const d = depth.get(n.id) ?? maxDepth + 1
      const i = rowCount.get(d) ?? 0
      rowCount.set(d, i + 1)
      return { ...n, position: { x: i * 280, y: d * 140 } }
    }),
  }
}

/** Graph as the API takes it: like Graph, positions optional (filled by layout()). */
export const GraphInput = z
  .object({
    nodes: z.array(z.object({ id: text(64), type: z.enum(NODE_TYPES), position: z.object({ x: z.number(), y: z.number() }).nullish(), data: z.record(z.string(), z.unknown()) })).max(200),
    edges: Graph.shape.edges,
  })
  .transform((g) => layout(g))
export type GraphNode = Graph["nodes"][number]

/** Problems as message keys (`automations.issues.<key>`) + node id; empty = can be activated. */
export function validate(g: Graph): { key: string; node?: string }[] {
  const out: { key: string; node?: string }[] = []
  const ids = new Set(g.nodes.map((n) => n.id))
  if (ids.size !== g.nodes.length) out.push({ key: "duplicateIds" })
  const triggers = g.nodes.filter((n) => n.type === "trigger")
  if (triggers.length !== 1) out.push({ key: triggers.length ? "oneTrigger" : "noTrigger" })
  for (const n of g.nodes) {
    const data = NODE_DATA[n.type].safeParse(n.data)
    if (!data.success || !filled(n.type, data.data)) out.push({ key: "incomplete", node: n.id })
    const outs = g.edges.filter((e) => e.source === n.id)
    if (n.type === "condition") {
      if (outs.some((e) => !e.sourceHandle) || new Set(outs.map((e) => e.sourceHandle)).size !== outs.length) out.push({ key: "branches", node: n.id })
    } else if (outs.length > 1) out.push({ key: "oneNext", node: n.id })
    if (g.edges.some((e) => e.target === n.id && n.type === "trigger")) out.push({ key: "intoTrigger", node: n.id })
  }
  if (g.edges.some((e) => !ids.has(e.source) || !ids.has(e.target))) out.push({ key: "danglingEdge" })
  if (triggers.length === 1) {
    const reached = reachable(g, triggers[0].id)
    for (const n of g.nodes) if (!reached.has(n.id)) out.push({ key: "unreachable", node: n.id })
    if (hasCycle(g)) out.push({ key: "cycle" })
    if (!g.edges.some((e) => e.source === triggers[0].id)) out.push({ key: "nothingAfterTrigger" })
  }
  return out
}

// A search rule needs a field and a value: "is" with an empty value would match every record without one.
const rulesFilled = (rules: unknown) =>
  (rules as { field: string; op: string; value: string }[]).every((r) => /^[a-z_]+\.[a-z_]/.test(r.field) && (r.op === "empty" || r.op === "not_empty" || !!r.value.trim()))

// Required values per type (zod allows empty strings so drafts can be saved).
function filled(type: NodeType, d: Record<string, unknown>) {
  switch (type) {
    case "trigger":
      return d.event === "schedule" ? !!d.every && /^\d{2}:\d{2}$/.test(String(d.time ?? "")) && (!d.date || (!!d.object && !!d.date_field)) : !!d.event
    case "condition":
      return (d.rules as { field: string }[]).length > 0 && (d.rules as { field: string }[]).every((r) => /^[a-z_]+\.[a-z_]/.test(r.field))
    case "send_email":
      return (!!d.template_id || (!!d.subject && !!d.body)) && (!d.to || /^[^@\s{}]+@[^@\s]+\.[^@\s]+$|^\{[a-z0-9_.]+\}$/i.test(String(d.to)))
    case "add_tag":
    case "remove_tag":
      return !!d.tag
    case "set_field":
      return /^[a-z_]+\.[a-z_]/.test(String(d.field)) || /^[a-z0-9_]+$/.test(String(d.field)) // "object.field" (or an old custom key)
    case "webhook":
      return /^https:\/\/[^\s]+$/.test(String(d.url))
    case "notify_team":
      return !!d.text
    case "create_record":
    case "delete_record":
      return !!d.object
    case "for_each":
      return !!d.object && rulesFilled(d.rules)
    case "find_record":
    case "aggregate":
      return !!d.object && rulesFilled(d.rules) && (d.op === undefined || d.op === "count" || !!d.field)
    case "wait":
      return d.mode !== "until" || !!d.until
    case "send_form_link":
      return /^[0-9a-f-]{36}$/.test(String(d.form_id))
    case "telegram":
      return /^-?\d+$/.test(String(d.chat_id)) && !!d.text
    default:
      return true
  }
}

function reachable(g: Graph, from: string) {
  const seen = new Set([from])
  const stack = [from]
  while (stack.length) {
    const id = stack.pop()
    for (const e of g.edges)
      if (e.source === id && !seen.has(e.target)) {
        seen.add(e.target)
        stack.push(e.target)
      }
  }
  return seen
}

function hasCycle(g: Graph) {
  const state = new Map<string, 1 | 2>()
  const visit = (id: string): boolean => {
    if (state.get(id) === 1) return true
    if (state.get(id) === 2) return false
    state.set(id, 1)
    const cyc = g.edges.filter((e) => e.source === id).some((e) => visit(e.target))
    state.set(id, 2)
    return cyc
  }
  return g.nodes.some((n) => visit(n.id))
}

/** Email templates the graph's send_email nodes use. */
export const templateIdsOf = (g: Graph) => [...new Set((g?.nodes ?? []).flatMap((n) => (n?.type === "send_email" && typeof n?.data?.template_id === "string" ? [n.data.template_id] : [])))]
export const triggerOf =(g: Graph) => g.nodes.find((n) => n.type === "trigger")
/** What a run's context calls its trigger: the event, or "schedule:<object>" for schedules over records. */
export const triggerKey = (d: Record<string, unknown> | undefined) => (d?.event === "schedule" ? (d.object ? `schedule:${d.object}` : "schedule") : String(d?.event ?? ""))
/** The node after `id` (for a condition: the yes/no branch); null = end of the flow. */
export function next(g: Graph, id: string, branch?: "yes" | "no") {
  const e = g.edges.find((x) => x.source === id && (branch ? x.sourceHandle === branch : true))
  return e ? (g.nodes.find((n) => n.id === e.target) ?? null) : null
}

// ---------- conditions ----------

/** Value at a dotted path ("contact.city", "payload.title", "contact.custom.level"). Arrays stay arrays. */
export function resolve(ctx: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined), ctx)
}

export function test(rule: { field: string; op: (typeof OPS)[number]; value: string }, ctx: Record<string, unknown>): boolean {
  const v = resolve(ctx, rule.field)
  // Dates compare by day; the expected value may be calculated ("today-30", "{event.starts_at}-1w").
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) && /^(today|heute|\{|\d{4}-\d{2}-\d{2})/i.test(rule.value.trim())) {
    const want = resolveDate(fill(rule.value, ctx), berlinDay(new Date()))
    const day = v.length > 10 ? berlinDay(new Date(v)) : v.slice(0, 10)
    if (/^\d{4}-\d{2}-\d{2}$/.test(want)) return compare(day, want, rule.op)
  }
  const str = (x: unknown) => (x == null ? "" : String(x)).trim().toLowerCase()
  const want = str(rule.value)
  const num = (x: unknown) => Number(String(x ?? "").replace(",", "."))
  switch (rule.op) {
    case "empty":
      return v == null || v === "" || (Array.isArray(v) && !v.length)
    case "not_empty":
      return !(v == null || v === "" || (Array.isArray(v) && !v.length))
    case "eq":
      return Array.isArray(v) ? v.length === 1 && str(v[0]) === want : str(v) === want
    case "neq":
      return !test({ ...rule, op: "eq" }, ctx)
    case "contains":
      return Array.isArray(v) ? v.some((x) => str(x) === want) : str(v).includes(want)
    case "not_contains":
      return !test({ ...rule, op: "contains" }, ctx)
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      const [a, b] = Number.isFinite(num(v)) && Number.isFinite(num(rule.value)) && String(v ?? "") !== "" ? [num(v), num(rule.value)] : [str(v), want]
      return rule.op === "gt" ? a > b : rule.op === "gte" ? a >= b : rule.op === "lt" ? a < b : a <= b
    }
  }
}

function compare(a: string, b: string, op: (typeof OPS)[number]) {
  switch (op) {
    case "eq":
      return a === b
    case "neq":
      return a !== b
    case "gt":
      return a > b
    case "gte":
      return a >= b
    case "lt":
      return a < b
    case "lte":
      return a <= b
    default:
      return false
  }
}

export const passes = (d: NodeData<"condition">, ctx: Record<string, unknown>) =>
  d.match === "any" ? d.rules.some((r) => test(r, ctx)) : d.rules.every((r) => test(r, ctx))

export const waitMs = (d: NodeData<"wait">) => d.amount * { minutes: 60_000, hours: 3_600_000, days: 86_400_000 }[d.unit]
/** Where a data step's result lives in the run: ctx["step_<node>"] = the found record, or { value } of an aggregate. */
export const stepKey = (nodeId: string) => `step_${nodeId.replace(/[^a-zA-Z0-9]/g, "_")}`

/** Filter/sort/aggregate rows of one object (data steps). Rule values are filled from the run first. */
export function query(rows: Record<string, unknown>[], object: string, rules: { field: string; op: (typeof OPS)[number]; value: string }[], run: Record<string, unknown>) {
  const filled = rules.map((r) => ({ ...r, value: fill(r.value, run) }))
  return rows.filter((row) => filled.every((r) => test(r, { ...run, [object]: row })))
}
export function aggregate(rows: Record<string, unknown>[], op: "count" | "sum" | "avg" | "min" | "max", field: string) {
  if (op === "count") return rows.length
  const nums = rows.map((r) => Number(r[field])).filter((n) => Number.isFinite(n))
  if (!nums.length) return op === "sum" ? 0 : null
  if (op === "sum") return nums.reduce((a, b) => a + b, 0)
  if (op === "avg") return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100
  return op === "min" ? Math.min(...nums) : Math.max(...nums)
}
export function sortRows(rows: Record<string, unknown>[], sort: string, dir: "asc" | "desc") {
  return sort ? [...rows].sort((a, b) => String(a[sort] ?? "").localeCompare(String(b[sort] ?? ""), undefined, { numeric: true }) * (dir === "asc" ? 1 : -1)) : rows
}
export function pickFirst(rows: Record<string, unknown>[], sort: string, dir: "asc" | "desc") {
  return sortRows(rows, sort, dir)[0] ?? null
}

/**
 * Number fields: "{contact.custom.visits}+1", "{membership.fee_cents}*3", "{x}/3" (after filling) → "4"; wrap in
 * floor(…) / round(…) to cut to whole numbers ("floor({x}/100)"). An empty value (placeholder left over) counts as 0.
 */
export function calc(raw: string): string {
  const wrap = /^\s*(floor|round|abrunden|runden)\s*\((.*)\)\s*$/i.exec(raw)
  if (wrap) {
    const inner = calc(wrap[2])
    const n = Number(inner)
    if (!Number.isFinite(n) || !/^-?\d/.test(inner)) return raw
    return String(/^(floor|abrunden)$/i.test(wrap[1]) ? Math.floor(n) : Math.round(n))
  }
  const m = /^\s*(\{[^}]*\}|-?\d+(?:[.,]\d+)?)\s*([-+*/×:])\s*(\d+(?:[.,]\d+)?)\s*$/.exec(raw)
  if (!m) return raw
  const num = (s: string) => (s.startsWith("{") ? 0 : Number(s.replace(",", ".")))
  const a = num(m[1])
  const b = num(m[3])
  const r = m[2] === "+" ? a + b : m[2] === "-" ? a - b : m[2] === "*" || m[2] === "×" ? a * b : b === 0 ? NaN : a / b
  return Number.isFinite(r) ? String(Math.round(r * 100) / 100) : raw
}

/** {first_name}, {payload.title}, {contact.city} … in texts of actions. Unknown placeholders stay as they are. */
export const fill = (template: string, ctx: Record<string, unknown>, escape = (s: string) => s) =>
  template.replace(/\{([a-z_][a-z0-9_.]*)\}/gi, (m, key: string) => {
    const short: Record<string, string> = { first_name: "contact.first_name", last_name: "contact.last_name", email: "contact.email", name: "contact.name", org: "org.name" }
    const v = resolve(ctx, short[key] ?? (key.includes(".") ? key : `payload.${key}`))
    return v == null || typeof v === "object" ? m : escape(String(v))
  })

/** For fill() in texts people read: a date or timestamp value in the org's language (Berlin time), the rest as it is. */
export const readable = (date: T["date"]) => (s: string) => {
  const m = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}\S*)?$/.exec(s)
  if (!m || Number.isNaN(Date.parse(s))) return s
  return date(s, m[1] ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" })
}

// ---------- test run ----------

const READ_BY_PEOPLE = new Set<NodeType>(["send_email", "notify_team", "telegram"])

export type TraceStep = {
  node: string
  type: NodeType
  branch?: "yes" | "no"
  rules?: { field: string; op: string; expected: string; actual: unknown; ok: boolean }[]
  preview?: Record<string, string> // what the action would do, placeholders filled
  wait?: number // ms the real run would pause here
}

/** Walk the flow with real data without doing anything: path, condition results, filled texts. */
export async function simulate(
  g: Graph,
  ctx: Record<string, unknown>,
  lookup?: (node: GraphNode, d: Record<string, unknown>, ctx: Record<string, unknown>) => Promise<unknown>,
  maxSteps = 100,
  show = (s: string) => s, // how values look in texts for people (readable())
): Promise<TraceStep[]> {
  const trace: TraceStep[] = []
  const trigger = triggerOf(g)
  if (!trigger) return trace
  trace.push({ node: trigger.id, type: "trigger" })
  let node = next(g, trigger.id)
  for (let i = 0; node && i < maxSteps; i++) {
    const parsed = NODE_DATA[node.type].safeParse(node.data)
    const d = (parsed.success ? parsed.data : node.data) as Record<string, unknown>
    if (node.type === "condition") {
      const c = d as NodeData<"condition">
      const rules = (c.rules ?? []).map((r) => ({ field: r.field, op: r.op, expected: r.value, actual: resolve(ctx, r.field) ?? null, ok: test(r, ctx) }))
      const yes = c.match === "any" ? rules.some((r) => r.ok) : rules.every((r) => r.ok)
      trace.push({ node: node.id, type: "condition", branch: yes ? "yes" : "no", rules })
      node = next(g, node.id, yes ? "yes" : "no")
      continue
    }
    const type = node.type
    const step: TraceStep = { node: node.id, type }
    if (node.type === "find_record" || node.type === "aggregate" || node.type === "for_each") {
      // Data steps really read (for each: the test follows the first record) (nothing is changed), so later steps can be tested with the result.
      const result = lookup ? await lookup(node, d, ctx) : null
      ctx[stepKey(node.id)] = result
      step.preview = { result: result == null ? "–" : typeof result === "object" ? String((result as Record<string, unknown>).value ?? (result as Record<string, unknown>).title ?? (result as Record<string, unknown>).name ?? (result as Record<string, unknown>).id ?? "") : String(result) }
    } else if (node.type === "wait") step.wait = (d as NodeData<"wait">).mode === "until" ? undefined : waitMs(d as NodeData<"wait">)
    else
      step.preview = Object.fromEntries(
        Object.entries(d)
          .filter(([, v]) => typeof v === "string")
          .map(([k, v]) => [k, k === "field" ? String(v) : fill(String(v), ctx, READ_BY_PEOPLE.has(type) ? show : undefined)]),
      )
    trace.push(step)
    node = next(g, node.id)
  }
  return trace
}
