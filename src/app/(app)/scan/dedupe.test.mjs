import assert from "node:assert/strict"
import { test } from "node:test"
import { withoutGuestTickets, withoutTicketHolders } from "./dedupe.ts"

test("a guest entry's own ticket is hidden, other tickets stay", () => {
  const tickets = [{ id: "t1" }, { id: "t2" }]
  assert.deepEqual(withoutGuestTickets(tickets, [{ ticket_id: "t1" }, { ticket_id: null }]), [{ id: "t2" }])
})

test("a ticket stays when its guest entry is not in the results", () => {
  assert.deepEqual(withoutGuestTickets([{ id: "t1" }], []), [{ id: "t1" }])
})

test("a contact with a shown ticket is hidden, others stay", () => {
  const contacts = [{ contact_id: "c1" }, { contact_id: "c2" }]
  const tickets = [{ contact_id: "c1", status: "valid" }, { contact_id: null, status: "valid" }]
  assert.deepEqual(withoutTicketHolders(contacts, tickets), [{ contact_id: "c2" }])
})

test("a cancelled ticket does not hide the contact", () => {
  assert.deepEqual(withoutTicketHolders([{ contact_id: "c1" }], [{ contact_id: "c1", status: "void" }]), [{ contact_id: "c1" }])
})
