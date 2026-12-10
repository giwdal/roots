import assert from "node:assert/strict"
import { test } from "node:test"
import { validate } from "../automations/graph.ts"
import { automationGraph, shopTemplates, waitFor } from "./migrate.ts"

test("automationGraph without delay: trigger + email", () => {
  const { graph, node } = automationGraph({ event_type: "contact.created", delay_minutes: 0 }, "t")
  assert.equal(graph.nodes.length, 2)
  assert.equal(graph.edges.length, 1)
  assert.equal(graph.nodes.find((n) => n.id === node).type, "send_email")
})

test("automationGraph with delay: trigger, wait, email", () => {
  const { graph } = automationGraph({ event_type: "membership.started", delay_minutes: 1440 }, "11111111-1111-4111-8111-111111111111")
  const by = (type) => graph.nodes.find((n) => n.type === type)
  assert.deepEqual(by("trigger").data, { event: "membership.started" })
  assert.deepEqual(by("wait").data, { mode: "for", amount: 1, unit: "days" })
  assert.deepEqual(by("send_email").data, { to: "{email}", template_id: "11111111-1111-4111-8111-111111111111", subject: "", body: "" })
  assert.deepEqual(validate(graph), [])
  assert.ok(graph.nodes.every((n) => n.position))
})

test("waitFor picks the unit", () => {
  assert.deepEqual(waitFor(90), { mode: "for", amount: 90, unit: "minutes" })
  assert.equal(waitFor(120).amount, 2)
  assert.equal(waitFor(120).unit, "hours")
  assert.equal(waitFor(525600).amount, 365)
  assert.deepEqual([waitFor(100_001).amount, waitFor(100_001).unit], [1667, "hours"])
})

const label = (k) => `L-${k}`
let n = 0
const id = () => `id${++n}`
const frame = { subject: "{title}", body: "<p>Hallo</p>{message}", format: "html" }

test("shopTemplates: own text becomes a template, idempotent", () => {
  const r = shopTemplates({ paid: { message: "Danke {name}!\nBis bald" }, ready: { off: true } }, frame, label, id)
  assert.equal(r.templates.length, 1)
  assert.equal(r.templates[0].body, "<p>Hallo</p><p>Danke {name}!<br>Bis bald</p>{details}")
  assert.equal(r.templates[0].name, "Shop: L-paid")
  assert.deepEqual(r.mails.paid, { template_id: r.templates[0].id })
  assert.deepEqual(r.mails.ready, { off: true })
  assert.equal(shopTemplates(r.mails, frame, label, id).templates.length, 0)
})

test("shopTemplates: text frame raw, html escaped", () => {
  const t = shopTemplates({ paid: { message: "A\nB" } }, { subject: "s", body: "{message}", format: "text" }, label, id)
  assert.equal(t.templates[0].body, "A\nB\n\n{details}")
  const h = shopTemplates({ paid: { message: "a <b>" } }, { ...frame, format: "rich" }, label, id)
  assert.match(h.templates[0].body, /a &lt;b&gt;/)
})

test("shopTemplates: frame without {message} stays unchanged", () => {
  const r = shopTemplates({ paid: { message: "x" } }, { subject: "s", body: "<p>Hi</p>", format: "rich" }, label, id)
  assert.equal(r.templates[0].body, "<p>Hi</p>")
})

test("shopTemplates: blank text creates no template, message removed", () => {
  const r = shopTemplates({ paid: { message: "  \n ", off: true } }, frame, label, id)
  assert.equal(r.templates.length, 0)
  assert.deepEqual(r.mails.paid, { off: true })
})

test("shopTemplates: message beside an existing template_id is removed", () => {
  const r = shopTemplates({ paid: { template_id: "T", message: "old", off: true } }, frame, label, id)
  assert.equal(r.templates.length, 0)
  assert.deepEqual(r.mails.paid, { template_id: "T", off: true })
})
