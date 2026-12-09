import assert from "node:assert/strict"
import { test } from "node:test"
import { checkElements, createFrom, readElements, readSubmission, template } from "./elements.ts"

const els = template("membership", { privacy: "Datenschutz", statutes: "Satzung" })
const ctx = { purpose: "membership", customDefs: [], typeIds: ["t1"], today: "2027-01-01" }
const base = {
  first_name: "Ana", last_name: "Muster", email: "Ana@X.de", street: "Weg 1", postal_code: "12345", city: "Köln",
  "membership.type": "t1", iban: "de02 1203 0000 0000 2020 51", mandate_ok: "on",
  ...Object.fromEntries(els.filter((e) => e.kind === "consent").map((e) => [`consent.${e.id}`, "on"])),
}
const read = (v) => readSubmission(els, (k) => v[k] ?? "", ctx)

test("membership application reads contact, type and mandate", () => {
  const r = read(base)
  assert.ok("data" in r, JSON.stringify(r))
  assert.equal(r.data.contact.email, "ana@x.de")
  assert.equal(r.data.membership.iban, "DE02120300000000202051")
  assert.equal(r.data.consents.length, 2)
})

test("required fields, consents, mandate and type are enforced", () => {
  assert.equal(read({ ...base, city: "" }).error, "errors.field_required")
  assert.equal(read({ ...base, "membership.type": "other" }).error, "errors.invalid_option")
  assert.equal(read({ ...base, mandate_ok: "" }).error, "errors.mandate_required")
  assert.equal(read({ ...base, iban: "123" }).error, "errors.invalid_iban")
  const consent = els.find((e) => e.kind === "consent")
  assert.equal(read({ ...base, [`consent.${consent.id}`]: "" }).error, "errors.consent_required")
  assert.equal(read({ ...base, [`consent.${consent.id}`]: "1", mandate_ok: "1" }).error, undefined) // documented API value
})

test("fields not on the form are ignored", () => {
  const form = template("contact", { privacy: "P", statutes: "S" })
  const consent = form.find((e) => e.kind === "consent")
  const r = readSubmission(form, (k) => ({ first_name: "A", email: "a@b.de", company: "not on the form", [`consent.${consent.id}`]: "on" })[k] ?? "", { ...ctx, purpose: "contact" })
  assert.ok("data" in r)
  assert.equal(r.data.contact.company, null)
  assert.equal(r.data.membership, undefined)
})

test("checkElements: templates pass, duplicates and foreign elements don't", () => {
  assert.equal(checkElements(els, "membership", []), null)
  assert.equal(checkElements(template("contact", { privacy: "D", statutes: "S" }), "contact", []), null)
  const f = (field, id = field) => ({ id, kind: "field", field, required: false })
  assert.equal(checkElements([f("email"), f("email", "x")], "contact", []), "errors.invalid_input")
  assert.equal(checkElements([f("email"), f("phone", "email")], "contact", []), "errors.invalid_input")
  assert.equal(checkElements([f("membership.type")], "contact", []), "errors.invalid_input")
  assert.equal(checkElements([{ id: "m", kind: "mandate" }], "contact", []), "errors.invalid_input")
  assert.equal(checkElements([f("custom.size")], "contact", []), "errors.invalid_input")
  assert.equal(checkElements([f("custom.size")], "contact", ["size"]), null)
})

test("builder elements: trimmed, unknown kinds dropped, ids kept or made", () => {
  const els = readElements(JSON.stringify([{ id: "a1", kind: "field", field: "email", label: "  Mail ", required: true }, { kind: "text", body: " Hi " }, { id: "x", kind: "nope" }, { id: "bad id!", kind: "consent", label: "Ok", required: false }]))
  assert.equal(els.length, 3)
  assert.deepEqual(els[0], { id: "a1", kind: "field", field: "email", label: "Mail", help: undefined, required: true })
  assert.equal(els[1].body, "Hi")
  assert.match(els[1].id, /^[a-z0-9]+$/)
  assert.notEqual(els[2].id, "bad id!")
  assert.equal(readElements("{"), null)
  assert.equal(readElements("{}"), null)
})

test("steps and the payment step: parsed, payment only once on membership forms, cash only when allowed", () => {
  const els = readElements(JSON.stringify([{ kind: "step", title: " Bank " }, { kind: "payment", cash: false }]))
  assert.deepEqual(els.map((e) => [e.kind, e.title ?? e.cash]), [["step", "Bank"], ["payment", false]])
  assert.equal(checkElements(els, "membership", []), null)
  assert.equal(checkElements(els, "contact", []), "errors.invalid_input")
  assert.equal(checkElements([...els, { ...els[1], id: "zz" }], "membership", []), "errors.invalid_input")
  const form = [{ id: "a", kind: "field", field: "email", required: true }, { id: "b", kind: "field", field: "membership.type", required: true }, els[1]]
  const ctx = { purpose: "membership", customDefs: [], typeIds: ["t1"], today: "2026-11-14" }
  const get = (v) => (k) => ({ email: "a@b.de", "membership.type": "t1", payment: v })[k] ?? ""
  assert.equal(readSubmission(form, get("cash"), ctx).data.payment, "online") // cash not allowed here
  assert.equal(readSubmission([form[0], form[1], { ...els[1], cash: true }], get("cash"), ctx).data.payment, "cash")
})

test("a choice field limited to some options accepts only those", () => {
  const els = readElements(JSON.stringify([{ id: "a", kind: "field", field: "email", required: true }, { id: "b", kind: "field", field: "membership.type", required: true, options: ["t1"] }]))
  assert.deepEqual(els[1].options, ["t1"])
  const ctx = { purpose: "membership", customDefs: [], typeIds: ["t1", "t2"], today: "2026-11-14" }
  const get = (type) => (k) => ({ email: "a@b.de", "membership.type": type })[k] ?? ""
  assert.ok(readSubmission(els, get("t1"), ctx).data)
  assert.equal(readSubmission(els, get("t2"), ctx).error, "errors.invalid_option")
})

test("a ticked consent carries its tag, an unticked one doesn't", () => {
  const form = [...readElements(JSON.stringify([{ kind: "field", field: "email", required: true }, { kind: "consent", label: "Newsletter", required: false, tag: " Newsletter " }]))]
  const c = form.find((e) => e.kind === "consent")
  assert.equal(c.tag, "Newsletter")
  const get = (on) => (k) => ({ email: "a@b.de", [`consent.${c.id}`]: on ? "on" : "" })[k] ?? ""
  assert.deepEqual(readSubmission(form, get(true), { ...ctx, purpose: "contact" }).data.consents, [{ label: "Newsletter", accepted: true, tag: "Newsletter" }])
  assert.deepEqual(readSubmission(form, get(false), { ...ctx, purpose: "contact" }).data.consents, [{ label: "Newsletter", accepted: false }])
})

test("a consent's title is kept for the confirmation mail", () => {
  const form = readElements(JSON.stringify([{ kind: "field", field: "email", required: true }, { kind: "consent", title: " Newsletter ", label: "I want it", required: false, tag: "Newsletter" }]))
  const c = form.find((e) => e.kind === "consent")
  const get = (v) => (k) => ({ email: "a@b.de", [`consent.${c.id}`]: v })[k] ?? ""
  const cx = { ...ctx, purpose: "contact" }
  assert.deepEqual(readSubmission(form, get(""), cx).data.consents, [{ label: "I want it", accepted: false, title: "Newsletter" }])
  assert.deepEqual(readSubmission(form, get("on"), cx).data.consents, [{ label: "I want it", accepted: true, title: "Newsletter", tag: "Newsletter" }])
})

test("createFrom: the payment element's setting, else submit with a mandate, payment without", () => {
  const pay = (from) => [{ id: "p", kind: "payment", cash: false, ...(from && { from }) }]
  assert.equal(createFrom(pay(), true), "submit")
  assert.equal(createFrom(pay(), false), "payment")
  assert.equal(createFrom(pay("submit"), false), "submit")
  assert.equal(createFrom(pay("payment"), true), "payment")
})

test("payment outside membership forms needs a price and a label", () => {
  const pay = (x) => [{ id: "f", kind: "field", field: "email", required: true }, { id: "p", kind: "payment", cash: false, ...x }]
  assert.equal(checkElements(pay({}), "contact", []), "errors.invalid_input")
  assert.equal(checkElements(pay({ amount_cents: 2500 }), "contact", []), "errors.invalid_input")
  assert.equal(checkElements(pay({ amount_cents: 2500, label: "Workshop" }), "contact", []), null)
  const r = readSubmission(pay({ amount_cents: 2500, label: "Workshop", cash: true }), (k) => ({ email: "a@b.de", payment: "cash" })[k] ?? "", { purpose: "contact", customDefs: [], typeIds: [], today: "2026-12-10" })
  assert.equal(r.data.payment, "online") // no cash outside memberships
})
