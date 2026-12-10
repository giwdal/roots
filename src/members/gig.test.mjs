import assert from "node:assert/strict"
import { test } from "node:test"
import { addMonths, gigPlan } from "./gig.ts"

const base = { today: "2026-12-10", eventId: "e1", gigTypeId: "dj", months: 6, upcoming: false }
const m = (x) => ({ id: "m1", type_id: "full", starts_on: "2026-01-01", ends_on: null, interval: "quarter", fee_cents: 3000, fee_free_until: null, ...x })

test("no membership: gig type for 6 months from today", () => {
  assert.deepEqual(gigPlan({ ...base, running: null }), { kind: "new", starts_on: "2026-12-10", ends_on: "2027-06-09" })
  assert.deepEqual(gigPlan({ ...base, running: null, upcoming: true }), { kind: "blocked" })
})

test("free membership (Trial) switches to the gig type", () => {
  const trial = m({ type_id: "trial", interval: "none", fee_cents: 0, starts_on: "2026-11-01" })
  assert.deepEqual(gigPlan({ ...base, running: trial }), { kind: "switch", end_id: "m1", end_on: "2026-12-09", starts_on: "2026-12-10", ends_on: "2027-06-09" })
  // Trial started today: it keeps today, the gig type starts tomorrow
  assert.deepEqual(gigPlan({ ...base, running: { ...trial, starts_on: "2026-12-10" } }), { kind: "switch", end_id: "m1", end_on: "2026-12-10", starts_on: "2026-12-11", ends_on: "2027-06-10" })
})

test("gig type running: 6 more months from its end", () => {
  assert.deepEqual(gigPlan({ ...base, running: m({ type_id: "dj", interval: "none", fee_cents: 0, ends_on: "2027-02-28" }) }), { kind: "extend", id: "m1", ends_on: "2027-08-28" })
})

test("paying member: the next two quarters are free", () => {
  assert.deepEqual(gigPlan({ ...base, running: m() }), { kind: "pause", id: "m1", fee_free_until: "2027-06-30" })
  // an earlier voucher further out: the pause follows it
  assert.deepEqual(gigPlan({ ...base, running: m({ fee_free_until: "2027-03-31" }) }), { kind: "pause", id: "m1", fee_free_until: "2027-09-30" })
  // yearly payer: 6 months round to one year
  assert.deepEqual(gigPlan({ ...base, running: m({ interval: "year" }) }), { kind: "pause", id: "m1", fee_free_until: "2027-12-31" })
})

test("the same event's gig counts once", () => {
  assert.deepEqual(gigPlan({ ...base, running: m({ gig_event: "e1" }) }), { kind: "done" })
})

test("addMonths clamps to the month's end", () => {
  assert.equal(addMonths("2026-08-31", 6), "2027-02-28")
})
