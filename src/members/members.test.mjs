import assert from "node:assert/strict"
import { test } from "node:test"
import { activationDues, billable, collectible, duesAfterPause, coversPeriod, earliestEnd, isPaused, joiningShare, paidUntil, periodEnd, periodFee, periodOf, periods, previousPeriod, reminderScope } from "./dues.ts"
import { localAdmit, queuedMember, visitLimitReached } from "./door.ts"
import { pain008, sepaText } from "./sepa.ts"

test("periods are calendar-aligned and start inside the range", () => {
  assert.deepEqual(periods("year", "2027-01-01", "2027-12-31"), [{ start: "2027-01-01", end: "2027-12-31" }])
  assert.deepEqual(periods("quarter", "2027-02-15", "2027-09-30").map((p) => p.start), ["2027-04-01", "2027-07-01"])
  assert.deepEqual(periods("month", "2027-11-01", "2028-01-31").map((p) => p.end), ["2027-11-30", "2027-12-31", "2028-01-31"])
  assert.deepEqual(periods("none", "2027-01-01", "2027-12-31"), [])
})

test("membership covers a period when they overlap", () => {
  const q = { start: "2027-04-01", end: "2027-06-30" }
  assert.ok(coversPeriod({ starts_on: "2027-05-10", ends_on: null }, q))
  assert.ok(!coversPeriod({ starts_on: "2026-01-01", ends_on: "2027-03-31" }, q))
})

test("earliest end: notice, then end of the billing period", () => {
  assert.equal(earliestEnd("2027-09-15", 3, "year"), "2027-12-31")
  assert.equal(earliestEnd("2027-10-01", 3, "year"), "2028-12-31")
  assert.equal(earliestEnd("2027-02-10", 1, "quarter"), "2027-03-31")
  assert.equal(earliestEnd("2027-02-10", 0, "none"), "2027-02-10")
})

test("pain.008 sums, counts and cleans names", () => {
  const xml = pain008({
    messageId: "ROOTS-1",
    createdAt: new Date("2027-01-02T10:00:00Z"),
    collectionOn: "2027-01-15",
    creditor: { name: "TSV Müller & Söhne e.V.", iban: "DE02120300000000202051", creditorId: "DE98ZZZ09999999999" },
    debits: [
      { id: "a", name: "Jörg Groß", iban: "DE02100100100006820101", mandateRef: "M000001", mandateDate: "2026-05-01", amountCents: 6000, text: "Beitrag 2027" },
      { id: "b", name: "Ana", iban: "DE02100100100006820101", bic: "PBNKDEFF", mandateRef: "M000002", mandateDate: "2026-05-01", amountCents: 1250, text: "Beitrag 2027" },
    ],
  })
  assert.match(xml, /<NbOfTxs>2<\/NbOfTxs><CtrlSum>72.50<\/CtrlSum>/)
  assert.match(xml, /<Nm>TSV Mueller \+ Soehne e.V.<\/Nm>/)
  assert.match(xml, /<Nm>Joerg Gross<\/Nm>/)
  assert.match(xml, /<Id>NOTPROVIDED<\/Id>/)
  assert.equal(sepaText("Café <b>", 70), "Cafe b")
})

test("pro-rata counts the months a membership touches", () => {
  const year = { start: "2027-01-01", end: "2027-12-31" }
  assert.equal(periodFee(6000, "year", year, { starts_on: "2027-11-15", ends_on: null }, true), 1000)
  assert.equal(periodFee(6000, "year", year, { starts_on: "2027-11-15", ends_on: null }, false), 6000)
  assert.equal(periodFee(6000, "year", year, { starts_on: "2020-01-01", ends_on: "2027-03-31" }, true), 1500)
})

test("member import row: contact + membership, German dates, type by name", async () => {
  const { readMember } = await import("./fields.ts")
  const types = [{ id: "t1", name: "Vollmitglied" }, { id: "t2", name: "Jugend" }]
  const row = { first_name: "Ana", email: "ana@x.de", "membership.type": "jugend", "membership.starts_on": "01.03.2019", "membership.number": "M-0042", "membership.iban": "DE02 1203 0000 0000 2020 51" }
  const r = readMember((k) => row[k] ?? "", types, [], "2027-01-01")
  assert.ok("row" in r, JSON.stringify(r))
  assert.equal(r.row.membership.type_id, "t2")
  assert.equal(r.row.membership.starts_on, "2019-03-01")
  assert.equal(r.row.membership.number, 42)
  assert.equal(r.row.membership.member_no, "M-0042")
  assert.equal(r.row.membership.mandate_signed_on, "2019-03-01")
  assert.equal(readMember((k) => ({ ...row, "membership.type": "Gold" })[k] ?? "", types, [], "2027-01-01").error, "errors.unknown_membership_type")
  const single = readMember((k) => ({ first_name: "B" })[k] ?? "", [types[0]], [], "2027-01-01")
  assert.equal(single.row.membership.type_id, "t1")
  assert.equal(single.row.membership.starts_on, "2027-01-01")
})

test("pause: no fee for periods fully inside it, pro-rata skips paused months", () => {
  const m = { starts_on: "2027-01-01", ends_on: null, paused_from: "2027-03-15", paused_until: "2027-06-30" }
  assert.ok(isPaused(m, "2027-04-01") && !isPaused(m, "2027-07-01") && isPaused({ ...m, paused_until: null }, "2030-01-01"))
  assert.ok(billable(m, { start: "2027-03-01", end: "2027-03-31" }))
  assert.ok(!billable(m, { start: "2027-04-01", end: "2027-06-30" }))
  assert.equal(periodFee(1200, "year", { start: "2027-01-01", end: "2027-12-31" }, m, true), 900)
})

test("fee-free until (DJ voucher): periods ending on or before it are free", () => {
  const m = { starts_on: "2027-01-01", ends_on: null, fee_free_until: "2027-06-30" }
  assert.ok(!billable(m, { start: "2027-04-01", end: "2027-06-30" }))
  assert.ok(billable(m, { start: "2027-07-01", end: "2027-09-30" }))
  assert.equal(periodFee(1200, "year", { start: "2027-01-01", end: "2027-12-31" }, m, true), 600)
})

test("reminderScope counts only overdue dues outside a SEPA run, people by membership", () => {
  const open = [
    { membership_id: "a", amount_cents: 4400, due_on: "2026-10-01", run_id: null },
    { membership_id: "a", amount_cents: 1200, due_on: "2026-10-02", run_id: null },
    { membership_id: "b", amount_cents: 4400, due_on: "2026-10-03", run_id: "run-1" }, // collected by the bank
    { membership_id: "c", amount_cents: 9900, due_on: "2026-12-01", run_id: null }, // not due yet
  ]
  assert.deepEqual(reminderScope(open, "2026-11-04"), { people: 1, cents: 5600 })
  assert.deepEqual(reminderScope([], "2026-11-04"), { people: 0, cents: 0 })
})

test("paid until: end of the last paid period without gaps", () => {
  const fee = (period_start, status) => ({ kind: "fee", period_start, status })
  assert.equal(periodEnd("2026-04-01", "quarter"), "2026-06-30")
  assert.equal(periodEnd("2026-01-01", "year"), "2026-12-31")
  assert.equal(paidUntil([fee("2026-01-01", "paid"), fee("2026-04-01", "paid"), fee("2026-07-01", "open")], "quarter"), "2026-06-30")
  assert.equal(paidUntil([fee("2026-04-01", "paid"), fee("2026-01-01", "open")], "quarter"), null) // gap at the start
  assert.equal(paidUntil([fee("2026-01-01", "paid"), fee("2026-04-01", "cancelled"), fee("2026-07-01", "paid")], "quarter"), "2026-09-30")
  assert.equal(paidUntil([{ kind: "entry", period_start: null, status: "paid" }], "quarter"), null)
})

test("door offline: same rules as member_door", () => {
  const now = "2026-11-20T21:00:00Z"
  const m = { result: "member", contact_id: "c1", visits: 1, visit_limit: 2, event_counts: true }
  assert.equal(visitLimitReached({ visits: 9, visit_limit: null }), false)
  let r = localAdmit(m, false, now)
  assert.equal(r.member.result, "ok"); assert.equal(r.member.visits, 2); assert.equal(r.queue, "member:c1")
  r = localAdmit({ ...m, visits: 2 }, false, now)
  assert.equal(r.member.result, "limit"); assert.equal(r.queue, undefined)
  r = localAdmit({ ...m, visits: 2 }, true, now)
  assert.equal(r.member.result, "ok"); assert.equal(r.queue, "member:c1:override")
  r = localAdmit({ ...m, event_counts: false }, false, now)
  assert.equal(r.member.visits, 1) // non-counting event: let in, not counted
  r = localAdmit({ ...m, visits: 2, event_counts: false }, false, now)
  assert.equal(r.member.result, "ok") // limit reached but this event doesn't count: stays open
  r = localAdmit({ ...m, visits: 2, checked_in_at: now }, false, now)
  assert.equal(r.member.result, "already") // already beats limit
  r = localAdmit({ ...m, visit_limit: null, visits: 50 }, false, now)
  assert.equal(r.member.result, "ok") // no limit, no block
  assert.deepEqual(queuedMember("member:c1:override"), { contactId: "c1", override: true })
  assert.deepEqual(queuedMember("member:c1"), { contactId: "c1", override: false })
  assert.equal(queuedMember("ABCDEFGHJK"), null)
})

test("joining month by thirds or days, rounded down to whole euros; months stays as before", () => {
  const q4 = periodOf("quarter", "2026-11-14")
  assert.deepEqual(q4, { start: "2026-10-01", end: "2026-12-31" })
  const m = { starts_on: "2026-11-14", ends_on: null }
  assert.equal(periodFee(3000, "quarter", q4, m, true, "thirds"), 1600) // Nov 2/3 + Dec = 5/3 of 10 € = 16.67 → 16 €
  assert.equal(periodFee(3000, "quarter", q4, m, true, "months"), 2000) // Nov + Dec
  assert.equal(periodFee(3000, "quarter", q4, m, true, "days"), 1500) // Nov 17/30 + Dec = 15.67 → 15 €
  assert.equal(periodFee(3000, "quarter", q4, m, false, "thirds"), 3000) // no pro-rata: full period
  assert.equal(joiningShare("2026-11-10", "thirds"), 1)
  assert.equal(joiningShare("2026-11-21", "thirds"), 1 / 3)
  assert.equal(periodFee(1500, "month", periodOf("month", "2026-11-25"), { starts_on: "2026-11-25", ends_on: null }, true, "thirds"), 500)
})

test("first payment at sign-up: pro-rata period fee plus entry fee", async () => {
  const { firstPayment } = await import("./dues.ts")
  const full = { fee_cents: 3000, interval: "quarter", prorate: true, prorate_by: "thirds", entry_fee_cents: 0 }
  assert.deepEqual(firstPayment(full, "2026-11-14"), { period: { start: "2026-10-01", end: "2026-12-31" }, fee: 1600, entry: 0, total: 1600 })
  assert.equal(firstPayment({ ...full, entry_fee_cents: 500 }, "2026-10-05").total, 3500) // day 1–10 = full quarter + entry
  assert.equal(firstPayment({ ...full, interval: "none" }, "2026-11-14").total, 0) // no period fee
})

test("SEPA run skips paused, ended and deleted memberships (#38)", () => {
  const on = "2026-12-10"
  assert.ok(collectible({ ends_on: null }, on))
  assert.ok(collectible({ ends_on: "2026-12-31" }, on), "still in notice period")
  assert.ok(!collectible({ ends_on: "2026-11-30" }, on), "ended before the collection")
  assert.ok(!collectible({ ends_on: null, paused_from: "2026-11-01", paused_until: "2027-01-31" }, on))
  assert.ok(!collectible({ ends_on: null, paused_from: "2026-11-01", paused_until: null }, on), "open pause")
  assert.ok(collectible({ ends_on: null, paused_from: "2026-11-01", paused_until: "2026-11-30" }, on), "pause over")
  assert.ok(!collectible({ ends_on: null, deleted_at: "2026-11-20T10:00:00Z" }, on))
})

test("activation dues: entry fee, first fee, nothing for free types", async () => {
  const { activationDues, firstPayment } = await import("./dues.ts")
  const one = { fee_cents: 0, interval: "none", prorate: false, prorate_by: "months", entry_fee_cents: 1000 }
  assert.deepEqual(activationDues(one, "2026-12-15"), [{ kind: "entry", amount_cents: 1000, period_start: null }])
  const q = { fee_cents: 3000, interval: "quarter", prorate: true, prorate_by: "thirds", entry_fee_cents: 0 }
  const p = firstPayment(q, "2026-12-15")
  assert.deepEqual(activationDues(q, "2026-12-15"), [{ kind: "fee", amount_cents: p.fee, period_start: p.period.start }])
  assert.deepEqual(activationDues({ ...q, entry_fee_cents: 500 }, "2026-12-15").map((d) => d.kind), ["entry", "fee"])
  assert.deepEqual(activationDues({ ...one, entry_fee_cents: 0 }, "2026-12-15"), [])
})

test("activation outcome: a paid order that created no membership says why", async () => {
  const { activationFailed } = await import("./door.ts")
  assert.equal(activationFailed({ door: true, activate: {}, membership_id: "x" }), null)
  assert.equal(activationFailed({ door: true, activate: {}, activate_failed: "used" }), "used")
  assert.equal(activationFailed({ door: true }), null) // not an activation
  assert.equal(activationFailed(null), null)
})

test("previous period: last month and last quarter, across the year end", () => {
  assert.deepEqual(previousPeriod("month", "2026-12-02"), { start: "2026-11-01", end: "2026-11-30" })
  assert.deepEqual(previousPeriod("month", "2027-01-15"), { start: "2026-12-01", end: "2026-12-31" })
  assert.deepEqual(previousPeriod("quarter", "2026-12-02"), { start: "2026-07-01", end: "2026-09-30" })
  assert.deepEqual(previousPeriod("quarter", "2027-02-10"), { start: "2026-10-01", end: "2026-12-31" })
})

test("periodFee: pause by an additional membership counts by day", () => {
  const m = { starts_on: "2026-01-01", ends_on: null, paused_from: "2026-02-10", paused_until: "2026-08-09", paused_by: "x" }
  // Q1 2026 = 90 days, 40 unpaused (1 Jan - 9 Feb)
  assert.equal(periodFee(9000, "quarter", { start: "2026-01-01", end: "2026-03-31" }, m, false), 4000)
  // Q3: 9 Aug paused, 10 Aug - 30 Sep = 52 of 92 days
  assert.equal(periodFee(9200, "quarter", { start: "2026-07-01", end: "2026-09-30" }, m, false), 5200)
})
test("duesAfterPause: open dues inside cancelled, current period re-added pro rata, paid kept", () => {
  const m = { starts_on: "2026-01-01", ends_on: null, paused_from: "2026-02-10", paused_until: "2026-08-09", paused_by: "x" }
  const r = duesAfterPause([
    { id: "q1", kind: "fee", period_start: "2026-01-01", status: "open", run_id: null, amount_cents: 9000 },
    { id: "q2", kind: "fee", period_start: "2026-04-01", status: "open", run_id: null, amount_cents: 9000 },
    { id: "q0", kind: "fee", period_start: "2025-10-01", status: "paid", run_id: null, amount_cents: 9000 },
  ], m, 9000, "quarter")
  assert.deepEqual(r.cancel, ["q1", "q2"])
  assert.deepEqual(r.add, [{ period_start: "2026-01-01", amount_cents: 4000 }])
  assert.equal(r.paidInPause, false)
})
test("duesAfterPause: a due in a SEPA run stays", () => {
  const m = { starts_on: "2026-01-01", ends_on: null, paused_from: "2026-02-10", paused_until: "2026-08-09", paused_by: "x" }
  const r = duesAfterPause([{ id: "q1", kind: "fee", period_start: "2026-01-01", status: "open", run_id: "r1", amount_cents: 9000 }], m, 9000, "quarter")
  assert.deepEqual(r.cancel, [])
  assert.deepEqual(r.add, [])
})
test("duesAfterPause: a paid fee inside the pause is kept and flagged", () => {
  const m = { starts_on: "2026-01-01", ends_on: null, paused_from: "2026-02-10", paused_until: "2026-08-09", paused_by: "x" }
  const r = duesAfterPause([{ id: "q1", kind: "fee", period_start: "2026-01-01", status: "paid", run_id: null, amount_cents: 9000 }], m, 9000, "quarter")
  assert.deepEqual(r, { cancel: [], add: [], paidInPause: true })
})
const due = (id, start, status, amount_cents, run_id = null, cancel_reason = null) => ({ id, kind: "fee", period_start: start, status, run_id, amount_cents, cancel_reason })
test("duesAfterPause: calling twice changes nothing the second time", () => {
  const m = { starts_on: "2026-01-01", ends_on: null, paused_from: "2026-02-10", paused_until: "2026-08-09", paused_by: "x" }
  const r = duesAfterPause([due("q1", "2026-01-01", "cancelled", 9000, null, "pause"), due("n1", "2026-01-01", "open", 4000), due("q2", "2026-04-01", "cancelled", 9000, null, "pause")], m, 9000, "quarter")
  assert.deepEqual(r, { cancel: [], add: [], paidInPause: false })
})
test("duesAfterPause: pause removed -> the partial due is replaced by the full fee", () => {
  const m = { starts_on: "2026-01-01", ends_on: null, paused_from: null, paused_until: null, paused_by: null }
  const r = duesAfterPause([due("q1", "2026-01-01", "cancelled", 9000, null, "pause"), due("n1", "2026-01-01", "open", 4000)], m, 9000, "quarter")
  assert.deepEqual(r.cancel, ["n1"])
  assert.deepEqual(r.add, [{ period_start: "2026-01-01", amount_cents: 9000 }])
})
test("duesAfterPause: pause shortened -> a period no longer touched is repriced to full", () => {
  const m = { starts_on: "2026-01-01", ends_on: null, paused_from: "2026-02-10", paused_until: "2026-03-20", paused_by: "x" }
  const r = duesAfterPause([due("q2", "2026-04-01", "cancelled", 9000, null, "pause"), due("n2", "2026-04-01", "open", 4000)], m, 9000, "quarter")
  assert.deepEqual(r.cancel, ["n2"])
  assert.deepEqual(r.add, [{ period_start: "2026-04-01", amount_cents: 9000 }])
})
test("duesAfterPause: an open due of a never paused membership stays, even if its amount differs", () => {
  const m = { starts_on: "2026-01-01", ends_on: null, paused_from: null, paused_until: null, paused_by: null }
  assert.deepEqual(duesAfterPause([due("a", "2026-01-01", "open", 8000)], m, 9000, "quarter"), { cancel: [], add: [], paidInPause: false })
})
test("duesAfterPause: a due cancelled by hand is not billed again", () => {
  const m = { starts_on: "2026-01-01", ends_on: null, paused_from: null, paused_until: null, paused_by: null }
  assert.deepEqual(duesAfterPause([due("a", "2026-01-01", "cancelled", 9000)], m, 9000, "quarter"), { cancel: [], add: [], paidInPause: false })
})
test("duesAfterPause: a fully paused period gets its fee when the pause is gone", () => {
  const m = { starts_on: "2026-01-01", ends_on: null, paused_from: null, paused_until: null, paused_by: null }
  const r = duesAfterPause([due("a", "2026-04-01", "cancelled", 9000, null, "pause")], m, 9000, "quarter")
  assert.deepEqual(r.add, [{ period_start: "2026-04-01", amount_cents: 9000 }])
  assert.deepEqual(r.cancel, [])
})
test("duesAfterPause: a replacement waived by hand is not billed again", () => {
  const m = { starts_on: "2026-01-01", ends_on: null, paused_from: null, paused_until: null, paused_by: null }
  const r = duesAfterPause([due("a", "2026-04-01", "cancelled", 9000, null, "pause"), due("b", "2026-04-01", "cancelled", 4000)], m, 9000, "quarter")
  assert.deepEqual(r, { cancel: [], add: [], paidInPause: false })
})
test("activationDues: paused from the start = entry fee only", () => {
  const t = { fee_cents: 9000, interval: "quarter", prorate: false, prorate_by: "months", entry_fee_cents: 2000 }
  const pause = { paused_from: "2026-02-10", paused_until: "2026-08-09", paused_by: "x" }
  assert.deepEqual(activationDues(t, "2026-02-10", pause), [{ kind: "entry", amount_cents: 2000, period_start: null }])
})
