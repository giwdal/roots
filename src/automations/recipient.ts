type Person = { id?: string; email: string | null; unsubscribed_at: string | null }

/**
 * Who gets a workflow mail. "{contact.email}" / "{email}" = the run's person through the email queue (unsubscribe link,
 * tracking); without a person the event's own `payload.email` is used (the queue row then has no contact). Any other
 * address (the team) is sent directly.
 */
export function recipient(toRaw: string, contact: Person | null, payload: Record<string, unknown>): { queue: true; email: string; contactId: string | null } | { queue: false; to: string } | { skip: string } {
  if (toRaw !== "{contact.email}" && toRaw !== "{email}") return { queue: false, to: toRaw }
  if (contact?.unsubscribed_at) return { skip: "unsubscribed" }
  const email = contact?.email || (typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "")
  if (!email) return { skip: "no email" }
  return { queue: true, email, contactId: contact?.id ?? null }
}
