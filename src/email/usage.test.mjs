import assert from "node:assert/strict"
import { test } from "node:test"
import { confirmFormName, usageOf } from "./usage.ts"

const none = { workflows: [], forms: [], shop: null, events: [], isDefault: false }
const flow = (over) => ({
  id: "w1",
  name: "Willkommen",
  active: true,
  deleted_at: null,
  graph: { nodes: [{ id: "trigger", type: "trigger", data: {} }, { id: "n2", type: "send_email", data: { template_id: "t1" } }], edges: [] },
  ...over,
})

test("an active workflow that sends the template", () => {
  assert.deepEqual(usageOf("t1", { ...none, workflows: [flow()] }), [{ kind: "workflow", id: "w1", name: "Willkommen", active: true, node: "n2" }])
})

test("a deleted workflow does not count", () => {
  assert.deepEqual(usageOf("t1", { ...none, workflows: [flow({ deleted_at: "2026-12-01T00:00:00Z" })] }), [])
})

test("a form using it as confirmation and as thank-you mail: two entries", () => {
  const forms = [{ id: "f1", title: "Anmeldung", deleted_at: null, settings: { confirm: { template_id: "t1" }, reply_template_id: "t1" } }]
  assert.deepEqual(usageOf("t1", { ...none, forms }), [
    { kind: "form", id: "f1", name: "Anmeldung", field: "confirm" },
    { kind: "form", id: "f1", name: "Anmeldung", field: "reply" },
  ])
})

test("a shop buyer mail", () => {
  assert.deepEqual(usageOf("t1", { ...none, shop: { paid: { template_id: "t1" }, ready: { template_id: "t2" } } }), [{ kind: "shop", mailKind: "paid" }])
})

test("an event and the default", () => {
  const events = [{ id: "e1", title: "Sommerfest", email_template_id: "t1", deleted_at: null }]
  assert.deepEqual(usageOf("t1", { ...none, events, isDefault: true }), [{ kind: "event", id: "e1", name: "Sommerfest" }, { kind: "default" }])
})

test("nothing uses it", () => {
  assert.deepEqual(usageOf("t1", { ...none, workflows: [flow({ graph: { nodes: [], edges: [] } })], shop: {}, events: [{ id: "e1", title: "x", email_template_id: "t2", deleted_at: null }] }), [])
})

test("confirmFormName: the form that sends it as confirmation mail", () => {
  assert.equal(confirmFormName([{ kind: "form", id: "f1", name: "Beitritt", field: "reply" }]), undefined)
  assert.equal(confirmFormName([{ kind: "default" }, { kind: "form", id: "f1", name: "Beitritt", field: "confirm" }]), "Beitritt")
})
