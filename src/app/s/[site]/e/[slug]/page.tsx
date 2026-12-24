import Link from "next/link"
import { param, sitePath } from "@/lib/url"
import { notFound } from "next/navigation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { readEventLinks } from "@/site/blocks"
import { getT } from "@/i18n/server"
import type { Metadata } from "next"
import { imageUrl, imageUrlOn } from "@/lib/images"
import { cachedEvent, cachedSite, membersEvent } from "@/lib/public-cache"
import { getPortalContact } from "@/portal/session"
import { isActiveMember } from "@/portal/sections/tickets"
import { PortalLoginForm } from "@/portal/login-form"
import { readTheme } from "@/site/theme"
import { getSite } from "../../data"
import { TemplatedEvent, Timetable } from "./event-view"
import { MemberTickets, TicketShop } from "./shop"

// Shared links show the event: title, date + place, its picture (else the org logo), the org as site name.
export async function generateMetadata({ params }: PageProps<"/s/[site]/e/[slug]">): Promise<Metadata> {
  const { site, slug } = await params
  const s = await getSite(site)
  const e = s && (await cachedEvent(s.org.id, slug))
  if (!s || !e) return {}
  const t = await getT()
  const description = [t.date(e.starts_at, { dateStyle: "full", timeStyle: "short" }), e.venue_name].filter(Boolean).join(" · ")
  const image = imageUrlOn(e.image_path ?? s.org.logo_path, s.org.site_domain)
  return {
    title: e.title,
    description,
    openGraph: { type: "website", siteName: s.org.name, title: `${e.title} · ${s.org.name}`, description, images: image ? [image] : undefined },
    twitter: { card: e.image_path ? "summary_large_image" : "summary", title: e.title, description, images: image ? [image] : undefined },
  }
}

export default async function PublicEvent({ params, searchParams }: PageProps<"/s/[site]/e/[slug]">) {
  const { site, slug } = await params
  const sp = await searchParams
  const code = param(sp, "code")?.trim().toUpperCase().slice(0, 40) || null
  const waitlist = param(sp, "w")?.trim().slice(0, 64) || null
  const s = await getSite(site)
  if (!s) notFound()
  const [open, siteData] = await Promise.all([cachedEvent(s.org.id, slug), cachedSite(s.org.id)])
  // Not public: maybe an event only members see. Members get the page, everyone else the sign-in gate.
  const closed = open ? null : await membersEvent(s.org.id, slug)
  if (closed) {
    const me = await getPortalContact(s.org.id)
    if (!me || !(await isActiveMember(s.org.id, me.contact.id))) return <MembersGate site={site} slug={slug} org={s.org.name} signedIn={!!me} sent={!!param(sp, "sent")} join={readTheme(siteData?.theme).join_url} />
  }
  const e = open ?? closed
  if (!e) notFound()
  const shop = () =>
    e.status === "published" ? (
      // #tickets is the page's anchor for "to the tickets" (event templates link to it), whatever is on sale.
      <div id="tickets" className="grid scroll-mt-20 gap-4 empty:hidden">
        <TicketShop site={site} slug={slug} eventId={e.id} max={e.max_tickets_per_order} code={code} waitlist={waitlist} codeField={e.show_code_field} waitlistOn={e.waitlist} />
        <MemberTickets site={site} slug={slug} eventId={e.id} orgId={s.org.id} max={e.max_tickets_per_order} sent={!!param(sp, "sent")} />
      </div>
    ) : null
  const t = await getT()
  if (siteData?.event_html) return <TemplatedEvent site={site} org={s.org} e={e} template={siteData.event_html} shop={shop()} t={t} />
  const sameDay = e.ends_at && new Date(e.ends_at).getTime() - new Date(e.starts_at).getTime() < 86_400_000

  return (
    <main className="site-event-page mx-auto grid max-w-2xl gap-6 px-4 py-12">
      <Link href={sitePath(site)} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        ← {s.org.name} · {t("site.back")}
      </Link>
      {e.image_path && (
        // eslint-disable-next-line @next/next/no-img-element -- public bucket URL, no optimizer needed yet
        <img src={imageUrl(e.image_path)} alt="" className="aspect-video w-full rounded-xl border object-cover" />
      )}
      <header className="grid gap-2">
        {e.status === "cancelled" && <Badge variant="destructive">{t("site.cancelled")}</Badge>}
        <h1 className="site-event-title font-heading text-3xl font-semibold">{e.title}</h1>
        <p className="text-muted-foreground">
          {t.date(e.starts_at, { dateStyle: "full", timeStyle: "short" })}
          {e.ends_at &&
            ` – ${sameDay ? t.date(e.ends_at, { timeStyle: "short" }) : t.date(e.ends_at, { dateStyle: "full", timeStyle: "short" })}`}
        </p>
        {(e.venue_name || e.venue_address) && (
          <p>
            {e.venue_name}
            {e.venue_address && <span className="block text-sm text-muted-foreground">{e.venue_address}</span>}
          </p>
        )}
      </header>
      {e.description && <p className="whitespace-pre-line">{e.description}</p>}
      <Timetable eventId={e.id} show={e.show_lineup} times={e.show_times} />
      {shop()}
      {readEventLinks(e.links).length > 0 && (
        <div className="site-event-links flex flex-wrap gap-2">
          {readEventLinks(e.links).map((l) => (
            <Button key={l.url} variant="outline" render={<a href={l.url} target="_blank" rel="noopener noreferrer" />} nativeButton={false}>
              {l.label}
            </Button>
          ))}
        </div>
      )}
    </main>
  )
}

// Reads session/URL at request time; no static shell needed yet (see AGENTS.md › Cache Components).
// An event only members see, opened by someone who isn't signed in (or has no running membership): no title, no details.
async function MembersGate({ site, slug, org, signedIn, sent, join }: { site: string; slug: string; org: string; signedIn: boolean; sent: boolean; join?: string }) {
  const t = await getT()
  return (
    <main className="site-event-page mx-auto grid max-w-md gap-4 px-4 py-16">
      <p className="text-sm text-muted-foreground">{org}</p>
      <h1 className="font-heading text-2xl font-semibold">{t("site.membersEvent.title")}</h1>
      {signedIn ? (
        <p className="text-muted-foreground">{t("portal.tickets.membersOnly")}</p>
      ) : sent ? (
        <p className="rounded-lg border bg-muted px-4 py-3 text-sm">{t("portal.linkSent")}</p>
      ) : (
        <PortalLoginForm site={site} id="members-event-email" intro={t("shop.members.loginIntro")} event={slug} />
      )}
      {join && (
        <a href={join.startsWith("/") ? sitePath(site, join) : join} className="text-sm font-medium underline underline-offset-4">
          {t("shop.members.join")}
        </a>
      )}
    </main>
  )
}

export const instant = false
