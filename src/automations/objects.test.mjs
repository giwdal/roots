import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { test } from "node:test"
import { NOT_OBJECTS, OBJECTS, objectsFor, parseRecordTrigger, pickFields, recordTrigger } from "./objects.ts"

// New features adapt: every audited table is either a workflow object or deliberately listed in NOT_OBJECTS.
test("every audited table is a workflow object or listed as not one", () => {
  const dir = new URL("../../supabase/migrations/", import.meta.url)
  const audited = new Set(readdirSync(dir).flatMap((f) => [...readFileSync(new URL(f, dir), "utf8").matchAll(/enable_audit\('public\.([a-z_]+)'\)/g)].map((m) => m[1])))
  const known = new Set([...Object.values(OBJECTS).map((o) => o.table), ...NOT_OBJECTS])
  assert.deepEqual([...audited].filter((t) => !known.has(t)).sort(), [], "add these tables to OBJECTS (src/automations/objects.ts) or NOT_OBJECTS")
  for (const [k, o] of Object.entries(OBJECTS)) for (const target of Object.values(o.relations ?? {})) assert.ok(target in OBJECTS, `${k} relates to unknown ${target}`)
})

test("record triggers and the objects they bring", () => {
  assert.equal(recordTrigger("ticket", "insert"), "record:tickets:insert")
  assert.deepEqual(parseRecordTrigger("record:tickets:insert"), { object: "ticket", action: "insert" })
  assert.equal(parseRecordTrigger("record:api_keys:insert"), null)
  assert.deepEqual(objectsFor("record:tickets:insert"), ["ticket", "event", "order", "contact", "ticket_type", "membership", "now"])
  assert.ok(objectsFor("record:member_dues:update").includes("contact")) // due → membership → person (two hops)
  assert.deepEqual(objectsFor("record:tickets:insert", new Set(["tickets", "events"])), ["ticket", "event", "ticket_type", "now"])
  assert.deepEqual(pickFields("membership", { id: "m", iban: "DE…", ends_on: null, contact_id: "c", type_id: "t" }), { id: "m", ends_on: null, type_id: "t", contact_id: "c", custom: {} })
})

test("schedules and creatable objects", async () => {
  const { creatableFor } = await import("./objects.ts")
  assert.deepEqual(objectsFor("schedule"), ["now"])
  assert.deepEqual(objectsFor("schedule:membership"), ["membership", "contact", "membership_type", "now"])
  assert.ok(!creatableFor("schedule").includes("note") && creatableFor("schedule").includes("event")) // no person in the run: nothing linked to one
  assert.ok(creatableFor("contact.created").includes("membership"))
})

test("form answers: flat person fields, custom, membership without bank details, accepted consents", async () => {
  const { pickFields } = await import("./objects.ts")
  const row = { id: "s", status: "new", data: { contact: { first_name: "Ana" }, custom: { level: "pro" }, membership: { type_id: "t", starts_on: null, iban: "DE02120300000000202051", bic: "X" }, consents: [{ label: "AGB", accepted: true }, { label: "News", accepted: false }] } }
  assert.deepEqual(pickFields("submission", row).answers, { first_name: "Ana", custom: { level: "pro" }, membership: { type_id: "t", starts_on: null, iban: "DE02…2051" }, consents: ["AGB"] })
})

test("searching reaches one relation further, loaded with the rows and filtered in the database", async () => {
  const { def, searchFields, searchPlan } = await import("./objects.ts")
  assert.deepEqual(searchFields("guest").find((f) => f.key === "guest_list.event_id"), { key: "guest_list.event_id", kind: "link", target: "event" })
  const E = "11111111-1111-4111-8111-111111111111"
  const rule = (field, value, op = "eq") => ({ field, op, value })
  // The relation is loaded; an id is matched in the database (inner join), the rest in code.
  assert.deepEqual(searchPlan("guest", [rule("guest.guest_list.event_id", E), rule("guest.email", "", "not_empty")]), { select: "*, guest_list:guest_lists!list_id!inner(*)", eq: [["guest_list.event_id", E]], related: ["guest_list"] })
  assert.deepEqual(searchPlan("guest", [rule("guest.list_id", E)]), { select: "*", eq: [["list_id", E]], related: [] })
  // Unfilled placeholders and unknown fields never reach the database.
  assert.deepEqual(searchPlan("guest", [rule("guest.guest_list.event_id", "{event.id}"), rule("guest.secret", E)]), { select: "*, guest_list:guest_lists!list_id(*)", eq: [], related: ["guest_list"] })
  // The related record sits under its object's name: no field may have that name, no two relations the same target.
  for (const k of Object.keys(OBJECTS)) {
    const targets = Object.values(def(k).relations ?? {})
    assert.equal(new Set(targets).size, targets.length, k)
    for (const f of def(k).fields) assert.ok(!targets.includes(f.key), `${k}.${f.key}`)
  }
})

test("a found row: catalog fields, its related record, nothing from the trash", async () => {
  const { searchRow } = await import("./objects.ts")
  const list = { id: "l", name: "Crew", event_id: "e", link_token: "secret", deleted_at: null }
  const guest = { id: "g", list_id: "l", name: "Ana", email: "a@b.de", ticket_id: "t", guest_list: list }
  assert.deepEqual(searchRow("guest", ["guest_list"], guest), { id: "g", list_id: "l", name: "Ana", email: "a@b.de", guest_list: { id: "l", name: "Crew", event_id: "e" } })
  assert.equal(searchRow("guest", ["guest_list"], { ...guest, guest_list: { ...list, deleted_at: "2026-12-27T10:00:00Z" } }), null) // the list is in the trash
  assert.equal(searchRow("contact", [], { id: "c", deleted_at: "2026-12-27T10:00:00Z" }), null)
  assert.equal(searchRow("guest", ["guest_list"], { ...guest, guest_list: null }).guest_list, null)
})
