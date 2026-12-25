import assert from "node:assert/strict"
import { test } from "node:test"
import { canPayLater } from "./pay-later.ts"

test("canPayLater: unpaid membership/form orders yes, held seats/stock, free and paid orders no", () => {
  assert.ok(canPayLater({ status: "failed", source_module: "members", amount_total: 1000 }))
  assert.ok(canPayLater({ status: "expired", source_module: "forms", amount_total: 1000 }))
  assert.ok(canPayLater({ status: "open", source_module: null, amount_total: 1 }))
  assert.ok(!canPayLater({ status: "failed", source_module: "tickets", amount_total: 2052 }))
  assert.ok(!canPayLater({ status: "open", source_module: "shop", amount_total: 500 }))
  assert.ok(!canPayLater({ status: "paid", source_module: "members", amount_total: 1000 }))
  assert.ok(!canPayLater({ status: "open", source_module: "members", amount_total: 0 }))
})
