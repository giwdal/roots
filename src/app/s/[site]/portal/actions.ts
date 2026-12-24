"use server"

import { redirect } from "next/navigation"
import { deliverSoon } from "@/events/worker"
import { pickCurrent } from "@/members/assign"
import { getT } from "@/i18n/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { back } from "@/lib/back"
import { siteActionPath, siteUrl } from "@/lib/url"
import { earliestEnd, type Interval } from "@/members/dues"
import { sendLoginLink } from "@/portal/login"
import { getPortalContact, signIn, signOut } from "@/portal/session"
import { getSite } from "../data"
import { ibanValid } from "@/lib/inputs"
import { activeMemberTypes } from "@/portal/sections/tickets"
import { buyTickets } from "@/tickets/server"
import { accessOf, addGuests, addSlot, removeGuest, removeSlot, saveDetails, saveImage } from "@/events/access"
import { refreshPublic } from "@/lib/public-cache"
import { fromLocalInput } from "@/lib/time"

const str = (fd: FormData, key: string, max: number) => String(fd.get(key) ?? "").trim().slice(0, max) || null
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })

async function site(fd: FormData) {
  const slug = String(fd.get("site") ?? "")
  const s = await getSite(slug)
  if (!s) redirect("/")
  // Back to the tab the form was on (?tab=data …).
  const tab = String(fd.get("tab") ?? "")
  // Members' tickets are bought on the event page (event_slug): messages go back there.
  const ev = String(fd.get("event_slug") ?? "")
  const from = /^[a-z0-9-]{1,120}$/.test(ev) ? `/e/${ev}` : `/portal${/^[a-z]{1,20}$/.test(tab) ? `?tab=${tab}` : ""}`
  return { slug, org: s.org, from, here: siteActionPath(slug, from), event: from.startsWith("/e/") ? ev : undefined }
}

/** Email a login link. Same answer whether or not the address is known (no member lookup from outside). */
export async function requestLink(fd: FormData) {
  const t = await getT()
  const { slug, org, here, event } = await site(fd)
  const email = str(fd, "email", 320)?.toLowerCase()
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) back(here, { error: t("errors.invalid_email") })
  // The link leads back to where the person asked for it: the tab of the member area, or the event page.
  const tab = here.split("?tab=")[1]
  if (!(await sendLoginLink(org, slug, email, t, { tab, event }))) back(here, { error: t("portal.mailFailed") })
  redirect(`${here}${tab ? "&" : "?"}sent=1`)
}

export async function confirmLogin(fd: FormData) {
  const t = await getT()
  const { org, here } = await site(fd)
  const ok = await signIn(org.id, String(fd.get("token") ?? ""))
  back(here, ok ? {} : { error: t("portal.linkInvalid") })
}

export async function logout(fd: FormData) {
  const { org, here } = await site(fd)
  await signOut(org.id)
  redirect(here)
}

// ---------- members section ----------

async function member(fd: FormData) {
  const t = await getT()
  const s = await site(fd)
  const me = await getPortalContact(s.org.id)
  if (!me) back(s.here, { error: t("portal.signInFirst") })
  const db = createAdminClient()
  const { data: all } = await db
    .from("memberships")
    .select("id, member_no, ends_on, starts_on, paused_from, paused_until, types:membership_types(interval, notice_months, additional)")
    .eq("org_id", s.org.id)
    .eq("contact_id", me.contact.id)
    .is("deleted_at", null)
    .order("starts_on", { ascending: false })
  const day = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })
  const rows = (all ?? []).map((r) => ({ ...r, additional: !!r.types?.additional }))
  // Cancel / bank details act on the paying membership; an additional one only when it is the only kind there is.
  const m = pickCurrent(rows.filter((r) => !r.additional), day) ?? pickCurrent(rows, day)
  return { ...s, t, db, me, m }
}
const notify = (db: ReturnType<typeof createAdminClient>, orgId: string, m: { id: string; member_no: string | null }, name: string, what: string) =>
  db.rpc("emit_event", { p_org: orgId, p_type: "membership.self_updated", p_payload: { membership_id: m.id, number: m.member_no, name, what }, p_subject_table: "memberships", p_subject_id: m.id })

export async function updateMyData(fd: FormData) {
  const { t, db, me, m, org, here } = await member(fd)
  const { error } = await db
    .from("contacts")
    .update({ phone: str(fd, "phone", 50), street: str(fd, "street", 200), postal_code: str(fd, "postal_code", 20), city: str(fd, "city", 100) })
    .eq("id", me.contact.id)
    .eq("org_id", org.id)
  if (error) back(here, { error: t("errors.generic") })
  if (m) await notify(db, org.id, m, me.contact.first_name ?? "", t("portal.whatAddress"))
  deliverSoon()
  back(here, { ok: t("portal.saved") })
}

/** New bank details = a new SEPA mandate (signed today). */
export async function updateMyBank(fd: FormData) {
  const { t, db, me, m, org, here } = await member(fd)
  if (!m) back(here, { error: t("errors.not_allowed") })
  const iban = str(fd, "iban", 42)?.toUpperCase().replace(/\s/g, "") ?? ""
  const bic = str(fd, "bic", 11)?.toUpperCase().replace(/\s/g, "") || null
  if (!ibanValid(iban)) back(here, { error: t("errors.invalid_iban") })
  if (bic && !/^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(bic)) back(here, { error: t("errors.invalid_bic") })
  if (fd.get("mandate_ok") !== "on") back(here, { error: t("errors.mandate_required") })
  const { data: cur } = await db.from("memberships").select("mandate_ref, number").eq("id", m.id).single()
  const { error } = await db
    .from("memberships")
    .update({ iban, bic, account_holder: str(fd, "account_holder", 70), mandate_signed_on: today(), mandate_ref: cur?.mandate_ref ?? `M${String(cur?.number ?? 0).padStart(6, "0")}` })
    .eq("id", m.id)
    .eq("org_id", org.id)
  if (error) back(here, { error: t("errors.generic") })
  await notify(db, org.id, m, me.contact.first_name ?? "", t("portal.whatBank"))
  deliverSoon()
  back(here, { ok: t("portal.saved") })
}

export async function cancelMyMembership(fd: FormData) {
  const { t, db, m, org, here } = await member(fd)
  if (!m?.types || m.ends_on) back(here, { error: t("errors.not_allowed") })
  if (fd.get("confirm") !== "on") back(here, { error: t("portal.confirmCancel") })
  const endsOn = earliestEnd(today(), m.types.notice_months, m.types.interval as Interval)
  const { error } = await db.from("memberships").update({ ends_on: endsOn < m.starts_on ? m.starts_on : endsOn }).eq("id", m.id).eq("org_id", org.id)
  if (error) back(here, { error: t("errors.generic") })
  deliverSoon() // membership.ended → board
  back(here, { ok: t("portal.cancelled", { date: t.date(endsOn) }) })
}

// ---------- tickets section: members-only tickets ----------

const BUYER_ERRORS = ["tickets.soldOut", "tickets.notOnSale", "tickets.priceChanged"]

/** Buy tickets of a members-only type as a signed-in person with an active membership (checked again here). */
export async function buyAsMember(fd: FormData) {
  const t = await getT()
  const s = await site(fd)
  const me = await getPortalContact(s.org.id)
  if (!me) back(s.here, { error: t("portal.signInFirst") })
  const memberTypes = me.contact.email ? await activeMemberTypes(s.org.id, me.contact.id) : []
  if (!me.contact.email || !memberTypes.length) back(s.here, { error: t("portal.tickets.membersOnly") })
  const eventId = String(fd.get("event") ?? "")
  const typeId = String(fd.get("type") ?? "")
  const { data: ev } = await createAdminClient().from("events").select("id, max_tickets_per_order").eq("id", eventId).eq("org_id", s.org.id).eq("status", "published").is("deleted_at", null).maybeSingle()
  const n = Math.floor(Number(fd.get("quantity")))
  if (!ev || !/^[0-9a-f-]{36}$/.test(typeId)) back(s.here, { error: t("tickets.notOnSale") })
  if (!(n >= 1 && n <= ev.max_tickets_per_order)) back(s.here, { error: t("shop.tooMany", { max: ev.max_tickets_per_order }) })
  // Members' tickets are personal: the event's limit counts per person, over all their orders.
  const { count: held } = await createAdminClient()
    .from("tickets")
    .select("id, pay_orders!inner(customer_email), ticket_types!inner(members_only)", { count: "exact", head: true })
    .eq("org_id", s.org.id)
    .eq("event_id", ev.id)
    .in("status", ["valid", "used"])
    .eq("pay_orders.customer_email", me.contact.email)
    .eq("ticket_types.members_only", true)
  if ((held ?? 0) + n > ev.max_tickets_per_order) back(s.here, { error: t("portal.tickets.limit", { max: ev.max_tickets_per_order }) })
  const name = [me.contact.first_name, me.contact.last_name].filter(Boolean).join(" ") || me.contact.email
  let url: string
  try {
    url = await buyTickets({
      orgId: s.org.id,
      eventId: ev.id,
      email: me.contact.email,
      name,
      code: null,
      memberTypes,
      items: Array.from({ length: n }, (_, i) => ({ typeId, holderName: i === 0 ? name : null })),
      successUrl: (order, token) => siteUrl(s.slug, `/t/${order}?k=${token}&paid=1`, s.org.site_domain),
      cancelUrl: siteUrl(s.slug, s.from, s.org.site_domain),
    })
  } catch (e) {
    const key = e instanceof Error ? e.message : ""
    if (!BUYER_ERRORS.includes(key)) console.error("member tickets", s.slug, key)
    back(s.here, { error: BUYER_ERRORS.includes(key) ? t.dynamic(key) : t("shop.unavailable") })
  }
  redirect(url)
}

// ---------- events section: promoter access ----------

/** The signed-in person's access to the posted event (each action checks it again; the right decides in access.ts). */
async function promoter(fd: FormData) {
  const t = await getT()
  const s = await site(fd)
  const me = await getPortalContact(s.org.id)
  if (!me) back(s.here, { error: t("portal.signInFirst") })
  const a = await accessOf(s.org.id, me.contact.id, String(fd.get("event") ?? ""))
  if (!a) back(s.here, { error: t("errors.not_allowed") })
  const by = [me.contact.first_name, me.contact.last_name].filter(Boolean).join(" ") || me.contact.email || ""
  return { ...s, t, a, by }
}
async function promoterDone(p: Awaited<ReturnType<typeof promoter>>, run: () => Promise<void>) {
  try {
    await run()
  } catch (e) {
    const key = e instanceof Error ? e.message : ""
    back(p.here, { error: p.t.has(key) ? p.t.dynamic(key) : p.t("errors.generic") })
  }
  refreshPublic(p.org.id) // the event page shows this
  back(p.here, { ok: p.t("portal.events.saved") })
}

export async function promoterDetails(fd: FormData) {
  const p = await promoter(fd)
  await promoterDone(p, () => saveDetails(p.org.id, p.a, String(fd.get("title") ?? ""), String(fd.get("description") ?? "")))
}
export async function promoterImage(fd: FormData) {
  const p = await promoter(fd)
  await promoterDone(p, () => saveImage(p.org.id, p.a, fd.get("file")))
}
export async function promoterAddSlot(fd: FormData) {
  const p = await promoter(fd)
  const at = String(fd.get("starts_at") ?? "")
  await promoterDone(p, () => addSlot(p.org.id, p.a, String(fd.get("title") ?? ""), at ? (fromLocalInput(at)?.toISOString() ?? null) : null))
}
export async function promoterRemoveSlot(fd: FormData) {
  const p = await promoter(fd)
  await promoterDone(p, () => removeSlot(p.org.id, p.a, String(fd.get("slot") ?? "")))
}
export async function promoterAddGuests(fd: FormData) {
  const p = await promoter(fd)
  await promoterDone(p, () => addGuests(p.org.id, p.a, String(fd.get("names") ?? "").split(/\r?\n|,/), p.by))
}
export async function promoterRemoveGuest(fd: FormData) {
  const p = await promoter(fd)
  await promoterDone(p, () => removeGuest(p.org.id, p.a, String(fd.get("entry") ?? "")))
}
