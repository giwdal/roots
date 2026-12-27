"use server"

import { redirect } from "next/navigation"
import { getT, orgT } from "@/i18n/server"
import { dbError } from "@/i18n/translate"
import { requirePerm } from "@/lib/context"
import type { Json } from "@/lib/supabase/types"
import { back } from "@/lib/back"
import { Graph, GraphInput, readable, simulate, triggerOf, validate, type TraceStep } from "@/automations/graph"
import { def, OBJECTS, objectsFor, parseRecordTrigger, type ObjectKey } from "@/automations/objects"
import { contextForEvent, dataStep, scheduleNext, templatesInOrg } from "@/automations/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { TEMPLATES } from "@/automations/templates"
import { saveTemplate } from "@/email/event-mail"
import { toTemplatePlaceholders } from "@/automations/placeholders"

const UUID = /^[0-9a-f-]{36}$/
async function manager() {
  const ctx = await requirePerm("automations.manage")
  const t = await getT()
  if (!ctx.modules.has("automations")) back("/automations", { error: t("errors.not_allowed") })
  return { ctx, t }
}

/** New workflow: blank, from a template, or from an exported JSON file (pasted / uploaded). */
export async function createWorkflow(fd: FormData) {
  const { ctx, t } = await manager()
  const from = String(fd.get("template") ?? "")
  const file = fd.get("file")
  const json = (file instanceof File && file.size && file.size < 500_000 ? await file.text() : "").trim()
  let name = String(fd.get("name") ?? "").trim().slice(0, 200)
  let graph: Graph = { nodes: [{ id: "trigger", type: "trigger", position: { x: 0, y: 0 }, data: { event: "" } }], edges: [] }
  if (json) {
    let raw: { name?: unknown; graph?: unknown } | null = null
    try {
      raw = JSON.parse(json)
    } catch {}
    const parsed = GraphInput.safeParse(raw?.graph ?? raw)
    if (!parsed.success) back("/automations?new=1", { error: t("automations.importInvalid") })
    graph = parsed.data
    name ||= typeof raw?.name === "string" ? raw.name.slice(0, 200) : ""
  } else if (from) {
    const tpl = TEMPLATES.find((x) => x.key === from)
    if (tpl) {
      graph = tpl.graph(t)
      name ||= t.dynamic(`automations.templates.${tpl.key}.name`)
    }
  }
  const { data, error } = await ctx.supabase
    .from("workflows")
    .insert({ org_id: ctx.org.id, name: name || t("automations.untitled"), graph: graph as unknown as NonNullable<Json>, trigger_type: (triggerOf(graph)?.data.event as string) || null })
    .select("id")
    .single()
  if (error) back("/automations?new=1", { error: dbError(t, error) })
  redirect(`/automations/${data.id}`)
}

/** Save from the editor (client): graph + name. Active workflows must stay valid. */
export async function saveWorkflow(input: { id: string; name: string; description: string; graph: unknown }): Promise<{ error?: string; problems?: { key: string; node?: string }[] }> {
  const { ctx, t } = await manager()
  if (!UUID.test(input.id)) return { error: t("errors.invalid_input") }
  const parsed = Graph.safeParse(input.graph)
  if (!parsed.success) return { error: t("automations.graphInvalid") }
  if (!(await templatesInOrg(ctx.supabase, ctx.org.id, parsed.data))) return { error: t("automations.unknownTemplate") }
  const problems = validate(parsed.data)
  const { data: wf } = await ctx.supabase.from("workflows").select("active").eq("id", input.id).eq("org_id", ctx.org.id).maybeSingle()
  if (!wf) return { error: t("errors.not_allowed") }
  if (wf.active && problems.length) return { error: t("automations.fixBeforeSave"), problems }
  const { error } = await ctx.supabase
    .from("workflows")
    .update({
      name: input.name.trim().slice(0, 200) || t("automations.untitled"),
      description: input.description.trim().slice(0, 2000) || null,
      graph: parsed.data as unknown as NonNullable<Json>,
      trigger_type: (triggerOf(parsed.data)?.data.event as string) || null,
      next_run_at: scheduleNext(parsed.data),
    })
    .eq("id", input.id)
    .eq("org_id", ctx.org.id)
  if (error) return { error: dbError(t, error) }
  return { problems }
}

/** On/off (the list's switch, the editor's switch). Switching on needs a valid saved graph. */
export async function setActiveAction(id: string, on: boolean): Promise<{ error?: string }> {
  const { ctx, t } = await manager()
  if (!UUID.test(id)) return { error: t("errors.invalid_input") }
  const { data } = await ctx.supabase.from("workflows").select("graph").eq("id", id).eq("org_id", ctx.org.id).maybeSingle()
  if (!data) return { error: t("errors.not_allowed") }
  if (on) {
    const parsed = Graph.safeParse(data.graph)
    if (!parsed.success || validate(parsed.data).length) return { error: t("automations.fixBeforeActivate") }
  }
  const { error } = await ctx.supabase.from("workflows").update({ active: !!on, next_run_at: on ? scheduleNext(data.graph) : null }).eq("id", id).eq("org_id", ctx.org.id)
  return error ? { error: dbError(t, error) } : {}
}

export async function trashWorkflow(fd: FormData) {
  const { ctx, t } = await manager()
  const id = String(fd.get("id") ?? "")
  await ctx.supabase.from("workflows").update({ active: false }).eq("id", id).eq("org_id", ctx.org.id)
  const { error } = await ctx.supabase.rpc("soft_delete", { p_table: "public.workflows", p_id: id })
  if (error) back(`/automations/${id}`, { error: dbError(t, error) })
  back("/automations", { ok: t("automations.trashed") })
}

export async function restoreWorkflow(fd: FormData) {
  const { ctx, t } = await manager()
  const id = String(fd.get("id") ?? "")
  const { error } = await ctx.supabase.rpc("restore_deleted", { p_table: "public.workflows", p_id: id })
  back(error ? "/automations?trash=1" : `/automations/${id}`, error ? { error: dbError(t, error) } : { ok: t("automations.restored") })
}

// From the runs list or a run's page (`back` = that page).
export async function cancelRun(fd: FormData) {
  const { ctx, t } = await manager()
  const wf = String(fd.get("workflow_id") ?? "")
  const to = String(fd.get("back") ?? "")
  const here = to.startsWith(`/automations/${wf}/runs`) ? to : `/automations/${wf}/runs`
  const { error } = await ctx.supabase.from("workflow_runs").update({ status: "cancelled" }).eq("id", String(fd.get("id") ?? "")).eq("org_id", ctx.org.id).in("status", ["queued", "waiting"])
  if (error) back(here, { error: dbError(t, error) })
  back(here, { ok: t("automations.runCancelled") })
}

// ---------- test run (nothing is sent or changed) ----------

/**
 * Test data for a trigger: module events → its latest hub events ("e:<id>"); record triggers → the latest changes
 * from the change log ("c:<id>"); schedules over records → the newest records of that object ("r:<uuid>").
 */
export type TestPicker = { object: string; options: { id: string; label: string }[] }

/**
 * Own test data (nothing has happened yet, or a specific case): per object the trigger brings, the newest records
 * the tester may see, to build a made-up event from (record triggers: the record itself).
 */
export async function testPickers(eventType: string): Promise<TestPicker[]> {
  const ctx = await requirePerm("automations.view")
  const rec = parseRecordTrigger(eventType)
  const keys = rec ? [rec.object] : eventType === "schedule" || eventType.startsWith("schedule:") ? [] : objectsFor(eventType, ctx.modules).filter((o) => def(o).idKey && o !== "tickets")
  const label = (n: Record<string, unknown>) =>
    ([n.name, n.title, [n.first_name, n.last_name].filter(Boolean).join(" "), n.company, n.member_no && `Nr. ${n.member_no}`, n.holder_name, n.email, n.description].find((x) => typeof x === "string" && x) as string | undefined) ?? String(n.id).slice(0, 8)
  return Promise.all(
    keys.map(async (o) => {
      // RLS: only what the tester may read anyway. ponytail: newest 30; a search picker if that's too few.
      const { data } = await ctx.supabase.from(OBJECTS[o].table as "contacts").select("*").eq("org_id", ctx.org.id).order("created_at", { ascending: false }).limit(30)
      return { object: o, options: ((data ?? []) as Record<string, unknown>[]).filter((r) => !r.deleted_at).map((r) => ({ id: String(r.id), label: label(r) })) }
    }),
  )
}

export async function testSamples(eventType: string): Promise<{ id: string; at: string; label: string }[]> {
  const ctx = await requirePerm("automations.view")
  if (!eventType) return []
  const db = createAdminClient() // hub_events / audit_log aren't member-readable; strictly this org
  const label = (n: Record<string, unknown>) =>
    ([n.name, n.title, n.holder_name, n.email, [n.first_name, n.last_name].filter(Boolean).join(" ")].find((x) => typeof x === "string" && x) as string | undefined) ?? ""
  const rec = parseRecordTrigger(eventType)
  if (rec) {
    const { data } = await db.from("audit_log").select("id, at, new").eq("org_id", ctx.org.id).eq("table_name", OBJECTS[rec.object].table).eq("action", rec.action).order("id", { ascending: false }).limit(20)
    return (data ?? []).map((e) => ({ id: `c:${e.id}`, at: e.at, label: label((e.new ?? {}) as Record<string, unknown>) }))
  }
  const sched = /^schedule:([a-z_]+)$/.exec(eventType)
  if (sched && sched[1] in OBJECTS) {
    const { data } = await db.from(OBJECTS[sched[1] as ObjectKey].table as "contacts").select("*").eq("org_id", ctx.org.id).order("created_at", { ascending: false }).limit(20)
    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({ id: `r:${r.id}`, at: String(r.created_at), label: label(r) }))
  }
  if (eventType === "schedule") return [{ id: "s:", at: new Date().toISOString(), label: "" }]
  const { data } = await db.from("hub_events").select("id, created_at, payload").eq("org_id", ctx.org.id).eq("type", eventType).order("id", { ascending: false }).limit(20)
  return (data ?? []).map((e) => ({ id: `e:${e.id}`, at: e.created_at, label: label((e.payload ?? {}) as Record<string, unknown>) }))
}

/** Walk the (unsaved) graph with the data of a real event: path, condition results, filled texts, the data. */
export async function testRun(input: { eventId: string; graph: unknown; picks?: Record<string, string> }): Promise<{ error?: string; trace?: TraceStep[]; data?: Record<string, unknown> }> {
  const ctx = await requirePerm("automations.view")
  const t = await getT()
  const parsed = Graph.safeParse(input.graph)
  if (!parsed.success) return { error: t("automations.graphInvalid") }
  const db = createAdminClient()
  let ev: { type: string; payload: unknown } | null = null
  const [kind, ref] = [input.eventId.slice(0, 1), input.eventId.slice(2)]
  if (kind === "c") {
    // A change from the change log (record trigger): the run sees the record id and the changed fields.
    const { data: ch } = await db.from("audit_log").select("table_name, row_id, action, new").eq("id", Number(ref)).eq("org_id", ctx.org.id).maybeSingle()
    if (ch) ev = { type: `record:${ch.table_name}:${ch.action}`, payload: { id: ch.row_id, changed: ch.action === "update" ? Object.keys((ch.new ?? {}) as object) : [] } }
  } else if (kind === "r") {
    const trig = triggerOf(parsed.data)?.data as { object?: string } | undefined
    if (trig?.object && /^[0-9a-f-]{36}$/.test(ref)) ev = { type: `schedule:${trig.object}`, payload: { id: ref } }
  } else if (kind === "s") ev = { type: "schedule", payload: {} }
  else if (kind === "f") {
    // Made-up event from picked records: the ids where a real event of this type carries them.
    const type = String(triggerOf(parsed.data)?.data.event ?? "")
    const rec = parseRecordTrigger(type)
    const picks = Object.fromEntries(Object.entries(input.picks ?? {}).filter(([o, id]) => o in OBJECTS && /^[0-9a-f-]{36}$/.test(id)))
    const payload: Record<string, unknown> = rec ? { id: picks[rec.object], changed: [] } : {}
    if (!rec) for (const [o, id] of Object.entries(picks)) payload[def(o as ObjectKey).idKey ?? `${o}_id`] = id
    ev = type ? { type, payload } : null
  }
  else ev = (await db.from("hub_events").select("type, payload").eq("id", Number(ref)).eq("org_id", ctx.org.id).maybeSingle()).data
  if (!ev) return { error: t("automations.noSample") }
  const full = await contextForEvent(db, ctx.org.id, ev)
  // Only data the tester may see anyway (person data needs crm.view, memberships members.view …).
  const data = Object.fromEntries(Object.entries(full).filter(([k]) => !(k in OBJECTS) || ctx.can(`${OBJECTS[k as ObjectKey].module}.view`)))
  // Data steps really read (search/count, nothing changes), so later steps see real results.
  const trace = await simulate(parsed.data, data, (_node, d, c) => dataStep(db, ctx.org.id, d, c), undefined, readable((await orgT(ctx.org.id)).date))
  return { trace, data }
}

/** "Als Vorlage speichern": the send step's own subject + text become an email template (same save path as the email area). */
export async function saveStepAsTemplate(subject: string, body: string): Promise<{ id: string; name: string; subject: string; warn?: string } | { error: string }> {
  const ctx = await requirePerm("email.manage")
  const t = await getT()
  // Dotted workflow placeholders become flat template ones where one exists; the rest stays and is reported.
  const s = toTemplatePlaceholders(subject.trim().slice(0, 300))
  const b = toTemplatePlaceholders(body.slice(0, 200000))
  if (!s.text || !b.text.replace(/<[^>]+>/g, "").trim()) return { error: t("email.templates.invalid") }
  const { data, error } = await saveTemplate(ctx.supabase, ctx.org.id, null, { name: s.text.slice(0, 200), subject: s.text, body: b.text, format: "rich", is_default: false })
  if (error || !data) return { error: error ? dbError(t, error) : t("errors.not_allowed") }
  const unknown = [...new Set([...s.unknown, ...b.unknown])]
  return { id: data.id, name: data.name, subject: data.subject, ...(unknown.length ? { warn: t("automations.templateUnknown", { list: unknown.map((k) => `{${k}}`).join(", ") }) } : {}) }
}
