"use server"

import { redirect } from "next/navigation"
import { getT } from "@/i18n/server"
import { back } from "@/lib/back"
import { siteActionPath, siteUrl } from "@/lib/url"
import { buyTickets } from "@/tickets/server"
import { getSite } from "../../../data"

const UUID = /^[0-9a-f-]{36}$/
const BUYER_ERRORS = ["tickets.soldOut", "tickets.notOnSale", "tickets.priceChanged"]

// Public: anyone may buy. Everything is validated here and again in reserve_tickets().
export async function buy(fd: FormData) {
  const t = await getT()
  const site = String(fd.get("site") ?? "")
  const slug = String(fd.get("slug") ?? "")
  const items = fd.getAll("type").map(String)
  const code = String(fd.get("code") ?? "").trim().toUpperCase().slice(0, 40) || null
  const waitlist = String(fd.get("w") ?? "").trim().slice(0, 64) || null
  const here = `${siteActionPath(site, `/e/${slug}/checkout`)}?${new URLSearchParams([
    ...Object.entries(items.reduce<Record<string, number>>((a, id) => ((a[`t_${id}`] = (a[`t_${id}`] ?? 0) + 1), a), {})).map(([k, v]) => [k, String(v)]),
    ...(code ? [["code", code]] : []),
    ...(waitlist ? [["w", waitlist]] : []),
  ])}`
  const s = await getSite(site)
  if (!s) back(here, { error: t("errors.not_allowed") })
  const { data: ev } = await s.db
    .from("events")
    .select("id, ticket_names, max_tickets_per_order")
    .eq("org_id", s.org.id)
    .eq("slug", slug)
    .eq("status", "published")
    .maybeSingle()
  if (!ev) back(here, { error: t("tickets.notOnSale") })

  const email = String(fd.get("email") ?? "").trim().toLowerCase()
  const name = String(fd.get("name") ?? "").trim().slice(0, 200)
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) back(here, { error: t("errors.invalid_email") })
  if (!name) back(here, { error: t("shop.nameMissing") })
  if (!items.length || items.length > ev.max_tickets_per_order || items.some((i) => !UUID.test(i)))
    back(here, { error: t("shop.tooMany", { max: ev.max_tickets_per_order }) })
  const holders = fd.getAll("holder").map((h) => String(h).trim().slice(0, 200))
  if (holders.length && !holders[0]) holders[0] = name // ticket 1 defaults to the buyer
  if (ev.ticket_names === "required" && items.some((_, i) => !holders[i])) back(here, { error: t("shop.holderMissing") })

  let url: string
  try {
    url = await buyTickets({
      orgId: s.org.id,
      eventId: ev.id,
      email,
      name,
      code,
      waitlist,
      items: items.map((typeId, i) => ({ typeId, holderName: ev.ticket_names === "off" ? null : holders[i] || null })),
      successUrl: (order, token) => siteUrl(site, `/t/${order}?k=${token}&paid=1`, s.org.site_domain),
      cancelUrl: siteUrl(site, `/e/${slug}`, s.org.site_domain),
    })
  } catch (e) {
    // Buyers only see what they can act on; setup problems (payment provider not ready …) are the org's.
    const key = e instanceof Error ? e.message : ""
    if (!BUYER_ERRORS.includes(key)) console.error("checkout", site, slug, key)
    back(here, { error: BUYER_ERRORS.includes(key) ? t.dynamic(key) : t("shop.unavailable") })
  }
  redirect(url)
}
