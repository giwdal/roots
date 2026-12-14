"use server"

import { deliverSoon } from "@/events/worker"
import { pickedIds } from "@/lib/bulk"
import { getT } from "@/i18n/server"
import { dbError, type T } from "@/i18n/translate"
import { requirePerm } from "@/lib/context"
import { back } from "@/lib/back"
import type { ImportOutcome } from "@/components/csv-import"
import { loadFields, patchCustom, readCustom } from "@/lib/custom-fields"
import { validRangeFormat } from "@/lib/number-ranges"
import { INTERVALS, PRORATE_BY, type ProrateBy } from "@/members/dues"
import { readVisitTypes } from "@/members/visit-rule"
import { asLabel, DEFAULT_LABEL } from "@/members/card-pdf"
import * as members from "@/members/server"
import { compact, CREDITOR_ID, PAYMENT_METHODS, today, type Fail } from "@/members/server"
import { bicValid, ibanValid, moneyCents } from "@/lib/inputs"

const PATH = "/members"
const DUES = "/members/dues"
const SETUP = "/members/settings"
const TYPES = "/members/settings" // membership types are part of the settings page
const DATE = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f-]{36}$/

async function manager(path = PATH) {
  const ctx = await requirePerm("members.manage")
  const t = await getT()
  if (!ctx.modules.has("members")) back(path, { error: t("errors.not_allowed") })
  return { ctx, t }
}
const str = (fd: FormData, key: string, max: number) => String(fd.get(key) ?? "").trim().slice(0, max) || null
const date = (fd: FormData, key: string) => (DATE.test(String(fd.get(key) ?? "")) ? String(fd.get(key)) : null)
const cents = (fd: FormData, key: string) => moneyCents(String(fd.get(key) ?? "0")) ?? 0
const message = (t: T, f: Fail) => (f.db ? dbError(t, f.db) : t.dynamic(f.error, f.vars))

// ---------- memberships ----------

// One membership value edited in place (InlineField: `id`, `field`, `value`): the stored record with that value
// changed goes through the same checks as the full form (updateMembership), so a patch can't skip a rule.
const PATCHABLE = new Set(["type_id", "starts_on", "fee", "fee_interval", "payment_method", "fee_free_until", "note"])
export async function patchMembership(fd: FormData): Promise<{ error?: string }> {
  const ctx = await requirePerm("members.manage")
  const t = await getT()
  const id = String(fd.get("id") ?? "")
  const field = String(fd.get("field") ?? "")
  const value = String(fd.get("value") ?? "").trim()
  const customKey = /^custom\.([a-z0-9_]+)$/.exec(field)?.[1]
  if (!ctx.modules.has("members") || !UUID.test(id) || (!PATCHABLE.has(field) && !customKey)) return { error: t("errors.invalid_input") }
  const [{ data: m }, defs, bank] = await Promise.all([
    ctx.supabase.from("memberships").select(members.MEMBERSHIP_COLS).eq("id", id).eq("org_id", ctx.org.id).is("deleted_at", null).maybeSingle(),
    customKey ? loadFields(ctx.supabase, ctx.org.id, "memberships") : Promise.resolve([]),
    members.bankOf(ctx.supabase, [id]),
  ])
  if (!m) return { error: t("errors.not_allowed") }
  const input: members.MembershipInput = {
    type_id: m.type_id,
    starts_on: m.starts_on,
    ends_on: m.ends_on,
    ...members.keepBank(m, bank),
    mandate_signed_on: m.mandate_signed_on,
    mandate_ref: m.mandate_ref,
    note: m.note,
  }
  const isDate = (v: string) => (DATE.test(v) ? v : undefined)
  if (field === "type_id") {
    if (!UUID.test(value)) return { error: t("membership.typeAndStartRequired") }
    input.type_id = value
  } else if (field === "starts_on") {
    if (!isDate(value)) return { error: t("membership.typeAndStartRequired") }
    input.starts_on = value
  } else if (field === "fee") {
    const c = value ? moneyCents(value) : null
    if (value && c == null) return { error: t("errors.invalid_input") }
    input.fee_cents = c
  } else if (field === "fee_interval") input.fee_interval = INTERVALS.find((i) => i === value) ?? null
  else if (field === "payment_method") input.payment_method = PAYMENT_METHODS.find((x) => x === value) ?? null
  else if (field === "fee_free_until") {
    if (value && !isDate(value)) return { error: t("errors.invalid_input") }
    input.fee_free_until = value || null
  } else if (field === "note") input.note = value.slice(0, 5000) || null
  else if (customKey) {
    const c = patchCustom(defs, m.custom, customKey, value)
    if ("error" in c) return { error: `${c.field}: ${t.dynamic(c.error)}` }
    input.custom = c.custom
  }
  const r = await members.updateMembership(ctx.supabase, ctx.org.id, id, input)
  if ("error" in r) return { error: message(t, r) }
  deliverSoon()
  return {}
}

/** The `?edit=bank` dialog: bank details + mandate only; the stored record with them goes through updateMembership. */
export async function saveMembershipBank(fd: FormData) {
  const { ctx, t } = await manager()
  const id = str(fd, "id", 36) ?? ""
  const here = `${PATH}/${id}?edit=bank`
  if (!UUID.test(id)) back(PATH, { error: t("errors.invalid_input") })
  const { data: m } = await ctx.supabase.from("memberships").select(members.MEMBERSHIP_COLS).eq("id", id).eq("org_id", ctx.org.id).is("deleted_at", null).maybeSingle()
  if (!m) back(PATH, { error: t("errors.not_allowed") })
  const r = await members.updateMembership(ctx.supabase, ctx.org.id, id, {
    type_id: m.type_id,
    starts_on: m.starts_on,
    ends_on: m.ends_on,
    note: m.note,
    account_holder: str(fd, "account_holder", 70),
    iban: str(fd, "iban", 40),
    bic: str(fd, "bic", 11),
    mandate_signed_on: date(fd, "mandate_signed_on"),
    mandate_ref: str(fd, "mandate_ref", 35),
  })
  if ("error" in r) back(here, { error: message(t, r) })
  deliverSoon()
  back(`${PATH}/${id}`, { ok: t("membership.saved") })
}

export async function saveMembership(fd: FormData) {
  const { ctx, t } = await manager()
  const id = str(fd, "id", 36)
  // Errors come back to the open form (the record's edit sheet, or /new); its SaveBar puts the typed values back.
  const here = id ? `${PATH}/${id}?edit=details` : `${PATH}/new`
  const typeId = str(fd, "type_id", 36)
  const startsOn = date(fd, "starts_on")
  if (!typeId || !startsOn) back(here, { error: t("membership.typeAndStartRequired") })
  const input = {
    type_id: typeId,
    starts_on: startsOn,
    ends_on: date(fd, "ends_on"),
    account_holder: str(fd, "account_holder", 70),
    iban: str(fd, "iban", 40),
    bic: str(fd, "bic", 11),
    mandate_signed_on: date(fd, "mandate_signed_on"),
    mandate_ref: str(fd, "mandate_ref", 35),
    note: str(fd, "note", 5000),
    fee_cents: String(fd.get("fee") ?? "").trim() ? cents(fd, "fee") : null, // empty = the type's fee
    fee_interval: INTERVALS.find((i) => i === fd.get("fee_interval")) ?? null,
    payment_method: PAYMENT_METHODS.find((p) => p === fd.get("payment_method")) ?? null,
    fee_free_until: date(fd, "fee_free_until"),
  }
  const c = readCustom(await loadFields(ctx.supabase, ctx.org.id, "memberships"), (k) => String(fd.get(`custom.${k}`) ?? ""))
  if ("error" in c) back(here, { error: `${c.field}: ${t.dynamic(c.error)}` })
  const withCustom = { ...input, custom: c.custom }

  if (id) {
    const r = await members.updateMembership(ctx.supabase, ctx.org.id, id, withCustom)
    if ("error" in r) back(here, { error: message(t, r) })
    deliverSoon()
    back(`${PATH}/${id}`, { ok: t("membership.saved") })
  }

  // New: existing contact, or a new one from name + email.
  let contactId = str(fd, "contact_id", 36)
  if (!contactId) {
    const first = str(fd, "first_name", 100)
    const last = str(fd, "last_name", 100)
    const email = str(fd, "email", 320)?.toLowerCase() ?? null
    if (!first && !last && !email) back(here, { error: t("membership.personRequired") })
    const { data: c, error } = await ctx.supabase.from("contacts").insert({ org_id: ctx.org.id, first_name: first, last_name: last, email }).select("id").single()
    if (error || !c) back(here, { error: error?.code === "23505" ? t("errors.email_taken") : dbError(t, error) })
    contactId = c.id
  }
  const r = await members.insertMembership(ctx.supabase, ctx.org.id, contactId, withCustom, t)
  if ("error" in r) back(here, { error: message(t, r) })
  deliverSoon()
  back(`${PATH}/${r.id}`, { ok: t("membership.created") })
}

/** Cancel: end on the given date, or the earliest date the notice period allows. */
export async function endMembership(fd: FormData) {
  const { ctx, t } = await manager()
  const id = str(fd, "id", 36) ?? ""
  const here = `${PATH}/${id}`
  const r = await members.endMembership(ctx.supabase, ctx.org.id, id, date(fd, "ends_on"))
  if ("error" in r) back(`${here}?new=cancel`, { error: message(t, r) })
  deliverSoon()
  back(here, { ok: t("membership.ended", { date: t.date(r.endsOn) }) })
}

export async function pauseMembership(fd: FormData) {
  const { ctx, t } = await manager()
  const id = str(fd, "id", 36) ?? ""
  const here = `${PATH}/${id}`
  const r = await members.pauseMembership(ctx.supabase, ctx.org.id, id, { from: date(fd, "paused_from"), until: date(fd, "paused_until"), reason: str(fd, "pause_reason", 300) })
  if ("error" in r) back(`${here}?new=pause`, { error: message(t, r) })
  back(here, { ok: t("membership.paused") })
}

export async function resumeMembership(fd: FormData) {
  const { ctx, t } = await manager()
  const id = str(fd, "id", 36) ?? ""
  const here = `${PATH}/${id}`
  const r = await members.resumeMembership(ctx.supabase, ctx.org.id, id)
  if ("error" in r) back(here, { error: message(t, r) })
  back(here, { ok: t("membership.resumed") })
}

/** Lost card: new member code, the old one stops working at the door. */
export async function resetMemberCode(fd: FormData) {
  const { ctx, t } = await manager()
  const here = `${PATH}/${str(fd, "id", 36) ?? ""}`
  const { error } = await ctx.supabase.rpc("reset_member_code", { p_contact: str(fd, "contact", 36) ?? "" })
  back(here, error ? { error: dbError(t, error) } : { ok: t("membership.cardResetDone") })
}

export async function trashMembership(fd: FormData) {
  const { ctx, t } = await manager()
  const id = str(fd, "id", 36) ?? ""
  const { data: m } = await ctx.supabase.from("memberships").select("contact_id").eq("id", id).eq("org_id", ctx.org.id).maybeSingle()
  const { error } = await ctx.supabase.rpc("soft_delete", { p_table: "public.memberships", p_id: id })
  if (error) back(`${PATH}/${id}`, { error: dbError(t, error) })
  if (m) await members.applyPauseToDues(ctx.supabase, ctx.org.id, m.contact_id)
  back(PATH, { ok: t("membership.trashed") })
}

/** Bulk bar on the list: the ticked memberships to the trash (restorable for 30 days; dues stay). */
export async function bulkTrashMemberships(fd: FormData) {
  const { ctx, t } = await manager()
  const ids = pickedIds(fd)
  const { data: ms } = await ctx.supabase.from("memberships").select("contact_id").in("id", ids).eq("org_id", ctx.org.id)
  const results = await Promise.all(ids.map((id) => ctx.supabase.rpc("soft_delete", { p_table: "public.memberships", p_id: id })))
  const error = results.find((r) => r.error)?.error
  await Promise.all([...new Set(ms?.map((m) => m.contact_id))].map((c) => members.applyPauseToDues(ctx.supabase, ctx.org.id, c)))
  back(PATH, error ? { error: dbError(t, error) } : { ok: t("membership.trashedMany", { count: ids.length }) })
}

export async function restoreMembership(fd: FormData) {
  const { ctx, t } = await manager()
  const id = str(fd, "id", 36) ?? ""
  const { error } = await ctx.supabase.rpc("restore_deleted", { p_table: "public.memberships", p_id: id })
  if (!error) {
    const { data: m } = await ctx.supabase.from("memberships").select("contact_id").eq("id", id).eq("org_id", ctx.org.id).maybeSingle()
    if (m) await members.applyPauseToDues(ctx.supabase, ctx.org.id, m.contact_id)
  }
  back(`${PATH}/${id}`, error ? { error: dbError(t, error) } : { ok: t("membership.restored") })
}

// ---------- types + settings ----------

export async function saveType(fd: FormData) {
  const { ctx, t } = await manager(TYPES)
  const id = str(fd, "id", 36)
  const name = str(fd, "name", 100)
  if (!name) back(TYPES, { error: t("membership.nameRequired") })
  const interval = INTERVALS.find((i) => i === fd.get("interval")) ?? "year"
  const { data: orgTypes } = await ctx.supabase.from("event_types").select("id").eq("org_id", ctx.org.id)
  const rule = readVisitTypes(fd.getAll("visit_event_types"), (orgTypes ?? []).map((x) => x.id))
  if ("error" in rule) back(TYPES, { error: t.dynamic(rule.error) })
  const row = {
    visit_event_types: rule.types,
    name,
    fee_cents: interval === "none" ? 0 : cents(fd, "fee"), // "kein Beitrag": only the entry fee is charged
    entry_fee_cents: cents(fd, "entry_fee"),
    interval,
    notice_months: Math.min(24, Math.max(0, Math.floor(Number(fd.get("notice_months")) || 0))),
    active: !fd.has("active") || fd.getAll("active").includes("on"), // new types have no checkbox
    prorate: PRORATE_BY.includes(fd.get("prorate") as ProrateBy),
    prorate_by: PRORATE_BY.find((x) => x === fd.get("prorate")) ?? "months",
    fee_is_minimum: interval !== "none" && fd.get("fee_is_minimum") === "on", // the checkbox is hidden with "kein Beitrag"
    visit_limit: (() => {
      const n = Math.floor(Number(fd.get("visit_limit")))
      return n >= 1 ? Math.min(1000, n) : null // empty or < 1 = no limit
    })(),
    assign_roles: (() => {
      const ids = fd.getAll("assign_roles").map(String).filter((v) => /^[0-9a-f-]{36}$/i.test(v))
      return ids.length ? ids : null // empty = everyone who manages memberships; the DB checks the roles belong to the org
    })(),
    self_service: fd.get("self_service") === "on",
    term_months: (() => {
      const n = Math.floor(Number(fd.get("term_months")))
      return n >= 1 ? Math.min(120, n) : null // empty = open-ended
    })(),
    additional: fd.get("additional") === "on",
  }
  const change = id ? await members.typeChange(ctx.supabase, ctx.org.id, id, row) : { resync: false }
  if ("error" in change) back(TYPES, { error: message(t, change) })
  const { error } = id
    ? await ctx.supabase.from("membership_types").update(row).eq("id", id).eq("org_id", ctx.org.id)
    : await ctx.supabase.from("membership_types").insert({ ...row, org_id: ctx.org.id })
  if (error) back(TYPES, { error: dbError(t, error) })
  if (id && change.resync) await members.resyncType(ctx.supabase, ctx.org.id, id)
  back(TYPES, { ok: t("membership.typeSaved") })
}

export async function deleteType(fd: FormData) {
  const { ctx, t } = await manager(TYPES)
  const { error } = await ctx.supabase.from("membership_types").delete().eq("id", str(fd, "id", 36) ?? "").eq("org_id", ctx.org.id)
  // Still used by memberships → foreign key violation: deactivate instead.
  if (error) back(TYPES, { error: error.code === "23503" ? t("membership.typeInUse") : dbError(t, error) })
  back(TYPES, { ok: t("membership.typeDeleted") })
}

export async function saveSettings(fd: FormData) {
  const { ctx, t } = await manager(SETUP)
  const iban = compact(str(fd, "iban", 40))
  const bic = compact(str(fd, "bic", 11))
  const creditorId = compact(str(fd, "creditor_id", 35))
  if (iban && !ibanValid(iban)) back(SETUP, { error: t("membership.ibanInvalid") })
  if (bic && !bicValid(bic)) back(SETUP, { error: t("membership.bicInvalid") })
  if (creditorId && !CREDITOR_ID.test(creditorId)) back(SETUP, { error: t("membership.creditorIdInvalid") })
  // Member number range (format + next number, see src/lib/number-ranges.ts): same form, same SaveBar.
  const format = String(fd.get("format") ?? "").trim()
  const next = Math.floor(Number(fd.get("next_number")))
  if (!validRangeFormat(format)) back(`${SETUP}#numbers`, { error: t("numbers.invalid") })
  if (!(next >= 1 && next < 1e9)) back(`${SETUP}#numbers`, { error: t("errors.invalid_input") })
  const { error: rangeError } = await ctx.supabase
    .from("number_ranges")
    .upsert({ org_id: ctx.org.id, kind: "member", format, next_number: next, yearly_reset: fd.get("yearly_reset") === "1" }, { onConflict: "org_id,kind" })
  if (rangeError) back(SETUP, { error: dbError(t, rangeError) })
  const { error } = await ctx.supabase.from("member_settings").upsert({
    org_id: ctx.org.id,
    creditor_name: str(fd, "creditor_name", 70),
    creditor_id: creditorId,
    iban,
    bic,
    due_day: Math.min(28, Math.max(1, Math.floor(Number(fd.get("due_day")) || 15))),
    card_label: asLabel(fd.get("card_label")) ?? DEFAULT_LABEL,
  })
  if (error) back(SETUP, { error: dbError(t, error) })
  back(SETUP, { ok: t("membership.settingsSaved") })
}

// ---------- dues ----------

/** Period fees for every membership whose type bills a period starting in [from, to]. Running it twice adds nothing. */
export async function generateDues(fd: FormData) {
  const { ctx, t } = await manager(DUES)
  const r = await members.generateDues(ctx.supabase, ctx.org.id, date(fd, "from") ?? "", date(fd, "to") ?? "")
  back(DUES, "error" in r ? { error: message(t, r) } : { ok: t("membership.duesGenerated", { count: r.count }) })
}

/** One-off levy (Umlage) for all members active on the due date, optionally only those with a tag. */
export async function addLevy(fd: FormData) {
  const { ctx, t } = await manager(DUES)
  const r = await members.addLevy(ctx.supabase, ctx.org.id, { description: str(fd, "description", 140), amountCents: cents(fd, "amount"), dueOn: date(fd, "due_on"), tag: str(fd, "tag", 100) })
  back(DUES, "error" in r ? { error: message(t, r) } : { ok: t("membership.duesGenerated", { count: r.count }) })
}

export async function setDueStatus(fd: FormData) {
  const { ctx, t } = await manager(DUES)
  const status = (["open", "paid", "cancelled", "failed"] as const).find((s) => s === fd.get("status"))
  const back_ = String(fd.get("back") ?? "")
  const to = back_.startsWith("/members") ? back_ : DUES
  if (!status) back(to, { error: t("errors.not_allowed") })
  // failed = the payment came back (Rücklastschrift): open again, still owed, with the date it failed.
  let update = ctx.supabase
    .from("member_dues")
    .update(status === "failed" ? { status: "open", paid_on: null, failed_at: new Date().toISOString(), cancel_reason: null } : { status, paid_on: status === "paid" ? today() : null, cancel_reason: null })
    .eq("id", str(fd, "id", 36) ?? "")
    .eq("org_id", ctx.org.id)
  if (status === "open") update = update.is("run_id", null) // collected by a SEPA run: stays paid (cancel the run instead)
  const { error } = await update
  back(to, error ? { error: dbError(t, error) } : { ok: t("membership.dueUpdated") })
}

// ---------- SEPA ----------

/** Bundle open dues (due by the collection date, member has a mandate) into a run; the file is /members/sepa/<id>. */
export async function createSepaRun(fd: FormData) {
  const { ctx, t } = await manager(DUES)
  const r = await members.createSepaRun(ctx.supabase, ctx.org.id, date(fd, "collection_on"))
  if ("error" in r) back(DUES, { error: message(t, r) })
  back(`${DUES}?run=${r.id}`, { ok: t("membership.runCreated", { count: r.count }) })
}

/** After the bank collected: mark the run's dues paid. Cancel: release the dues for a new run. */
export async function setRunStatus(fd: FormData) {
  const { ctx, t } = await manager(DUES)
  const id = str(fd, "id", 36) ?? ""
  const status = fd.get("status") === "collected" ? "collected" : "cancelled"
  if (!UUID.test(id)) back(DUES, { error: t("errors.not_allowed") })
  const r = await members.setRunStatus(ctx.supabase, ctx.org.id, id, status)
  back(DUES, "error" in r ? { error: message(t, r) } : { ok: t(status === "collected" ? "membership.runCollected" : "membership.runCancelled") })
}

/** Email every member with overdue open dues (one mail per person, all items listed). Optional: only one due (`id`). */
export async function sendReminders(fd: FormData) {
  const { ctx, t } = await manager(DUES)
  const back_ = String(fd.get("back") ?? "")
  const to = back_.startsWith("/members") ? back_ : DUES
  const r = await members.sendReminders(ctx.supabase, ctx.org, str(fd, "id", 36), t)
  if ("error" in r) back(to, { error: message(t, r) })
  back(to, { ok: t("membership.remindersSent", { count: r.people }) + (r.withoutEmail ? ` ${t("membership.remindersNoEmail", { count: r.withoutEmail })}` : "") })
}

// ---------- import ----------

/** CSV import: each row = person + membership (see members.importMembers). */
export async function importMembers(input: { rows: Record<string, string>[]; mode: "skip" | "update" }): Promise<ImportOutcome> {
  const ctx = await requirePerm("members.manage")
  const t = await getT()
  if (!ctx.modules.has("members") || !ctx.can("crm.manage")) return { error: t("errors.not_allowed") }
  const r = await members.importMembers(ctx.supabase, ctx.org.id, input, t)
  if (!("error" in r)) deliverSoon()
  return r
}

/** Bulk bar on the dues list: mark the ticked dues paid, or remind their (overdue) members. */
export async function bulkDues(fd: FormData) {
  const { ctx, t } = await manager(DUES)
  const ids = [...new Set(fd.getAll("ids").map(String))].filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 500)
  const back_ = String(fd.get("back") ?? "")
  const to = back_.startsWith("/members") ? back_ : DUES
  if (!ids.length) back(to, {})
  if (fd.get("intent") === "remind") {
    const r = await members.sendReminders(ctx.supabase, ctx.org, ids, t)
    if ("error" in r) back(to, { error: message(t, r) })
    back(to, { ok: t("membership.remindersSent", { count: r.people }) + (r.withoutEmail ? ` ${t("membership.remindersNoEmail", { count: r.withoutEmail })}` : "") })
  }
  const { error, count } = await ctx.supabase.from("member_dues").update({ status: "paid", paid_on: today() }, { count: "exact" }).eq("org_id", ctx.org.id).eq("status", "open").in("id", ids)
  back(to, error ? { error: dbError(t, error) } : { ok: t("common.bulkDone", { count: count ?? 0 }) })
}
