// One row per person at the door: a guest-list entry has its own ticket, and a member or buyer is a contact AND a ticket
// holder. The row with the check-in button wins. Only what is in the loaded results is matched (a ticket found by its
// code stays when its guest entry is not in the results), and people with the same name but no link stay apart.

// A guest entry's own ticket is hidden while the entry itself is shown.
export function withoutGuestTickets<T extends { id: string }>(tickets: T[], guests: { ticket_id: string | null }[]): T[] {
  const own = new Set(guests.map((g) => g.ticket_id).filter(Boolean))
  return tickets.filter((k) => !own.has(k.id))
}

// A contact is hidden while one of their tickets is shown (cancelled tickets don't count: the person's card stays reachable).
export function withoutTicketHolders<C extends { contact_id: string }>(contacts: C[], tickets: { contact_id?: string | null; status: string }[]): C[] {
  const shown = new Set(tickets.filter((k) => k.status !== "void").map((k) => k.contact_id).filter(Boolean))
  return contacts.filter((c) => !shown.has(c.contact_id))
}
