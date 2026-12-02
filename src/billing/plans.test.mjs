import assert from "node:assert/strict"
import { test } from "node:test"
import { allowance, mayUse, overagePart } from "./plans.ts"

test("allowance sums what plans include and takes the cheapest overage", () => {
  const a = allowance([{ included: { ai_tokens: 1000 }, overage: {} }, { included: { ai_tokens: 500 }, overage: { ai_tokens: { cents_per_unit: 0.002 } } }, { included: {}, overage: { ai_tokens: { cents_per_unit: 0.001 } } }], "ai_tokens")
  assert.deepEqual(a, { included: 1500, overage: 0.001, available: true })
  assert.deepEqual(allowance([], "ai_tokens"), { included: 0, overage: null, available: false })
})

test("without overage a meter stops at what's included", () => {
  const capped = allowance([{ included: { ai_tokens: 100 }, overage: {} }], "ai_tokens")
  assert.equal(mayUse(capped, 99), true)
  assert.equal(mayUse(capped, 100), false)
  assert.equal(mayUse(allowance([{ included: { ai_tokens: 100 }, overage: { ai_tokens: { cents_per_unit: 1 } } }], "ai_tokens"), 5000), true)
  assert.equal(mayUse(allowance([], "ai_tokens"), 0), false)
})

test("only the part beyond what's included is billable", () => {
  assert.equal(overagePart(100, 50, 30), 0)
  assert.equal(overagePart(100, 90, 30), 20)
  assert.equal(overagePart(100, 150, 30), 30)
  assert.equal(overagePart(0, 0, 7), 7)
})
