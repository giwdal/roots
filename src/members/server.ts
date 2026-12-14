// Members logic shared by the App's Server Actions and the API. Takes any Supabase client + the org; the caller has
// checked the permission. Failures come back as message keys (`membership.*`, `errors.*`) or a DB error, so each
// caller words them itself (App: the user's language, API: English codes). `t` is only used for text that ends up
// in data or mails (entry fee description, reminder mails).
import type { SupabaseClient } from "@supabase/supabase-js"
import { contactName, MAX_IMPORT_ROWS } from "@/app/(app)/contacts/fields"
import type { ImportOutcome } from "@/components/csv-import"
import { dbError, type T, type Vars } from "@/i18n/translate"
import { loadFields } from "@/lib/custom-fields"
import { sendOrgEmail } from "@/lib/org-email"
import type { Database } from "@/lib/supabase/types"
import { siteUrl } from "@/lib/url"
import type { CustomValues } from "@/lib/custom-fields"
import { billable, collectible, duesAfterPause, earliestEnd, periodFee, periods, type Interval, type ProrateBy } from "./dues"
import { IMPORT_FIELDS, readMember, type MemberRow } from "./fields"
import { pain008 } from "./sepa"
import { asLabel, cardDymoXml, cardPdf, DEFAULT_LABEL, type LabelKey } from "./card-pdf"
import { orgT } from "@/i18n/server"
import { bicValid, ibanValid } from "@/lib/inputs"

type Db = SupabaseClient<Database>
/** `missing`: the record doesn't exist in this org. */
export type Fail = { error: string; vars?: Vars; db?: { code?: string; message: string }; missing?: boolean }

export const CREDITOR_ID = /^[A-Z]{2}[0-9]{2}[A-Z0-9]{3}[A-Z0-9]{1,28}$/
export const compact = (v: string | null | undefined) => v?.toUpperCase().replace(/\s/g, "") || null
export const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })
const fail = (error: string, extra?: Omit<Fail, "error">): Fail => ({ error, ...extra })
const dbFail = (e: { code?: string; message: string }): Fail => ({ error: "db", db: e })

/** "2027", "Q2 2027", "H1 2027", "03/2027" */
export function periodLabel(interval: Interval, start: string) {
  const [y, m] = start.split("-").map(Number)
  if (interval === "quarter") return `Q${Math.ceil(m / 3)} ${y}`
  if (interval === "half_year") return `H${m <= 6 ? 1 : 2} ${y}`
  if (interval === "month") return `${String(m).padStart(2, "0")}/${y}`
  return String(y)
}

// ---------- memberships ----------

/** Every readable column of memberships. IBAN, BIC and account holder are not among them: read them with `bankOf()` (#37). */
export const MEMBERSHIP_COLS =
  "id, org_id, contact_id, type_id, number, member_no, starts_on, ends_on, paused_from, paused_until, paused_by, pause_reason, fee_cents, fee_interval, payment_method, fee_free_until, mandate_ref, mandate_signed_on, has_mandate, note, custom, meta, created_at, created_by, updated_at, updated_by, deleted_at, deleted_by"
export type Bank = { account_holder: string | null; iban: string | null; bic: string | null }
export const NO_BANK: Bank = { account_holder: null, iban: null, bic: null }

/** Bank details of memberships by id. The database returns them only to people (or keys) with members.manage, else none. */
export async function bankOf(db: Db, ids: string[]): Promise<Map<string, Bank>> {
  if (!ids.length) return new Map()
  const { data, error } = await db.rpc("membership_bank", { p_ids: ids })
  if (error) throw error
  return new Map((data ?? []).map(({ id, ...b }) => [id, b]))
}

/** Bank details to keep when a stored membership is rewritten through updateMembership: never wipe a mandate it couldn't read. */
export function keepBank(m: { id: string; has_mandate: boolean | null }, bank: Map<string, Bank>): Bank {
  const b = bank.get(m.id)
  if (m.has_mandate && !b?.iban) throw new Error("membership_bank: bank details not readable")
  return b ?? NO_BANK
}

export type MembershipInput = {
  type_id: string
  starts_on: string
  ends_on: string | null
  account_holder: string | null
  iban: string | null
  bic: string | null
  mandate_signed_on: string | null
  mandate_ref: string | null
  note: string | null
  fee_cents?: number | null // own fee; null = the type's
  fee_interval?: Interval | null
  payment_method?: PaymentMethod | null // null = SEPA with a mandate, else transfer
  fee_free_until?: string | null
  custom?: CustomValues // the org's custom fields for memberships (validated by the caller)
}
export const PAYMENT_METHODS = ["sepa", "transfer", "cash", "paypal", "other"] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

function membershipRow(m: MembershipInput) {
  const iban = compact(m.iban)
  const bic = compact(m.bic)
  if (iban && !ibanValid(iban)) return fail("membership.ibanInvalid")
  if (bic && !bicValid(bic)) return fail("membership.bicInvalid")
  return {
    row: {
      type_id: m.type_id,
      starts_on: m.starts_on,
      ends_on: m.ends_on,
      account_holder: m.account_holder,
      iban,
      bic,
      mandate_signed_on: iban ? (m.mandate_signed_on ?? m.starts_on) : null,
      note: m.note,
      ...(m.fee_cents !== undefined && { fee_cents: m.fee_cents }),
      ...(m.fee_interval !== undefined && { fee_interval: m.fee_interval }),
      ...(m.payment_method !== undefined && { payment_method: m.payment_method }),
      ...(m.fee_free_until !== undefined && { fee_free_until: m.fee_free_until }),
      ...(m.custom !== undefined && { custom: m.custom }),
    },
  }
}

/** "ab X €" types: an own fee can't go below the type's fee. */
async function checkFee(db: Db, orgId: string, m: MembershipInput): Promise<Fail | null> {
  if (m.fee_cents == null) return null
  const { data: type } = await db.from("membership_types").select("fee_cents, fee_is_minimum").eq("id", m.type_id).eq("org_id", orgId).maybeSingle()
  return type?.fee_is_minimum && m.fee_cents < type.fee_cents ? fail("membership.feeBelowMinimum", { vars: { min: (type.fee_cents / 100).toFixed(2) } }) : null
}

/** New membership for an existing contact (+ the type's entry fee as a due). */
export async function insertMembership(db: Db, orgId: string, contactId: string, input: MembershipInput, t: T): Promise<Fail | { id: string }> {
  const r = membershipRow(input)
  if ("error" in r) return r
  const low = await checkFee(db, orgId, input)
  if (low) return low
  const { data: m, error } = await db
    .from("memberships")
    .insert({ org_id: orgId, contact_id: contactId, ...r.row, mandate_ref: r.row.iban ? input.mandate_ref : null })
    .select("id, types:membership_types(name, entry_fee_cents)")
    .single()
  if (error || !m) return dbFail(error ?? { message: "insert failed" })
  if (m.types && m.types.entry_fee_cents > 0)
    await db.from("member_dues").insert({
      org_id: orgId,
      membership_id: m.id,
      kind: "entry",
      description: t("membership.entryFeeText", { type: m.types.name }).slice(0, 140),
      amount_cents: m.types.entry_fee_cents,
      due_on: input.starts_on,
    })
  const pause = await applyPauseToDues(db, orgId, contactId)
  if ("error" in pause) return pause
  return { id: m.id }
}

export async function updateMembership(db: Db, orgId: string, id: string, input: MembershipInput): Promise<Fail | { id: string }> {
  const r = membershipRow(input)
  if ("error" in r) return r
  const low = await checkFee(db, orgId, input)
  if (low) return low
  // Mandate reference: as entered, else the existing one, else derived from the member number (like the insert trigger).
  const { data: cur } = await db.from("memberships").select("number, mandate_ref, contact_id").eq("id", id).eq("org_id", orgId).maybeSingle()
  if (!cur) return fail("errors.not_allowed", { missing: true })
  const ref = input.mandate_ref ?? cur.mandate_ref ?? `M${String(cur.number ?? 0).padStart(6, "0")}`
  const { error } = await db
    .from("memberships")
    .update({ ...r.row, mandate_ref: r.row.iban ? ref : null })
    .eq("id", id)
    .eq("org_id", orgId)
  if (error) return dbFail(error)
  const pause = await applyPauseToDues(db, orgId, cur.contact_id)
  return "error" in pause ? pause : { id }
}

/** Cancel: end on the given date, or the earliest date the notice period allows (never before the start). */
export async function endMembership(db: Db, orgId: string, id: string, endsOn: string | null): Promise<Fail | { endsOn: string }> {
  const { data: m } = await db.from("memberships").select("starts_on, contact_id, types:membership_types(interval, notice_months)").eq("id", id).eq("org_id", orgId).maybeSingle()
  if (!m?.types) return fail("errors.not_allowed", { missing: true })
  const end = endsOn ?? earliestEnd(today(), m.types.notice_months, m.types.interval as Interval)
  if (end < m.starts_on) return fail("membership.endBeforeStart")
  const { error } = await db.from("memberships").update({ ends_on: end }).eq("id", id).eq("org_id", orgId)
  if (error) return dbFail(error)
  const pause = await applyPauseToDues(db, orgId, m.contact_id)
  return "error" in pause ? pause : { endsOn: end }
}

/** Pause from `from` (default today) until `until` (open = until resumed). Fees skip periods fully inside it; the end date stays. */
export async function pauseMembership(db: Db, orgId: string, id: string, p: { from: string | null; until: string | null; reason: string | null }): Promise<Fail | { from: string; until: string | null }> {
  const from = p.from ?? today()
  if (p.until && p.until < from) return fail("membership.pauseInvalid")
  const { data: m, error } = await db.from("memberships").update({ paused_from: from, paused_until: p.until, paused_by: null, pause_reason: p.reason }).eq("id", id).eq("org_id", orgId).select("contact_id").maybeSingle()
  if (error) return dbFail(error)
  if (m) await repriceLogged(db, orgId, m.contact_id, "pauseMembership")
  return { from, until: p.until }
}

/** End a pause: a pause that hasn't started is dropped, a running one ends yesterday (past periods stay unbilled). */
export async function resumeMembership(db: Db, orgId: string, id: string): Promise<Fail | { id: string }> {
  const { data: m } = await db.from("memberships").select("paused_from, contact_id").eq("id", id).eq("org_id", orgId).maybeSingle()
  if (!m?.paused_from) return fail("membership.notPaused")
  const now = today()
  const yesterday = new Date(Date.parse(now) - 86_400_000).toISOString().slice(0, 10)
  const row = m.paused_from >= now ? { paused_from: null, paused_until: null, paused_by: null, pause_reason: null } : { paused_until: yesterday, paused_by: null }
  const { error } = await db.from("memberships").update(row).eq("id", id).eq("org_id", orgId)
  if (error) return dbFail(error)
  await repriceLogged(db, orgId, m.contact_id, "resumeMembership")
  return { id }
}

/** Reprice after a change that already happened: a failure is logged, the change stays. */
export async function repriceLogged(db: Db, orgId: string, contactId: string, where: string) {
  const r = await applyPauseToDues(db, orgId, contactId)
  if ("error" in r) console.error(`${where}: applyPauseToDues failed`, { orgId, contactId, error: r })
}

/**
 * Before a type changes: `additional` can't flip while the type has live memberships (the pauses hang on it).
 * `resync` = fee or interval change, so the pauses (DB trigger) and the open dues must follow.
 */
export async function typeChange(db: Db, orgId: string, id: string, next: { additional?: boolean; fee_cents?: number; interval?: string }): Promise<Fail | { resync: boolean }> {
  const { data: t, error } = await db.from("membership_types").select("additional, fee_cents, interval").eq("id", id).eq("org_id", orgId).maybeSingle()
  if (error) return dbFail(error)
  if (!t) return fail("errors.not_found", { missing: true })
  if (next.additional !== undefined && next.additional !== t.additional) {
    const { count, error: e } = await db.from("memberships").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("type_id", id).is("deleted_at", null).or(`ends_on.is.null,ends_on.gte.${today()}`)
    if (e) return dbFail(e)
    if (count) return fail("errors.type_in_use_additional")
  }
  return { resync: (next.fee_cents !== undefined && next.fee_cents !== t.fee_cents) || (next.interval !== undefined && next.interval !== t.interval) }
}

/** After a fee/interval change of a type: reprice the people who have a live membership of it and a live additional one. */
export async function resyncType(db: Db, orgId: string, typeId: string) {
  const liveOr = `ends_on.is.null,ends_on.gte.${today()}`
  const { data: extra } = await db.from("memberships").select("contact_id, membership_types!inner(additional)").eq("org_id", orgId).eq("membership_types.additional", true).is("deleted_at", null).or(liveOr)
  const people = [...new Set((extra ?? []).map((m) => m.contact_id))]
  if (!people.length) return
  const { data: hit } = await db.from("memberships").select("contact_id").eq("org_id", orgId).eq("type_id", typeId).in("contact_id", people).is("deleted_at", null).or(liveOr)
  await Promise.all([...new Set((hit ?? []).map((m) => m.contact_id))].map((c) => repriceLogged(db, orgId, c, "resyncType")))
}


// ---------- dues ----------

/** Period fees for every membership whose type bills a period starting in [from, to]. Running it twice adds nothing. */
export async function generateDues(db: Db, orgId: string, from: string, to: string): Promise<Fail | { count: number }> {
  if (!from || !to || to < from || to > `${Number(from.slice(0, 4)) + 2}${from.slice(4)}`) return fail("membership.rangeInvalid")
  const [{ data: members }, { data: settings }] = await Promise.all([
    db
      .from("memberships")
      .select("id, starts_on, ends_on, paused_from, paused_until, paused_by, fee_free_until, fee_cents, fee_interval, types:membership_types(name, fee_cents, interval, prorate, prorate_by)")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .lte("starts_on", to)
      .or(`ends_on.is.null,ends_on.gte.${from}`),
    db.from("member_settings").select("due_day").eq("org_id", orgId).maybeSingle(),
  ])
  const dueDay = String(settings?.due_day ?? 15).padStart(2, "0")
  const wanted = (members ?? []).flatMap((m) => {
    if (!m.types) return []
    const fee = m.fee_cents ?? m.types.fee_cents // own fee, else the type's
    const interval = (m.fee_interval ?? m.types.interval) as Interval
    if (fee <= 0) return []
    return periods(interval, from, to)
      .filter((p) => billable(m, p))
      .map((p) => ({
        org_id: orgId,
        membership_id: m.id,
        kind: "fee" as const,
        description: `${m.types!.name} ${periodLabel(interval, p.start)}`.slice(0, 140),
        amount_cents: periodFee(fee, interval, p, m, m.types!.prorate, m.types!.prorate_by as ProrateBy),
        period_start: p.start,
        due_on: `${p.start.slice(0, 8)}${dueDay}`,
      }))
      .filter((r) => r.amount_cents > 0)
  })
  // ponytail: existing check per run over ≤ a few thousand rows; chunk the .in() if a Verein has more members.
  const { data: existing } = wanted.length
    ? await db.from("member_dues").select("membership_id, period_start").eq("org_id", orgId).eq("kind", "fee").or("status.neq.cancelled,cancel_reason.is.null").gte("period_start", from).lte("period_start", to)
    : { data: [] }
  const have = new Set(existing?.map((d) => `${d.membership_id}:${d.period_start}`))
  const rows = wanted.filter((r) => !have.has(`${r.membership_id}:${r.period_start}`))
  if (rows.length) {
    const { error } = await db.from("member_dues").insert(rows)
    if (error) return dbFail(error)
  }
  return { count: rows.length }
}

/**
 * Reprices the open fees of a contact's paying memberships to what generateDues would bill now (a pause by an additional
 * membership via `paused_by`, in both directions: start, change, end). Safe to run any time: matching fees are untouched.
 */
export async function applyPauseToDues(db: Db, orgId: string, contactId: string): Promise<Fail | { cancelled: number; added: number; paidInPause: boolean }> {
  const [{ data: ms, error }, { data: settings }] = await Promise.all([
    db
      .from("memberships")
      .select("id, starts_on, ends_on, paused_from, paused_until, paused_by, fee_free_until, fee_cents, fee_interval, types:membership_types(name, fee_cents, interval, prorate, prorate_by), dues:member_dues(id, kind, period_start, status, run_id, amount_cents, cancel_reason)")
      .eq("org_id", orgId)
      .eq("contact_id", contactId)
      .is("deleted_at", null),
    db.from("member_settings").select("due_day").eq("org_id", orgId).maybeSingle(),
  ])
  if (error) return dbFail(error)
  const dueDay = String(settings?.due_day ?? 15).padStart(2, "0")
  const cancel: string[] = []
  const add: { org_id: string; membership_id: string; kind: "fee"; description: string; amount_cents: number; period_start: string; due_on: string }[] = []
  let paidInPause = false
  for (const m of ms ?? []) {
    const fee = m.fee_cents ?? m.types?.fee_cents ?? 0
    if (!m.types || fee <= 0) continue
    const interval = (m.fee_interval ?? m.types.interval) as Interval
    const r = duesAfterPause(m.dues ?? [], m, fee, interval, m.types.prorate, m.types.prorate_by as ProrateBy)
    cancel.push(...r.cancel)
    paidInPause ||= r.paidInPause
    for (const a of r.add)
      add.push({ org_id: orgId, membership_id: m.id, kind: "fee", description: `${m.types.name} ${periodLabel(interval, a.period_start)}`.slice(0, 140), amount_cents: a.amount_cents, period_start: a.period_start, due_on: `${a.period_start.slice(0, 8)}${dueDay}` })
  }
  // shortcut: cancel + insert not atomic, move into an RPC if a half-done reprice is ever seen
  if (cancel.length) {
    const { error: e } = await db.from("member_dues").update({ status: "cancelled", cancel_reason: "pause" }).in("id", cancel).eq("org_id", orgId)
    if (e) return dbFail(e)
  }
  if (add.length) {
    const { error: e } = await db.from("member_dues").insert(add)
    if (e) return dbFail(e)
  }
  return { cancelled: cancel.length, added: add.length, paidInPause }
}

/** One-off levy (Umlage) for all members active on the due date, optionally only those with a tag. */
export async function addLevy(db: Db, orgId: string, l: { description: string | null; amountCents: number; dueOn: string | null; tag: string | null }): Promise<Fail | { count: number }> {
  const { description, amountCents, dueOn, tag } = l
  if (!description || !amountCents || !dueOn) return fail("membership.levyInvalid")
  let q = db
    .from("memberships")
    .select("id, contacts!inner(tags)")
    .eq("org_id", orgId)
    .is("deleted_at", null)
    .lte("starts_on", dueOn)
    .or(`ends_on.is.null,ends_on.gte.${dueOn}`)
  if (tag) q = q.contains("contacts.tags", [tag])
  const { data: members } = await q
  const rows = (members ?? []).map((m) => ({ org_id: orgId, membership_id: m.id, kind: "levy" as const, description, amount_cents: amountCents, due_on: dueOn }))
  if (rows.length) {
    const { error } = await db.from("member_dues").insert(rows)
    if (error) return dbFail(error)
  }
  return { count: rows.length }
}

/** Email every member with overdue open dues (one mail per person, all items listed). Optional: only one due. */
export async function sendReminders(db: Db, org: { id: string; name: string; slug: string; site_domain?: string | null }, only: string | string[] | null, t: T): Promise<Fail | { people: number; withoutEmail: number }> {
  let q = db
    .from("member_dues")
    .select("id, description, amount_cents, due_on, reminders, memberships!inner(member_no, contacts(first_name, last_name, company, email))")
    .eq("org_id", org.id)
    .eq("status", "open")
    .is("run_id", null)
    .lt("due_on", today())
    .limit(5000)
  if (Array.isArray(only)) q = q.in("id", only)
  else if (only) q = q.eq("id", only)
  const [{ data: dues }, { data: settings }] = await Promise.all([q, db.from("member_settings").select("creditor_name, iban").eq("org_id", org.id).maybeSingle()])
  const byEmail = new Map<string, NonNullable<typeof dues>>()
  for (const d of dues ?? []) {
    const email = d.memberships?.contacts?.email
    if (email) byEmail.set(email, [...(byEmail.get(email) ?? []), d])
  }
  const sent: string[] = []
  for (const [email, items] of byEmail) {
    const c = items[0].memberships!.contacts!
    const name = c.first_name || c.company || ""
    const total = items.reduce((s, d) => s + d.amount_cents, 0)
    const lines = items.map((d) => `• ${d.description} (${t.date(d.due_on)}): ${t.money(d.amount_cents)}`)
    const pay = settings?.iban ? t("membership.reminderPay", { name: settings.creditor_name ?? org.name, iban: settings.iban, ref: items[0].memberships!.member_no ?? "" }) : ""
    const text = [t("membership.reminderHello", { name }), "", t("membership.reminderIntro", { org: org.name }), "", ...lines, "", t("membership.reminderTotal", { total: t.money(total) }), pay, t("membership.reminderPortal", { url: siteUrl(org.slug, "/portal", org.site_domain) }), "", t("membership.reminderBye", { org: org.name })].filter((l, i, a) => l || a[i - 1]).join("\n")
    const html = text.split("\n").map((l) => (l ? `<p style="margin:0 0 4px">${l.replace(/[<>&]/g, (x) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[x]!)}</p>` : "<br>")).join("")
    if (await sendOrgEmail(org.id, { to: email, subject: t("membership.reminderSubject", { org: org.name }), text, html }, { kind: "member.reminder" })) sent.push(...items.map((d) => d.id))
  }
  // ponytail: reminder count bumped per batch of ids with a read-modify-write; fine for one treasurer clicking.
  for (const d of (dues ?? []).filter((x) => sent.includes(x.id)))
    await db.from("member_dues").update({ reminded_at: new Date().toISOString(), reminders: d.reminders + 1 }).eq("id", d.id).eq("org_id", org.id)
  if (!dues?.length) return fail("membership.nothingOverdue")
  if (!sent.length) return fail("membership.remindersFailed")
  return { people: byEmail.size, withoutEmail: dues.filter((d) => !d.memberships?.contacts?.email).length }
}

// ---------- SEPA ----------

/** Bundle open dues (due by the collection date, member has a mandate) into a run. */
export async function createSepaRun(db: Db, orgId: string, collectionOn: string | null): Promise<Fail | { id: string; count: number }> {
  if (!collectionOn || collectionOn <= today()) return fail("membership.collectionDateInvalid")
  const { data: settings } = await db.from("member_settings").select("creditor_name, creditor_id, iban").eq("org_id", orgId).maybeSingle()
  if (!settings?.creditor_id || !settings.iban || !settings.creditor_name) return fail("membership.creditorMissing")
  const { data: found } = await db
    .from("member_dues")
    .select("id, amount_cents, memberships!inner(has_mandate, mandate_signed_on, ends_on, paused_from, paused_until, deleted_at)")
    .eq("org_id", orgId)
    .eq("status", "open")
    .is("run_id", null)
    .lte("due_on", collectionOn)
    .eq("memberships.has_mandate", true)
    .not("memberships.mandate_signed_on", "is", null)
    .or("payment_method.is.null,payment_method.eq.sepa", { referencedTable: "memberships" })
    .limit(5000)
  const dues = found?.filter((d) => collectible(d.memberships, collectionOn))
  if (!dues?.length) return fail("membership.nothingToCollect")
  const { data: run, error } = await db
    .from("sepa_runs")
    .insert({ org_id: orgId, collection_on: collectionOn, count: dues.length, total_cents: dues.reduce((s, d) => s + d.amount_cents, 0) })
    .select("id")
    .single()
  if (error || !run) return dbFail(error ?? { message: "insert failed" })
  const { error: linkError } = await db.from("member_dues").update({ run_id: run.id }).in("id", dues.map((d) => d.id)).eq("org_id", orgId)
  if (linkError) return dbFail(linkError)
  return { id: run.id, count: dues.length }
}

/** After the bank collected: mark the run's dues paid. Cancel: release the dues for a new run. Only exported runs. */
export async function setRunStatus(db: Db, orgId: string, id: string, status: "collected" | "cancelled"): Promise<Fail | { status: string }> {
  const { data: run } = await db.from("sepa_runs").select("collection_on, status").eq("id", id).eq("org_id", orgId).maybeSingle()
  if (!run) return fail("errors.not_allowed", { missing: true })
  if (run.status !== "exported") return fail("errors.not_allowed")
  const { error } =
    status === "collected"
      ? await db.from("member_dues").update({ status: "paid", paid_on: run.collection_on }).eq("run_id", id).eq("org_id", orgId).eq("status", "open")
      : await db.from("member_dues").update({ run_id: null }).eq("run_id", id).eq("org_id", orgId).eq("status", "open")
  if (error) return dbFail(error)
  await db.from("sepa_runs").update({ status }).eq("id", id).eq("org_id", orgId)
  return { status }
}

/** The run's direct debits as pain.008 XML (for upload to online banking), or null if the run or creditor data is missing. */
export async function sepaXml(db: Db, org: { id: string; name: string }, runId: string) {
  const [{ data: run }, { data: settings }, { data: dues }] = await Promise.all([
    db.from("sepa_runs").select("message_id, collection_on, created_at").eq("id", runId).eq("org_id", org.id).maybeSingle(),
    db.from("member_settings").select("creditor_name, creditor_id, iban, bic").eq("org_id", org.id).maybeSingle(),
    db
      .from("member_dues")
      .select("id, description, amount_cents, membership_id, memberships(number, mandate_ref, mandate_signed_on, contacts(first_name, last_name, company, email))")
      .eq("run_id", runId)
      .eq("org_id", org.id),
  ])
  if (!run || !settings?.creditor_id || !settings.iban) return null
  const bank = await bankOf(db, [...new Set((dues ?? []).map((d) => d.membership_id))])
  const xml = pain008({
    messageId: run.message_id,
    createdAt: new Date(run.created_at),
    collectionOn: run.collection_on,
    creditor: { name: settings.creditor_name ?? org.name, iban: settings.iban, bic: settings.bic, creditorId: settings.creditor_id },
    debits: (dues ?? [])
      .filter((d) => bank.get(d.membership_id)?.iban && d.memberships?.mandate_ref && d.memberships.mandate_signed_on)
      .map((d) => {
        const m = d.memberships!
        const b = bank.get(d.membership_id)!
        return {
          id: d.id,
          name: b.account_holder || (m.contacts ? contactName(m.contacts) : ""),
          iban: b.iban!,
          bic: b.bic,
          mandateRef: m.mandate_ref!,
          mandateDate: m.mandate_signed_on!,
          amountCents: d.amount_cents,
          text: `${d.description} Nr. ${m.number ?? ""}`,
        }
      }),
  })
  return { xml, filename: `sepa-${run.collection_on}.xml` }
}

// ---------- import ----------

/** CSV import: each row = person + membership. Existing contacts (by email) are reused; a contact that already has
 * a live membership is skipped, or its membership updated in "update" mode. No entry fees for imported members.
 * Rows come mapped ({ "<field>" | "custom.<key>": text }) and are validated here; messages in `t`'s language. */
export async function importMembers(db: Db, orgId: string, input: { rows: Record<string, string>[]; mode: "skip" | "update" }, t: T): Promise<ImportOutcome> {
  if (!Array.isArray(input?.rows) || input.rows.length > MAX_IMPORT_ROWS) return { error: t("errors.invalid_input") }
  const allowed = new Set(IMPORT_FIELDS.map((f) => f.key))
  const [defs, { data: types }] = await Promise.all([loadFields(db, orgId, "contacts"), db.from("membership_types").select("id, name").eq("org_id", orgId)])
  defs.forEach((d) => allowed.add(`custom.${d.key}`))
  const mapped = new Set(Object.keys(input.rows[0] ?? {}))
  const checkDefs = defs.map((d) => ({ ...d, required: d.required && mapped.has(`custom.${d.key}`) }))
  const now = today()

  const errors: { line: number; message: string }[] = []
  const valid: { line: number; row: MemberRow }[] = []
  const seen = new Set<string>()
  let skipped = 0
  input.rows.forEach((raw, i) => {
    const line = i + 2
    const r = readMember((k) => (allowed.has(k) && typeof raw?.[k] === "string" ? raw[k] : ""), types ?? [], checkDefs, now)
    if ("error" in r) return void errors.push({ line, message: (r.field ? `${r.field}: ` : "") + t.dynamic(r.error) })
    const email = r.row.contact.email
    if (email && seen.has(email)) return void skipped++
    if (email) seen.add(email)
    valid.push({ line, row: r.row })
  })

  // Existing contacts (by email) and their live memberships.
  const emails = valid.flatMap((v) => (v.row.contact.email ? [v.row.contact.email] : []))
  const contactIds = new Map<string, string>()
  for (let i = 0; i < emails.length; i += 500) {
    const { data } = await db.from("contacts").select("id, email").eq("org_id", orgId).is("deleted_at", null).in("email", emails.slice(i, i + 500))
    data?.forEach((c) => contactIds.set(c.email!, c.id))
  }
  const ids = [...contactIds.values()]
  const memberOf = new Map<string, string>()
  for (let i = 0; i < ids.length; i += 500) {
    const { data } = await db.from("memberships").select("id, contact_id").eq("org_id", orgId).is("deleted_at", null).in("contact_id", ids.slice(i, i + 500))
    data?.forEach((m) => memberOf.set(m.contact_id, m.id))
  }

  // New contacts in one insert (returned in input order); line → new contact id.
  const created = new Map<number, string>()
  const newContacts = valid.filter((v) => !v.row.contact.email || !contactIds.has(v.row.contact.email))
  if (newContacts.length) {
    const { data, error } = await db
      .from("contacts")
      .insert(newContacts.map((v) => ({ ...v.row.contact, custom: v.row.contact.custom as never, org_id: orgId })))
      .select("id")
    if (error || !data) return { error: dbError(t, error) }
    newContacts.forEach((v, i) => created.set(v.line, data[i].id))
  }
  const contactOf = (v: (typeof valid)[number]) => created.get(v.line) ?? contactIds.get(v.row.contact.email!)!

  const inserts = valid.filter((v) => !memberOf.has(contactOf(v)))
  const existing = valid.filter((v) => memberOf.has(contactOf(v)))
  let inserted = 0
  if (inserts.length) {
    const { error } = await db.from("memberships").insert(inserts.map((v) => ({ ...v.row.membership, org_id: orgId, contact_id: contactOf(v) })))
    if (error) return { error: dbError(t, error) }
    inserted = inserts.length
  }
  let updated = 0
  if (input.mode === "update") {
    for (const v of existing) {
      // The number stays as it is (the old system's number only counts for new members).
      const m: Partial<MemberRow["membership"]> = { ...v.row.membership }
      delete m.number
      delete m.member_no
      const { error } = await db.from("memberships").update(m).eq("id", memberOf.get(contactOf(v))!).eq("org_id", orgId)
      if (error) errors.push({ line: v.line, message: dbError(t, error) })
      else updated++
    }
  } else skipped += existing.length
  return { inserted, updated, skipped, errors: errors.sort((a, b) => a.line - b.line) }
}

/** The member card as a Dymo label PDF (`cardPdf`), in the org's label format unless `label` is given. null: no such
 * live membership in this org, its contact is in the trash or has no member code. The caller checks who may see it.
 * `dymo`: the label XML for DYMO Connect's web service instead (`cardDymoXml`; null for rolls it can't print directly). */
export async function memberCardPdf(db: Db, orgId: string, membershipId: string, label?: LabelKey, dymo = false) {
  const [{ data: m }, { data: org }, { data: settings }, t] = await Promise.all([
    db
      .from("memberships")
      .select("member_no, ends_on, contacts(first_name, last_name, company, email, member_code, deleted_at), membership_types(name)")
      .eq("org_id", orgId)
      .eq("id", membershipId)
      .is("deleted_at", null)
      .maybeSingle(),
    db.from("orgs").select("name").eq("id", orgId).maybeSingle(),
    db.from("member_settings").select("card_label").eq("org_id", orgId).maybeSingle(),
    orgT(orgId),
  ])
  // The API reads with the service role, which sees contacts in the trash (the App's RLS hides them).
  const code = !m?.contacts?.deleted_at && m?.contacts?.member_code
  if (!m || !org || !code) return null
  const format = label ?? asLabel(settings?.card_label) ?? DEFAULT_LABEL
  const card = { org: org.name, name: contactName(m.contacts!), number: m.member_no ? t("membership.numberShort", { number: m.member_no }) : null, type: m.membership_types?.name ?? null, code }
  const name = `mitgliedskarte-${(m.member_no ?? code).replace(/[^A-Za-z0-9._-]/g, "_")}`
  if (!dymo) return { filename: `${name}.pdf`, type: "application/pdf" as const, bytes: await cardPdf([card], format), endsOn: m.ends_on }
  const xml = await cardDymoXml(card, format)
  return xml ? { filename: `${name}.label`, type: "application/xml" as const, bytes: new TextEncoder().encode(xml), endsOn: m.ends_on } : null
}
