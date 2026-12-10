import assert from "node:assert/strict"
import { test } from "node:test"
import { sendSource } from "./source.ts"

const node = (data) => ({ id: "n1", data })
const wf = (data) => ({ id: "w1", deleted_at: null, graph: { nodes: [node(data)] } })
const send = { org_id: "o1", workflow_id: "w1", workflow_node: "n1" }
const tpl = { id: "t1", org_id: "o1", subject: "S", body: "B", format: "html" }

test("workflow node with a template renders the template", () => {
  const r = sendSource(send, { workflows: [wf({ template_id: "t1", subject: "", body: "" })], templates: [tpl] })
  assert.deepEqual(r, { subject: "S", body: "B", format: "html" })
})
test("template missing or from another org", () => {
  const w = [wf({ template_id: "t1" })]
  assert.equal(sendSource(send, { workflows: w, templates: [] }), "missing")
  assert.equal(sendSource(send, { workflows: w, templates: [{ ...tpl, org_id: "o2" }] }), "missing")
})
test("node without template keeps its own text", () => {
  assert.deepEqual(sendSource(send, { workflows: [wf({ subject: "x", body: "y" })] }), { subject: "x", body: "y", format: "rich" })
})
test("deleted campaign, inactive automation, unknown workflow", () => {
  assert.equal(sendSource({ org_id: "o1", campaign_id: "c" }, { campaigns: [{ id: "c", subject: "", body: "", format: "rich", deleted_at: "x" }] }), null)
  assert.equal(sendSource({ org_id: "o1", automation_id: "a" }, { automations: [{ id: "a", subject: "", body: "", format: "rich", active: false }] }), null)
  assert.equal(sendSource(send, { workflows: [] }), null)
})
