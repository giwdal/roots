import assert from "node:assert/strict"
import { test } from "node:test"
import { toTemplatePlaceholders } from "./placeholders.ts"

test("mapped keys", () => {
  const src = "{contact.first_name} {contact.last_name} {contact.email} {contact.name} {org.name}"
  assert.deepEqual(toTemplatePlaceholders(src), { text: "{first_name} {last_name} {email} {name} {org}", unknown: [] })
})
test("unknown dotted keys stay and are reported once", () => {
  assert.deepEqual(toTemplatePlaceholders("Hi {contact.first_name}, {event.title} {event.title} {membership.ends_on}"), { text: "Hi {first_name}, {event.title} {event.title} {membership.ends_on}", unknown: ["event.title", "membership.ends_on"] })
})
test("flat placeholders untouched", () => {
  assert.deepEqual(toTemplatePlaceholders("{first_name} {member_no} plain"), { text: "{first_name} {member_no} plain", unknown: [] })
})
