import assert from "node:assert/strict"
import { test } from "node:test"
import { pickDefined } from "./fields.ts"

test("pickDefined keeps null, drops undefined", () => {
  assert.deepEqual(pickDefined({ a: 1, b: null, c: undefined }), { a: 1, b: null })
})
