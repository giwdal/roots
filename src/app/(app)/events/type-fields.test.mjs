import assert from "node:assert/strict"
import { test } from "node:test"
import { readEventType, templateSlug } from "./type-fields.ts"

test("name is required, colour must be known, active defaults to on", () => {
  assert.equal(readEventType({ name: " " }).error, "errors.invalid_input")
  assert.equal(readEventType({ name: "A", color: "neon" }).error, "errors.invalid_input")
  assert.deepEqual(readEventType({ name: " Session ", color: "gray" }).row, { name: "Session", color: "gray", active: true, template_event_id: null, repeat_every: null, repeat_count: null })
  assert.equal(readEventType({ name: "A", active: false }).row.active, false)
  assert.equal(readEventType({ name: "A", color: "" }).row.color, null)
})

test("template and repeat: optional, checked", () => {
  const id = "00000000-0000-4000-8000-000000000001"
  assert.deepEqual(readEventType({ name: "A", template_event_id: id, repeat_every: "week", repeat_count: "8" }).row, { name: "A", color: null, active: true, template_event_id: id, repeat_every: "week", repeat_count: 8 })
  assert.equal(readEventType({ name: "A", repeat_every: "" }).row.repeat_every, null)
  assert.equal(readEventType({ name: "A", repeat_every: "daily" }).error, "errors.invalid_input")
  assert.equal(readEventType({ name: "A", repeat_count: 1 }).error, "errors.invalid_input")
  assert.equal(readEventType({ name: "A", repeat_count: 53 }).error, "errors.invalid_input")
  assert.equal(readEventType({ name: "A", template_event_id: "nope" }).error, "errors.invalid_input")
})

test("a template gets its own slug, never the type's name", () => {
  const a = templateSlug()
  assert.match(a, /^vorlage-[0-9a-f]{8}$/)
  assert.notEqual(a, templateSlug())
})
