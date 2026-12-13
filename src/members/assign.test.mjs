import assert from "node:assert/strict"
import { test } from "node:test"
import { addMonths, assignPlan } from "./assign.ts"

const today = "2026-12-13"
const extra = { id: "extra", term_months: 6, additional: true }
const full = { id: "full", term_months: null, additional: false }
const m = (x) => ({ id: "m1", type_id: "full", starts_on: "2026-01-01", ends_on: null, additional: false, paying: true, door_event: null, ...x })
const plan = (type, memberships) => assignPlan({ today, eventId: "e1", type, memberships })

test("no membership: new, term from today", () => {
  assert.deepEqual(plan({ ...extra, additional: false }, []), { kind: "new", starts_on: today, ends_on: "2027-06-12", pauses: [] })
  assert.deepEqual(plan(full, []), { kind: "new", starts_on: today, ends_on: null, pauses: [] })
})

test("same type running: extended by the term from its end", () => {
  assert.deepEqual(plan(extra, [m({ id: "x1", type_id: "extra", additional: true, paying: false, starts_on: "2026-07-01", ends_on: "2026-12-31" })]), { kind: "extend", id: "x1", ends_on: "2027-06-30" })
})

test("extend chains the term from the day after the end", () => {
  assert.deepEqual(plan(extra, [m({ id: "x1", type_id: "extra", additional: true, paying: false, ends_on: "2027-02-28" })]), { kind: "extend", id: "x1", ends_on: "2027-08-31" })
})

test("same paid type running: blocked (never extended at the door)", () => {
  assert.deepEqual(plan({ ...extra, paid: true }, [m({ id: "x1", type_id: "extra", additional: true, ends_on: "2026-12-31" })]), { kind: "blocked" })
})

test("same type, already set at this event: done", () => {
  assert.deepEqual(plan(extra, [m({ id: "x1", type_id: "extra", additional: true, paying: false, ends_on: "2026-12-31", door_event: "e1" })]), { kind: "done" })
})

test("normal type while a normal one runs: blocked", () => {
  assert.deepEqual(plan({ id: "trial", term_months: null, additional: false }, [m({})]), { kind: "blocked" })
  // a later one counts too
  assert.deepEqual(plan({ id: "trial", term_months: null, additional: false }, [m({ starts_on: "2027-01-01" })]), { kind: "blocked" })
})

test("additional type while a paying one runs: new, the paying one pauses", () => {
  assert.deepEqual(plan(extra, [m({ id: "f1" })]), { kind: "new", starts_on: today, ends_on: "2027-06-12", pauses: [{ id: "f1", until: "2027-06-12" }] })
})

test("additional type while a free one (Trial) runs: new, nothing pauses", () => {
  assert.deepEqual(plan(extra, [m({ id: "t1", type_id: "trial", paying: false })]), { kind: "new", starts_on: today, ends_on: "2027-06-12", pauses: [] })
})

test("two additional ones: blocked; ended ones don't count", () => {
  assert.deepEqual(plan(extra, [m({ id: "h1", type_id: "honour", additional: true, paying: false })]), { kind: "blocked" })
  assert.deepEqual(plan(full, [m({ ends_on: "2026-12-12" })]), { kind: "new", starts_on: today, ends_on: null, pauses: [] })
})

test("addMonths clamps to the month's end", () => {
  assert.equal(addMonths("2026-08-31", 6), "2027-02-28")
})

import { pickCurrent } from "./assign.ts"
const p = (x) => ({ id: "a", starts_on: "2026-01-01", ends_on: null, paused_from: null, paused_until: null, additional: false, ...x })

test("pickCurrent: additional beats a paused full", () => {
  const full = p({ id: "f", paused_from: "2026-12-01", paused_until: "2027-06-01" })
  assert.equal(pickCurrent([full, p({ id: "dj", additional: true, starts_on: "2026-12-01" })], today).id, "dj")
})
test("pickCurrent: additional beats a running trial", () => {
  assert.equal(pickCurrent([p({ id: "t", starts_on: "2026-12-10" }), p({ id: "dj", additional: true })], today).id, "dj")
})
test("pickCurrent: running beats later and ended; only ended = newest", () => {
  assert.equal(pickCurrent([p({ id: "n", starts_on: "2027-01-01" }), p({ id: "r" })], today).id, "r")
  assert.equal(pickCurrent([p({ id: "o", ends_on: "2025-12-31" }), p({ id: "n", starts_on: "2026-02-01", ends_on: "2026-06-30" })], today).id, "n")
  assert.equal(pickCurrent([], today), null)
})
test("pickCurrent: an ended additional doesn't beat a newer upcoming normal one", () => {
  const ended = p({ id: "dj", additional: true, starts_on: "2026-06-01", ends_on: "2026-09-30" })
  assert.equal(pickCurrent([ended, p({ id: "n", starts_on: "2027-01-01" })], today).id, "n")
})

import { pauseNote } from "./pause-note.ts"
test("pauseNote: finds who paused and who is paused", () => {
  const r = (x) => ({ id: "a", member_no: "1", type: "T", paused_from: null, paused_until: null, paused_by: null, ...x })
  const full = r({ id: "f", paused_from: "2026-12-01", paused_until: "2027-06-01", paused_by: "dj" })
  const dj = r({ id: "dj" })
  assert.equal(pauseNote(full, [dj], today).by.id, "dj")
  assert.deepEqual(pauseNote(dj, [full], today).pauses.map((x) => x.id), ["f"])
  assert.equal(pauseNote({ ...full, paused_until: "2026-12-01" }, [dj], today).by, null)
})

test("pauseNote: a pause that starts later shows nothing yet", () => {
  const r = (x) => ({ id: "a", member_no: "1", type: "T", paused_from: null, paused_until: null, paused_by: null, ...x })
  const full = r({ id: "f", paused_from: "2027-01-01", paused_until: "2027-06-01", paused_by: "dj" })
  assert.equal(pauseNote(full, [r({ id: "dj" })], today).by, null)
  assert.deepEqual(pauseNote(r({ id: "dj" }), [full], today).pauses, [])
})
