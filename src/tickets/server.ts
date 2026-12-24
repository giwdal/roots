// Ticketing, server side (service role). Buyers are anonymous: everything here validates its own input.
import QRCode from "qrcode"
import type { T } from "@/i18n/translate"
import { sendEventMail } from "@/email/event-mail"
import { orgT } from "@/i18n/server"
import { siteUrl } from "@/lib/url"
import { ticketsPdf, type PdfTicket } from "./pdf"
import { createAdminClient } from "@/lib/supabase/admin"
import { serviceFee } from "@/payments/fees"
import { createOrder, passOnFor, refundOrder, startCheckout } from "@/payments/server"
import type { PaidOrder } from "@/payments/fulfilment"

const db = () => createAdminClient()
const RESERVE_MINUTES = 31 // a bit longer than the checkout (30 min), so a late payment still finds its tickets

export type BuyInput = {
  orgId: string
  eventId: string
  email: string
  name: string
  code: string | null // promo / unlock code
  waitlist?: string | null // claim token from a waiting-list offer (uses the seats held for it)
  items: { typeId: string; holderName: string | null }[] // one per ticket
  memberTypes?: string[] // bought in the member area: the buyer's active membership types (members-only types are on sale, within their limits)
  successUrl: (orderId: string, token: string) => string
  cancelUrl: string
}

/** May someone with these active membership types buy a members-only type limited to `limit` (null = every member)? */
export const memberMayBuy = (limit: string[] | null, mine: string[]) => !limit?.length || limit.some((x) => mine.includes(x))

/** The current offer (tier prices, code discount, what's left) – same function the shop shows; `member` adds members-only types. */
export async function ticketOffer(eventId: string, code: string | null, waitlist?: string | null, member = false) {
  const { data } = await db().rpc("ticket_offer_for", { p_event: eventId, p_code: code ?? null!, p_waitlist: waitlist ?? null!, p_member: member })
  return data ?? []
}

/** Reserve tickets, create the order and return where to send the buyer. Throws message keys. */
export async function buyTickets(b: BuyInput) {
  const member = !!b.memberTypes?.length
  const offer = new Map((await ticketOffer(b.eventId, b.code, b.waitlist, member)).map((o) => [o.type_id, o]))
  if (!b.items.length || b.items.some((i) => !offer.has(i.typeId))) throw new Error("tickets.notOnSale")
  // Members-only types limited to certain membership types: the buyer needs one of them.
  const limited = [...new Set(b.items.map((i) => i.typeId))].filter((id) => offer.get(id)!.members_only)
  if (member && limited.length) {
    const { data: limits } = await db().from("ticket_types").select("member_types").in("id", limited)
    if ((limits ?? []).some((x) => !memberMayBuy(x.member_types, b.memberTypes!))) throw new Error("tickets.notOnSale")
  }
  const currencies = new Set(b.items.map((i) => offer.get(i.typeId)!.currency))
  if (currencies.size > 1) throw new Error("tickets.notOnSale")
  const { data: event } = await db().from("events").select("title").eq("id", b.eventId).single()

  // Order items: one line per ticket type, at the price the buyer saw (tier + code).
  const counts = new Map<string, number>()
  b.items.forEach((i) => counts.set(i.typeId, (counts.get(i.typeId) ?? 0) + 1))
  const token = crypto.randomUUID() // access to the buyer's ticket page
  const lines = [...counts].map(([typeId, quantity]) => {
    const o = offer.get(typeId)!
    return { description: [event?.title, o.name, o.tier_name].filter(Boolean).join(" · ").slice(0, 200), quantity, unitAmount: o.final_price, sourceId: typeId, metadata: { vat_rate: o.vat_rate } }
  })
  // Payment costs passed on (Settings → Integrations): one service fee line on the order, shown before buying.
  const subtotal = lines.reduce((s, l) => s + l.quantity * l.unitAmount, 0)
  const fee = serviceFee(subtotal, await passOnFor(b.orgId))
  const orderId = await createOrder({
    orgId: b.orgId,
    sourceModule: "tickets",
    sourceId: b.eventId,
    currency: [...currencies][0],
    customerEmail: b.email,
    customerName: b.name,
    metadata: { ticket_token: token, ...(b.code ? { code: b.code.toUpperCase() } : {}), ...(fee ? { service_fee: fee } : {}) },
    items: fee ? [...lines, { description: (await orgT(b.orgId))("shop.serviceFee"), quantity: 1, unitAmount: fee }] : lines,
  })
  const { data: reserved, error } = await db().rpc("reserve_tickets", {
    p_order: orderId,
    p_event: b.eventId,
    p_items: b.items.map((i) => ({ type_id: i.typeId, holder_name: i.holderName })),
    p_minutes: RESERVE_MINUTES,
    p_code: b.code ?? undefined,
    p_waitlist: b.waitlist ?? undefined,
    p_member: member,
  })
  // The tier or code changed between showing and reserving: don't charge a different price silently.
  const expected = subtotal
  const actual = reserved?.reduce((s, k) => s + (k.price ?? 0), 0)
  if (error || actual !== expected) {
    await db().from("pay_orders").update({ status: "cancelled" }).eq("id", orderId)
    if (!error) await db().from("tickets").update({ status: "void" }).eq("order_id", orderId)
    throw new Error(error?.message.includes("sold_out") ? "tickets.soldOut" : error ? "tickets.notOnSale" : "tickets.priceChanged")
  }
  return startCheckout(orderId, { successUrl: b.successUrl(orderId, token), cancelUrl: b.cancelUrl })
}

/** Paid (webhook): tickets become valid, the buyer becomes/links to a contact. Idempotent. */
export async function issueTickets(order: PaidOrder) {
  let contactId: string | null = null
  if (order.customer_email) {
    const { data: found } = await db()
      .from("contacts")
      .select("id")
      .eq("org_id", order.org_id)
      .eq("email", order.customer_email)
      .is("deleted_at", null)
      .maybeSingle()
    contactId = found?.id ?? null
    if (!contactId) {
      const { data: o } = await db().from("pay_orders").select("customer_name").eq("id", order.id).single()
      const [first, ...rest] = (o?.customer_name ?? "").trim().split(/\s+/)
      const { data: created } = await db()
        .from("contacts")
        .insert({ org_id: order.org_id, email: order.customer_email, first_name: first || null, last_name: rest.join(" ") || null, tags: ["Tickets"] })
        .select("id")
        .single()
      contactId = created?.id ?? null
    }
  }
  const { data: changed, error } = await db()
    .from("tickets")
    .update({ status: "valid", expires_at: null, contact_id: contactId })
    .eq("order_id", order.id)
    .eq("status", "reserved")
    .select("id")
  if (error) throw error
  if (!changed?.length) return // already issued: don't mail again
  const meta = (order.metadata ?? {}) as Record<string, unknown>
  if (meta.door) {
    // Sold at the door: the buyer is standing there, so the tickets are let in right away.
    await db().from("tickets").update({ status: "used", checked_in_at: new Date().toISOString(), checked_in_by: typeof meta.sold_by === "string" ? meta.sold_by : null }).eq("order_id", order.id).eq("status", "valid")
  }
  // Email with link + PDF. Never fails the payment: tickets are valid either way (the buyer page has them too).
  await emailTickets(order.id).catch((e) => console.error("ticket email", order.id, e))
}

// ponytail: emails/PDF in German until orgs pick a language for their public pages.

async function pdfTicketsFor(orderId: string, t: T): Promise<{ list: PdfTicket[]; org: { id: string; slug: string; name: string; site_domain: string | null }; eventId: string } | null> {
  const { data: rows } = await db()
    .from("tickets")
    .select("code, holder_name, status, event_id, ticket_types(name), ticket_tiers(name), events(title, starts_at, venue_name, venue_address), orgs(id, slug, name, site_domain)")
    .eq("order_id", orderId)
    .in("status", ["valid", "used"])
    .order("created_at")
  if (!rows?.length || !rows[0].orgs) return null
  const org = rows[0].orgs
  return {
    org,
    eventId: rows[0].event_id,
    list: rows.map((k) => ({
      code: k.code,
      event: k.events?.title ?? "",
      when: k.events ? t.date(k.events.starts_at, { dateStyle: "full", timeStyle: "short" }) : "",
      venue: [k.events?.venue_name, k.events?.venue_address].filter(Boolean).join(", ") || null,
      type: [k.ticket_types?.name, k.ticket_tiers?.name].filter(Boolean).join(" · "),
      holder: k.holder_name,
      org: org.name,
    })),
  }
}

/** PDF of an order's valid tickets (buyer page download, email attachment). */
export async function orderPdf(orderId: string, t: T) {
  const data = await pdfTicketsFor(orderId, t)
  return data ? ticketsPdf(data.list) : null
}


export async function emailTickets(orderId: string) {
  const { data: order } = await db().from("pay_orders").select("id, org_id, customer_email, customer_name, source_module, metadata").eq("id", orderId).single()
  if (!order) return false
  const t = await orgT(order.org_id) // PDF in the org's public language
  const meta = (order?.metadata ?? {}) as Record<string, unknown>
  const data = await pdfTicketsFor(orderId, t)
  if (!order?.customer_email || typeof meta.ticket_token !== "string" || !data) return false
  const guest = order.source_module === "guestlists"
  return sendEventMail(
    guest ? "guestlist" : "ticket",
    data.eventId,
    {
      name: order.customer_name ?? "",
      email: order.customer_email,
      count: data.list.length,
      link: siteUrl(data.org.slug, `/t/${orderId}?k=${meta.ticket_token}`, data.org.site_domain),
      list: guest && typeof meta.list === "string" ? meta.list : undefined,
    },
    [{ filename: "tickets.pdf", content: await ticketsPdf(data.list) }],
  )
}

/** Fully refunded: tickets can't be used any more. */
export async function voidTickets(order: PaidOrder) {
  const { error } = await db().from("tickets").update({ status: "void" }).eq("order_id", order.id).in("status", ["reserved", "valid"])
  if (error) throw error
}

/** Cancel one ticket: refund what it cost (if paid, something is left to refund and `refund` isn't false), then void it.
 *  Returns the refund status, or null when there was no money to give back. Throws message keys. */
export async function cancelTicket(orgId: string, ticketId: string, reason?: string, refund = true) {
  const { data: k } = await db()
    .from("tickets")
    .select("id, status, price, type_id, order_id, pay_orders(status, pay_order_items(source_id, unit_amount))")
    .eq("id", ticketId)
    .eq("org_id", orgId)
    .maybeSingle()
  if (!k) throw new Error("errors.not_found")
  if (!["valid", "used", "reserved"].includes(k.status)) throw new Error("tickets.notCancellable")
  const price = k.price ?? k.pay_orders?.pay_order_items.find((i) => i.source_id === k.type_id)?.unit_amount ?? 0
  let refunded: string | null = null
  if (refund && price > 0 && ["paid", "partially_refunded"].includes(k.pay_orders?.status ?? "")) {
    try {
      refunded = await refundOrder(k.order_id, price, reason)
    } catch (e) {
      // Less left than the ticket's price (earlier partial refunds): give back the rest.
      if (!(e instanceof Error && e.message === "payments.invalidRefund")) throw e
      refunded = await refundOrder(k.order_id, undefined, reason).catch(() => null)
    }
  }
  const { error } = await db().from("tickets").update({ status: "void" }).eq("id", k.id)
  if (error) throw error
  return refunded
}

/** Undo a check-in (let in by mistake): the ticket is valid again. A guest-list ticket's name check-in goes with it (trigger). */
export async function undoCheckIn(orgId: string, eventId: string, ticketId: string) {
  const { error, count } = await db()
    .from("tickets")
    .update({ status: "valid", checked_in_at: null, checked_in_by: null }, { count: "exact" })
    .eq("id", ticketId)
    .eq("org_id", orgId)
    .eq("event_id", eventId)
    .eq("status", "used")
  if (error) throw error
  if (!count) throw new Error("errors.not_found")
}

/** The buyer's tickets, if the token matches the order. */
export async function ticketsForBuyer(orderId: string, token: string) {
  if (!/^[0-9a-f-]{36}$/.test(orderId) || !/^[0-9a-f-]{36}$/.test(token)) return null
  const { data: order } = await db().from("pay_orders").select("id, org_id, status, metadata, customer_email, amount_total").eq("id", orderId).maybeSingle()
  if (!order || (order.metadata as Record<string, unknown>)?.ticket_token !== token) return null
  const { data: tickets } = await db()
    .from("tickets")
    .select("id, code, holder_name, status, ticket_types(name), events(title, starts_at, venue_name, venue_address)")
    .eq("order_id", orderId)
    .order("created_at")
  return { order, tickets: tickets ?? [] }
}

export const qrSvg = (code: string) => QRCode.toString(code, { type: "svg", margin: 1, errorCorrectionLevel: "M" })
