import assert from "node:assert/strict"
import { test } from "node:test"
import { confirmOf, confirmProblem, FORM_PLACEHOLDERS, sendsThanks } from "./confirm.ts"

test("sendsThanks: on unless the form switched the thank-you mail off", () => {
  assert.equal(sendsThanks(null), true)
  assert.equal(sendsThanks({}), true)
  assert.equal(sendsThanks({ reply_template_id: "t1" }), true)
  assert.equal(sendsThanks({ reply_off: true }), false)
})

test("confirmOf reads a template or the quick reply", () => {
  assert.deepEqual(confirmOf({ confirm: { template_id: "t1" } }), { template_id: "t1" })
  assert.deepEqual(confirmOf({ confirm: { subject: "S", body: "B" } }), { subject: "S", body: "B" })
  assert.equal(confirmOf({ confirm: { subject: "", body: "" } }), null)
  assert.equal(confirmOf(null), null)
})

test("confirmProblem needs the link", () => {
  assert.equal(confirmProblem({ body: "<p>Hi</p>" }), "forms.confirmNeedsLink")
  assert.equal(confirmProblem({ body: "{confirm_button}" }), null)
  assert.equal(confirmProblem({ body: "x {confirm_link}" }), null)
  assert.equal(confirmProblem(null), null)
})

test("FORM_PLACEHOLDERS has no confirm values", () => {
  assert.ok(FORM_PLACEHOLDERS.includes("answers") && !FORM_PLACEHOLDERS.some((p) => p.startsWith("confirm_")))
})
