// One-off: Coppi's Odoo member export (crm_members.csv) → contacts + memberships in one org.
// Spec: Coppi_CRM_Migration_Handover.pdf + the decisions in the chat of 24 Dec 2026.
//
//   node scripts/import-coppi.mjs --csv ~/Downloads/crm_members.csv --org ux-test [--sample 20] [--write]
//
// Without --write nothing is changed: it prints a report and writes review files (personal data, keep local) to --out.
// --write first sets up what the org needs (types, field "Odoo-IDs"), then inserts in bulk statements of ≥ 2 rows,
// so the DB emits contacts.imported / memberships.imported and no per-row events (no welcome mails).
import { createClient } from "@supabase/supabase-js"
import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { parseArgs } from "node:util"
import { decodeCsv, parseCsv } from "../src/lib/csv.ts"
import { languageCode } from "../src/lib/languages.ts"

const { values: a } = parseArgs({ options: { csv: { type: "string" }, org: { type: "string" }, sample: { type: "string" }, write: { type: "boolean" }, "setup-only": { type: "boolean" }, out: { type: "string" } } })
if (!a.csv || !a.org) throw new Error("--csv and --org are required")
const out = a.out ?? "import-report"
mkdirSync(out, { recursive: true })

const env = Object.fromEntries(readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^"|"$/g, "")]))
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } })

const TODAY = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })
const NOW = new Date().toISOString()
const FIELD = "odoo_ids"
// Odoo category → roots type. Fees per quarter (Odoo stores per month).
const TYPES = {
  Trial: { fee_cents: 0, interval: "none" },
  DJ: { fee_cents: 0, interval: "none" },
  Regular: { fee_cents: 3000, interval: "quarter" },
  Supporter: { fee_cents: 4500, interval: "quarter", fee_is_minimum: true },
  Resident: { fee_cents: 0, interval: "none", self_service: false },
  "Founding Member": { fee_cents: 0, interval: "none", self_service: false },
}
const PAY = { "SEPA Direct Debit": "sepa", "Bank Transfer": "transfer", Cash: "cash", SumUp: "other" }
const PARTICLES = new Set(["von", "van", "de", "der", "den", "del", "della", "da", "di", "du", "zu", "la", "le", "ten", "ter", "dos", "das"])

// ---------- read ----------
const [head, ...body] = parseCsv(decodeCsv(readFileSync(a.csv))).filter((r) => r.some((c) => c.trim()))
const all = body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])))
const flags = [] // { id, what } for the review file
const flag = (r, what) => flags.push({ id: r["Membership ID"], name: r["Full Name"], what })

let rows = all.filter((r) => r["Membership ID Used More Than Once"] !== "True")
if (a.sample) rows = pickSample(rows, Number(a.sample))

// ---------- map ----------
const endOfMonth = (ym) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10)
const berlinDay = (iso) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })
const odooTime = (v) => (/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(v) ? `${v.replace(" ", "T")}Z` : null) // Odoo stores UTC

function splitName(full) {
  let s = full.replace(/\s+/g, " ").trim()
  if (s && s === s.toLowerCase()) s = s.replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase())
  const w = s.split(" ")
  if (w.length === 1) return { first_name: s.slice(0, 100), last_name: null }
  const p = w.findIndex((x, i) => i > 0 && PARTICLES.has(x.toLowerCase()))
  const at = p > 0 ? p : w.length - 1
  return { first_name: w.slice(0, at).join(" ").slice(0, 100), last_name: w.slice(at).join(" ").slice(0, 100) }
}

// "Musterstr. 12, Berlin  10999" (Odoo's shape); a value without a digit is the contact's name, not an address.
function address(raw, r) {
  if (!raw || !/\d/.test(raw)) return {}
  const m = /^(.+?\d+\s*[a-zA-Z]?)\s*,\s*([^,\d]+?)\s+(\d{5})$/.exec(raw)
  if (m) return { street: m[1].trim(), city: m[2].trim(), postal_code: m[3], country: "DE" }
  flag(r, "Adresse nicht zerlegt, steht ganz in Straße")
  return { street: raw.slice(0, 200) }
}

// The Odoo consent block in Notes ("Event Newsletter * : No // Nein") → unsubscribed; the rest is a real note.
function notes(raw) {
  const block = /<p>Weitere Informationen:.*?<\/p>/s.exec(raw)?.[0] ?? ""
  const newsletterNo = /Event Newsletter[^:]*:\s*No/i.test(block)
  const rest = raw.replace(block, "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").trim()
  return { newsletterNo, note: rest }
}

const visits = (v) => ({ "1st visit": 1, "2nd visit": 2, "3rd visit": 3, "4th visit": 4 })[v] ?? 0

function typeOf(r) {
  if (r["Membership Type"] === "Trial") return "Trial"
  if (r["Membership Type"] === "Full") return TYPES[r["Member Category"]] ? r["Member Category"] : "Regular"
  return null
}

function mapRow(r) {
  const id = r["Membership ID"]
  const created = odooTime(r["Record Created On"]) ?? odooTime(r["Recorded Event Check-In"])
  const n = notes(r.Notes)
  const lang = languageCode(r.Language)
  const bday = /^\d{4}-\d\d-\d\d$/.test(r["Date of Birth"]) ? r["Date of Birth"] : null
  if (r["Date of Birth"] && !bday) flag(r, "Geburtsdatum unlesbar")
  const contact = {
    ...splitName(r["Full Name"]),
    email: r.Email.toLowerCase() || null,
    ...address(r.Address, r),
    birthday: bday,
    language: lang ?? null,
    ...(n.newsletterNo && { unsubscribed_at: NOW }),
  }
  const type = typeOf(r)
  if (!type) return { r, contact, old: oldIds(r), membership: null, note: n.note }
  const def = TYPES[type]
  let starts = created ? berlinDay(created) : TODAY
  if (!created) flag(r, "Kein Erstelldatum: Beginn = heute")
  const status = r["Membership Status"]
  let ends = null
  if (r["Membership End Month"] && r["Unlimited Membership"] !== "True") ends = endOfMonth(r["Membership End Month"])
  if ((status === "Expired" || status === "Cancelled") && !ends) {
    ends = new Date(Date.now() - 864e5).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })
    flag(r, `${status} ohne End-Monat: Ende = gestern`)
  }
  if (ends && ends < starts) starts = ends.slice(0, 8) + "01"
  if (status === "Confirmed") flag(r, "Confirmed (erste Zahlung offen): als laufend importiert")
  if (status === "Paused") flag(r, "Paused: Pause ab heute, ohne Ende")
  // Fee: only when it differs from the type's (0 = exempt); per quarter.
  const monthly = r["Monthly Membership Fee"] === "" ? null : Number(r["Monthly Membership Fee"])
  // ponytail: 75 "per month" (7 people) is taken as 75 per quarter until Coppi says otherwise
  const quarter = monthly == null || Number.isNaN(monthly) ? null : monthly === 75 ? 7500 : Math.round(monthly * 300)
  const ownFee = quarter != null && quarter !== def.fee_cents ? quarter : null
  if (monthly != null && (monthly >= 50 || !Number.isInteger(monthly))) flag(r, `Auffälliger Monatsbeitrag ${monthly} €`)
  const bank = [r["Banking Institution"] && r["Banking Institution"] !== "//" && `Bank: ${r["Banking Institution"]}`, r["Bank Details"] && `Bankdaten: ${r["Bank Details"]}`, r["Last Payment"] && r["Last Payment"] !== "//" && `Letzte Zahlung (Odoo): ${r["Last Payment"]}`]
  const note = [n.note, ...bank].filter(Boolean).join("\n").slice(0, 2000) || null
  const holder = r["Bank Account Holder"] && r["Bank Account Holder"] !== "//" ? r["Bank Account Holder"].slice(0, 70) : null
  const membership = {
    type,
    member_no: id.replace(/^[A-Za-z]+/, ""),
    starts_on: starts,
    ends_on: ends,
    fee_cents: ownFee,
    fee_interval: ownFee != null && def.interval === "none" ? "quarter" : null,
    payment_method: PAY[r["Payment Method"]] ?? null,
    paused_from: status === "Paused" ? TODAY : null,
    account_holder: holder,
    note,
    meta: { source: "odoo", odoo_id: id, ...(type === "Trial" && visits(r["Visit Status"]) && { visits_before: visits(r["Visit Status"]) }) },
  }
  const overdue = r["Payment Status"] === "Overdue" ? (ownFee ?? def.fee_cents) : 0
  if (r["Payment Status"] === "Overdue" && !overdue) flag(r, "Overdue, aber Beitrag 0: kein Rückstand angelegt")
  return { r, contact, old: oldIds(r), membership, overdue }
}
const oldIds = (r) => [r["Membership ID"], ...r["Former Membership IDs"].split("|").map((x) => x.trim())].filter(Boolean)

let mapped = rows.map(mapRow)

// ---------- one email = one person ----------
const rank = (m) => [m.membership ? (m.membership.type === "Trial" ? 1 : 2) : 0, m.membership?.starts_on ?? ""]
const groups = new Map()
for (const m of mapped) {
  const k = m.contact.email ?? Symbol()
  groups.set(k, [...(groups.get(k) ?? []), m])
}
let merged = 0
mapped = [...groups.values()].map((g) => {
  if (g.length === 1) return g[0]
  merged += g.length - 1
  const [main, ...rest] = g.sort((x, y) => (rank(y)[0] - rank(x)[0]) || rank(y)[1].localeCompare(rank(x)[1]))
  main.old = [...new Set([...main.old, ...rest.flatMap((x) => x.old)])]
  for (const x of rest) for (const k of ["birthday", "street", "postal_code", "city", "country", "language"]) main.contact[k] ??= x.contact[k]
  if (main.membership) main.membership.note = [main.membership.note, ...rest.map((x) => x.membership?.note)].filter(Boolean).join("\n").slice(0, 2000) || null
  flag(main.r, `Zusammengeführt mit ${rest.map((x) => x.r["Membership ID"]).join(", ")} (gleiche E-Mail)`)
  return main
})
// The current number (without TA/TB) must be unique: a clash keeps its prefix.
const seenNo = new Map()
for (const m of mapped) {
  if (!m.membership) continue
  const no = m.membership.member_no
  if (seenNo.has(no)) {
    m.membership.member_no = m.r["Membership ID"]
    flag(m.r, `Nummer ${no} doppelt (auch ${seenNo.get(no)}): behält ${m.r["Membership ID"]}`)
  } else seenNo.set(no, m.r["Membership ID"])
}

// ---------- the target org ----------
const { data: org } = await db.from("orgs").select("id, name").eq("slug", a.org).single()
const { data: types } = await db.from("membership_types").select("id, name").eq("org_id", org.id)
const existing = new Map()
const emails = mapped.map((m) => m.contact.email).filter(Boolean)
for (let i = 0; i < emails.length; i += 300) {
  const { data } = await db.from("contacts").select("id, email, custom, memberships(id, member_no, deleted_at)").eq("org_id", org.id).is("deleted_at", null).in("email", emails.slice(i, i + 300))
  for (const c of data ?? []) existing.set(c.email, c)
}
const typeId = (name) => types.find((t) => t.name === name)?.id ?? (name === "Regular" ? types.find((t) => t.name === "Full")?.id : undefined)

// ---------- report ----------
const count = (f) => mapped.filter(f).length
const report = {
  org: org.name,
  csv_rows: all.length,
  skipped_shared_id: all.length - all.filter((r) => r["Membership ID Used More Than Once"] !== "True").length,
  rows_used: rows.length,
  merged_by_email: merged,
  people: mapped.length,
  already_in_org: count((m) => m.contact.email && existing.has(m.contact.email)),
  of_those_with_membership: count((m) => existing.get(m.contact.email)?.memberships?.some((x) => !x.deleted_at)),
  memberships: Object.fromEntries(Object.keys(TYPES).map((t) => [t, count((m) => m.membership?.type === t)])),
  contact_only: count((m) => !m.membership),
  running: count((m) => m.membership && (!m.membership.ends_on || m.membership.ends_on >= TODAY)),
  ended: count((m) => m.membership?.ends_on && m.membership.ends_on < TODAY),
  own_fee: count((m) => m.membership?.fee_cents != null),
  payment_methods: Object.fromEntries(Object.values(PAY).map((p) => [p, count((m) => m.membership?.payment_method === p)])),
  overdue_dues: count((m) => m.overdue > 0),
  visits_before: [1, 2, 3, 4].map((v) => `${v}: ${count((m) => m.membership?.meta.visits_before === v)}`).join(", "),
  unsubscribed: count((m) => m.contact.unsubscribed_at),
  language: Object.entries(Object.groupBy(mapped, (m) => m.contact.language ?? "–")).map(([k, v]) => `${k}: ${v.length}`).join(", "),
  address_parsed: count((m) => m.contact.postal_code),
  birthday: count((m) => m.contact.birthday),
  one_word_names: count((m) => !m.contact.last_name),
  with_old_numbers: count((m) => m.old.length > 1),
  missing_types: Object.keys(TYPES).filter((t) => !typeId(t)),
  flags: Object.entries(Object.groupBy(flags, (f) => f.what.replace(/\d[\d.,]*|TA\w+|TB\w+|\(auch .*\)|mit .*\(/g, "…"))).map(([k, v]) => `${v.length}× ${k}`),
}
console.log(JSON.stringify(report, null, 2))
// Checks from the handover: a leading zero, a split name, several former IDs, a birth date, a trial visit status.
const pick = (f) => mapped.find(f)
const checks = {
  leading_zero: pick((m) => m.membership?.member_no.startsWith("0") && m.membership.type !== "Trial"),
  split_name: pick((m) => m.contact.last_name && m.r["Full Name"].split(" ").length > 2),
  former_ids: pick((m) => m.old.length > 2),
  birthday: pick((m) => m.contact.birthday),
  trial_visits: pick((m) => m.membership?.meta.visits_before >= 3),
}
const show = (m) => m && { odoo: { id: m.r["Membership ID"], name: m.r["Full Name"], former: m.r["Former Membership IDs"], dob: m.r["Date of Birth"], visit: m.r["Visit Status"] }, roots: { contact: m.contact, membership: m.membership, odoo_ids: m.old.join(" | ") } }
writeFileSync(`${out}/checks.json`, JSON.stringify(Object.fromEntries(Object.entries(checks).map(([k, m]) => [k, show(m)])), null, 2))
writeFileSync(`${out}/flags.csv`, ["id;name;what", ...flags.map((f) => [f.id, f.name, f.what].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(";"))].join("\n"))
writeFileSync(`${out}/sepa-without-iban.csv`, ["id;name;email", ...mapped.filter((m) => m.membership?.payment_method === "sepa").map((m) => [m.membership.member_no, m.r["Full Name"], m.contact.email ?? ""].join(";"))].join("\n"))
console.log(`review files in ${out}/`)

if (a["setup-only"]) {
  await setup()
  console.log("setup done")
  process.exit(0)
}
if (!a.write) process.exit(0)

// ---------- write ----------
await setup()
const { data: types2 } = await db.from("membership_types").select("id, name").eq("org_id", org.id)
const tid = (n) => types2.find((t) => t.name === n).id
// ≥ 2 rows per statement: a single-row insert would emit per-row events (welcome mails).
const chunks = (list, size = 500) => {
  const c = []
  for (let i = 0; i < list.length; i += size) c.push(list.slice(i, i + size))
  if (c.length > 1 && c.at(-1).length === 1) c.at(-2).push(c.pop()[0])
  return c
}
async function insert(table, list, select = "id", single = false) {
  if (list.length === 1 && !single) throw new Error(`${table}: a single row would emit per-row events; import at least two`)
  const res = []
  for (const c of chunks(list)) {
    const { data, error } = await db.from(table).insert(c).select(select)
    if (error) throw new Error(`${table}: ${error.message}`)
    res.push(...data)
  }
  return res
}

const fresh = mapped.filter((m) => !(m.contact.email && existing.has(m.contact.email)))
const made = await insert("contacts", fresh.map((m) => ({ org_id: org.id, ...m.contact, custom: { [FIELD]: m.old.join(" | ") } })))
fresh.forEach((m, i) => (m.contactId = made[i].id))
// People already in roots: add the old numbers, fill empty fields, keep their roots membership.
for (const m of mapped.filter((m) => m.contact.email && existing.has(m.contact.email))) {
  const c = existing.get(m.contact.email)
  m.contactId = c.id
  const { data: cur } = await db.from("contacts").select("*").eq("id", c.id).single()
  const patch = { custom: { ...cur.custom, [FIELD]: m.old.join(" | ") } }
  for (const [k, v] of Object.entries(m.contact)) if (v != null && cur[k] == null && k !== "created_at") patch[k] = v
  const { error } = await db.from("contacts").update(patch).eq("id", c.id)
  if (error) throw new Error(`update contact: ${error.message}`)
  if (c.memberships?.some((x) => !x.deleted_at)) m.membership = null
}
const withM = mapped.filter((m) => m.membership)
// `number` (internal order, mandate refs) must be given: without it the DB trigger replaces member_no with a new one.
const { data: top } = await db.from("memberships").select("number").eq("org_id", org.id).not("number", "is", null).order("number", { ascending: false }).limit(1)
const first = (top?.[0]?.number ?? 0) + 1
const ms = await insert("memberships", withM.map((m, i) => { const { type, ...rest } = m.membership; return { org_id: org.id, contact_id: m.contactId, type_id: tid(type), number: first + i, ...rest } }))
withM.forEach((m, i) => (m.membershipId = ms[i].id))
const dues = withM.filter((m) => m.overdue > 0).map((m) => ({ org_id: org.id, membership_id: m.membershipId, kind: "fee", period_start: "2026-10-01", amount_cents: m.overdue, due_on: "2026-10-15", status: "open", description: "Rückstand aus Odoo (Q4 2026)" }))
if (dues.length) await insert("member_dues", dues, "id", true) // dues emit no events
console.log(JSON.stringify({ contacts_created: made.length, contacts_updated: mapped.length - fresh.length, memberships: ms.length, dues: dues.length }))

async function setup() {
  // "Full" becomes "Regular"; missing types are created as copies of Regular (or the org's first type) with this
  // import's prices; the field "Odoo-IDs" on contacts.
  const full = types.find((t) => t.name === "Full")
  if (full && !types.some((t) => t.name === "Regular")) await must(db.from("membership_types").update({ name: "Regular" }).eq("id", full.id))
  const { data: now } = await db.from("membership_types").select("*").eq("org_id", org.id)
  const base = now.find((t) => t.name === "Regular") ?? now[0]
  const extra = { Trial: { visit_limit: 4 }, DJ: { additional: true, term_months: 6, self_service: false } }
  for (const [name, def] of Object.entries(TYPES)) {
    if (now.some((t) => t.name === name)) continue
    const { id, created_at, updated_at, created_by, updated_by, ...copy } = base
    await must(db.from("membership_types").insert({ ...copy, name, fee_cents: def.fee_cents, interval: def.interval, fee_is_minimum: !!def.fee_is_minimum, self_service: def.self_service ?? true, visit_limit: null, additional: false, term_months: null, ...extra[name] }))
  }
  const { data: f } = await db.from("custom_fields").select("id").eq("org_id", org.id).eq("entity", "contacts").eq("key", FIELD).maybeSingle()
  if (!f) await must(db.from("custom_fields").insert({ org_id: org.id, entity: "contacts", key: FIELD, label: "Odoo-IDs", type: "text" }))
}
async function must(q) {
  const { error } = await q
  if (error) throw new Error(error.message)
}

// A test sample that covers the handover's checks: leading zero, multi-part name, former IDs, birth date, trial visits, merges.
function pickSample(list, n) {
  const want = [
    (r) => r["Membership Type"] === "Full" && r["Membership ID"].startsWith("0"),
    (r) => r["Full Name"].split(" ").length > 2,
    (r) => r["Former Membership IDs"].includes("|"),
    (r) => r["Former Membership IDs"],
    (r) => r["Date of Birth"],
    (r) => r["Membership Type"] === "Trial" && r["Visit Status"] === "4th visit",
    (r) => r["Membership Type"] === "Trial" && r["Visit Status"] === "2nd visit",
    (r) => r["Membership Type"] === "Trial" && r["Membership ID"].startsWith("TB"),
    (r) => r["Member Category"] === "DJ" && r["Membership Status"] === "Active",
    (r) => r["Member Category"] === "DJ" && r["Membership Status"] === "Expired",
    (r) => r["Member Category"] === "Supporter",
    (r) => r["Member Category"] === "Resident",
    (r) => r["Member Category"] === "Founding Member",
    (r) => r["Payment Status"] === "Overdue",
    (r) => r["Membership Status"] === "Cancelled",
    (r) => /\d{5}$/.test(r.Address),
    (r) => /Event Newsletter[^:]*:\s*No/.test(r.Notes),
  ]
  const picked = new Set(want.map((f) => list.find(f)).filter(Boolean))
  // a pair with the same email (merge)
  const byMail = Object.groupBy(list.filter((r) => r.Email), (r) => r.Email.toLowerCase())
  Object.values(byMail).find((g) => g.length > 1)?.forEach((r) => picked.add(r))
  for (const r of list) if (picked.size < n) picked.add(r)
  return [...picked]
}
