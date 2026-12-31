import Link from "next/link"
import { Page, PageHeader } from "@/components/page"
import { TopbarCrumbs } from "@/components/topbar-crumbs"
import { cn } from "@/lib/utils"
import { notFound } from "next/navigation"
import { SearchBox } from "@/components/data-table"
import { Notice } from "@/components/notice"
import { SubmitButton } from "@/components/submit-button"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { getT } from "@/i18n/server"
import { getContext } from "@/lib/context"
import { param, withParams } from "@/lib/url"
import { memberDoor, type MemberAtDoor } from "@/members/door"
import { guestCheckIn, memberDoorCheckIn, ticketDoorCancel, ticketDoorCheckIn, ticketDoorUndo, memberDoorUndo } from "./actions"
import { Choice } from "@/components/choice"
import { DetailList } from "@/components/detail-list"
import { UrlSheet } from "@/components/url-sheet"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { MemberCard, memberClear } from "./member-card"
import { DoorPanel, PanelPerson } from "./door-panel"
import { Scanner } from "./scanner"
import { CheckIcon, ChevronDownIcon, PlusIcon, PrinterIcon, TicketIcon, UndoIcon, UserIcon, XCircleIcon, XIcon } from "lucide-react"
import { DoorSale } from "./door-sale"
import { DoorActivate } from "./door-activate"
import { doorAssignTypes, doorHistory } from "@/members/door-activate"
import { doorOffer, doorSells, doorStats, doorSummary } from "@/tickets/door"
import { DoorStats } from "./door-stats"
import { Segments } from "@/components/segments"
import { withoutGuestTickets, withoutTicketHolders } from "./dedupe"
import { ActionsMenu, MenuLink, MenuSubmit } from "@/components/actions-menu"

// Door: pick the event (today's first), then scan QR codes, check guest lists, or look up tickets by name.
export default async function DoorPage({ searchParams }: PageProps<"/scan">) {
  const ctx = await getContext()
  const canScan = ctx.modules.has("tickets") && ctx.can("tickets.scan")
  const canGuests = ctx.modules.has("guestlists") && ctx.can("guestlists.checkin")
  if (!canScan && !canGuests) notFound()
  const t = await getT()
  const sp = await searchParams
  const now = new Date().getTime()
  const since = new Date(now - 12 * 3600_000).toISOString()
  const { data: events } = await ctx.supabase
    .from("events")
    .select("id, title, starts_at, door")
    .eq("org_id", ctx.org.id)
    .eq("status", "published")
    .is("deleted_at", null) // platform admins see the trash too
    .gte("starts_at", new Date(now - 7 * 86_400_000).toISOString())
    .order("starts_at")
    .limit(20)
  const current = events?.find((e) => e.id === param(sp, "event")) ?? events?.find((e) => e.starts_at >= since)
  const canMembers = canScan && ctx.modules.has("members")
  const [stats, sells] = current && canScan ? await Promise.all([doorStats(ctx.org.id, current.id), doorSells(ctx.org.id, current.door)]) : [null, false]
  const q = param(sp, "q")
    ?.replace(/[%,()*]/g, "")
    .trim()
  // Door settings (methods, terminal, cash book) are the event's ticket settings: the gear goes there.
  const settingsHref = current && ctx.modules.has("tickets") && ctx.can("tickets.manage") ? `/events/${current.id}/tickets?edit=settings#door` : undefined
  // "Einlass · <event>" as the page title (top bar); long names are cut so the bar keeps its buttons.
  const short = (x: string) => (x.length > 28 ? `${x.slice(0, 27).trimEnd()}…` : x)
  const title = current ? `${t("tickets.scanNav")} · ${short(current.title)}` : t("tickets.scanNav")
  return (
    <Page size="list">
      {/* Einlass hides the tab bar (it has its own): the top bar's back chevron is the way out. */}
      <TopbarCrumbs items={[{ href: "/events", label: t("eventsPage.title") }, { label: title }]} />
      <PageHeader
        area="events"
        title={title}
        settings={settingsHref ? { href: settingsHref, label: t("door.settingsLink") } : false}
        menu={
          (events?.length ?? 0) > 1 && (
            // Switching the event lives in ⋯ (an action sheet on phones), so the door screen stays calm.
            <ActionsMenu label={t("tickets.pickEvent")}>
              {events!.map((e) => (
                <MenuLink key={e.id} href={`/scan?event=${e.id}`} icon={<CheckIcon className={e.id === current?.id ? undefined : "invisible"} />}>
                  {`${e.title} · ${t.date(e.starts_at, { dateStyle: "short" })}`}
                </MenuLink>
              ))}
            </ActionsMenu>
          )
        }
      />
      <div className="grid gap-4">
      {!events?.length && <p className="text-sm text-muted-foreground">{t("tickets.noEventsToScan")}</p>}
      {current && (
        <>
          <Notice error={param(sp, "error")} ok={param(sp, "ok")} />
          {/* Live numbers; remounts when the server's numbers change (list check-ins re-render the page). */}
          {canScan && <DoorStats key={`${current.id}-${stats?.checkedIn}-${stats?.expected}`} eventId={current.id} initial={stats} />}
          {screen(current.id)}
          {canScan && /^[0-9a-f-]{36}$/.test(param(sp, "edit") ?? "") && <CancelTicket eventId={current.id} id={param(sp, "edit")!} tab="all" q={q} />}
        </>
      )}
      </div>
    </Page>
  )

  // One screen (ux: Einlass redesign): camera + search + recent on the left, one panel on the right that says what to
  // do. The panel shows a scan result (client), else what the URL opened (`?who=` a person, `?sale=` the Abendkasse),
  // else "Bereit" with the quick sale tiles.
  function screen(eventId: string) {
    const sale = sells ? param(sp, "sale") : undefined
    const who = canMembers && /^[0-9a-f-]{36}$/.test(param(sp, "who") ?? "") ? param(sp, "who") : undefined
    const ticket = canScan && /^[0-9a-f-]{36}$/.test(param(sp, "ticket") ?? "") ? param(sp, "ticket") : undefined
    const saleHref = sells ? `/scan?${new URLSearchParams({ event: eventId, sale: "1" })}` : null
    // Tabs above the camera: Scannen (camera, search, recent) | Tickets | Gästelisten (the lists, one view at a time).
    const view = ([canScan && "tickets", canGuests && "guests"] as const).find((v) => v && v === param(sp, "view")) || undefined
    const tabs = (canScan || canGuests) && (
      <Segments
        label={t("door.tabs")}
        className="justify-self-start md:justify-self-start"
        items={[
          { href: withParams(sp, { view: undefined }), label: t("door.tab.scan"), current: !view },
          ...(canScan ? [{ href: withParams(sp, { view: "tickets" }), label: t("door.screen.listTickets"), current: view === "tickets" }] : []),
          ...(canGuests ? [{ href: withParams(sp, { view: "guests" }), label: t("door.screen.listGuests"), current: view === "guests" }] : []),
        ]}
      />
    )
    const guest = canGuests && /^[0-9a-f-]{36}$/.test(param(sp, "guest") ?? "") ? param(sp, "guest") : undefined
    const panel = sale ? (
      <SalePanel eventId={eventId} initial={sale} who={who} closeHref={withParams(sp, { sale: undefined })} settingsHref={settingsHref} />
    ) : who ? (
      <PersonPanel eventId={eventId} who={who} sp={sp} />
    ) : ticket ? (
      <TicketPanel eventId={eventId} id={ticket} sp={sp} />
    ) : guest ? (
      <GuestPanel eventId={eventId} id={guest} sp={sp} />
    ) : null
    const side = (
      <section className="grid gap-3">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <SearchBox size="lg" q={q} label={canMembers ? t("door.searchAllMembers") : t("door.searchTickets")} keep={{ event: eventId }} drop={["who", "ticket", "guest", "ok", "error", "sale"]} />
          </div>
          {saleHref && (
            <Button render={<Link href={saleHref} />} nativeButton={false} size="lg" aria-label={t("door.screen.sale")} className="h-12 shrink-0 px-4 text-base sm:px-5">
              <PlusIcon /> <span className="max-sm:hidden">{t("door.screen.sale")}</span>
            </Button>
          )}
        </div>
        {q ? (
          <Everyone eventId={eventId} q={q} canScan={canScan} canGuests={canGuests} canMembers={canMembers} />
        ) : view ? (
          <ListView eventId={eventId} view={view} canMembers={canMembers} canGuests={canGuests} />
        ) : (
          <Recent eventId={eventId} canScan={canScan} canGuests={canGuests} canMembers={canMembers} />
        )}
      </section>
    )
    if (!canScan)
      return (
        <div className="grid gap-4">
          {tabs}
          <div className="grid gap-6 md:grid-cols-2 md:items-start">
            {side}
            {panel}
          </div>
        </div>
      )
    return (
      <Scanner
        key={eventId}
        eventId={eventId}
        members={canMembers}
        saleHref={saleHref}
        panelKey={`${who ?? ""}|${ticket ?? ""}|${guest ?? ""}|${sale ?? ""}`}
        panel={panel}
        idle={<IdlePanel eventId={eventId} sells={sells} members={canMembers} />}
        side={side}
        tabs={tabs}
        listView={!!view}
      />
    )
  }
}

type Ctx = Awaited<ReturnType<typeof getContext>>
type T = Awaited<ReturnType<typeof getT>>

// Guest-list entries for this event: its lists + permanent lists (valid at every event).
async function loadGuests(ctx: Ctx, eventId: string, q?: string, list?: string) {
  const { data: lists } = await ctx.supabase
    .from("guest_lists")
    .select("id, name, door_price, event_id")
    .eq("org_id", ctx.org.id)
    .is("deleted_at", null)
    .or(`event_id.eq.${eventId},event_id.is.null`)
    .order("name")
  const ids = (list && lists?.some((l) => l.id === list) ? [list] : lists?.map((l) => l.id)) ?? []
  let entries = ctx.supabase
    .from("guest_entries")
    .select("id, name, list_id, ticket_id, guest_checkins(event_id, checked_in_at)")
    .in("list_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"])
    .order("name")
    .limit(500)
  if (q) entries = entries.ilike("name", `%${q}%`)
  const { data } = await entries
  const byId = new Map(lists?.map((l) => [l.id, l]))
  const rows = (data ?? []).map((e) => ({ ...e, list: byId.get(e.list_id)!, at: e.guest_checkins.find((c) => c.event_id === eventId)?.checked_in_at }))
  return { lists: lists ?? [], rows }
}
type GuestRow = Awaited<ReturnType<typeof loadGuests>>["rows"][number]

function guestRow(t: T, eventId: string, r: GuestRow, back: { tab: string; q?: string; list?: string; view?: string }) {
  const fields = (
    <>
      <input type="hidden" name="event" value={eventId} />
      <input type="hidden" name="entry" value={r.id} />
      <input type="hidden" name="name" value={r.name} />
      <input type="hidden" name="tab" value={back.tab} />
      <input type="hidden" name="q" value={back.q ?? ""} />
      <input type="hidden" name="list" value={back.list ?? ""} />
    </>
  )
  return (
    <DoorRow
      key={`g${r.id}`}
      title={r.name}
      meta={[t("door.onList", { list: r.list.name }), r.list.door_price > 0 && t("guestlists.atDoor", { price: t.money(r.list.door_price) })].filter(Boolean).join(" · ")}
      done={!!r.at}
      href={`/scan?${new URLSearchParams({ event: eventId, q: back.q ?? "", guest: r.id, ...(back.view ? { view: back.view } : {}) })}`}
    >
      {r.at ? (
        // Checked in: same as a ticket row – the time, Auschecken in ⋯.
        <div className="flex items-center gap-1">
          <span className="text-sm text-muted-foreground tabular-nums">{t("door.inSince", { time: t.date(r.at, { timeStyle: "short" }) })}</span>
          <form id={`gundo-${r.id}`} action={guestCheckIn} hidden>
            {fields}
            <input type="hidden" name="undo" value="1" />
          </form>
          <ActionsMenu>
            <MenuSubmit form={`gundo-${r.id}`} icon={<UndoIcon />}>
              {t("door.checkOut")}
            </MenuSubmit>
          </ActionsMenu>
        </div>
      ) : (
        <form id={`gin-${r.id}`} action={guestCheckIn}>
          {fields}
          <SubmitButton size="lg" className="h-11 px-5">{t("door.checkIn")}</SubmitButton>
        </form>
      )}
    </DoorRow>
  )
}

// Abendkasse: sell tickets / free amounts.
async function Sale({ eventId, settingsHref, initial, who }: { eventId: string; settingsHref?: string; initial?: string; who?: string }) {
  const ctx = await getContext()
  // Opened from a person's card (`?who=`): the sale starts with their name and email, so the ticket is theirs.
  const [offer, stats, { data: buyer }] = await Promise.all([
    doorOffer(ctx.org.id, eventId),
    doorStats(ctx.org.id, eventId),
    ctx.supabase.from("contacts").select("first_name, last_name, email").eq("org_id", ctx.org.id).eq("id", who ?? "00000000-0000-0000-0000-000000000000").maybeSingle(),
  ])
  if (!offer) return <p className="text-sm text-muted-foreground">{(await getT())("door.screen.saleUnavailable")}</p>
  return (
    <DoorSale
      key={`${eventId}-${initial ?? ""}-${who ?? ""}`}
      eventId={eventId}
      initial={initial}
      buyer={buyer ? { name: [buyer.first_name, buyer.last_name].filter(Boolean).join(" "), email: buyer.email ?? "" } : undefined}
      types={offer.types.map((ty) => ({ ...ty, left: stats?.capacity ? null : (stats?.left[ty.id] ?? null) }))}
      methods={offer.methods}
      provider={offer.provider}
      left={offer.left}
      currency={offer.types[0]?.currency ?? "eur"}
      settingsHref={settingsHref}
    />
  )
}

// The night's door sales per payment method (for counting the till).
async function DoorCash({ eventId }: { eventId: string }) {
  const ctx = await getContext()
  const t = await getT()
  const sum = await doorSummary(ctx.org.id, eventId)
  if (!sum.sales) return null
  return (
    <section className="grid gap-2 rounded-xl bg-muted p-4 text-sm" aria-label={t("door.sale.summary")}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-medium">{t("door.sale.summary")}</h3>
        <span className="text-xs text-muted-foreground">{t("door.sale.summaryMeta", { sales: sum.sales, tickets: sum.tickets })}</span>
      </div>
      {Object.entries(sum.byMethod).map(([m, x]) => (
        <div key={m} className="flex justify-between gap-2">
          <span>
            {t.dynamic(`door.sale.method.${m}`)} · {x.count}
          </span>
          <span className="tabular-nums">{t.money(x.total)}</span>
        </div>
      ))}
      <div className="flex justify-between gap-2 border-t pt-2 font-medium">
        <span>{t("door.sale.total")}</span>
        <span className="tabular-nums">{t.money(sum.total)}</span>
      </div>
    </section>
  )
}

async function loadTickets(ctx: Ctx, eventId: string, q?: string) {
  let query = ctx.supabase
    .from("tickets")
    .select("id, code, holder_name, status, checked_in_at, contact_id, ticket_types(name), pay_orders(customer_name, paid_at)")
    .eq("event_id", eventId)
    .in("status", ["valid", "used", "void"])
    .order("holder_name")
    .limit(200)
  if (q) query = query.or(`holder_name.ilike.%${q}%,code.ilike.%${q}%`)
  const { data } = await query
  // Cancelled = void tickets of orders that were paid (refunds), not reservations that simply expired.
  // ponytail: expired reservations still count toward the 200 limit; filter in SQL if that bites.
  // `cut`: the limit was hit, so the list may be incomplete (the Tickets tab says so).
  return Object.assign((data ?? []).filter((k) => k.status !== "void" || k.pay_orders?.paid_at), { cut: (data?.length ?? 0) >= 200 })
}
type TicketRow = Awaited<ReturnType<typeof loadTickets>>[number]
const ticketName = (k: TicketRow) => k.holder_name ?? k.pay_orders?.customer_name ?? "–"

// Valid: Einchecken (+ Stornieren for whoever may cancel); checked in: the time + Auschecken (let in by mistake).
function ticketRow(t: T, eventId: string, k: TicketRow, back: { tab: string; q?: string; canCancel?: boolean; person?: string; view?: string }) {
  const person = back.person && (
    <MenuLink href={back.person} icon={<UserIcon />}>
      {t("door.member.open")}
    </MenuLink>
  )
  const hidden = (
    <>
      <input type="hidden" name="event" value={eventId} />
      <input type="hidden" name="tab" value={back.tab} />
      <input type="hidden" name="q" value={back.q ?? ""} />
    </>
  )
  return (
    <DoorRow
      key={`t${k.id}`}
      title={ticketName(k)}
      meta={[k.ticket_types?.name, k.code].filter(Boolean).join(" · ")}
      done={k.status !== "valid"}
      href={`/scan?${new URLSearchParams({ event: eventId, q: back.q ?? "", ticket: k.id, ...(back.view ? { view: back.view } : {}) })}`}
    >
      {k.status === "void" ? (
        <Badge variant="destructive">{t("tickets.statuses.void")}</Badge>
      ) : k.status === "used" ? (
        // Checked in: the time, and Auschecken (let in by mistake) in ⋯ so the name keeps its room.
        <div className="flex items-center gap-1">
          {k.checked_in_at && <span className="text-sm text-muted-foreground tabular-nums">{t("door.inSince", { time: t.date(k.checked_in_at, { timeStyle: "short" }) })}</span>}
          <form id={`undo-${k.id}`} action={ticketDoorUndo} hidden>
            {hidden}
            <input type="hidden" name="id" value={k.id} />
          </form>
          <ActionsMenu>
            {person}
            <MenuSubmit form={`undo-${k.id}`} icon={<UndoIcon />}>
              {t("door.checkOut")}
            </MenuSubmit>
          </ActionsMenu>
        </div>
      ) : (
        // One button (Einchecken); Stornieren lives in ⋯.
        <div className="flex items-center gap-1">
          <form action={ticketDoorCheckIn}>
            {hidden}
            <input type="hidden" name="code" value={k.code} />
            <SubmitButton size="lg" className="h-11 px-5">{t("door.checkIn")}</SubmitButton>
          </form>
          {(back.canCancel || person) && (
            <ActionsMenu>
              {person}
              {back.canCancel && <MenuLink href={`/scan?${new URLSearchParams({ event: eventId, tab: back.tab, q: back.q ?? "", edit: k.id })}`} icon={<XCircleIcon />} destructive>
                {t("door.cancel")}
              </MenuLink>}
            </ActionsMenu>
          )}
        </div>
      )}
    </DoorRow>
  )
}

// "Stornieren" (?edit=<ticket>): void it, with or without giving the money back; the note goes to the refund.
async function CancelTicket({ eventId, id, tab, q }: { eventId: string; id: string; tab: string; q?: string }) {
  const ctx = await getContext()
  const t = await getT()
  const { data: k } = await ctx.supabase
    .from("tickets")
    .select("id, code, holder_name, status, price, ticket_types(name), pay_orders(customer_name, status)")
    .eq("id", id)
    .eq("event_id", eventId)
    .eq("org_id", ctx.org.id)
    .maybeSingle()
  if (!k || k.status !== "valid") return null
  const paid = (k.price ?? 0) > 0 && ["paid", "partially_refunded"].includes(k.pay_orders?.status ?? "")
  const canRefund = paid && ctx.can("payments.refund")
  return (
    <UrlSheet params={["edit"]} title={t("door.cancelTitle")} compact>
      <form action={ticketDoorCancel} className="grid gap-4">
        <input type="hidden" name="event" value={eventId} />
        <input type="hidden" name="tab" value={tab} />
        <input type="hidden" name="q" value={q ?? ""} />
        <input type="hidden" name="id" value={k.id} />
        <DetailList
          items={[
            { label: t("tickets.holder"), value: k.holder_name ?? k.pay_orders?.customer_name },
            { label: t("tickets.typeName"), value: [k.ticket_types?.name, k.code].filter(Boolean).join(" · ") },
            paid && { label: t("tickets.price"), value: t.money(k.price ?? 0) },
          ]}
        />
        {canRefund ? (
          <div className="grid gap-2">
            <Label htmlFor="door-refund">{t("door.refund")}</Label>
            <Choice id="door-refund" name="refund" label={t("door.refund")} required defaultValue="1" options={[{ value: "1", label: t("door.refundYes") }, { value: "0", label: t("door.refundNo") }]} />
          </div>
        ) : (
          <input type="hidden" name="refund" value="0" />
        )}
        {canRefund && (
          <div className="grid gap-2">
            <Label htmlFor="door-reason">{t("door.cancelNote")}</Label>
            <Textarea id="door-reason" name="reason" rows={2} maxLength={500} />
          </div>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <SubmitButton variant="destructive" data-confirm="door.confirmCancel">
            {t("door.cancel")}
          </SubmitButton>
        </div>
      </form>
    </UrlSheet>
  )
}

// "Alle": everyone expected tonight in one list (tickets + guest lists, by name; the line below says what it is: ticket type, GL: <list> or Mitglied); members have no
// entry for an event, so they only join when searching (a hit opens their card on the Mitglieder view).
async function Everyone({ eventId, q, canScan, canGuests, canMembers }: { eventId: string; q?: string; canScan: boolean; canGuests: boolean; canMembers: boolean }) {
  const ctx = await getContext()
  const t = await getT()
  const [allTickets, guests, { data: allMembers }] = await Promise.all([
    canScan ? loadTickets(ctx, eventId, q) : [],
    canGuests ? loadGuests(ctx, eventId, q).then((g) => g.rows) : [],
    canMembers && q ? ctx.supabase.rpc("member_door_search", { p_event: eventId, p_q: q }) : Promise.resolve({ data: [] }),
  ])
  // One row per person: a guest's own ticket and a contact who already has a ticket row are left out (dedupe.ts).
  const tickets = withoutGuestTickets(allTickets, guests)
  const members = withoutTicketHolders(allMembers ?? [], tickets)
  const rows = [
    ...tickets.map((k) => ({ name: ticketName(k), node: ticketRow(t, eventId, k, { tab: "all", q, canCancel: ctx.can("tickets.manage") || ctx.can("payments.refund"), person: canMembers && k.contact_id ? `/scan?${new URLSearchParams({ event: eventId, q: q ?? "", who: k.contact_id })}` : undefined }) })),
    ...guests.map((g) => ({ name: g.name, node: guestRow(t, eventId, g, { tab: "all", q }) })),
    ...members.map((m) => ({
      name: m.name ?? "",
      node: (
        <DoorRow
          key={`m${m.contact_id}`}
          title={m.name ?? "–"}
          meta={[m.active_type ?? t("door.kind.contact"), m.member_no && t("membership.numberShort", { number: m.member_no }), ...(m.tags ?? [])].filter(Boolean).join(" · ")}
          href={`/scan?${new URLSearchParams({ event: eventId, q: q ?? "", who: m.contact_id })}`}
        >
          <span className="inline-flex h-11 items-center rounded-lg border px-6 text-sm font-medium">{t("door.member.open")}</span>
        </DoorRow>
      ),
    })),
  ].sort((a, b) => a.name.localeCompare(b.name, t.locale))
  return (
    <ul className="grid gap-2">
      {rows.map((r) => r.node)}
      {!rows.length && <li className="text-sm text-muted-foreground">{t("door.noOne")}</li>}
    </ul>
  )
}

// The Tickets / Gästelisten tab (?view=): every row of the event, same rows as the search, one row per person (dedupe.ts).
async function ListView({ eventId, view, canMembers, canGuests }: { eventId: string; view: "tickets" | "guests"; canMembers: boolean; canGuests: boolean }) {
  const ctx = await getContext()
  const t = await getT()
  const [tickets, guests] = await Promise.all([view === "tickets" ? loadTickets(ctx, eventId) : [], canGuests ? loadGuests(ctx, eventId).then((g) => g.rows) : []])
  const canCancel = ctx.can("tickets.manage") || ctx.can("payments.refund")
  const rows = view === "tickets" ? withoutGuestTickets(tickets, guests).map((k) => ticketRow(t, eventId, k, { tab: "all", view, canCancel, person: canMembers && k.contact_id ? `/scan?${new URLSearchParams({ event: eventId, who: k.contact_id })}` : undefined })) : guests.map((g) => guestRow(t, eventId, g, { tab: "all", view }))
  return (
    <ul className="grid gap-2" aria-label={t(view === "tickets" ? "door.screen.listTickets" : "door.screen.listGuests")}>
      {rows}
      {!rows.length && <li className="text-sm text-muted-foreground">{t("door.noOne")}</li>}
      {(view === "tickets" ? "cut" in tickets && tickets.cut : guests.length >= 500) && <li className="text-sm text-muted-foreground">{t("door.screen.listCut")}</li>}
      {view === "guests" && (
        <li>
          <Link href={`/events/${eventId}/guestlists`} className="link text-sm">
            {t("door.screen.manageLists")}
          </Link>
        </li>
      )}
    </ul>
  )
}

// Kontakte (forgot the card, or not a member yet): search every contact, pick one → the door card: their membership with
// "Einlassen", then "Mitgliedschaft setzen" (every type the person at the door may assign, paid here when it costs
// something); below, a short version of the contact and what happened with them, so the box office can decide.
// Checked in within the last minute (server render time).
const justNow = (at: string | null | undefined) => !!at && Date.now() - new Date(at).getTime() < 60_000

async function PersonPanel({ eventId, who, sp }: { eventId: string; who: string; sp: Record<string, string | string[] | undefined> }) {
  const ctx = await getContext()
  const t = await getT()
  const member = await memberDoor(ctx.supabase, eventId, { contactId: who }, false).catch((): MemberAtDoor => ({ result: "invalid" }))
  if (member.result === "invalid") return null
  // Right after letting in (check-in or paid activation) the card is read again and says "already": checked in within
  // the last minute counts as this let-in, so it shows the green "Einlass" with an OK that clears the search.
  const person = member.result === "already" && justNow(member.checked_in_at) ? { ...member, result: "ok" as const } : member
  const running = person.state === "active" || person.state === "upcoming"
  const members = ctx.modules.has("members")
  const [history, types, offer, { data: mine }, { data: forTypes }] = await Promise.all([
    doorHistory(ctx.org.id, who),
    members ? doorAssignTypes(ctx.org.id, ctx.userId, eventId, who) : [],
    members ? doorOffer(ctx.org.id, eventId) : null,
    ctx.supabase.from("memberships").select("type_id").eq("org_id", ctx.org.id).eq("id", member.membership_id ?? "00000000-0000-0000-0000-000000000000").maybeSingle(),
    ctx.supabase.from("ticket_types").select("id, member_types").eq("org_id", ctx.org.id).eq("event_id", eventId),
  ])
  // No ticket yet: the tickets made for this person's membership type (all door tickets when none is), sold right here.
  const fits = new Set((forTypes ?? []).filter((x) => mine && x.member_types?.includes(mine.type_id)).map((x) => x.id))
  const sellable = person.result === "no_ticket" && offer?.methods.length ? offer.types.filter((x) => !fits.size || fits.has(x.id)) : null
  const clear = withParams(sp, { who: undefined, q: undefined, ok: undefined, error: undefined })
  const big = "h-14 text-base"
  // New or lost card: print it right here (the org's label printer), before or after letting them in.
  const print = member.membership_id && ctx.can("members.view") && (
    <Button render={<a href={`/members/${member.membership_id}/card.pdf`} target="_blank" rel="noopener" />} nativeButton={false} size="lg" variant="outline" className={big}>
      <PrinterIcon /> {t("door.screen.printCard")}
    </Button>
  )
  const close = (
    <Link href={withParams(sp, { who: undefined, ok: undefined, error: undefined })} aria-label={t("common.close")} className="grid size-11 shrink-0 place-items-center self-start rounded-full text-muted-foreground hover:bg-muted hover:text-foreground">
      <XIcon className="size-5" />
    </Link>
  )
  return (
    <MemberCard
      t={t}
      m={person}
      close={close}
      actions={
        person.result === "ok" ? (
          <>
            {print}
            <Button render={<Link href={clear} />} nativeButton={false} size="lg" className={cn(big, "flex-1 bg-[var(--success)] text-white hover:bg-[var(--success)]/90")}>
              {t("door.member.next")}
            </Button>
          </>
        ) : running && (person.result === "member" || person.result === "limit") ? (
          <>
          {print}
          <form action={memberDoorCheckIn} className="flex flex-1">
            <input type="hidden" name="event" value={eventId} />
            <input type="hidden" name="contact" value={who} />
            {person.result === "limit" && <input type="hidden" name="override" value="1" />}
            <SubmitButton size="lg" className={cn(big, "flex-1")} variant={memberClear(person) ? "default" : "destructive"} data-confirm={memberClear(person) ? undefined : "door.screen.confirmAnyway"}>
              {memberClear(person) ? t("door.member.admit") : t("door.member.override")}
            </SubmitButton>
          </form>
          </>
        ) : sellable ? (
          <>
            {sellable.map((x) => (
              <Button key={x.id} render={<Link href={withParams(sp, { sale: x.id, ok: undefined, error: undefined })} />} nativeButton={false} size="lg" className={cn(big, "flex-1")}>
                <TicketIcon /> {x.name} · {t.money(x.price)}
              </Button>
            ))}
            <Button render={<Link href={withParams(sp, { sale: "free", ok: undefined, error: undefined })} />} nativeButton={false} size="lg" variant="outline" className={big}>
              {t("door.sale.freeAmount")}
            </Button>
          </>
        ) : undefined
      }
    >
      {types.length > 0 && <DoorActivate key={who} eventId={eventId} contactId={who} name={person.name ?? "–"} options={types} methods={offer?.methods ?? []} provider={offer?.provider ?? null} />}
      {history && (
        // Contact + history: open for people without a membership (the box office decides), folded for members.
        <details open={!running} className="group grid gap-2 rounded-xl bg-background/60 p-4 text-sm">
          <summary className="flex cursor-pointer list-none items-center justify-between font-medium [&::-webkit-details-marker]:hidden">
            {t("door.screen.details")}
            <ChevronDownIcon className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-2 grid gap-2">
          <p className="flex flex-wrap gap-x-3 gap-y-1">
            {history.email && <a className="link" href={`mailto:${history.email}`}>{history.email}</a>}
            {history.phone && <a className="link" href={`tel:${history.phone}`}>{history.phone}</a>}
            <span className="text-muted-foreground">{t("door.history.since", { date: t.date(history.since, { dateStyle: "medium" }) })}</span>
          </p>
          {history.tags.length > 0 && (
            <p className="flex flex-wrap gap-1">
              {history.tags.map((x) => (
                <Badge key={x} variant="secondary">{x}</Badge>
              ))}
            </p>
          )}
          {history.items.length > 0 && (
            <ul className="grid gap-1">
              {history.items.slice(0, 5).map((h, i) => (
                <li key={i} className="flex gap-2">
                  <span className="w-24 shrink-0 text-muted-foreground tabular-nums">{t.date(h.date, { dateStyle: "medium" })}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {t.dynamic(`door.history.${h.kind}`)}: {h.label}
                    {h.kind === "membership" && <span className="text-muted-foreground"> · {h.detail ? t("door.history.until", { date: t.date(h.detail, { dateStyle: "medium" }) }) : t("door.history.running")}</span>}
                    {h.kind === "ticket" && h.detail === "in" && <span className="text-muted-foreground"> · {t("door.history.checkedIn")}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          </div>
        </details>
      )}
    </MemberCard>
  )
}

// A tapped ticket row (?ticket=<id>): the ticket in the right panel, where a scan or a person shows. Valid → Einchecken;
// checked in within the last minute → the green Einlass (this let-in); checked in earlier or cancelled → no entry.
async function TicketPanel({ eventId, id, sp }: { eventId: string; id: string; sp: Record<string, string | string[] | undefined> }) {
  const ctx = await getContext()
  const t = await getT()
  const { data: k } = await ctx.supabase
    .from("tickets")
    .select("id, code, holder_name, status, checked_in_at, ticket_types(name), pay_orders(customer_name)")
    .eq("id", id)
    .eq("event_id", eventId)
    .eq("org_id", ctx.org.id)
    .maybeSingle()
  if (!k) return null
  const big = "h-14 text-base"
  const time = k.checked_in_at ? t.date(k.checked_in_at, { timeStyle: "short" }) : ""
  const person = <PanelPerson name={k.holder_name ?? k.pay_orders?.customer_name ?? t("door.screen.noName")} meta={[k.ticket_types?.name, k.code].filter(Boolean).join(" · ")} />
  const closeHref = withParams(sp, { ticket: undefined, ok: undefined, error: undefined })
  const close = (
    <Link href={closeHref} aria-label={t("common.close")} className="grid size-11 shrink-0 place-items-center self-start rounded-full text-muted-foreground hover:bg-muted hover:text-foreground">
      <XIcon className="size-5" />
    </Link>
  )
  if (k.status === "valid")
    return (
      <DoorPanel
        icon={<TicketIcon />}
        title={t("tickets.scanResult.valid")}
        close={close}
        actions={
          <form action={ticketDoorCheckIn} className="flex flex-1">
            <input type="hidden" name="event" value={eventId} />
            <input type="hidden" name="code" value={k.code} />
            <SubmitButton size="lg" className={cn(big, "flex-1")}>{t("door.checkIn")}</SubmitButton>
          </form>
        }
      >
        {person}
      </DoorPanel>
    )
  if (k.status === "used" && justNow(k.checked_in_at))
    return (
      <DoorPanel
        tone="ok"
        icon={<CheckIcon />}
        title={t("door.screen.in")}
        subtitle={t("door.screen.inAt", { time })}
        actions={
          <Button render={<Link href={withParams(sp, { ticket: undefined, q: undefined, ok: undefined, error: undefined })} />} nativeButton={false} size="lg" className={cn(big, "flex-1 bg-[var(--success)] text-white hover:bg-[var(--success)]/90")}>
            {t("door.member.next")}
          </Button>
        }
      >
        {person}
      </DoorPanel>
    )
  return (
    <DoorPanel
      tone="bad"
      icon={<XIcon />}
      title={k.status === "used" ? t("door.screen.denied") : t("tickets.statuses.void")}
      subtitle={k.status === "used" ? t("door.screen.usedAt", { time }) : undefined}
      close={close}
      actions={
        k.status === "used" && (
          <form action={ticketDoorUndo} className="flex flex-1">
            <input type="hidden" name="event" value={eventId} />
            <input type="hidden" name="id" value={k.id} />
            <SubmitButton size="lg" variant="outline" className={cn(big, "flex-1")}>{t("door.checkOut")}</SubmitButton>
          </form>
        )
      }
    >
      {person}
    </DoorPanel>
  )
}

// A guest-list entry (?guest=): who, which list, whether they are in; Einchecken, or Auschecken when let in by mistake.
async function GuestPanel({ eventId, id, sp }: { eventId: string; id: string; sp: Record<string, string | string[] | undefined> }) {
  const ctx = await getContext()
  const t = await getT()
  const { data: g } = await ctx.supabase
    .from("guest_entries")
    .select("id, name, guest_lists(name, door_price), guest_checkins(event_id, checked_in_at)")
    .eq("id", id)
    .eq("org_id", ctx.org.id)
    .maybeSingle()
  if (!g) return null
  const at = g.guest_checkins.find((c) => c.event_id === eventId)?.checked_in_at
  const time = at ? t.date(at, { timeStyle: "short" }) : ""
  const price = g.guest_lists?.door_price
  const person = (
    <PanelPerson name={g.name} meta={[t("door.onList", { list: g.guest_lists?.name ?? "" }), price ? t("guestlists.atDoor", { price: t.money(price) }) : null].filter(Boolean).join(" · ")} />
  )
  const close = (
    <Link href={withParams(sp, { guest: undefined, ok: undefined, error: undefined })} aria-label={t("common.close")} className="grid size-11 shrink-0 place-items-center self-start rounded-full text-muted-foreground hover:bg-muted hover:text-foreground">
      <XIcon className="size-5" />
    </Link>
  )
  const big = "h-14 text-base"
  const fields = (
    <>
      <input type="hidden" name="event" value={eventId} />
      <input type="hidden" name="entry" value={g.id} />
      <input type="hidden" name="name" value={g.name} />
      <input type="hidden" name="tab" value="all" />
    </>
  )
  if (!at)
    return (
      <DoorPanel
        icon={<TicketIcon />}
        title={t("door.screen.guestReady")}
        close={close}
        actions={
          <form action={guestCheckIn} className="flex flex-1">
            {fields}
            <SubmitButton size="lg" className={cn(big, "flex-1")}>{t("door.checkIn")}</SubmitButton>
          </form>
        }
      >
        {person}
      </DoorPanel>
    )
  if (justNow(at))
    return (
      <DoorPanel
        tone="ok"
        icon={<CheckIcon />}
        title={t("door.screen.in")}
        subtitle={t("door.screen.inAt", { time })}
        actions={
          <Button render={<Link href={withParams(sp, { guest: undefined, q: undefined, ok: undefined, error: undefined })} />} nativeButton={false} size="lg" className={cn(big, "flex-1 bg-[var(--success)] text-white hover:bg-[var(--success)]/90")}>
            {t("door.member.next")}
          </Button>
        }
      >
        {person}
      </DoorPanel>
    )
  return (
    <DoorPanel
      tone="bad"
      icon={<XIcon />}
      title={t("door.screen.denied")}
      subtitle={t("door.screen.usedAt", { time })}
      close={close}
      actions={
        <form action={guestCheckIn} className="flex flex-1">
          {fields}
          <input type="hidden" name="undo" value="1" />
          <SubmitButton size="lg" variant="outline" className={cn(big, "flex-1")}>{t("door.checkOut")}</SubmitButton>
        </form>
      }
    >
      {person}
    </DoorPanel>
  )
}

// "Bereit": what to do next, the quick sale tiles (each opens the Abendkasse with that type in the cart) and the till.
async function IdlePanel({ eventId, sells, members }: { eventId: string; sells: boolean; members: boolean }) {
  const ctx = await getContext()
  const t = await getT()
  const offer = sells ? await doorOffer(ctx.org.id, eventId) : null
  const href = (sale: string) => `/scan?${new URLSearchParams({ event: eventId, sale })}`
  return (
    <DoorPanel eyebrow={t("door.screen.ready")} title={t("door.screen.readyTitle")} subtitle={members ? t("door.screen.readyText") : t("door.screen.readyTextBasic")}>
      {offer && (
        <div className="grid gap-2">
          <p className="text-sm text-muted-foreground">{t("door.screen.quickSale")}</p>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
            {offer.types.slice(0, 5).map((ty) => (
              <Link key={ty.id} href={href(ty.id)} className="grid min-h-20 content-center gap-1 rounded-xl border bg-background/60 p-4 transition-colors hover:bg-muted active:scale-[0.98]">
                <span className="line-clamp-2 font-medium">{ty.name}</span>
                <span className="text-sm text-muted-foreground tabular-nums">
                  {/* A type named after a membership (Trial, Full) is still a ticket: say so. */}
                  {ty.members && `${t("door.screen.memberTicket")} · `}
                  {t.money(ty.price)}
                </span>
              </Link>
            ))}
            <Link href={href("free")} className="grid min-h-20 content-center gap-1 rounded-xl border border-dashed p-4 transition-colors hover:bg-muted">
              <span className="font-medium">{t("door.sale.freeAmount")}</span>
              <span className="text-sm text-muted-foreground">{t("door.screen.freeAmountHint")}</span>
            </Link>
          </div>
        </div>
      )}
      <DoorCash eventId={eventId} />
    </DoorPanel>
  )
}

async function SalePanel({ eventId, initial, who, closeHref, settingsHref }: { eventId: string; initial: string; who?: string; closeHref: string; settingsHref?: string }) {
  const t = await getT()
  return (
    <DoorPanel
      title={t("door.screen.sale")}
      subtitle={t("door.screen.saleText")}
      close={
        <Link href={closeHref} aria-label={t("common.close")} className="grid size-11 shrink-0 place-items-center self-start rounded-full border text-muted-foreground hover:bg-muted hover:text-foreground">
          <XIcon className="size-5" />
        </Link>
      }
    >
      <Sale eventId={eventId} settingsHref={settingsHref} initial={initial} who={who} />
    </DoorPanel>
  )
}

// Zuletzt eingelassen: the last let-ins of tonight (tickets incl. door sales and member check-ins, guest lists), each with
// Rückgängig (checked in by mistake).
async function Recent({ eventId, canScan, canGuests, canMembers }: { eventId: string; canScan: boolean; canGuests: boolean; canMembers: boolean }) {
  const ctx = await getContext()
  const t = await getT()
  // One list for every way in: the central check-ins (tickets and guest lists are mirrored there by the database).
  const via = [...(canScan ? ["ticket"] : []), ...(canScan && canMembers ? ["member"] : []), ...(canGuests ? ["guest"] : [])]
  const { data } = await ctx.supabase
    .from("checkins")
    .select("id, via, checked_in_at, contact_id, ticket_id, guest_entry_id, contacts(first_name, last_name, email), memberships(membership_types(name)), tickets(holder_name, ticket_types(name), pay_orders(customer_name, metadata)), guest_entries(name, guest_lists(name))")
    .eq("org_id", ctx.org.id)
    .eq("event_id", eventId)
    .in("via", via)
    .order("checked_in_at", { ascending: false })
    .limit(8)
  const undo = (action: (fd: FormData) => Promise<void>, fields: Record<string, string>) => (
    <form action={action}>
      <input type="hidden" name="event" value={eventId} />
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <SubmitButton size="sm" variant="ghost">{t("door.undo")}</SubmitButton>
    </form>
  )
  const rows = (data ?? []).map((c) => {
    const at = c.checked_in_at
    if (c.via === "member")
      return {
        key: c.id,
        at,
        href: `/scan?${new URLSearchParams({ event: eventId, who: c.contact_id ?? "" })}`,
        title: [c.contacts?.first_name, c.contacts?.last_name].filter(Boolean).join(" ") || c.contacts?.email || "–",
        meta: [t("door.kind.member"), c.memberships?.membership_types?.name].filter(Boolean).join(" · "),
        undo: undo(memberDoorUndo, { contact: c.contact_id ?? "" }),
      }
    if (c.via === "guest")
      return {
        key: c.id,
        at,
        href: `/scan?${new URLSearchParams({ event: eventId, guest: c.guest_entry_id ?? "" })}`,
        title: c.guest_entries?.name ?? "–",
        meta: t("door.onList", { list: c.guest_entries?.guest_lists?.name ?? "" }),
        undo: undo(guestCheckIn, { entry: c.guest_entry_id ?? "", undo: "1" }),
      }
    const k = c.tickets
    const door = (k?.pay_orders?.metadata as Record<string, unknown> | null)?.door === true
    return {
      key: c.id,
      at,
      href: `/scan?${new URLSearchParams({ event: eventId, ticket: c.ticket_id ?? "" })}`,
      title: k?.holder_name ?? k?.pay_orders?.customer_name ?? (door ? t("door.screen.door") : "–"),
      meta: [door ? t("door.screen.door") : t("door.screen.tickets"), k?.ticket_types?.name].filter(Boolean).join(" · "),
      undo: undo(ticketDoorUndo, { id: c.ticket_id ?? "" }),
    }
  })
  return (
    <section className="grid gap-2" aria-label={t("door.screen.recent")}>
      <h2 className="text-sm text-muted-foreground">{t("door.screen.recent")}</h2>
      {rows.length ? (
        <ul className="grid gap-2">
          {rows.map((r) => (
            <li key={r.key} className="relative flex items-center gap-3 rounded-xl bg-muted/50 py-2 pr-2 pl-4">
              <Link href={r.href} scroll={false} aria-label={r.title} className="absolute inset-0 touch-manipulation rounded-xl hover:bg-muted active:bg-muted" />
              <span className="pointer-events-none relative size-2.5 shrink-0 rounded-full bg-[var(--success)]" aria-hidden />
              <div className="pointer-events-none relative min-w-0 flex-1">
                <p className="truncate font-medium">{r.title}</p>
                <p className="truncate text-sm text-muted-foreground">{r.meta}</p>
              </div>
              <span className="pointer-events-none relative text-sm text-muted-foreground tabular-nums">{t.date(r.at, { timeStyle: "short" })}</span>
              <div className="relative">{r.undo}</div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t("door.screen.noRecent")}</p>
      )}
    </section>
  )
}

export const instant = false

// One person at the door: big name, one muted line, the action on the right (wraps below on narrow phones).
// The whole row is a target (touch): `href` opens the person or ticket in the panel, `form` submits the row's check-in.
// The row's own buttons and ⋯ lie above it and keep working; text (check-in time, "Öffnen") lets taps through.
function DoorRow({ title, meta, done, href, form, children }: { title: string; meta?: string; done?: boolean; href?: string; form?: string; children: React.ReactNode }) {
  const cover = "absolute inset-0 touch-manipulation rounded-xl hover:bg-muted/40 active:bg-muted"
  return (
    <li className={`relative flex flex-wrap items-center gap-3 rounded-xl border p-3 ${done ? "bg-muted/50" : ""}`}>
      {href && <Link href={href} scroll={false} aria-label={title} className={cover} />}
      {form && <button type="submit" form={form} aria-label={title} className={cover} />}
      <div className="pointer-events-none relative min-w-0 flex-1">
        <p className="truncate text-base font-medium">{title}</p>
        {meta && <p className="truncate text-sm text-muted-foreground">{meta}</p>}
      </div>
      <div className="pointer-events-none relative [&_a]:pointer-events-auto [&_button]:pointer-events-auto">{children}</div>
    </li>
  )
}
