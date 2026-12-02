import assert from "node:assert/strict"
import { test } from "node:test"
import { monthRange, salesFee } from "./pricing.ts"

test("monthRange", () => {
  assert.deepEqual(monthRange("2026-10"), { from: "2026-10-01", to: "2026-11-01" })
  assert.deepEqual(monthRange("2026-12"), { from: "2026-12-01", to: "2027-01-01" })
})

test("salesFee: percent + fixed, capped, free orders cost nothing", () => {
  const p = { sales_percent: 1.5, sales_fixed_cents: 25 }
  assert.equal(salesFee(1000, p), 40)
  assert.equal(salesFee(333, p), 30)
  assert.equal(salesFee(0, p), 0)
  assert.equal(salesFee(10, p), 10)
  assert.equal(salesFee(1000, { sales_percent: 0, sales_fixed_cents: 0 }), 0)
})
