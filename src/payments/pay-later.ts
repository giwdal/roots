// Which orders a person can still pay through a pay link (/pay/<order>). Pure.
// Tickets, guest lists and the shop hold seats / stock for a limited time and have their own pages: those are bought again.
const HELD = ["tickets", "guestlists", "shop"]
export const PAID_STATES = ["paid", "partially_refunded", "refunded"]
export const canPayLater = (o: { status: string; source_module: string | null; amount_total: number }) =>
  o.amount_total > 0 && !HELD.includes(o.source_module ?? "") && ["open", "failed", "expired"].includes(o.status)
