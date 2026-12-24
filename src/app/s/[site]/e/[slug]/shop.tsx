import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { getT } from "@/i18n/server"
import { sitePath } from "@/lib/url"
import { getPortalContact } from "@/portal/session"
import { waitlistClaim } from "@/tickets/waitlist"
import { getSite } from "../../data"
import { SubmitButton } from "@/components/submit-button"
import { joinWaitlistAction } from "./actions"
import { buyAsMember } from "../../portal/actions"
import { PortalLoginForm } from "@/portal/login-form"
import { cachedSite } from "@/lib/public-cache"
import { readTheme } from "@/site/theme"
import { activeMemberTypes, memberOffers, heldMemberTickets } from "@/portal/sections/tickets"

// Ticket types with quantity fields; a plain GET form to the checkout step (works without JS).
// Free events say "Anmeldung"; sold out → waiting list; ?w=<token> = a waiting-list offer with held seats.
export async function TicketShop({ site, slug, eventId, max, code, waitlist, codeField = true, waitlistOn = true }: { site: string; slug: string; eventId: string; max: number; code: string | null; waitlist: string | null; codeField?: boolean; waitlistOn?: boolean }) {
  const s = (await getSite(site))!
  const [{ data: offer }, claim, { data: conf }] = await Promise.all([
    s.db.rpc("ticket_offer", { p_event: eventId, p_code: code ?? undefined, p_waitlist: waitlist ?? undefined }),
    waitlistClaim(eventId, waitlist),
    s.db.rpc("shop_public_settings", { p_org: s.org.id }),
  ])
  // Kleinunternehmer (§ 19 UStG) show no VAT.
  const showVat = !(conf as { small_business?: boolean } | null)?.small_business
  const types = offer
  const codeValid = !!code && !!offer?.some((o) => o.code_applies)
  if (!types?.length) return null
  const t = await getT()
  const now = new Date().getTime()
  const free = types.every((ty) => ty.final_price === 0)
  // Sold out = every type on offer here is gone (with a code limited to some types, only those count).
  const offered = types.filter((ty) => !ty.hidden || ty.code_applies)
  const soldOut = !claim && offered.length > 0 && offered.every((ty) => ty.remaining === 0)
  let anyOnSale = false
  // One ticket preselected: the type a code link unlocks/discounts, else the first one on sale.
  const buyable = types.filter((ty) => ty.remaining !== 0 && !(ty.sales_start && new Date(ty.sales_start).getTime() > now) && !(ty.sales_end && new Date(ty.sales_end).getTime() < now))
  const preset = (buyable.find((ty) => codeValid && ty.code_applies) ?? buyable[0])?.type_id
  return (
    <section aria-labelledby="tickets-title" className="site-tickets grid gap-4 rounded-xl border p-4">
      <h2 id="tickets-title" className="font-heading text-xl font-semibold">
        {free ? t("shop.signupTitle") : t("shop.title")}
      </h2>
      {waitlist && (
        <p className={claim ? "rounded-lg bg-muted px-3 py-2 text-sm" : "text-sm text-destructive"}>
          {claim ? t("waitlist.claimBanner", { count: claim.quantity, until: t.date(claim.offered_until!, { dateStyle: "medium", timeStyle: "short" }) }) : t("waitlist.claimExpired")}
        </p>
      )}
      {/* Off per event (Shop-Einstellungen): no field, but a ?code= link still applies (and shows whether it's valid). */}
      {codeField ? (
      <form className="flex flex-wrap items-center gap-2">
        <Input name="code" defaultValue={code ?? ""} placeholder={t("shop.codePlaceholder")} aria-label={t("shop.code")} className="w-44 uppercase" />
        <SubmitButton variant="outline" size="sm">
          {t("shop.applyCode")}
        </SubmitButton>
        {code && <span className={codeValid ? "text-sm" : "text-sm text-destructive"}>{codeValid ? t("shop.codeOk") : t("shop.codeInvalid")}</span>}
      </form>
      ) : (
        code && <p className={codeValid ? "text-sm" : "text-sm text-destructive"}>{codeValid ? t("shop.codeOk") : t("shop.codeInvalid")}</p>
      )}
      <form action={sitePath(site, `/e/${slug}/checkout`)} className="grid gap-3">
        {codeValid && <input type="hidden" name="code" value={code!} />}
        {claim && <input type="hidden" name="w" value={waitlist!} />}
        <ul className="grid gap-3">
          {types.map((ty) => {
            const remaining = ty.remaining
            const notYet = ty.sales_start && new Date(ty.sales_start).getTime() > now
            const over = ty.sales_end && new Date(ty.sales_end).getTime() < now
            const typeSoldOut = remaining === 0
            const discounted = ty.final_price !== ty.price
            const onSale = !notYet && !over && !typeSoldOut
            anyOnSale ||= onSale
            return (
              <li key={ty.type_id} className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">
                    {ty.name}
                    {ty.tier_name && <span className="font-normal text-muted-foreground"> · {ty.tier_name}</span>}
                  </p>
                  {ty.description && <p className="text-sm text-muted-foreground">{ty.description}</p>}
                  <p className="text-sm">
                    {discounted && <s className="mr-1 text-muted-foreground">{t.money(ty.price, ty.currency)}</s>}
                    {ty.final_price === 0 ? t("shop.free") : t.money(ty.final_price, ty.currency)}
                    {showVat && ty.final_price > 0 && ty.vat_rate > 0 && <span className="text-muted-foreground"> · {t("shop.inclVat", { rate: ty.vat_rate })}</span>}
                    {!onSale && (
                      <span className="text-muted-foreground">
                        {" · "}
                        {typeSoldOut
                          ? t("shop.soldOut")
                          : notYet
                            ? t("shop.from", { date: t.date(ty.sales_start!, { dateStyle: "medium", timeStyle: "short" }) })
                            : t("shop.over")}
                      </span>
                    )}
                    {onSale && remaining != null && remaining <= 20 && <span className="text-muted-foreground"> · {t("shop.left", { count: remaining })}</span>}
                  </p>
                </div>
                {onSale && (
                  <Input
                    type="number"
                    name={`t_${ty.type_id}`}
                    min={0}
                    max={Math.min(max, remaining ?? max)}
                    defaultValue={ty.type_id === preset ? 1 : 0}
                    aria-label={t("shop.quantity", { name: ty.name })}
                    className="w-20"
                  />
                )}
              </li>
            )
          })}
        </ul>
        {anyOnSale && (
          <SubmitButton className="justify-self-start">
            {t("shop.continue")}
          </SubmitButton>
        )}
      </form>
      {soldOut && waitlistOn && (
        <form action={joinWaitlistAction} className="grid gap-3 border-t pt-4">
          <input type="hidden" name="site" value={site} />
          <input type="hidden" name="slug" value={slug} />
          <div className="grid gap-1">
            <h3 className="font-medium">{t("waitlist.title")}</h3>
            <p className="text-sm text-muted-foreground">{t("waitlist.text")}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_6rem]">
            <div className="grid gap-1">
              <Label htmlFor="wl-name">{t("waitlist.name")}</Label>
              <Input id="wl-name" name="name" required maxLength={200} autoComplete="name" />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="wl-email">{t("waitlist.email")}</Label>
              <Input id="wl-email" name="email" type="email" required autoComplete="email" />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="wl-qty">{t("waitlist.quantity")}</Label>
              <Input id="wl-qty" name="quantity" type="number" min={1} max={Math.min(20, max)} defaultValue={1} required />
            </div>
          </div>
          <SubmitButton variant="outline" className="justify-self-start">
            {t("waitlist.join")}
          </SubmitButton>
        </form>
      )}
    </section>
  )
}

// Members-only ticket types, on the event page like every other ticket: signed-in members see their membership's
// types and buy here (buyAsMember), others sign in first (member area, whose Tickets tab links back here).
export async function MemberTickets({ site, slug, eventId, orgId, max, sent }: { site: string; slug: string; eventId: string; orgId: string; max: number; sent?: boolean }) {
  const s = (await getSite(site))!
  const { data: has } = await s.db.rpc("event_members_tickets", { p_event: eventId })
  if (!has) return null
  const [t, me, siteData] = await Promise.all([getT(), getPortalContact(orgId), cachedSite(orgId)])
  const join = readTheme(siteData?.theme).join_url // the org's "become a member" address (Website › Seiten › Mitgliederbereich)
  const mine = me ? await activeMemberTypes(orgId, me.contact.id) : []
  // ponytail: reuses the member area's loader (all upcoming member events, ≤ 20 offers); a one-event query if that shows up.
  const types = mine.length ? ((await memberOffers(orgId, mine)).find((e) => e.id === eventId)?.types ?? []) : []
  const held = types.length && me?.contact.email ? await heldMemberTickets(orgId, eventId, me.contact.email) : 0
  const full = held >= max // the event's limit is per member: nothing more to buy
  return (
    <section className="site-tickets site-member-tickets grid gap-3 rounded-xl border p-4">
      <h2 className="font-heading text-xl font-semibold">{t("shop.members.title")}</h2>
      {!me ? (
        sent ? (
          <p className="rounded-lg border bg-muted px-4 py-3 text-sm">{t("portal.linkSent")}</p>
        ) : (
          // Sign in right here, in the same window as the start page's member-area button (a native popover, no script):
          // the link in the mail leads back to this page, then the tickets show.
          <>
            <p className="text-sm text-muted-foreground">{t(join ? "shop.members.textJoin" : "shop.members.text")}</p>
            <div className="flex flex-wrap gap-2">
              <Button popoverTarget="member-tickets-login">{t("shop.members.signIn")}</Button>
              {join && (
                <Button variant="outline" render={<a href={join.startsWith("/") ? sitePath(site, join) : join} />} nativeButton={false}>
                  {t("shop.members.join")}
                </Button>
              )}
            </div>
            <div id="member-tickets-login" popover="auto" className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl border bg-background p-5 text-foreground shadow-lg backdrop:bg-black/40">
              <div className="grid gap-3">
                <h2 className="font-heading text-xl font-semibold">{t("site.portalDefault")}</h2>
                <PortalLoginForm site={site} id="member-tickets-email" intro={t("shop.members.loginIntro")} event={slug} />
              </div>
            </div>
          </>
        )
      ) : full ? (
        <p className="text-sm text-muted-foreground">
          {t("shop.members.have", { count: held })}{" "}
          <Link href={sitePath(site, "/portal?tab=tickets")} className="font-medium text-foreground underline underline-offset-4">
            {t("shop.members.haveLink")}
          </Link>
        </p>
      ) : !types.length ? (
        <p className="text-sm text-muted-foreground">{t(mine.length ? "shop.members.none" : "portal.tickets.membersOnly")}</p>
      ) : (
        types.map((ty) => (
          <form key={ty.type_id} action={buyAsMember} className="flex flex-wrap items-center gap-2 text-sm">
            <input type="hidden" name="site" value={site} />
            <input type="hidden" name="event_slug" value={slug} />
            <input type="hidden" name="event" value={eventId} />
            <input type="hidden" name="type" value={ty.type_id} />
            <span className="min-w-0 flex-1">
              {/* One type on offer: it is just "Ticket", the type's name only tells several apart. */}
              {types.length > 1 ? ty.name : t("shop.members.ticket")} · {ty.final_price === 0 ? t("shop.free") : t.money(ty.final_price, ty.currency)}
            </span>
            {max - held > 1 ? (
              <Input name="quantity" type="number" inputMode="numeric" min={1} max={Math.min(max - held, ty.remaining ?? max)} defaultValue={1} aria-label={t("portal.tickets.quantity")} className="w-20" />
            ) : (
              <input type="hidden" name="quantity" value="1" />
            )}
            <SubmitButton>{ty.final_price === 0 ? t("portal.tickets.get") : t("portal.tickets.buy")}</SubmitButton>
          </form>
        ))
      )}
    </section>
  )
}
