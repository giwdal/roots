import { z } from "zod"
import { contactSearch } from "@/contacts/search"
import { deliverSoon } from "@/events/worker"
import { messages } from "@/i18n/config"
import { createT } from "@/i18n/translate"
import * as members from "@/members/server"
import { loadFields, readCustomObject, type CustomValues } from "@/lib/custom-fields"
import { validRangeFormat } from "@/lib/number-ranges"
import { isPaused, type Interval } from "@/members/dues"
import { memberDoor } from "@/members/door"
import { readVisitTypes } from "@/members/visit-rule"
import { DEFAULT_LABEL, LABEL_KEYS } from "@/members/card-pdf"
import { compact, CREDITOR_ID, type Fail } from "@/members/server"
import { ApiError, dbError, endpoint, list, notFound, page, paged, uuid, type Endpoint } from "../core"
import { ImportResult, trashRow } from "./contacts"
import { berlinToday, Custom, day, Pdf, ts, type Db } from "./shared"
import { bicValid, ibanValid } from "@/lib/inputs"

const en = createT("en", messages.en) // API messages
const de = createT("de", messages.de) // text that ends up in data or mails (German first, like the org's public pages)

// Shared members logic fails with message keys ("membership.rangeInvalid") → code "range_invalid" + English text.
function fail(f: Fail): never {
  if (f.missing) throw notFound()
  if (f.db?.message === "not_allowed") throw new ApiError(422, "invalid_reference", "A referenced id (contact, type) does not belong to this organisation.")
  if (f.db) throw dbError(f.db)
  const code = f.error.split(".").pop()!.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
  throw new ApiError(422, code, en.dynamic(f.error, f.vars))
}
const Ok = z.object({ ok: z.literal(true) })

const Interval = z.enum(["month", "quarter", "half_year", "year", "none"])
const MembershipType = z.object({
  id: uuid,
  name: z.string(),
  fee: z.number().int().describe("Fee per interval in cents"),
  interval: Interval,
  entry_fee: z.number().int().describe("One-off entry fee in cents"),
  fee_is_minimum: z.boolean().describe("The fee is a minimum (\"from X €\"): members may pay more"),
  notice_months: z.number().int(),
  visit_limit: z.number().int().nullable().describe("Counting visits allowed per membership (null = unlimited); the door blocks after that unless overridden"),
  visit_event_types: z.array(uuid).nullable().describe("Event types whose events count towards the limit (see GET /event-types); null = every event counts"),
  prorate: z.boolean(),
  prorate_by: z.enum(["months", "thirds", "days"]).describe("With prorate: how the joining month counts (whole month, thirds: day 1–10 all / 11–20 two thirds / 21+ one third, or per day; thirds and days round down to whole euros)"),
  active: z.boolean(),
  assign_roles: z.array(uuid).nullable().describe("Roles (ids from the org's roles) that may give this type to a person; null = everyone who may manage memberships. Owners always may"),
  self_service: z.boolean().describe("Customers may choose this type themselves (public forms, member area); false = only the team gives it"),
  term_months: z.number().int().nullable().describe("Fixed term in months: a new membership of this type gets an end date that many months after its start; null = open-ended"),
  additional: z.boolean().describe("Runs in addition to another membership: it may overlap one, and while it runs the person's paying memberships pause"),
})
const TYPE_COLS = "id, name, fee:fee_cents, interval, entry_fee:entry_fee_cents, fee_is_minimum, notice_months, visit_limit, visit_event_types, prorate, prorate_by, active, assign_roles, self_service, term_months, additional"
const TypeInput = z
  .object({
    name: z.string().trim().min(1).max(100),
    fee: z.number().int().min(0).max(100_000_000).describe("Fee per interval in cents"),
    interval: Interval,
    entry_fee: z.number().int().min(0).max(100_000_000).describe("One-off entry fee in cents, billed when a membership starts"),
    fee_is_minimum: z.boolean().describe("The fee is a minimum (\"from X €\"): members may pay more"),
    notice_months: z.number().int().min(0).max(24),
    visit_limit: z.number().int().min(1).max(1000).nullable().describe("Counting visits allowed per membership (null = unlimited)"),
    visit_event_types: z.array(uuid).max(50).nullable().describe("Only events of these event types count towards the limit (ids from GET /event-types); null or [] = every event counts. Events without a type don't count under a list"),
    prorate: z.boolean().describe("Bill partial periods pro rata when joining/leaving mid-period"),
    prorate_by: z.enum(["months", "thirds", "days"]).describe("How the joining month counts (default months)"),
    active: z.boolean().describe("Inactive types can't be chosen for new members"),
    assign_roles: z.array(uuid).max(50).nullable().describe("Roles that may give this type to a person (ids of this organisation's roles); null or [] = everyone who may manage memberships. Owners always may"),
    self_service: z.boolean().describe("Customers may choose this type themselves (public forms, member area)"),
    term_months: z.number().int().min(1).max(120).nullable().describe("Fixed term in months for new memberships of this type (end date = start + term); null = open-ended. Existing memberships keep their end date"),
    additional: z.boolean().describe("Runs in addition to another membership: may overlap one and pauses the person's paying memberships while it runs"),
  })
  .partial()
  .strict()
// The counting list must name the org's own event types (null or [] = every event counts).
async function ruleRow(db: Db, orgId: string, b: z.infer<typeof TypeInput>) {
  if (b.visit_event_types === undefined) return {}
  const { data } = await db.from("event_types").select("id").eq("org_id", orgId)
  const r = readVisitTypes(b.visit_event_types, (data ?? []).map((x) => x.id))
  if ("error" in r) throw new ApiError(422, "invalid_input", "visit_event_types must be ids of this organisation's event types.")
  return { visit_event_types: r.types }
}
const typeRow = (b: z.infer<typeof TypeInput>) => ({
  ...(b.name !== undefined && { name: b.name }),
  ...(b.fee !== undefined && { fee_cents: b.fee }),
  ...(b.interval !== undefined && { interval: b.interval }),
  ...(b.interval === "none" && { fee_cents: 0 }), // no recurring fee: only entry_fee is charged
  ...(b.entry_fee !== undefined && { entry_fee_cents: b.entry_fee }),
  ...(b.notice_months !== undefined && { notice_months: b.notice_months }),
  ...(b.visit_limit !== undefined && { visit_limit: b.visit_limit }),
  ...(b.prorate !== undefined && { prorate: b.prorate }),
  ...(b.prorate_by !== undefined && { prorate_by: b.prorate_by }),
  ...(b.fee_is_minimum !== undefined && { fee_is_minimum: b.fee_is_minimum }),
  ...(b.active !== undefined && { active: b.active }),
  ...(b.assign_roles !== undefined && { assign_roles: b.assign_roles?.length ? b.assign_roles : null }),
  ...(b.self_service !== undefined && { self_service: b.self_service }),
  ...(b.term_months !== undefined && { term_months: b.term_months }),
  ...(b.additional !== undefined && { additional: b.additional }),
})

const maskIban = (iban: string | null) => (iban ? `${iban.slice(0, 4)}…${iban.slice(-4)}` : null)
const Settings = z.object({
  number_format: z.string().describe("Member number format (the org's member number range): {N…} running number (N count = digits), {YYYY} {YY} {MM} start date, {BYYYY} {BY} birth year, {RANDn} random characters"),
  number_start: z.number().int().describe("Next running number of the member range"),
  creditor_name: z.string().nullable().describe("SEPA creditor name"),
  creditor_id: z.string().nullable().describe("SEPA creditor identifier (Gläubiger-ID)"),
  iban: z.string().nullable().describe("Masked (first 4 and last 4 characters)"),
  bic: z.string().nullable(),
  due_day: z.number().int().describe("Day of month fees are due (1–28)"),
  card_label: z.enum(LABEL_KEYS).describe("Dymo label for the member card PDF: s0722540 = 57×32 mm (default), s0929100 = 89×51 mm, s0722560 = 89×41 mm, s0929110 = 106×62 mm"),
})
const SETTINGS_DEFAULTS = { number_format: "{N}", number_start: 1, creditor_name: null, creditor_id: null, iban: null, bic: null, due_day: 15, card_label: DEFAULT_LABEL }

const Membership = z.object({
  id: uuid,
  member_no: z.string().nullable().describe("Formatted member number"),
  contact_id: uuid,
  type_id: uuid,
  starts_on: day,
  ends_on: day.nullable(),
  paused_from: day.nullable().describe("Pause start; no fees for periods fully inside the pause"),
  paused_until: day.nullable().describe("Pause end (null with paused_from = until resumed)"),
  paused_by: uuid.nullable().describe("The membership whose additional type pauses this one; null = no pause or a pause set by hand"),
  pause_reason: z.string().nullable(),
  paused: z.boolean().describe("Paused today"),
  fee_cents: z.number().int().nullable().describe("Own fee per interval in cents (null = the type's fee)"),
  fee_interval: Interval.nullable().describe("Own interval (null = the type's)"),
  payment_method: z.enum(["sepa", "transfer", "cash", "paypal", "other"]).nullable().describe("null = SEPA when a mandate is on file, else transfer. Only SEPA members go into SEPA runs"),
  fee_free_until: day.nullable().describe("No fees for periods ending on or before this date (e.g. a voucher)"),
  custom: Custom.describe("Custom fields of the org for memberships"),
  active: z.boolean().describe("Started and not ended (today)"),
  has_mandate: z.boolean().describe("SEPA direct debit mandate on file (bank details are not exposed)"),
  mandate_ref: z.string().nullable(),
  note: z.string().nullable(),
  created_at: ts,
  updated_at: ts,
})
const MEMBERSHIP_COLS = "id, member_no, contact_id, type_id, starts_on, ends_on, paused_from, paused_until, paused_by, pause_reason, fee_cents, fee_interval, payment_method, fee_free_until, custom, has_mandate, mandate_ref, note, created_at, updated_at"
type MembershipRow = { has_mandate: boolean | null; starts_on: string; ends_on: string | null; paused_from: string | null; paused_until: string | null } & Record<string, unknown>
const membershipOut = ({ has_mandate, ...m }: MembershipRow) => {
  const now = berlinToday()
  delete m.contacts // only joined for the search filter
  return { ...m, has_mandate: !!has_mandate, paused: isPaused(m, now), active: m.starts_on <= now && (!m.ends_on || m.ends_on >= now) }
}
// Custom field values through the same validator as the App's form.
async function membershipCustom(db: Db, orgId: string, values: Record<string, string | number | boolean> | undefined) {
  const r = readCustomObject(await loadFields(db, orgId, "memberships"), values)
  if ("error" in r) throw new ApiError(422, r.error.replace(/^errors\./, ""), `${r.field}: ${en.dynamic(r.error)}`)
  return r.custom
}
async function getMembership(db: Db, orgId: string, id: string) {
  const { data } = await db.from("memberships").select(MEMBERSHIP_COLS).eq("id", id).eq("org_id", orgId).is("deleted_at", null).maybeSingle()
  if (!data) throw notFound()
  return membershipOut(data)
}
const Bank = {
  account_holder: z.string().trim().max(70).nullable(),
  iban: z.string().max(40).nullable().describe("SEPA direct debit mandate: IBAN (spaces allowed). null removes the mandate"),
  bic: z.string().max(11).nullable(),
  mandate_signed_on: day.nullable().describe("Date the mandate was signed (default: start date)"),
  mandate_ref: z.string().max(35).nullable().describe("Mandate reference (default: derived from the member number)"),
  note: z.string().max(5000).nullable(),
  fee_cents: z.number().int().min(0).max(100_000_000).nullable().describe("Own fee per interval in cents (null = the type's; not below it for \"from X €\" types)"),
  fee_interval: Interval.nullable(),
  payment_method: z.enum(["sepa", "transfer", "cash", "paypal", "other"]).nullable(),
  fee_free_until: day.nullable().describe("No fees for periods ending on or before this date"),
  custom: Custom.optional().describe("Custom fields of the org for memberships: { key: value } (validated like in the App; on update merged)"),
}

const Due = z.object({
  id: uuid,
  membership_id: uuid,
  kind: z.enum(["fee", "entry", "levy"]),
  description: z.string(),
  amount: z.number().int().describe("Cents"),
  period_start: day.nullable(),
  due_on: day,
  status: z.enum(["open", "paid", "cancelled"]),
  paid_on: day.nullable(),
  run_id: uuid.nullable().describe("SEPA run the due is collected in"),
  reminders: z.number().int().describe("Payment reminders sent"),
  reminded_at: ts.nullable(),
  failed_at: ts.nullable().describe("Payment failed / direct debit returned (the due is open again)"),
  updated_at: ts,
})
const DUE_COLS = "id, membership_id, kind, description, amount:amount_cents, period_start, due_on, status, paid_on, run_id, reminders, reminded_at, failed_at, updated_at"

const SepaRun = z.object({
  id: uuid,
  collection_on: day.describe("Collection date at the bank"),
  count: z.number().int().describe("Number of direct debits"),
  total: z.number().int().describe("Cents"),
  status: z.enum(["exported", "collected", "cancelled"]),
  created_at: ts,
})
const RUN_COLS = "id, collection_on, count, total:total_cents, status, created_at"
async function getRun(db: Db, orgId: string, id: string) {
  const { data } = await db.from("sepa_runs").select(RUN_COLS).eq("id", id).eq("org_id", orgId).maybeSingle()
  if (!data) throw notFound()
  return data
}

export const endpoints: Endpoint[] = [
  // ---------- types + settings ----------
  endpoint({
    method: "GET",
    path: "/membership-types",
    permission: "members.view",
    tag: "Members",
    summary: "List membership types",
    response: z.object({ data: z.array(MembershipType) }),
    async handler({ db, orgId }) {
      const { data } = await db.from("membership_types").select(TYPE_COLS).eq("org_id", orgId).order("name")
      return { data: data ?? [] }
    },
  }),
  endpoint({
    method: "POST",
    path: "/membership-types",
    permission: "members.manage",
    tag: "Members",
    summary: "Create a membership type",
    body: TypeInput.required({ name: true }),
    response: MembershipType,
    status: 201,
    async handler({ db, orgId, body }) {
      const { data, error } = await db
        .from("membership_types")
        .insert({ interval: "year", ...typeRow(body), ...(await ruleRow(db, orgId, body)), name: body.name, org_id: orgId })
        .select(TYPE_COLS)
        .single()
      if (error) throw dbError(error)
      return data
    },
  }),
  endpoint({
    method: "PATCH",
    path: "/membership-types/{id}",
    permission: "members.manage",
    tag: "Members",
    summary: "Change a membership type",
    description: "Only the given fields change. Paid and collected dues keep their amounts; a new fee or interval reprices the open dues of people whose membership of this type is paused by an additional one. `additional` can't change while the type has running memberships (409 type_in_use_additional).",
    body: TypeInput,
    response: MembershipType,
    async handler({ db, orgId, params, body }) {
      const row = typeRow(body)
      const change = await members.typeChange(db, orgId, params.id, row)
      if ("error" in change) {
        if (change.error === "errors.type_in_use_additional") throw new ApiError(409, "type_in_use_additional", en(change.error))
        fail(change)
      }
      const { data, error } = await db.from("membership_types").update({ ...row, ...(await ruleRow(db, orgId, body)) }).eq("id", params.id).eq("org_id", orgId).select(TYPE_COLS).maybeSingle()
      if (error) throw dbError(error)
      if (!data) throw notFound()
      if (change.resync) await members.resyncType(db, orgId, params.id)
      return data
    },
  }),
  endpoint({
    method: "DELETE",
    path: "/membership-types/{id}",
    permission: "members.manage",
    tag: "Members",
    summary: "Delete a membership type",
    description: "Only types no membership uses (409 `type_in_use` otherwise: deactivate it instead).",
    response: Ok,
    async handler({ db, orgId, params }) {
      const { error, count } = await db.from("membership_types").delete({ count: "exact" }).eq("id", params.id).eq("org_id", orgId)
      if (error?.code === "23503") throw new ApiError(409, "type_in_use", en("membership.typeInUse"))
      if (error) throw dbError(error)
      if (!count) throw notFound()
      return { ok: true as const }
    },
  }),
  endpoint({
    method: "GET",
    path: "/member-settings",
    permission: "members.manage",
    tag: "Members",
    summary: "Member numbers and SEPA creditor settings",
    response: Settings,
    async handler({ db, orgId }) {
      const [{ data }, { data: range }] = await Promise.all([
        db.from("member_settings").select("creditor_name, creditor_id, iban, bic, due_day, card_label").eq("org_id", orgId).maybeSingle(),
        db.from("number_ranges").select("format, next_number").eq("org_id", orgId).eq("kind", "member").maybeSingle(),
      ])
      const s = { ...SETTINGS_DEFAULTS, ...data, ...(range && { number_format: range.format, number_start: range.next_number }) }
      return { ...s, iban: maskIban(s.iban) }
    },
  }),
  endpoint({
    method: "PATCH",
    path: "/member-settings",
    permission: "members.manage",
    tag: "Members",
    summary: "Change member settings",
    description: "Only the given fields change; null clears an optional field.",
    body: z
      .object({
        number_format: z.string().max(60).refine(validRangeFormat, "Needs {N…} or {RANDn}; allowed: {YYYY} {YY} {MM} {BYYYY} {BY}, A–Z, 0–9 and - _ / . #"),
        number_start: z.number().int().min(1).max(1_000_000_000),
        creditor_name: z.string().trim().max(70).nullable(),
        creditor_id: z.string().max(35).nullable(),
        iban: z.string().max(40).nullable(),
        bic: z.string().max(11).nullable(),
        due_day: z.number().int().min(1).max(28),
        card_label: z.enum(LABEL_KEYS),
      })
      .partial()
      .strict(),
    response: Settings,
    async handler({ db, orgId, body }) {
      const { number_format, number_start, ...rest } = body
      const [{ data: cur }, { data: range }] = await Promise.all([
        db.from("member_settings").select("creditor_name, creditor_id, iban, bic, due_day, card_label").eq("org_id", orgId).maybeSingle(),
        db.from("number_ranges").select("format, next_number").eq("org_id", orgId).eq("kind", "member").maybeSingle(),
      ])
      const next = { creditor_name: null, creditor_id: null, iban: null, bic: null, due_day: 15, card_label: DEFAULT_LABEL, ...cur, ...rest }
      const row = { ...next, creditor_name: next.creditor_name || null, iban: compact(next.iban), bic: compact(next.bic), creditor_id: compact(next.creditor_id) }
      if (row.iban && !ibanValid(row.iban)) throw new ApiError(422, "iban_invalid", en("membership.ibanInvalid"))
      if (row.bic && !bicValid(row.bic)) throw new ApiError(422, "bic_invalid", en("membership.bicInvalid"))
      if (row.creditor_id && !CREDITOR_ID.test(row.creditor_id)) throw new ApiError(422, "creditor_id_invalid", en("membership.creditorIdInvalid"))
      const { error } = await db.from("member_settings").upsert({ ...row, org_id: orgId }, { onConflict: "org_id" })
      if (error) throw dbError(error)
      const format = number_format ?? range?.format ?? "{N}"
      const start = number_start ?? range?.next_number ?? 1
      if (number_format !== undefined || number_start !== undefined) {
        const { error: rangeError } = await db.from("number_ranges").upsert({ org_id: orgId, kind: "member", format, next_number: start, yearly_reset: false }, { onConflict: "org_id,kind" })
        if (rangeError) throw dbError(rangeError)
      }
      return { ...row, number_format: format, number_start: start, iban: maskIban(row.iban) }
    },
  }),

  // ---------- memberships ----------
  endpoint({
    method: "GET",
    path: "/members",
    permission: "members.view",
    tag: "Members",
    summary: "List memberships",
    query: page.extend({
      status: z.enum(["active", "ended", "all"]).default("all"),
      q: z.string().max(100).optional().describe("Search in the member's name, company, email, phone, city and custom field values"),
      contact_id: uuid.optional(),
      type_id: uuid.optional(),
      updated_since: z.iso.datetime({ offset: true }).optional(),
    }),
    response: list(Membership),
    async handler({ db, orgId, query }) {
      const now = berlinToday()
      const s = query.q?.replace(/[%,()*]/g, "").trim()
      let q = db
        .from("memberships")
        .select(s ? `${MEMBERSHIP_COLS}, contacts!inner(id)` : MEMBERSHIP_COLS)
        .eq("org_id", orgId)
        .is("deleted_at", null)
        .order("number")
        .range(query.offset, query.offset + query.limit)
      if (query.status === "active") q = q.lte("starts_on", now).or(`ends_on.is.null,ends_on.gte.${now}`)
      if (query.status === "ended") q = q.lt("ends_on", now)
      if (query.contact_id) q = q.eq("contact_id", query.contact_id)
      if (query.type_id) q = q.eq("type_id", query.type_id)
      if (query.updated_since) q = q.gte("updated_at", query.updated_since)
      if (s) q = q.or(contactSearch(s), { referencedTable: "contacts" })
      const { data } = await q
      return paged(((data ?? []) as unknown as MembershipRow[]).map(membershipOut), query)
    },
  }),
  // Before /members/{id}: the dispatcher takes the first matching path.
  endpoint({
    method: "GET",
    path: "/members/trash",
    permission: "members.manage",
    tag: "Members",
    summary: "List deleted memberships",
    description: "Memberships in the trash (restorable for 30 days, then purged). Newest deletion first.",
    query: page,
    response: list(Membership.extend({ deleted_at: ts })),
    async handler({ db, orgId, query }) {
      const { data } = await db
        .from("memberships")
        .select(`${MEMBERSHIP_COLS}, deleted_at`)
        .eq("org_id", orgId)
        .not("deleted_at", "is", null)
        .order("deleted_at", { ascending: false })
        .range(query.offset, query.offset + query.limit)
      return paged(data?.map(membershipOut) ?? [], query)
    },
  }),
  endpoint({
    method: "POST",
    path: "/members/import",
    permission: "members.manage",
    tag: "Members",
    summary: "Import members in bulk",
    description:
      'Same rules as the CSV import in the app. One row = a person + their membership: contact fields as in POST /contacts/import, plus "membership.type" (type name; optional with one type), "membership.starts_on", "membership.ends_on", "membership.number", "membership.account_holder", "membership.iban", "membership.bic", "membership.mandate_ref", "membership.mandate_signed_on". Existing contacts (by email) are reused; a contact with a membership is skipped (mode skip) or its membership updated (mode update). No entry fees. Also needs `crm.manage`.',
    body: z
      .object({
        rows: z.array(z.record(z.string().max(100), z.string().max(5000))).min(1).max(5000),
        mode: z.enum(["skip", "update"]).default("skip"),
      })
      .strict(),
    response: ImportResult,
    async handler({ db, orgId, body }) {
      const { data: crm } = await db.rpc("has_perm", { p_org: orgId, p_perm: "crm.manage" })
      if (!crm) throw new ApiError(403, "forbidden", 'This key lacks the permission "crm.manage".')
      const r = await members.importMembers(db, orgId, body, en)
      if ("error" in r) throw new ApiError(422, "import_failed", r.error)
      deliverSoon()
      return r
    },
  }),
  endpoint({
    method: "GET",
    path: "/members/{id}",
    permission: "members.view",
    tag: "Members",
    summary: "Get a membership",
    response: Membership,
    handler: ({ db, orgId, params }) => getMembership(db, orgId, params.id),
  }),
  endpoint({
    method: "GET",
    path: "/members/{id}/card",
    permission: "members.view",
    tag: "Members",
    summary: "Member card as PDF (Dymo label)",
    description:
      "One page in the size of the label (member settings card_label, or ?label=). QR code with the member code, name, number, type. Pure black for thermal printers. format=dymo returns the same card as DYMO label XML (application/xml) for DYMO Connect's local web service (PrintLabel), only for label s0722540. 404 when the contact has no member code or the label can't be printed that way.",
    query: z.object({ label: z.enum(LABEL_KEYS).optional(), format: z.enum(["pdf", "dymo"]).optional() }),
    response: Pdf.extend({ content_type: z.enum(["application/pdf", "application/xml"]), data: z.string().describe("The file, base64-encoded") }),
    async handler({ db, orgId, params, query }) {
      const card = await members.memberCardPdf(db, orgId, params.id, query.label, query.format === "dymo")
      if (!card) throw notFound()
      return { filename: card.filename, content_type: card.type, data: Buffer.from(card.bytes).toString("base64") }
    },
  }),
  endpoint({
    method: "POST",
    path: "/members",
    permission: "members.manage",
    tag: "Members",
    summary: "Add a member",
    description:
      "For an existing contact (create it with POST /contacts first). The member number is assigned automatically; the type's entry fee becomes a due. Emits `membership.started`.",
    body: z
      .object({ contact_id: uuid, type_id: uuid, starts_on: day.optional().describe("Default: today"), ends_on: day.nullable().optional(), ...z.object(Bank).partial().shape })
      .strict(),
    response: Membership,
    status: 201,
    async handler({ db, orgId, body }) {
      const r = await members.insertMembership(
        db,
        orgId,
        body.contact_id,
        {
          type_id: body.type_id,
          starts_on: body.starts_on ?? berlinToday(),
          ends_on: body.ends_on ?? null,
          account_holder: body.account_holder || null,
          iban: body.iban ?? null,
          bic: body.bic ?? null,
          mandate_signed_on: body.mandate_signed_on ?? null,
          mandate_ref: body.mandate_ref || null,
          note: body.note ?? null,
          fee_cents: body.fee_cents ?? null,
          fee_interval: body.fee_interval ?? null,
          payment_method: body.payment_method ?? null,
          fee_free_until: body.fee_free_until ?? null,
          custom: await membershipCustom(db, orgId, body.custom),
        },
        de,
      )
      if ("error" in r) fail(r)
      deliverSoon()
      return getMembership(db, orgId, r.id)
    },
  }),
  endpoint({
    method: "PATCH",
    path: "/members/{id}",
    permission: "members.manage",
    tag: "Members",
    summary: "Change a membership",
    description: "Only the given fields change. To cancel with the notice period use POST /members/{id}/end; `ends_on` here sets the end directly.",
    body: z
      .object({ type_id: uuid, starts_on: day, ends_on: day.nullable(), ...Bank })
      .partial()
      .strict(),
    response: Membership,
    async handler({ db, orgId, params, body }) {
      const { data: cur } = await db
        .from("memberships")
        .select("id, type_id, starts_on, ends_on, has_mandate, mandate_signed_on, mandate_ref, note, fee_cents, fee_interval, payment_method, fee_free_until, custom")
        .eq("id", params.id)
        .eq("org_id", orgId)
        .is("deleted_at", null)
        .maybeSingle()
      if (!cur) throw notFound()
      const bank = members.keepBank(cur, await members.bankOf(db, [cur.id]))
      const r = await members.updateMembership(db, orgId, params.id, { ...cur, ...bank, fee_interval: cur.fee_interval as Interval | null, payment_method: cur.payment_method as members.PaymentMethod | null, ...body, custom: body.custom ? await membershipCustom(db, orgId, { ...(cur.custom as Record<string, string>), ...body.custom }) : (cur.custom as CustomValues), account_holder: (body.account_holder ?? bank.account_holder) || null, mandate_ref: body.mandate_ref === undefined ? cur.mandate_ref : body.mandate_ref || null })
      if ("error" in r) fail(r)
      deliverSoon()
      return getMembership(db, orgId, params.id)
    },
  }),
  endpoint({
    method: "POST",
    path: "/members/{id}/end",
    permission: "members.manage",
    tag: "Members",
    summary: "Cancel a membership",
    description: "Ends it on `ends_on`, or (without) on the earliest date the type's notice period allows. An end before the start is rejected (`end_before_start`). Emits `membership.ended`.",
    body: z.object({ ends_on: day.optional() }).strict(),
    response: Membership,
    async handler({ db, orgId, params, body }) {
      await getMembership(db, orgId, params.id)
      const r = await members.endMembership(db, orgId, params.id, body.ends_on ?? null)
      if ("error" in r) fail(r)
      deliverSoon()
      return getMembership(db, orgId, params.id)
    },
  }),
  endpoint({
    method: "POST",
    path: "/members/{id}/pause",
    permission: "members.manage",
    tag: "Members",
    summary: "Pause a membership",
    description: "Pauses from `paused_from` (default today) until `paused_until` (omit = until resumed). No fees for periods fully inside the pause; the end date doesn't move. Replaces an existing pause.",
    body: z.object({ paused_from: day.optional(), paused_until: day.optional(), pause_reason: z.string().max(300).optional() }).strict(),
    response: Membership,
    async handler({ db, orgId, params, body }) {
      await getMembership(db, orgId, params.id)
      const r = await members.pauseMembership(db, orgId, params.id, { from: body.paused_from ?? null, until: body.paused_until ?? null, reason: body.pause_reason?.trim() || null })
      if ("error" in r) fail(r)
      return getMembership(db, orgId, params.id)
    },
  }),
  endpoint({
    method: "POST",
    path: "/members/{id}/resume",
    permission: "members.manage",
    tag: "Members",
    summary: "End a pause",
    description: "A pause that hasn't started is removed; a running one ends yesterday.",
    response: Membership,
    async handler({ db, orgId, params }) {
      await getMembership(db, orgId, params.id)
      const r = await members.resumeMembership(db, orgId, params.id)
      if ("error" in r) fail(r)
      return getMembership(db, orgId, params.id)
    },
  }),
  endpoint({
    method: "POST",
    path: "/events/{id}/member-check-in",
    permission: "tickets.scan",
    tag: "Members",
    summary: "Member check-in at the door",
    description:
      "Find a member by `code` (the 12-character member card code, or the member number) or `contact_id`. Without `admit` it only looks them up (`member`). With `admit: true` they are let in: a used, free ticket of the event's member ticket type (counts against capacity), event `membership.checked_in`. Results: `ok`, `member`, `already` (in since `checked_in_at`), `not_member`, `invalid`; `full` = event capacity reached (not enforced for members). `limit` = the membership type's visit limit is reached at an event that counts as a visit: nobody is let in unless `override: true` (events whose type the membership type doesn't count never block). A cancelled event lets nobody in: `admit` fails with 422 `event_cancelled`. Needs the members and tickets modules.",
    body: z.object({ code: z.string().max(40).optional(), contact_id: uuid.optional(), admit: z.boolean().optional(), override: z.boolean().optional().describe("Let in although the membership type's visit limit is reached (recorded on the order)") }).strict(),
    response: z.object({
      result: z.enum(["invalid", "not_member", "member", "ok", "already", "limit"]),
      visit_limit: z.number().int().nullable().optional(),
      event_counts: z.boolean().optional().describe("This event counts as a visit"),
      contact_id: uuid.optional(),
      full: z.boolean().optional().describe("Event capacity reached (members are still let in; the door decides)"),
      name: z.string().nullable().optional(),
      membership_id: uuid.nullable().optional(),
      member_no: z.string().nullable().optional(),
      type: z.string().nullable().optional(),
      state: z.enum(["none", "upcoming", "ended", "active"]).optional(),
      ends_on: day.nullable().optional(),
      paused: z.boolean().optional(),
      paused_until: day.nullable().optional(),
      overdue_count: z.number().int().optional(),
      overdue_cents: z.number().int().optional(),
      visits: z.number().int().optional().describe("Counting check-ins in the current membership (events of the types the membership type counts, or all)"),
      last_visit: ts.nullable().optional(),
      checked_in_at: ts.nullable().optional(),
    }),
    async handler({ db, orgId, params, body }) {
      const { data: ev } = await db.from("events").select("id").eq("id", params.id).eq("org_id", orgId).is("deleted_at", null).maybeSingle()
      if (!ev) throw notFound()
      if (!body.code && !body.contact_id) throw new ApiError(400, "invalid_input", "Send `code` or `contact_id`.")
      try {
        const code = body.code?.toUpperCase().replace(/[^A-Z0-9]/g, "")
        return await memberDoor(db, params.id, { code, contactId: body.contact_id }, body.admit ?? false, body.override ?? false)
      } catch (e) {
        throw dbError(e as { message: string; code?: string })
      }
    },
  }),
  endpoint({
    method: "DELETE",
    path: "/members/{id}",
    permission: "members.manage",
    tag: "Members",
    summary: "Delete a membership (to the trash)",
    description: "Soft delete, restorable for 30 days. Its dues stay. To end a membership use POST /members/{id}/end.",
    response: Ok,
    async handler({ db, orgId, params }) {
      const { data: m } = await db.from("memberships").select("contact_id").eq("id", params.id).eq("org_id", orgId).maybeSingle()
      await trashRow(db, "public.memberships", params.id)
      if (m) {
        const r = await members.applyPauseToDues(db, orgId, m.contact_id)
        if ("error" in r) fail(r)
      }
      return { ok: true as const }
    },
  }),
  endpoint({
    method: "POST",
    path: "/members/{id}/restore",
    permission: "members.manage",
    tag: "Members",
    summary: "Restore a deleted membership",
    response: Membership,
    async handler({ db, orgId, params }) {
      await trashRow(db, "public.memberships", params.id, true)
      const out = await getMembership(db, orgId, params.id)
      const { data: m } = await db.from("memberships").select("contact_id").eq("id", params.id).eq("org_id", orgId).maybeSingle()
      const r = m ? await members.applyPauseToDues(db, orgId, m.contact_id) : null
      if (r && "error" in r) fail(r)
      return out
    },
  }),

  // ---------- dues ----------
  endpoint({
    method: "GET",
    path: "/dues",
    permission: "members.view",
    tag: "Members",
    summary: "List member dues",
    query: page.extend({
      status: z.enum(["open", "paid", "cancelled"]).optional(),
      membership_id: uuid.optional(),
      run_id: uuid.optional(),
      overdue: z.enum(["true", "false"]).optional().describe("true: open and due before today"),
      updated_since: z.iso.datetime({ offset: true }).optional(),
    }),
    response: list(Due),
    async handler({ db, orgId, query }) {
      let q = db.from("member_dues").select(DUE_COLS).eq("org_id", orgId).order("due_on").range(query.offset, query.offset + query.limit)
      if (query.status) q = q.eq("status", query.status)
      if (query.membership_id) q = q.eq("membership_id", query.membership_id)
      if (query.run_id) q = q.eq("run_id", query.run_id)
      if (query.overdue === "true") q = q.eq("status", "open").lt("due_on", berlinToday())
      if (query.updated_since) q = q.gte("updated_at", query.updated_since)
      const { data } = await q
      return paged(data, query)
    },
  }),
  endpoint({
    method: "PATCH",
    path: "/dues/{id}",
    permission: "members.manage",
    tag: "Members",
    summary: "Mark a due paid, cancelled, open or failed",
    description: "For bank or accounting sync. `paid_on` defaults to today. `failed` = the payment failed / the direct debit came back: the due is open again with `failed_at` (also for dues collected in a SEPA run). Dues are never deleted.",
    body: z.object({ status: z.enum(["open", "paid", "cancelled", "failed"]), paid_on: day.optional() }).strict(),
    response: Due,
    async handler({ db, orgId, params, body }) {
      const { data, error } = await db
        .from("member_dues")
        .update(body.status === "failed" ? { status: "open", paid_on: null, failed_at: new Date().toISOString(), cancel_reason: null } : { status: body.status, paid_on: body.status === "paid" ? (body.paid_on ?? berlinToday()) : null, cancel_reason: null })
        .eq("id", params.id)
        .eq("org_id", orgId)
        .select(DUE_COLS)
        .maybeSingle()
      if (error) throw dbError(error)
      if (!data) throw notFound()
      return data
    },
  }),
  endpoint({
    method: "POST",
    path: "/dues/generate",
    permission: "members.manage",
    tag: "Members",
    summary: "Generate membership fees for a date range",
    description:
      "Creates the fee due for every membership whose type bills a period starting between `from` and `to` (at most 2 years), pro rata where the type says so. Running it twice adds nothing.",
    body: z.object({ from: day, to: day }).strict(),
    response: z.object({ created: z.number().int() }),
    async handler({ db, orgId, body }) {
      const r = await members.generateDues(db, orgId, body.from, body.to)
      if ("error" in r) fail(r)
      return { created: r.count }
    },
  }),
  endpoint({
    method: "POST",
    path: "/dues/levy",
    permission: "members.manage",
    tag: "Members",
    summary: "Add a one-off levy",
    description: "One due for every membership active on `due_on`, optionally only members whose contact has `tag`.",
    body: z
      .object({
        description: z.string().trim().min(1).max(140),
        amount: z.number().int().min(1).max(100_000_000).describe("Cents"),
        due_on: day,
        tag: z.string().max(100).optional(),
      })
      .strict(),
    response: z.object({ created: z.number().int() }),
    async handler({ db, orgId, body }) {
      const r = await members.addLevy(db, orgId, { description: body.description, amountCents: body.amount, dueOn: body.due_on, tag: body.tag || null })
      if ("error" in r) fail(r)
      return { created: r.count }
    },
  }),
  endpoint({
    method: "POST",
    path: "/dues/reminders",
    permission: "members.manage",
    tag: "Members",
    summary: "Send payment reminders",
    description:
      "Emails every member with overdue open dues (not in a SEPA run): one mail per person listing all items, in German, from the organisation's email setup. With `due_id` only for that due. 422 `nothing_overdue` if there is nothing to remind.",
    body: z.object({ due_id: uuid.optional() }).strict(),
    response: z.object({ people: z.number().int().describe("Members emailed"), without_email: z.number().int().describe("Overdue dues skipped because the contact has no email") }),
    async handler({ db, orgId, body }) {
      const { data: org } = await db.from("orgs").select("id, name, slug, site_domain").eq("id", orgId).single()
      if (!org) throw notFound()
      const r = await members.sendReminders(db, org, body.due_id ?? null, de)
      if ("error" in r) fail(r)
      return { people: r.people, without_email: r.withoutEmail }
    },
  }),

  // ---------- SEPA ----------
  endpoint({
    method: "GET",
    path: "/sepa-runs",
    permission: "members.view",
    tag: "Members",
    summary: "List SEPA direct debit runs",
    description: "Newest first.",
    query: page,
    response: list(SepaRun),
    async handler({ db, orgId, query }) {
      const { data } = await db.from("sepa_runs").select(RUN_COLS).eq("org_id", orgId).order("created_at", { ascending: false }).range(query.offset, query.offset + query.limit)
      return paged(data, query)
    },
  }),
  endpoint({
    method: "POST",
    path: "/sepa-runs",
    permission: "members.manage",
    tag: "Members",
    summary: "Create a SEPA direct debit run",
    description:
      "Bundles all open dues that are due by `collection_on` (a future date) of members with a mandate. Dues of memberships that are paused on `collection_on`, ended before it or deleted stay out (they stay open: collect them another way or cancel them). Needs the creditor settings (GET/PATCH /member-settings). Then download the file (GET /sepa-runs/{id}/xml), upload it to online banking and mark the run collected.",
    body: z.object({ collection_on: day }).strict(),
    response: SepaRun,
    status: 201,
    async handler({ db, orgId, body }) {
      const r = await members.createSepaRun(db, orgId, body.collection_on)
      if ("error" in r) fail(r)
      return getRun(db, orgId, r.id)
    },
  }),
  endpoint({
    method: "GET",
    path: "/sepa-runs/{id}",
    permission: "members.view",
    tag: "Members",
    summary: "Get a SEPA run",
    description: "Its dues: GET /dues?run_id=…",
    response: SepaRun,
    handler: ({ db, orgId, params }) => getRun(db, orgId, params.id),
  }),
  endpoint({
    method: "GET",
    path: "/sepa-runs/{id}/xml",
    permission: "members.manage",
    tag: "Members",
    summary: "SEPA file of a run (pain.008)",
    description: "The direct debits as pain.008.001.08 XML for upload to online banking. Contains the members' bank details.",
    response: z.object({ filename: z.string(), xml: z.string() }),
    async handler({ db, orgId, params }) {
      const { data: org } = await db.from("orgs").select("id, name").eq("id", orgId).single()
      const file = org && (await members.sepaXml(db, org, params.id))
      if (!file) throw notFound()
      return file
    },
  }),
  endpoint({
    method: "PATCH",
    path: "/sepa-runs/{id}",
    permission: "members.manage",
    tag: "Members",
    summary: "Mark a SEPA run collected or cancel it",
    description: "collected: the run's open dues become paid (on the collection date). cancelled: its open dues are released for a new run. Only for runs in status exported.",
    body: z.object({ status: z.enum(["collected", "cancelled"]) }).strict(),
    response: SepaRun,
    async handler({ db, orgId, params, body }) {
      const r = await members.setRunStatus(db, orgId, params.id, body.status)
      if ("error" in r) {
        if (!r.missing && !r.db) throw new ApiError(409, "run_closed", "Only runs in status exported can change.")
        fail(r)
      }
      return getRun(db, orgId, params.id)
    },
  }),
]
