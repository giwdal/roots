// Shop, server side (service role). Buyers are anonymous: everything here validates its own input; team actions
// are checked by their callers (Server Actions / API). Money goes through src/payments (createOrder → startCheckout
// or a manual payment); this module adds delivery, stock, the invoice and the buyer's mails.
import { orderAudio } from "./audio"
import { createAdminClient } from "@/lib/supabase/admin"
import { orgT } from "@/i18n/server"
import type { T } from "@/i18n/translate"
import { siteUrl } from "@/lib/url"
import { sendOrgEmail } from "@/lib/org-email"
import { builtInTemplate, renderEventMail } from "@/email/event-mail"
import { button, type Markup } from "@/email/render"
import { totals } from "@/documents/calc"
import { addDays, today } from "@/documents/drafts"
import { loadDocView, pdfLogo } from "@/documents/load"
import { renderPdf } from "@/documents/pdf"
import { createOrder, payManually, providerFor, refundOrder, startCheckout } from "@/payments/server"
import { cancelCollect } from "@/payments/pos"
import type { PaidOrder } from "@/payments/fulfilment"
import {
  deliveriesFor,
  paymentsFor,
  planVariants,
  priceCart,
  readRefund,
  readShippingRates,
  refundAdjustment,
  shippingCents,
  subtotalOf,
  type CartLine,
  type CatalogProduct,
  type Delivery,
  type MailConf,
  type MailKind,
  type Payment,
  type ProductOption,
  type TeamOrder,
} from "./fields"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/lib/supabase/types"

const db = () => createAdminClient()

export const DEFAULT_SETTINGS = {
  title: null as string | null,
  intro: null as string | null,
  pay_online: true,
  pay_transfer: false,
  pay_on_pickup: false,
  transfer_days: 7,
  pickup: true,
  pickup_text: null as string | null,
  shipping: false,
  shipping_rates: [] as unknown,
  auto_invoice: false,
  terms: null as string | null,
  withdrawal: null as string | null,
  mails: {} as unknown,
}
export type Settings = typeof DEFAULT_SETTINGS

export async function shopSettings(orgId: string): Promise<Settings> {
  const { data } = await db().from("shop_settings").select("*").eq("org_id", orgId).maybeSingle()
  return data ? { ...DEFAULT_SETTINGS, ...data } : DEFAULT_SETTINGS
}

/** Published products as the public pages see them (one with its description when `slug` is given). */
export async function catalog(orgId: string, slug?: string): Promise<CatalogProduct[]> {
  const { data } = await db().rpc("shop_catalog", { p_org: orgId, p_slug: slug })
  return (data ?? []) as CatalogProduct[]
}

/** Can the org take online payments right now? (provider connected and ready) */
export const onlineReady = async (orgId: string) => !!(await providerFor(orgId))

// ---------- placing an order (public) ----------

export type Address = { company: string | null; street: string; postal_code: string; city: string; country: string }
export type PlaceInput = {
  orgId: string
  cart: CartLine[]
  name: string
  email: string
  phone: string
  delivery: Delivery
  payment: Payment
  rateId: string | null
  address: Address
  note: string | null
  expectedTotal: number // what the buyer saw; a different total now = "store.priceChanged"
  orderUrl: (orderId: string, token: string) => string
  cancelUrl: (orderId: string, token: string) => string
}

/** Checks the cart against today's catalog + settings, stores the order; `url` = where to send the buyer. Throws message keys. */
export async function placeOrder(p: PlaceInput) {
  const [settings, products, ready] = await Promise.all([shopSettings(p.orgId), catalog(p.orgId), onlineReady(p.orgId)])
  const lines = priceCart(p.cart, products)
  if (!lines.length || lines.length !== p.cart.length) throw new Error("store.cartChanged")
  if (lines.some((l) => l.problem === "below_min")) throw new Error("store.belowMinError")
  if (lines.some((l) => l.problem)) throw new Error("store.soldOutError")
  if (!deliveriesFor(settings, lines).includes(p.delivery)) throw new Error("store.deliveryInvalid")
  const subtotal = subtotalOf(lines)
  let shipping = 0
  let rateName: string | null = null
  if (p.delivery === "shipping") {
    const rate = readShippingRates(settings.shipping_rates).find((r) => r.id === p.rateId)
    if (!rate || !rate.countries.includes(p.address.country)) throw new Error("store.shippingInvalid")
    shipping = shippingCents(rate, subtotal)
    rateName = rate.name
  }
  const total = subtotal + shipping
  if (total !== p.expectedTotal) throw new Error("store.priceChanged")
  if (total > 0 && !paymentsFor(settings, p.delivery, ready).includes(p.payment)) throw new Error("store.paymentInvalid")
  const payment: Payment = total === 0 ? "online" : p.payment // free: startCheckout marks it paid right away
  const t = await orgT(p.orgId)
  // Shipping counts at the highest VAT rate of the goods (ponytail: no split by rate for mixed carts).
  const shipRate = Math.max(...lines.map((l) => l.tax_rate))

  const orderId = await createOrder({
    orgId: p.orgId,
    sourceModule: "shop",
    customerEmail: p.email,
    customerName: p.name,
    items: [
      ...lines.map((l) => ({ description: l.name.slice(0, 200), quantity: l.quantity, unitAmount: l.unit, sourceId: l.id, metadata: { tax_rate: l.tax_rate, product_id: l.product.id, kind: l.digital ? "digital" : "physical", ...(l.trackId && { track_id: l.trackId }), ...(l.nyp && { name_your_price: true }) } })),
      ...(rateName ? [{ description: `${t("store.shippingLine")}: ${rateName}`.slice(0, 200), quantity: 1, unitAmount: shipping, metadata: { tax_rate: shipRate, shipping: true } }] : []),
    ],
  })
  // Units are held while the order is open: online until the checkout ends, transfers for a few days, pickup until done.
  if (payment === "transfer") await db().from("pay_orders").update({ expires_at: new Date(Date.now() + settings.transfer_days * 86_400_000).toISOString() }).eq("id", orderId)
  const { data: so, error } = await db()
    .from("shop_orders")
    .insert({
      org_id: p.orgId,
      order_id: orderId,
      number: 0, // set by the trigger (per org, from 1001)
      delivery: p.delivery,
      payment,
      name: p.name,
      phone: p.phone,
      company: p.address.company,
      street: p.address.street,
      postal_code: p.address.postal_code,
      city: p.address.city,
      country: p.address.country,
      shipping_name: rateName,
      shipping_cents: shipping,
      note: p.note,
    })
    .select("id, token")
    .single()
  const cancel = async () => {
    await db().from("pay_orders").update({ status: "cancelled" }).eq("id", orderId)
    if (so) await db().from("shop_orders").update({ status: "cancelled" }).eq("id", so.id)
  }
  if (error || !so) {
    await cancel()
    throw error ?? new Error("store.failed")
  }
  const { data: fits } = await db().rpc("shop_check", { p_order: orderId })
  if (!fits) {
    await cancel()
    throw new Error("store.soldOutError")
  }
  const orderUrl = p.orderUrl(orderId, so.token)
  const done = { orderId, token: so.token, orderUrl }
  if (payment === "online") {
    try {
      const successUrl = `${orderUrl}${orderUrl.includes("?") ? "&" : "?"}paid=1`
      return { ...done, url: await startCheckout(orderId, { successUrl, cancelUrl: p.cancelUrl(orderId, so.token) }) }
    } catch (e) {
      await cancel()
      throw e
    }
  }
  await placed(orderId) // transfer / pay on pickup: the order is real now
  return { ...done, url: orderUrl }
}

// ---------- after placing / paying ----------

const ORDER_COLS =
  "id, org_id, order_id, number, token, status, delivery, payment, name, phone, company, street, postal_code, city, country, shipping_name, shipping_cents, note, tracking, contact_id, invoice_id, invoice_error, created_at, pay_orders!inner(status, amount_total, currency, customer_email, customer_name, expires_at, paid_at, metadata, pay_order_items(id, description, quantity, refunded_quantity, unit_amount, source_id, metadata), pay_payments(amount, status, provider, pay_refunds(amount, status, reason, created_at))), orgs!inner(slug, name, logo_path, site_domain)"

async function loadOrder(orderId: string) {
  const { data } = await db().from("shop_orders").select(ORDER_COLS).eq("order_id", orderId).maybeSingle()
  return data
}
type Order = NonNullable<Awaited<ReturnType<typeof loadOrder>>>

/** How a paid order was paid, for the invoice: cash / transfer by hand, online checkout, else a card terminal at pickup. */
const paidVia = (o: Order) => {
  const p = o.pay_orders.pay_payments.find((x) => x.status === "succeeded")?.provider
  return p === "cash" ? "cash" : p === "transfer" ? "transfer" : o.payment === "online" ? "online" : "card"
}

/** Transfer / pay-on-pickup orders right after placing: contact, invoice (transfer: now, to pay against), mail, event. */
async function placed(orderId: string) {
  const o = await loadOrder(orderId)
  if (!o) return
  await db().from("shop_orders").update({ placed_at: new Date().toISOString() }).eq("id", o.id)
  await linkContact(o)
  if (o.payment === "transfer") await ensureInvoice(o.order_id).catch((e) => console.error("shop invoice", orderId, e))
  await mail("confirmation", o.order_id).catch((e) => console.error("shop mail", orderId, e))
  await emitPlaced(o)
}

const emitPlaced = (o: Order) =>
  db().rpc("emit_event", {
    p_org: o.org_id,
    p_type: "shop.order_placed",
    p_payload: { shop_order_id: o.id, order_id: o.order_id, number: o.number, name: o.name, contact_id: o.contact_id, amount: o.pay_orders.amount_total, currency: o.pay_orders.currency },
    p_subject_table: "shop_orders",
    p_subject_id: o.id,
  })

/** Paid (webhook, manual payment, free order). Idempotent enough: runs until it succeeded once (payments/fulfil). */
export async function shopPaid(order: PaidOrder) {
  const o = await loadOrder(order.id)
  if (!o || o.status === "cancelled") return
  await db().from("shop_orders").update({ placed_at: new Date().toISOString() }).eq("id", o.id).is("placed_at", null)
  await linkContact(o)
  // Digital orders are done once paid, unless something in them comes out later (then on release day, shopReleases()).
  if (o.delivery === "digital" && !(await orderUnreleased(o)).length) await db().from("shop_orders").update({ status: "completed" }).eq("id", o.id).eq("status", "new")
  await ensureInvoice(o.order_id).catch((e) => console.error("shop invoice", o.order_id, e))
  // Online orders weren't real before the payment: they get the confirmation (and count as placed) now.
  await mail(o.payment === "online" ? "confirmation" : "paid", o.order_id).catch((e) => console.error("shop mail", o.order_id, e))
  if (o.payment === "online") await emitPlaced(o)
}

/** Fully refunded: the order is cancelled, the invoice gets its Stornorechnung, the buyer a mail. */
export async function shopRefunded(order: PaidOrder) {
  const o = await loadOrder(order.id)
  if (!o || o.status === "cancelled") return
  await closeOrder(o)
}

async function closeOrder(o: Order) {
  await db().from("shop_orders").update({ status: "cancelled" }).eq("id", o.id)
  if (o.invoice_id) {
    const { data: inv } = await db().from("documents").select("status").eq("id", o.invoice_id).single()
    if (inv && ["sent", "paid"].includes(inv.status)) await db().rpc("cancel_invoice", { p_id: o.invoice_id })
  }
  await mail("cancelled", o.order_id).catch((e) => console.error("shop mail", o.order_id, e))
}

async function linkContact(o: Order) {
  const email = o.pay_orders.customer_email
  if (o.contact_id || !email) return
  const { data: found } = await db().from("contacts").select("id").eq("org_id", o.org_id).eq("email", email).is("deleted_at", null).maybeSingle()
  let id = found?.id ?? null
  if (!id) {
    const [first, ...rest] = o.name.trim().split(/\s+/)
    const { data: created } = await db()
      .from("contacts")
      .insert({ org_id: o.org_id, email, first_name: first || null, last_name: rest.join(" ") || null, company: o.company, phone: o.phone, street: o.street, postal_code: o.postal_code, city: o.city, country: o.country, tags: ["Shop"] })
      .select("id")
      .single()
    id = created?.id ?? null
  }
  if (id) {
    await db().from("shop_orders").update({ contact_id: id }).eq("id", o.id)
    o.contact_id = id
  }
}

// ---------- invoice ----------

const addressLines = (o: Pick<Order, "name" | "company" | "street" | "postal_code" | "city" | "country">) =>
  [o.company ? o.name : null, o.street, [o.postal_code, o.city].filter(Boolean).join(" ") || null, o.country && o.country !== "DE" ? o.country : null]
    .filter(Boolean)
    .join("\n") || null

/**
 * The order's invoice (gross prices = exactly what was paid), issued at once. Without the invoices module or with
 * auto invoices off: nothing. A failure (invoice settings incomplete…) is stored on the order; the draft stays linked,
 * so the team can fix it in Rechnungen or retry from the order.
 */
export async function ensureInvoice(orderId: string, force = false) {
  const o = await loadOrder(orderId)
  if (!o || o.pay_orders.amount_total === 0) return // free orders (name your price 0 €, free downloads): no invoice
  if (!force && (o.pay_orders.metadata as { no_invoice?: boolean } | null)?.no_invoice) return // team order without invoice
  const paidNow = ["paid", "partially_refunded"].includes(o.pay_orders.status)
  // An invoice that exists already (a team order with "Rechnung erstellen", auto invoices off) follows the payment.
  if (o.invoice_id && paidNow && !force) {
    const { data: inv } = await db().from("documents").select("status").eq("id", o.invoice_id).single()
    if (inv?.status === "sent") await db().from("documents").update({ status: "paid" }).eq("id", o.invoice_id)
    if (inv?.status !== "draft") return
  }
  const [{ data: mod }, settings] = await Promise.all([
    db().from("org_modules").select("module_key").eq("org_id", o.org_id).eq("module_key", "invoices").maybeSingle(),
    shopSettings(o.org_id),
  ])
  if (!mod || (!settings.auto_invoice && !force)) return
  const paid = ["paid", "partially_refunded"].includes(o.pay_orders.status)
  let id = o.invoice_id
  if (id) {
    const { data: inv } = await db().from("documents").select("status").eq("id", id).single()
    if (inv?.status === "sent" && paid) await db().from("documents").update({ status: "paid" }).eq("id", id)
    if (inv?.status !== "draft") return
  } else {
    const { data: b } = await db().from("org_billing").select("tax_mode, invoice_intro, invoice_outro").eq("org_id", o.org_id).maybeSingle()
    const small = b?.tax_mode === "small_business"
    const t = await orgT(o.org_id)
    // After partial refunds: the pieces that stay, plus what was refunded beyond them as "Erstattung" lines.
    const items = o.pay_orders.pay_order_items
      .filter((i) => i.quantity > i.refunded_quantity)
      .map((i) => ({ title: i.description, description: null, quantity: i.quantity - i.refunded_quantity, unit: meta(i).shipping ? "flat" : "piece", unit_price: i.unit_amount, tax_rate: small ? 0 : Number(meta(i).tax_rate ?? 19) }))
    const back = o.pay_orders.pay_order_items.reduce((s, i) => s + i.refunded_quantity * i.unit_amount, 0)
    for (const a of refundAdjustment(items.map((i) => ({ cents: i.quantity * i.unit_price, rate: i.tax_rate })), refundedCents(o) - back))
      items.push({ title: t("store.refundLine"), description: null, quantity: 1, unit: "flat", unit_price: a.cents, tax_rate: a.rate })
    if (!items.length) return
    const sum = totals(items, small, true)
    const { data: doc, error } = await db()
      .from("documents")
      .insert({
        org_id: o.org_id,
        kind: "invoice",
        prices_gross: true,
        contact_id: o.contact_id,
        recipient_name: o.company || o.name,
        recipient_address: addressLines(o),
        recipient_email: o.pay_orders.customer_email,
        tax_mode: small ? "small_business" : "standard",
        currency: o.pay_orders.currency,
        intro: b?.invoice_intro ?? null,
        // Paid already (online, or by hand before the invoice): the invoice says so, frozen with it.
        outro:
          [paid && o.pay_orders.paid_at ? t.dynamic(`store.invoicePaid.${paidVia(o)}`, { date: t.date(o.pay_orders.paid_at, { dateStyle: "medium" }) }) : null, b?.invoice_outro]
            .filter(Boolean)
            .join("\n\n") || null,
        service_from: (o.pay_orders.paid_at ?? o.created_at).slice(0, 10), // the sale's day, also when issued later
        due_date: paid ? null : o.pay_orders.expires_at ? o.pay_orders.expires_at.slice(0, 10) : addDays(today(), 14),
        notes: t("store.invoiceNote", { number: String(o.number) }),
        net_total: sum.net,
        tax_total: sum.tax,
        gross_total: sum.gross,
      })
      .select("id")
      .single()
    if (error) return void (await saveInvoiceError(o.id, error.message))
    id = doc.id
    await db().from("document_items").insert(items.map((i, position) => ({ ...i, position, org_id: o.org_id, document_id: doc.id })))
    await db().from("shop_orders").update({ invoice_id: id }).eq("id", o.id)
  }
  const { error } = await db().rpc("issue_document", { p_id: id! })
  if (error) return void (await saveInvoiceError(o.id, error.message))
  if (paid) await db().from("documents").update({ status: "paid" }).eq("id", id!)
  await db().from("shop_orders").update({ invoice_error: null }).eq("id", o.id)
}
const saveInvoiceError = (id: string, message: string) => db().from("shop_orders").update({ invoice_error: message.slice(0, 300) }).eq("id", id)

async function invoicePdf(o: Order, t: T) {
  if (!o.invoice_id) return null
  const loaded = await loadDocView({ supabase: db(), org: { id: o.org_id, logo_path: o.orgs.logo_path } }, o.invoice_id, t)
  if (!loaded || loaded.doc.status === "draft") return null
  return { filename: `${loaded.doc.number}.pdf`, content: await renderPdf(loaded.view, await pdfLogo(loaded.view.logoUrl)) }
}

// ---------- mails ----------

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const md = (html: string, text: string): Markup => ({ html, text })

/** The buyer's order page. */
export const orderLink = (o: { order_id: string; token: string; orgs: { slug: string; site_domain: string | null } }) =>
  siteUrl(o.orgs.slug, `/o/${o.order_id}?k=${o.token}`, o.orgs.site_domain)

function mailMessage(kind: MailKind, o: Order, t: T, custom: string | null, bank: { holder: string; iban: string; bic: string | null } | null, pickupText: string | null, later: { name: string; release_at: string }[]) {
  const cur = o.pay_orders.currency
  const vars = { number: String(o.number), name: o.name, total: t.money(o.pay_orders.amount_total, cur), org: o.orgs.name, amount: t.money(refundedCents(o), cur) }
  // An own text from before templates (settings.mails[kind].message) still is the intro until it is moved into one.
  const intro = custom?.trim() ? custom.replace(/\{([a-z]+)\}/g, (m, k: string) => (k in vars ? vars[k as keyof typeof vars] : m)) : t.dynamic(`store.mail.${kind}.message`, vars)
  const parts: Markup[] = [md(`<p>${esc(intro).replace(/\n/g, "<br>")}</p>`, intro)]
  if (kind === "confirmation" || kind === "paid") {
    const rows = o.pay_orders.pay_order_items.map((i) => [`${i.quantity}× ${i.description}`, t.money(i.quantity * i.unit_amount, cur)])
    rows.push([t("store.total"), t.money(o.pay_orders.amount_total, cur)])
    parts.push(
      md(
        `<table style="border-collapse:collapse;margin:0 0 14px">${rows.map(([a, b], n) => `<tr><td style="padding:2px 16px 2px 0${n === rows.length - 1 ? ";font-weight:600" : ""}">${esc(a)}</td><td style="padding:2px 0;text-align:right${n === rows.length - 1 ? ";font-weight:600" : ""}">${esc(b)}</td></tr>`).join("")}</table>`,
        rows.map(([a, b]) => `${a}: ${b}`).join("\n"),
      ),
    )
  }
  const unpaid = o.pay_orders.status === "open"
  if (kind === "confirmation" && unpaid && o.payment === "transfer" && bank) {
    const lines = [
      t("store.transfer.holder", { holder: bank.holder }),
      `IBAN: ${bank.iban.replace(/(.{4})/g, "$1 ").trim()}`,
      ...(bank.bic ? [`BIC: ${bank.bic}`] : []),
      t("store.transfer.amount", { amount: t.money(o.pay_orders.amount_total, cur) }),
      t("store.transfer.reference", { reference: t("store.transfer.referenceText", { number: String(o.number) }) }),
    ]
    const head = t("store.transfer.title", { date: o.pay_orders.expires_at ? t.date(o.pay_orders.expires_at, { dateStyle: "medium" }) : "" })
    parts.push(md(`<p><strong>${esc(head)}</strong><br>${lines.map(esc).join("<br>")}</p>`, `${head}\n${lines.join("\n")}`))
  }
  if (kind === "confirmation" && unpaid && o.payment === "pickup") parts.push(md(`<p>${esc(t("store.payOnPickupNote"))}</p>`, t("store.payOnPickupNote")))
  if ((kind === "ready" || (kind === "confirmation" && o.delivery === "pickup")) && pickupText) {
    const head = t("store.deliveries.pickup")
    parts.push(md(`<p><strong>${esc(head)}:</strong><br>${esc(pickupText).replace(/\n/g, "<br>")}</p>`, `${head}:\n${pickupText}`))
  }
  if (kind === "refunded") {
    const last = o.pay_orders.pay_payments.flatMap((p) => p.pay_refunds).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
    const rows = o.pay_orders.pay_order_items.filter((i) => i.refunded_quantity).map((i) => `${i.refunded_quantity}× ${i.description}`)
    const lines = [...rows, ...(last?.reason ? [t("store.refundReason", { reason: last.reason })] : [])]
    if (lines.length) parts.push(md(`<p>${lines.map(esc).join("<br>")}</p>`, lines.join("\n")))
  }
  if (kind === "shipped" && o.tracking) parts.push(md(`<p>${esc(t("store.trackingLine", { tracking: o.tracking }))}</p>`, t("store.trackingLine", { tracking: o.tracking })))
  // Pre-orders: say when the digital part comes (the "released" mail follows on the day).
  if (kind === "confirmation" || kind === "paid")
    for (const p of later) {
      const line = t("store.releaseLater", { name: p.name, date: t.date(p.release_at, { dateStyle: "long" }) })
      parts.push(md(`<p>${esc(line)}</p>`, line))
    }
  const join = (ps: Markup[]): Markup => ({ html: ps.map((p) => p.html).join(""), text: ps.map((p) => p.text).join("\n\n") })
  // {details} = everything but the intro; {message} = both (as before templates could choose).
  return { details: join(parts.slice(1)), message: join(parts) }
}

/** One buyer mail, unless the org switched that kind off. False = not sent (off, no address, no provider). */
export async function mail(kind: MailKind, orderId: string, storno?: string | null) {
  const o = await loadOrder(orderId)
  const to = o?.pay_orders.customer_email
  if (!o || !to) return false
  // Orders the team entered without "send mail": no automatic confirmation (later mails and "send again" still work).
  if ((kind === "confirmation" || kind === "paid") && (o.pay_orders.metadata as { silent?: boolean } | null)?.silent) return false
  const settings = await shopSettings(o.org_id)
  const conf = ((settings.mails ?? {}) as Record<string, MailConf>)[kind] ?? {}
  if (conf.off) return false
  const [t, { data: org }, { data: bank }, { data: chosen }] = await Promise.all([
    orgT(o.org_id),
    db().from("orgs").select("org_modules(module_key), email_templates(subject, body, format)").eq("id", o.org_id).eq("org_modules.module_key", "email").eq("email_templates.is_default", true).single(),
    db().from("org_billing").select("legal_name, iban, bic").eq("org_id", o.org_id).maybeSingle(),
    // The template picked for this kind; one that is gone → the default / roots mail, the buyer still gets his mail.
    conf.template_id ? db().from("email_templates").select("subject, body, format").eq("id", conf.template_id).eq("org_id", o.org_id).maybeSingle() : Promise.resolve({ data: null }),
  ])
  const template = chosen ?? (org?.org_modules.length ? (org.email_templates[0] ?? null) : null)
  const link = orderLink(o)
  // Downloads ready → the button says so (no extra line about it).
  const downloads = ["confirmation", "paid", "released"].includes(kind) && ((await orderFiles(o)).length > 0 || (await orderMusic(o)).length > 0)
  const vars = { number: String(o.number), name: o.name, org: o.orgs.name }
  const msg = mailMessage(kind, o, t, conf.message ?? null, bank?.iban ? { holder: bank.legal_name ?? o.orgs.name, iban: bank.iban, bic: bank.bic } : null, settings.pickup_text, await orderUnreleased(o))
  const mailVars = {
    name: o.name,
    email: to,
    org: o.orgs.name,
    number: String(o.number),
    total: t.money(o.pay_orders.amount_total, o.pay_orders.currency),
    title: t.dynamic(`store.mail.${kind}.title`, vars),
    amount: t.money(refundedCents(o), o.pay_orders.currency),
    ...msg,
    button: button(link, t(downloads ? "store.mail.downloadButton" : "store.mail.button")),
    link,
    // event placeholders a shared template may use stay empty
    event: "", when: "", venue: "", count: "", list: "", until: "",
  }
  const rendered = renderEventMail(t, template ?? builtInTemplate(t), mailVars, o.orgs)
  const pdf = ["confirmation", "paid", "cancelled", "refunded"].includes(kind) ? await invoicePdf(o, t).catch(() => null) : null
  let attachments = pdf ? [pdf] : undefined
  if (kind === "cancelled" && o.invoice_id) {
    // The Stornorechnung instead of the cancelled invoice.
    const { data: storno } = await db().from("documents").select("id").eq("source_id", o.invoice_id).eq("kind", "cancellation").maybeSingle()
    const s = storno && (await invoicePdf({ ...o, invoice_id: storno.id }, t).catch(() => null))
    attachments = s ? [s] : undefined
  }
  if (kind === "refunded" && storno) {
    // The Stornorechnung of the old invoice next to the new one.
    const s = await invoicePdf({ ...o, invoice_id: storno }, t).catch(() => null)
    if (s) attachments = [s, ...(attachments ?? [])]
  }
  return sendOrgEmail(o.org_id, { to, ...rendered, attachments }, { kind: `shop.${kind}`, entity: "shop_orders", entityId: o.id })
}

// ---------- team actions (callers check shop.manage) ----------

/**
 * An order the team enters (sold offline, by phone …): any products/variants of the org (drafts too) at the given
 * prices, optional shipping line. Paid now (cash/transfer) → like a paid order; else it's placed and waits for the
 * money (transfer: with invoice, pickup: pay on pickup). Stock counts as usual (not blocked: the goods are gone).
 * Returns the shop order id. Throws message keys.
 */
export async function createTeamOrder(orgId: string, o: TeamOrder) {
  const ids = [...new Set(o.lines.map((l) => l.id))]
  const [{ data: variants }, { data: products }] = await Promise.all([
    db().from("product_variants").select("id, name, digital, products!inner(id, name, kind, tax_rate, org_id, deleted_at)").in("id", ids).eq("org_id", orgId),
    db().from("products").select("id, name, kind, tax_rate, deleted_at").in("id", ids).eq("org_id", orgId),
  ])
  const t = await orgT(orgId)
  const items = o.lines.map((l) => {
    const v = variants?.find((x) => x.id === l.id)
    const p = v ? v.products : products?.find((x) => x.id === l.id)
    if (!p || p.deleted_at) throw new Error("store.teamOrder.unknownItem")
    const digital = v ? v.digital || p.kind === "digital" : p.kind === "digital"
    return { description: (v ? `${p.name} · ${v.name}` : p.name).slice(0, 200), quantity: l.q, unitAmount: l.unit, sourceId: l.id, metadata: { tax_rate: p.tax_rate, product_id: p.id, kind: digital ? "digital" : "physical" } }
  })
  if (o.shipping_cents > 0) items.push({ description: t("store.shippingLine"), quantity: 1, unitAmount: o.shipping_cents, sourceId: undefined as unknown as string, metadata: { tax_rate: Math.max(...items.map((i) => Number(i.metadata.tax_rate))), shipping: true } as never })
  const name = o.name ?? t("store.teamOrder.walkIn")
  // The buyer is always a CRM contact (or nobody): new → created, picked → its details brought up to date.
  let contactId = o.contact_id
  const details = { email: o.email, phone: o.phone, company: o.address?.company ?? null, street: o.address?.street ?? null, postal_code: o.address?.postal_code ?? null, city: o.address?.city ?? null, country: o.address?.country ?? null }
  const given = Object.fromEntries(Object.entries(details).filter(([, v]) => v))
  if (o.buyer === "new") {
    const { data: c, error } = await db().from("contacts").insert({ org_id: orgId, first_name: o.first_name, last_name: o.last_name, ...given, tags: ["Shop"] }).select("id").single()
    if (error || !c) throw new Error(error?.code === "23505" ? "store.teamOrder.contactExists" : "store.failed")
    contactId = c.id
  } else if (o.buyer === "crm" && contactId && Object.keys(given).length) {
    await db().from("contacts").update({ ...given, ...(o.first_name ? { first_name: o.first_name } : {}), ...(o.last_name ? { last_name: o.last_name } : {}) }).eq("id", contactId).eq("org_id", orgId)
  }
  const orderId = await createOrder({ orgId, sourceModule: "shop", customerEmail: o.email ?? undefined, customerName: name, metadata: { manual: true, ...(o.notify ? {} : { silent: true }), ...(o.invoice ? {} : { no_invoice: true }) }, items })
  const a = o.address
  const { data: so, error } = await db()
    .from("shop_orders")
    .insert({ org_id: orgId, order_id: orderId, number: 0, contact_id: contactId, delivery: o.delivery, payment: o.payment, name, phone: o.phone, company: a?.company ?? null, street: a?.street ?? null, postal_code: a?.postal_code ?? null, city: a?.city ?? null, country: a?.country ?? null, shipping_cents: o.shipping_cents, note: o.note })
    .select("id")
    .single()
  if (error || !so) {
    await db().from("pay_orders").update({ status: "cancelled" }).eq("id", orderId)
    throw error ?? new Error("store.failed")
  }
  const total = items.reduce((sum, i) => sum + i.quantity * i.unitAmount, 0)
  if (o.paid && total > 0) await payManually(orderId, o.paid)
  else if (total === 0) await db().from("pay_orders").update({ status: "paid", paid_at: new Date().toISOString() }).eq("id", orderId)
  if (!o.paid || total === 0) await placed(orderId)
  // "Rechnung erstellen" ticked: issue it now, even with automatic invoices off.
  if (o.invoice && total > 0) await ensureInvoice(orderId, true).catch((e) => console.error("team order invoice", orderId, e))
  if (o.done) await db().from("shop_orders").update({ status: "completed" }).eq("id", so.id)
  return so.id
}

async function teamOrder(orgId: string, shopOrderId: string) {
  const { data } = await db().from("shop_orders").select("order_id").eq("id", shopOrderId).eq("org_id", orgId).maybeSingle()
  const o = data && (await loadOrder(data.order_id))
  if (!o) throw new Error("errors.not_found")
  return o
}

/** Money arrived (transfer) or was taken at pickup (cash). Card at pickup goes through the door's POS. */
export async function markOrderPaid(orgId: string, shopOrderId: string, method: "transfer" | "cash") {
  const o = await teamOrder(orgId, shopOrderId)
  if (o.status === "cancelled") throw new Error("store.orderCancelled")
  await payManually(o.order_id, method)
}

/** Fulfilment steps: ready for pickup, shipped (optional tracking), completed. Mails the buyer for ready/shipped. */
export async function setOrderStatus(orgId: string, shopOrderId: string, status: "ready" | "shipped" | "completed" | "new", tracking?: string | null) {
  const o = await teamOrder(orgId, shopOrderId)
  if (o.status === "cancelled") throw new Error("store.orderCancelled")
  const { error } = await db()
    .from("shop_orders")
    .update({ status, ...(tracking !== undefined ? { tracking: tracking?.trim().slice(0, 300) || null } : {}) })
    .eq("id", o.id)
  if (error) throw error
  if ((status === "ready" || status === "shipped") && o.status !== status) await mail(status, o.order_id).catch((e) => console.error("shop mail", o.order_id, e))
}

/** Cancel: paid orders are refunded in full (provider, or recorded as handed/transferred back); the rest follows from that. */
export async function cancelOrder(orgId: string, shopOrderId: string, reason?: string) {
  const o = await teamOrder(orgId, shopOrderId)
  if (o.status === "cancelled") return null
  const s = o.pay_orders.status
  if (s === "paid" || s === "partially_refunded") {
    const r = await refundOrder(o.order_id, undefined, reason) // full refund → markRefunded → shopRefunded
    if (r !== "succeeded") await db().from("shop_orders").update({ status: "cancelled" }).eq("id", o.id) // provider confirms later
    return r
  }
  await db().from("pay_orders").update({ status: "cancelled" }).eq("id", o.order_id).in("status", ["open", "failed", "expired"])
  await closeOrder(o)
  return null
}

/** Paid orders without an invoice (automatic invoices off, or issued later): how many. */
export async function missingInvoices(orgId: string) {
  const { count } = await missingQuery(orgId, "exact")
  return count ?? 0
}
const missingQuery = (orgId: string, count?: "exact") =>
  db()
    .from("shop_orders")
    .select("order_id, pay_orders!inner(status, amount_total)", { count, head: !!count })
    .eq("org_id", orgId)
    .is("invoice_id", null)
    .neq("status", "cancelled")
    .in("pay_orders.status", ["paid", "partially_refunded"])
    .gt("pay_orders.amount_total", 0)

/** Issue the missing invoices in one go (oldest first), each from the order's data as it is now. */
export async function issueMissingInvoices(orgId: string) {
  // ponytail: 100 per click keeps the request short; click again for more.
  const { data } = await missingQuery(orgId).order("created_at").limit(100)
  let done = 0
  for (const o of data ?? []) {
    await ensureInvoice(o.order_id, true)
    const { data: after } = await db().from("shop_orders").select("invoice_id, invoice_error").eq("order_id", o.order_id).single()
    if (after?.invoice_error) throw new Error(`errors.${after.invoice_error}`)
    if (after?.invoice_id) done++
  }
  return done
}

/** Refunded so far (pending refunds included, failed ones not). */
const refundedCents = (o: Order) => o.pay_orders.pay_payments.filter((p) => p.status === "succeeded").flatMap((p) => p.pay_refunds).filter((r) => r.status !== "failed").reduce((s, r) => s + r.amount, 0)

/**
 * Refund part of a paid order from the order page: pieces per line and/or another amount (see `readRefund`). The money
 * goes back through the provider (transfer/cash: recorded, the org pays back itself), refunded pieces are in stock
 * again and unlock nothing any more. Issued invoice → Stornorechnung + a new invoice for what stays. Everything
 * refunded = the order is cancelled (shopRefunded). The buyer gets the "refunded" mail if `notify`.
 */
export async function refundShopOrder(orgId: string, shopOrderId: string, get: (k: string) => string, notify: boolean) {
  const o = await teamOrder(orgId, shopOrderId)
  if (!isPaid(o)) throw new Error("store.refundNotPaid")
  const paid = o.pay_orders.pay_payments.find((p) => p.status === "succeeded")?.amount ?? 0
  const r = readRefund(o.pay_orders.pay_order_items.map((i) => ({ id: i.id, quantity: i.quantity, refunded: i.refunded_quantity, unit: i.unit_amount })), get, paid - refundedCents(o))
  if ("error" in r) throw new Error(r.error)
  const status = await refundOrder(o.order_id, r.amount, get("reason").slice(0, 500)) // all of it → markRefunded → shopRefunded
  for (const l of r.lines) {
    const i = o.pay_orders.pay_order_items.find((x) => x.id === l.id)!
    await db().from("pay_order_items").update({ refunded_quantity: i.refunded_quantity + l.q }).eq("id", i.id).eq("org_id", orgId)
  }
  const now = await loadOrder(o.order_id)
  if (!now || now.status === "cancelled") return status
  let storno: string | null = null
  if (now.invoice_id) {
    const { data: inv } = await db().from("documents").select("status").eq("id", now.invoice_id).single()
    if (inv && ["sent", "paid"].includes(inv.status)) {
      const { data } = await db().rpc("cancel_invoice", { p_id: now.invoice_id })
      storno = data ?? null
      await db().from("shop_orders").update({ invoice_id: null }).eq("id", now.id)
      await ensureInvoice(o.order_id, true).catch((e) => console.error("shop invoice", o.order_id, e))
    }
  }
  if (notify) await mail("refunded", o.order_id, storno).catch((e) => console.error("shop mail", o.order_id, e))
  return status
}

/** The buyer left the payment page: an unpaid online order is dropped and its lines go back into the cart. */
export async function reopenCart(o: Order): Promise<CartLine[]> {
  if (o.payment !== "online" || o.pay_orders.status !== "open") return []
  await cancelCollect(o.order_id) // stops the checkout, cancels the order
  await db().from("shop_orders").update({ status: "cancelled" }).eq("id", o.id)
  return o.pay_orders.pay_order_items.filter((i) => i.source_id).map((i) => ({ id: i.source_id!, q: i.quantity, ...((i.metadata as Record<string, unknown> | null)?.name_your_price ? { p: i.unit_amount } : {}) }))
}

/** Buyer's order page: the order if the token matches. */
export async function orderForBuyer(orderId: string, token: string) {
  if (!/^[0-9a-f-]{36}$/.test(orderId) || !/^[0-9a-f-]{36}$/.test(token)) return null
  const o = await loadOrder(orderId)
  return o && o.token === token ? o : null
}
export type BuyerOrder = Order

const isPaid = (o: Order) => ["paid", "partially_refunded"].includes(o.pay_orders.status) && o.status !== "cancelled"
const meta = (i: { metadata: unknown }) => (i.metadata ?? {}) as Record<string, unknown>
// Lines still bought (a line refunded in full no longer unlocks anything).
const kept = (o: Order) => o.pay_orders.pay_order_items.filter((i) => i.refunded_quantity < i.quantity)
const orderProductIds = (o: Order) => [...new Set(kept(o).map((i) => meta(i).product_id).filter((x): x is string => typeof x === "string"))]
// Products bought as a whole (album, any variant) vs. single tracks bought on their own (track id → product id).
const wholeProductIds = (o: Order) => new Set(kept(o).filter((i) => !meta(i).track_id).map((i) => meta(i).product_id).filter((x): x is string => typeof x === "string"))
const singleTracks = (o: Order) => kept(o).flatMap((i) => (typeof meta(i).track_id === "string" ? [{ track: meta(i).track_id as string, product: meta(i).product_id as string }] : []))

/** Products of the order that aren't released yet (release date ahead): their digital delivery waits until the day. */
export async function orderUnreleased(o: Order): Promise<{ id: string; name: string; release_at: string }[]> {
  const ids = orderProductIds(o)
  if (!ids.length) return []
  const { data } = await db().from("products").select("id, name, release_at").eq("org_id", o.org_id).in("id", ids).gt("release_at", new Date().toISOString())
  return (data ?? []) as { id: string; name: string; release_at: string }[]
}
// Paid + released: what the buyer may download now.
async function unlockedIds(o: Order) {
  if (!isPaid(o)) return []
  const later = new Set((await orderUnreleased(o)).map((p) => p.id))
  return orderProductIds(o).filter((id) => !later.has(id))
}

/**
 * Music of the released products in a paid order (WAV + MP3 320; src/shop/audio.ts): whole products with every track
 * and the album ZIP, single-track purchases with just their tracks.
 */
export async function orderMusic(o: Order) {
  const open = new Set(await unlockedIds(o))
  const whole = wholeProductIds(o)
  const tracks = singleTracks(o).filter((x) => open.has(x.product) && !whole.has(x.product))
  return orderAudio(o.org_id, [...whole].filter((id) => open.has(id)), tracks)
}

/** Files of the released products bought as a whole in a paid order (downloads on the order page). */
export async function orderFiles(o: Order) {
  const whole = wholeProductIds(o)
  const ids = (await unlockedIds(o)).filter((id) => whole.has(id))
  if (!ids.length) return []
  const { data } = await db().from("files").select("id, name, size, entity_id").eq("org_id", o.org_id).eq("entity", "products").in("entity_id", ids).order("name")
  return data ?? []
}

/**
 * Release day (minute worker, shop_release_due()): products whose release date has come unlock their digital delivery.
 * Every paid order with them gets the "released" mail (downloads are on the order page now); purely digital orders
 * with nothing else pending are completed. Claimed per product (release_done_at), so it runs once per date.
 */
export async function shopReleases() {
  const now = new Date().toISOString()
  const { data: due } = await db().from("products").select("id, org_id").lte("release_at", now).is("release_done_at", null).is("deleted_at", null).limit(20)
  for (const p of due ?? []) {
    const { data: claimed } = await db().from("products").update({ release_done_at: now }).eq("id", p.id).is("release_done_at", null).select("id")
    if (!claimed?.length) continue
    const { data: items } = await db().from("pay_order_items").select("order_id, pay_orders!inner(status, source_module)").eq("org_id", p.org_id).eq("metadata->>product_id", p.id).eq("pay_orders.source_module", "shop").in("pay_orders.status", ["paid", "partially_refunded"])
    for (const orderId of new Set((items ?? []).map((i) => i.order_id))) {
      const o = await loadOrder(orderId)
      if (!o || o.status === "cancelled") continue
      if (o.delivery === "digital" && !(await orderUnreleased(o)).length) await db().from("shop_orders").update({ status: "completed" }).eq("id", o.id).eq("status", "new")
      await mail("released", orderId).catch((e) => console.error("shop release mail", orderId, e))
    }
  }
}

/**
 * Save a product's variant options and bring its variants in line (App + API; `db` = the caller's client, RLS/org
 * checked): one variant per combination, existing combinations keep their stock/price/picture, missing ones are
 * created (named "Weiß / L"), the rest removed (orders keep their own copy of name and price).
 */
export async function applyOptions(db: SupabaseClient<Database>, orgId: string, productId: string, options: ProductOption[]) {
  const { data: p } = await db.from("products").select("id").eq("id", productId).eq("org_id", orgId).maybeSingle()
  if (!p) return { error: "errors.not_found" }
  const { data: existing } = await db.from("product_variants").select("id, option_values").eq("product_id", productId).eq("org_id", orgId)
  const plan = planVariants(options, existing ?? [])
  const { error } = await db.from("products").update({ options }).eq("id", productId).eq("org_id", orgId)
  if (error) return { error: "db", db: error }
  if (plan.remove.length) await db.from("product_variants").delete().in("id", plan.remove).eq("org_id", orgId)
  if (plan.create.length)
    await db.from("product_variants").insert(plan.create.map((c) => ({ org_id: orgId, product_id: productId, name: c.values.join(" / ").slice(0, 100), option_values: c.values, position: c.position })))
  await Promise.all(plan.keep.map((k) => db.from("product_variants").update({ position: k.position }).eq("id", k.id).eq("org_id", orgId)))
  return { ok: true as const, created: plan.create.length, removed: plan.remove.length }
}
