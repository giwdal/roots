import assert from "node:assert/strict"
import { test } from "node:test"
import { recipient } from "./recipient.ts"

const c = { id: "c1", email: "a@x.de", unsubscribed_at: null }
test("recipient", () => {
  assert.deepEqual(recipient("{email}", c, {}), { queue: true, email: "a@x.de", contactId: "c1" })
  assert.deepEqual(recipient("{email}", null, { email: "B@X.de" }), { queue: true, email: "b@x.de", contactId: null })
  assert.deepEqual(recipient("{contact.email}", null, { email: "b@x.de" }), { queue: true, email: "b@x.de", contactId: null })
  assert.deepEqual(recipient("{contact.email}", null, {}), { skip: "no email" })
  assert.deepEqual(recipient("{contact.email}", { ...c, unsubscribed_at: "2026-01-01" }, {}), { skip: "unsubscribed" })
  assert.deepEqual(recipient("team@coppi.de", null, {}), { queue: false, to: "team@coppi.de" })
})
