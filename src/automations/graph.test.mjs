import assert from "node:assert/strict"
import { test as it } from "node:test"
import { calc, fill, GraphInput, layout, next, passes, templateIdsOf, test, validate, waitMs } from "./graph.ts"

const n = (id, type, data = {}) => ({ id, type, position: { x: 0, y: 0 }, data })
const e = (source, target, sourceHandle) => ({ id: `${source}-${target}`, source, target, sourceHandle })
const good = {
  nodes: [
    n("t", "trigger", { event: "contact.created" }),
    n("c", "condition", { match: "all", rules: [{ field: "contact.tags", op: "contains", value: "VIP" }] }),
    n("w", "wait", { amount: 2, unit: "days" }),
    n("m", "send_email", { subject: "Hallo {first_name}", body: "<p>Hi</p>" }),
    n("x", "add_tag", { tag: "welcomed" }),
  ],
  edges: [e("t", "c"), e("c", "w", "yes"), e("c", "x", "no"), e("w", "m")],
}

it("send_email can use a template instead of subject and body", () => {
  const T = "11111111-1111-4111-8111-111111111111"
  const g = (d) => ({ ...good, nodes: good.nodes.map((x) => (x.id === "m" ? n("m", "send_email", d) : x)) })
  assert.deepEqual(validate(g({ template_id: T, subject: "", body: "" })), [])
  assert.deepEqual(validate(g({ subject: "", body: "" })).map((p) => p.key), ["incomplete"])
  const two = { ...good, nodes: [...good.nodes, n("m2", "send_email", { template_id: T })] }
  assert.deepEqual(templateIdsOf(two), [T])
})

it("templateIdsOf survives graphs that are not shaped like a Graph", () => {
  assert.deepEqual(templateIdsOf({}), [])
  assert.deepEqual(templateIdsOf({ nodes: [{ id: "a", type: "send_email" }, null] }), [])
})

it("valid graph and walking it", () => {
  assert.deepEqual(validate(good), [])
  assert.equal(next(good, "c", "yes").id, "w")
  assert.equal(next(good, "c", "no").id, "x")
  assert.equal(next(good, "m"), null)
  assert.equal(waitMs({ amount: 2, unit: "days" }), 172_800_000)
})

it("problems: trigger, branches, unreachable, cycle, incomplete", () => {
  const keys = (g) => validate(g).map((p) => p.key)
  assert.deepEqual(keys({ nodes: [n("m", "send_email", { subject: "x", body: "y" })], edges: [] }), ["noTrigger"])
  assert.ok(keys({ ...good, edges: [...good.edges, e("w", "x")] }).includes("oneNext"))
  assert.ok(keys({ ...good, edges: good.edges.filter((x) => x.target !== "x") }).includes("unreachable"))
  assert.ok(keys({ ...good, edges: [...good.edges, e("m", "c")] }).includes("cycle"))
  assert.ok(keys({ ...good, nodes: good.nodes.map((x) => (x.id === "m" ? n("m", "send_email", { subject: "", body: "" }) : x)) }).includes("incomplete"))
  assert.ok(keys({ ...good, nodes: [...good.nodes, n("h", "webhook", { url: "http://insecure" })], edges: [...good.edges, e("x", "h")] }).includes("incomplete"))
})

it("conditions and placeholders", () => {
  const ctx = { contact: { first_name: "Ana", tags: ["VIP", "Crew"], city: "Berlin", custom: { visits: 4 } }, payload: { title: "Yoga" } }
  assert.equal(test({ field: "contact.tags", op: "contains", value: "vip" }, ctx), true)
  assert.equal(test({ field: "contact.custom.visits", op: "gte", value: "4" }, ctx), true)
  assert.equal(test({ field: "contact.custom.visits", op: "gt", value: "10" }, ctx), false)
  assert.equal(test({ field: "contact.phone", op: "empty", value: "" }, ctx), true)
  assert.equal(passes({ match: "any", rules: [{ field: "contact.city", op: "eq", value: "Hamburg" }, { field: "payload.title", op: "eq", value: "yoga" }] }, ctx), true)
  assert.equal(fill("Hi {first_name}, {title} · {contact.city} {unknown}", ctx), "Hi Ana, Yoga · Berlin {unknown}")
})

it("test run walks the path with real data", async () => {
  const { simulate } = await import("./graph.ts")
  const ctx = { contact: { first_name: "Ana", tags: ["VIP"] } }
  const trace = await simulate(good, ctx)
  assert.deepEqual(trace.map((s) => s.node), ["t", "c", "w", "m"])
  assert.equal(trace[1].branch, "yes")
  assert.equal(trace[1].rules[0].ok, true)
  assert.equal(trace[2].wait, 172_800_000)
  assert.equal(trace[3].preview.subject, "Hallo Ana")
  assert.deepEqual((await simulate(good, { contact: { tags: [] } })).map((s) => s.node), ["t", "c", "x"])
})

it("data steps: filter with run values, count/sum, first by sort", async () => {
  const { query, aggregate, pickFirst } = await import("./graph.ts")
  const rows = [
    { id: "a", contact_id: "c1", amount_cents: 500, due_on: "2026-09-01", status: "open" },
    { id: "b", contact_id: "c1", amount_cents: 700, due_on: "2026-10-01", status: "open" },
    { id: "c", contact_id: "c2", amount_cents: 900, due_on: "2026-10-05", status: "paid" },
  ]
  const run = { contact: { id: "c1" } }
  const mine = query(rows, "due", [{ field: "due.contact_id", op: "eq", value: "{contact.id}" }, { field: "due.status", op: "eq", value: "open" }], run)
  assert.deepEqual(mine.map((r) => r.id), ["a", "b"])
  assert.equal(aggregate(mine, "count", ""), 2)
  assert.equal(aggregate(mine, "sum", "amount_cents"), 1200)
  assert.equal(pickFirst(mine, "due_on", "desc").id, "b")
})

it("number fields count up: {x}+1, empty = 0", () => {
  assert.equal(calc("3+1"), "4")
  assert.equal(calc("{contact.custom.visits}+1"), "1") // nothing stored yet
  assert.equal(calc("10 - 2,5"), "7.5")
  assert.equal(calc("hello"), "hello")
  assert.equal(calc("1500*3"), "4500")
  assert.equal(calc("{membership.fee_cents}*3"), "0")
  assert.equal(calc("1000/3"), "333.33")
  assert.equal(calc("floor(1000/3)"), "333")
  assert.equal(calc("round(2.5*3)"), "8")
  assert.equal(calc("5/0"), "5/0")
})

it("layout: missing positions by distance from the trigger, given ones kept", () => {
  const g = layout({
    nodes: [{ id: "t", type: "trigger", data: {} }, { id: "c", type: "condition", data: {} }, { id: "a", type: "add_tag", data: {} }, { id: "b", type: "remove_tag", data: {}, position: { x: 9, y: 9 } }],
    edges: [{ id: "1", source: "t", target: "c" }, { id: "2", source: "c", target: "a", sourceHandle: "yes" }, { id: "3", source: "c", target: "b", sourceHandle: "no" }],
  })
  assert.deepEqual(g.nodes.map((x) => x.position), [{ x: 0, y: 0 }, { x: 0, y: 140 }, { x: 0, y: 280 }, { x: 9, y: 9 }])
  // Imports (API, editor, list) take files without positions through GraphInput.
  assert.deepEqual(GraphInput.parse({ nodes: [{ id: "t", type: "trigger", data: {} }], edges: [] }).nodes[0].position, { x: 0, y: 0 })
})

it("for each: needs an object, limit at most 1000", () => {
  const g = (data) => ({ nodes: [n("t", "trigger", { event: "event.cancelled" }), n("f", "for_each", data), n("m", "send_email", { subject: "Abgesagt", body: "x" })], edges: [e("t", "f"), e("f", "m")] })
  assert.deepEqual(validate(g({ object: "guest", limit: 1000 })), [])
  assert.deepEqual(validate(g({ object: "" })).map((p) => p.key), ["incomplete"])
  assert.deepEqual(validate(g({ object: "guest", limit: 1001 })).map((p) => p.key), ["incomplete"])
})

it("send_email goes to a step's address, also with the editor's ids (digits)", () => {
  const g = (to) => ({ ...good, nodes: good.nodes.map((x) => (x.id === "m" ? n("m", "send_email", { to, subject: "a", body: "b" }) : x)) })
  assert.deepEqual(validate(g("{step_for_each_ab12cd34.email}")), [])
  assert.deepEqual(validate(g("{step_forEach.email}")), []) // ids from the API / imports
  assert.deepEqual(validate(g("{contact.email}")), [])
  assert.deepEqual(validate(g("{a b}")).map((p) => p.key), ["incomplete"])
})

it("search over a relation of a relation: guests of an event, whatever the list", async () => {
  const { query } = await import("./graph.ts")
  const rows = [
    { id: "a", list_id: "crew", guest_list: { event_id: "e1" } },
    { id: "b", list_id: "dj", guest_list: { event_id: "e1" } },
    { id: "c", list_id: "press", guest_list: { event_id: "e2" } },
    { id: "d", list_id: "always", guest_list: { event_id: null } },
  ]
  const of = (run) => query(rows, "guest", [{ field: "guest.guest_list.event_id", op: "eq", value: "{event.id}" }], run).map((r) => r.id)
  assert.deepEqual(of({ event: { id: "e1" } }), ["a", "b"])
  assert.deepEqual(of({ event: null }), []) // no event in the run: nobody, never everybody
})

it("texts for people show dates readable, everything else stays", async () => {
  const { readable, simulate } = await import("./graph.ts")
  const { createT } = await import("../i18n/translate.ts")
  const show = readable(createT("de", {}).date)
  assert.equal(show("2026-12-31T22:30:00+00:00"), "31.12.2026, 23:30") // Berlin
  assert.equal(show("2026-12-31"), "31.12.2026")
  assert.equal(show("Session 2026-12-31"), "Session 2026-12-31")
  assert.equal(show("2026-13-99"), "2026-13-99")
  const g = { nodes: [n("t", "trigger", { event: "event.cancelled" }), n("m", "notify_team", { text: "{event.starts_at}" }), n("s", "set_field", { field: "event.custom.x", value: "{event.starts_at}" })], edges: [e("t", "m"), e("m", "s")] }
  const trace = await simulate(g, { event: { starts_at: "2026-12-31T22:30:00+00:00" } }, undefined, 100, show)
  assert.equal(trace[1].preview.text, "31.12.2026, 23:30")
  assert.equal(trace[2].preview.value, "2026-12-31T22:30:00+00:00")
})

it("data steps: a rule without a field or value is incomplete (an empty value would match records without one)", () => {
  const g = (type, rules, extra) => ({ nodes: [n("t", "trigger", { event: "event.cancelled" }), n("f", type, { object: "guest", rules, ...extra }), n("m", "add_tag", { tag: "x" })], edges: [e("t", "f"), e("f", "m")] })
  const keys = (...a) => validate(g(...a)).map((p) => p.key)
  const rule = (field, value, op = "eq") => ({ field, op, value })
  for (const type of ["for_each", "find_record"]) {
    assert.deepEqual(keys(type, [rule("guest.guest_list.event_id", "")]), ["incomplete"], type)
    assert.deepEqual(keys(type, [rule("guest.name", "  ")]), ["incomplete"], type)
    assert.deepEqual(keys(type, [rule("guest.", "x")]), ["incomplete"], type)
    assert.deepEqual(keys(type, [rule("guest.guest_list.event_id", "{event.id}"), rule("guest.email", "", "not_empty"), rule("guest.note", "", "empty")]), [], type)
    assert.deepEqual(keys(type, []), [], type)
  }
  assert.deepEqual(keys("aggregate", [rule("guest.name", "")], { op: "count" }), ["incomplete"])
})
