import Link from "next/link"
import { Badge } from "@/components/ui/badge"
import { getT } from "@/i18n/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { sitePath } from "@/lib/url"
import { memberMayBuy, ticketOffer } from "@/tickets/server"
import type { SectionProps } from "../sections"

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })

/** The types of the person's memberships active today: who may buy members-only tickets here, and which. */
export async function activeMemberTypes(orgId: string, contactId: string) {
  const d = today()
  const { data } = await createAdminClient()
    .from("memberships")
    .select("type_id")
    .eq("org_id", orgId)
    .eq("contact_id", contactId)
    .is("deleted_at", null)
    .lte("starts_on", d)
    .or(`ends_on.is.null,ends_on.gte.${d}`)
  return [...new Set((data ?? []).map((m) => m.type_id))]
}
export const isActiveMember = async (orgId: string, contactId: string) => (await activeMemberTypes(orgId, contactId)).length > 0

// Upcoming published events with members-only ticket types this person may buy (their membership types), with today's offer.
export async function memberOffers(orgId: string, mine: string[]) {
  const { data } = await createAdminClient()
    .from("ticket_types")
    .select("id, member_types, event_id, events!inner(id, slug, title, starts_at, venue_name, max_tickets_per_order, status, deleted_at)")
    .eq("org_id", orgId)
    .eq("members_only", true)
    .eq("active", true)
    .eq("events.status", "published")
    .is("events.deleted_at", null)
    .gte("events.starts_at", new Date().toISOString())
  const allowed = (data ?? []).filter((x) => memberMayBuy(x.member_types, mine))
  const ids = new Set(allowed.map((x) => x.id))
  const events = [...new Map(allowed.map((x) => [x.event_id, x.events])).values()].sort((a, b) => a.starts_at.localeCompare(b.starts_at)).slice(0, 20)
  const offers = await Promise.all(events.map((e) => ticketOffer(e.id, null, null, true)))
  return events.map((e, i) => ({ ...e, types: offers[i].filter((o) => o.members_only && ids.has(o.type_id) && o.remaining !== 0) })).filter((e) => e.types.length)
}

const PAID = ["paid", "partially_refunded"]
// The person's ticket orders: bought with their email (shop) or issued to it (guest lists).
const orders = (orgId: string, email: string) =>
  createAdminClient()
    .from("pay_orders")
    .select("id, metadata, amount_total, currency, paid_at, source_module, tickets(id, status, events(title, slug, starts_at, venue_name))")
    .eq("org_id", orgId)
    .ilike("customer_email", email.replace(/[%_\\]/g, (c) => `\\${c}`))
    .in("source_module", ["tickets", "guestlists"])
    .in("status", PAID)
    .order("paid_at", { ascending: false })
    .limit(50)

/** Members' tickets this person (by email) already holds for an event: the event's limit counts per person, over all their orders. */
export async function heldMemberTickets(orgId: string, eventId: string, email: string) {
  const { count } = await createAdminClient()
    .from("tickets")
    .select("id, pay_orders!inner(customer_email), ticket_types!inner(members_only)", { count: "exact", head: true })
    .eq("org_id", orgId)
    .eq("event_id", eventId)
    .in("status", ["valid", "used"])
    .eq("pay_orders.customer_email", email)
    .eq("ticket_types.members_only", true)
  return count ?? 0
}

/** Has this contact ever got tickets here, or may they buy members-only ones? Decides whether the "Tickets" tab shows. */
export async function hasTickets(orgId: string, contactId: string) {
  if (await isActiveMember(orgId, contactId)) return true
  const { data: c } = await createAdminClient().from("contacts").select("email").eq("id", contactId).eq("org_id", orgId).maybeSingle()
  if (!c?.email) return false
  const { data } = await orders(orgId, c.email)
  return !!data?.some((o) => o.tickets.length)
}

// Members' tickets are bought on the event page (one shop); this tab links there and lists what the person has.
// "Meine Tickets": upcoming events first, each with its ticket page (QR codes, PDF). Only this person's orders.
export async function TicketsSection({ orgId, site, contact, tab }: SectionProps) {
  if (tab !== "tickets" || !contact.email) return null
  const t = await getT()
  const [{ data }, forMembers] = await Promise.all([orders(orgId, contact.email), activeMemberTypes(orgId, contact.id).then((mine) => (mine.length ? memberOffers(orgId, mine) : []))])
  const now = new Date().getTime()
  const list = (data ?? [])
    .map((o) => {
      const ev = o.tickets.find((k) => k.events)?.events
      const valid = o.tickets.filter((k) => k.status === "valid" || k.status === "used").length
      return { id: o.id, token: (o.metadata as Record<string, unknown>)?.ticket_token as string | undefined, ev, valid, total: o.tickets.length }
    })
    .filter((o) => o.ev && o.total)
    .sort((a, b) => {
      const [x, y] = [new Date(a.ev!.starts_at).getTime(), new Date(b.ev!.starts_at).getTime()]
      return (x < now ? 1 : 0) - (y < now ? 1 : 0) || (x < now ? y - x : x - y) // upcoming soonest first, then past newest first
    })
  const memberShop = forMembers.length > 0 && (
    <section className="grid gap-3" aria-label={t("portal.tickets.forMembers")}>
      <ul className="grid gap-3">
        {forMembers.map((e) => (
          <li key={e.id} className="grid gap-3 rounded-xl border bg-card p-4">
            <span className="grid gap-1">
              <span className="font-medium">{e.title}</span>
              <span className="text-sm text-muted-foreground">
                {t.date(e.starts_at, { dateStyle: "full", timeStyle: "short" })}
                {e.venue_name && ` · ${e.venue_name}`}
              </span>
            </span>
            <Link href={sitePath(site, `/e/${e.slug}#tickets`)} className="justify-self-start text-sm font-medium text-primary underline-offset-4 hover:underline">
              {t("portal.tickets.toEvent")}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
  if (!list.length) return memberShop || <p className="text-muted-foreground">{t("portal.tickets.none")}</p>
  return (
    <div className="grid gap-8">
    {memberShop}
    <section className="grid gap-3">
      <h2 className="font-heading text-lg font-semibold">{t("portal.tabs.tickets")}</h2>
      <ul className="grid gap-3">
        {list.map((o) => {
          const past = new Date(o.ev!.starts_at).getTime() < now
          return (
            <li key={o.id} className={`grid gap-1 rounded-xl border bg-card p-4 ${past ? "opacity-60" : ""}`}>
              <span className="font-medium">{o.ev!.title}</span>
              <span className="text-sm text-muted-foreground">
                {t.date(o.ev!.starts_at, { dateStyle: "full", timeStyle: "short" })}
                {o.ev!.venue_name && ` · ${o.ev!.venue_name}`}
              </span>
              <span className="flex flex-wrap items-center gap-2 text-sm">
                {t("portal.tickets.count", { count: o.valid })}
                {o.valid < o.total && <Badge variant="outline">{t("portal.tickets.refunded", { count: o.total - o.valid })}</Badge>}
                {o.token && o.valid > 0 && (
                  <Link href={sitePath(site, `/t/${o.id}?k=${o.token}`)} className="ml-auto font-medium text-primary underline-offset-4 hover:underline">
                    {t("portal.tickets.open")}
                  </Link>
                )}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
    </div>
  )
}
