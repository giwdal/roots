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
const YESTERDAY = new Date(Date.now() - 864e5).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })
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
  let s = full.replace(/\(.*?\)/g, " ").replace(/\s+/g, " ").trim() // "(p)", "(Cr)" = Odoo markers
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
  // The DB's own check; an address it would reject is left out and listed.
  let email = r.Email.toLowerCase() || null
  if (email && !(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && email.length <= 320)) {
    flag(r, `E-Mail ungültig, ohne E-Mail importiert: ${email}`)
    email = null
  }
  const contact = {
    ...splitName(r["Full Name"]),
    email,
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
    ends = YESTERDAY
    flag(r, `${status} ohne End-Monat: Ende = gestern`)
  }
  if (ends && ends < starts) starts = ends.slice(0, 8) + "01"
  if (status === "Confirmed") flag(r, "Confirmed (erste Zahlung offen): als laufend importiert")
  if (status === "Paused") flag(r, "Paused: Pause ab heute, ohne Ende")
  // Fee: only when it differs from the type's (0 = exempt); per quarter.
  const monthly = r["Monthly Membership Fee"] === "" ? null : Number(r["Monthly Membership Fee"])
  const quarter = monthly == null || Number.isNaN(monthly) ? null : Math.round(monthly * 300)
  const ownFee = monthly === 75 ? 7500 : quarter != null && quarter !== def.fee_cents ? quarter : null
  const bank = [r["Banking Institution"] && r["Banking Institution"] !== "//" && `Bank: ${r["Banking Institution"]}`, r["Bank Details"] && `Bankdaten: ${r["Bank Details"]}`, r["Last Payment"] && r["Last Payment"] !== "//" && `Letzte Zahlung (Odoo): ${r["Last Payment"]}`]
  const note = [n.note, ...bank].filter(Boolean).join("\n").slice(0, 2000) || null
  const holder = r["Bank Account Holder"] && r["Bank Account Holder"] !== "//" ? r["Bank Account Holder"].slice(0, 70) : null
  const membership = {
    type,
    member_no: id.replace(/^[A-Za-z]+/, ""),
    starts_on: starts,
    ends_on: ends,
    fee_cents: ownFee,
    // 75 €/month = studio rent, paid monthly by transfer (Coppi, 24 Dec): kept monthly
    fee_interval: monthly === 75 ? "month" : ownFee != null && def.interval === "none" ? "quarter" : null,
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

// ---------- one person = one contact ----------
// Rows sharing an email are one person only when the names fit (Odoo kept a new row for "Trial → Full" and for
// re-registrations, often with typos); friends signed up with one address stay separate people.
const norm = (s) => s.toLowerCase().replace(/ø/g, "o").replace(/æ/g, "ae").replace(/ß/g, "ss").normalize("NFD").replace(/\p{M}/gu, "").replace(/\(.*?\)/g, " ").split(/[^a-z]+/).filter(Boolean)
function lev(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]
}
const similar = (x, y) => x === y || (Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x))) || (Math.min(x.length, y.length) >= 4 && lev(x, y) <= (Math.min(x.length, y.length) >= 6 ? 2 : 1))
// Any similar name part, except that only the last names matching (siblings) needs the same first initial too.
function samePerson(a, b) {
  const A = norm(a), B = norm(b)
  if (!A.length || !B.length) return false
  if (A.length === 1 || B.length === 1) return A.some((x) => B.some((y) => similar(x, y)))
  if (A.some((x, i) => B.some((y, j) => !(i === A.length - 1 && j === B.length - 1) && similar(x, y)))) return true
  return similar(A.at(-1), B.at(-1)) && A[0][0] === B[0][0]
}
const rank = (m) => [m.membership ? (m.membership.type === "Trial" ? 1 : 2) : 0, m.membership?.starts_on ?? ""]
const byRank = (x, y) => rank(y)[0] - rank(x)[0] || rank(y)[1].localeCompare(rank(x)[1])
// Pairs the name check can't see but Coppi confirmed as one person (Membership IDs).
const SAME = [["TA4612", "TA4212"]]
const byMail = new Map()
for (const m of mapped) {
  const k = m.contact.email ?? Symbol()
  byMail.set(k, [...(byMail.get(k) ?? []), m])
}
const people = []
let merged = 0
for (const g of byMail.values()) {
  const clusters = []
  for (const m of g.sort(byRank)) {
    const c = clusters.find((c) => c.some((x) => samePerson(x.r["Full Name"], m.r["Full Name"]) || SAME.some((ids) => ids.includes(x.r["Membership ID"]) && ids.includes(m.r["Membership ID"]))))
    if (c) c.push(m)
    else clusters.push([m])
  }
  clusters.forEach((rows, n) => {
    const [main, ...rest] = rows
    // The fullest spelling of the name (first and last name, not just one of them).
    const named = rows.reduce((x, y) => (norm(y.r["Full Name"]).join("").length > norm(x.r["Full Name"]).join("").length ? y : x))
    const contact = { ...main.contact, first_name: named.contact.first_name, last_name: named.contact.last_name }
    for (const x of rest) for (const k of ["birthday", "street", "postal_code", "city", "country", "language", "unsubscribed_at"]) contact[k] ??= x.contact[k]
    if (rest.length) {
      merged += rest.length
      flag(main.r, `Zusammengeführt mit ${rest.map((x) => `${x.r["Membership ID"]} (${x.r["Full Name"]})`).join(", ")}`)
    }
    if (n > 0) {
      // roots allows an email once per org: the person ranked first keeps it.
      contact.email = null
      for (const x of rows) if (x.membership) x.membership.note = [`E-Mail in Odoo: ${main.contact.email} (geteilt mit ${clusters[0][0].r["Full Name"]})`, x.membership.note].filter(Boolean).join("\n")
      flag(main.r, `E-Mail geteilt mit ${clusters[0][0].r["Full Name"]}: ohne E-Mail importiert`)
    }
    // Several memberships of one person: the DB allows no overlap (only DJ, an additional type, next to a normal
    // one), so an earlier one ends the day before the next starts. Same start day (Odoo's bulk date): the earlier
    // one (Trial before Full) becomes that one day before.
    for (const dj of [true, false]) {
      const ms = rows.filter((x) => x.membership && (x.membership.type === "DJ") === dj).sort((x, y) => x.membership.starts_on.localeCompare(y.membership.starts_on) || byRank(y, x))
      ms.forEach((x, i) => {
        const next = ms[i + 1]?.membership
        const m = x.membership
        if (!next || (m.ends_on && m.ends_on < next.starts_on)) return
        m.ends_on = new Date(Date.parse(next.starts_on) - 864e5).toISOString().slice(0, 10)
        if (m.ends_on < m.starts_on) m.starts_on = m.ends_on
      })
    }
    people.push({ r: main.r, contact, old: [...new Set(rows.flatMap((x) => x.old))], rows })
  })
}
const allRows = people.flatMap((p) => p.rows)
// Self-check: what the DB's overlap guard would reject must not reach it (a failed insert leaves half an import).
for (const p of people)
  for (const dj of [true, false]) {
    const ms = p.rows.map((x) => x.membership).filter((m) => m && (m.type === "DJ") === dj).sort((x, y) => x.starts_on.localeCompare(y.starts_on))
    ms.forEach((m, i) => {
      if (m.ends_on && m.ends_on < m.starts_on) throw new Error(`ends before start: ${m.member_no}`)
      if (ms[i + 1] && !(m.ends_on && m.ends_on < ms[i + 1].starts_on)) throw new Error(`overlap: ${m.member_no} / ${ms[i + 1].member_no}`)
    })
  }
// One person = one member number, as in roots: all their memberships carry the number of the current one (the
// first row: Full before Trial, newest first); the others stay findable through "Odoo-IDs". The number (without
// TA/TB) must be unique: a clash keeps its prefix.
const seenNo = new Map()
for (const p of people) {
  const main = p.rows.find((m) => m.membership)
  if (!main) continue
  let no = main.membership.member_no
  if (seenNo.has(no)) {
    flag(main.r, `Nummer ${no} doppelt (auch ${seenNo.get(no)}): behält ${main.r["Membership ID"]}`)
    no = main.r["Membership ID"]
  } else seenNo.set(no, main.r["Membership ID"])
  for (const m of p.rows) if (m.membership) m.membership.member_no = no
}

// ---------- the target org ----------
const { data: org } = await db.from("orgs").select("id, name").eq("slug", a.org).single()
const { data: types } = await db.from("membership_types").select("id, name").eq("org_id", org.id)
const existing = new Map()
const emails = people.map((p) => p.contact.email).filter(Boolean)
for (let i = 0; i < emails.length; i += 300) {
  const { data } = await db.from("contacts").select("id, email, custom, memberships(id, member_no, deleted_at)").eq("org_id", org.id).is("deleted_at", null).in("email", emails.slice(i, i + 300))
  for (const c of data ?? []) existing.set(c.email, c)
}
const typeId = (name) => types.find((t) => t.name === name)?.id ?? (name === "Regular" ? types.find((t) => t.name === "Full")?.id : undefined)

// ---------- report ----------
const count = (f) => allRows.filter(f).length
const countP = (f) => people.filter(f).length
const report = {
  org: org.name,
  csv_rows: all.length,
  skipped_shared_id: all.length - all.filter((r) => r["Membership ID Used More Than Once"] !== "True").length,
  rows_used: rows.length,
  merged_same_person: merged,
  shared_email_no_email: countP((p) => p.r.Email && !p.contact.email),
  people: people.length,
  people_with_several_memberships: countP((p) => p.rows.filter((x) => x.membership).length > 1),
  already_in_org: countP((p) => p.contact.email && existing.has(p.contact.email)),
  of_those_with_membership: countP((p) => existing.get(p.contact.email)?.memberships?.some((x) => !x.deleted_at)),
  memberships: Object.fromEntries(Object.keys(TYPES).map((t) => [t, count((m) => m.membership?.type === t)])),
  contact_only: countP((p) => !p.rows.some((x) => x.membership)),
  trials_used_up: count((m) => m.membership?.type === "Trial" && m.membership.meta.visits_before >= 4),
  running: count((m) => m.membership && (!m.membership.ends_on || m.membership.ends_on >= TODAY)),
  ended: count((m) => m.membership?.ends_on && m.membership.ends_on < TODAY),
  own_fee: count((m) => m.membership?.fee_cents != null),
  payment_methods: Object.fromEntries(Object.values(PAY).map((p) => [p, count((m) => m.membership?.payment_method === p)])),
  overdue_dues: count((m) => m.overdue > 0),
  visits_before: [1, 2, 3, 4].map((v) => `${v}: ${count((m) => m.membership?.meta.visits_before === v)}`).join(", "),
  unsubscribed: countP((p) => p.contact.unsubscribed_at),
  language: Object.entries(Object.groupBy(people, (p) => p.contact.language ?? "–")).map(([k, v]) => `${k}: ${v.length}`).join(", "),
  address_parsed: countP((p) => p.contact.postal_code),
  birthday: countP((p) => p.contact.birthday),
  one_word_names: countP((p) => !p.contact.last_name),
  with_old_numbers: countP((p) => p.old.length > 1),
  missing_types: Object.keys(TYPES).filter((t) => !typeId(t)),
  flags: Object.entries(Object.groupBy(flags, (f) => f.what.replace(/^(Zusammengeführt|E-Mail geteilt|E-Mail ungültig|Nummer).*/, "$1 …"))).map(([k, v]) => `${v.length}× ${k}`),
}
console.log(JSON.stringify(report, null, 2))
// Checks from the handover: a leading zero, a split name, several former IDs, a birth date, a trial visit status.
const pick = (f) => people.find(f)
const checks = {
  leading_zero: pick((p) => p.rows.some((m) => m.membership?.member_no.startsWith("0") && m.membership.type !== "Trial")),
  split_name: pick((p) => p.contact.last_name && p.r["Full Name"].split(" ").length > 2),
  former_ids: pick((p) => p.old.length > 2),
  birthday: pick((p) => p.contact.birthday),
  trial_visits: pick((p) => p.rows.some((m) => m.membership?.meta.visits_before === 3)),
  trial_then_full: pick((p) => p.rows.some((m) => m.membership?.type === "Trial") && p.rows.some((m) => m.membership?.type === "Regular")),
}
const show = (p) => p && { odoo: p.rows.map((m) => ({ id: m.r["Membership ID"], name: m.r["Full Name"], former: m.r["Former Membership IDs"], dob: m.r["Date of Birth"], visit: m.r["Visit Status"] })), roots: { contact: p.contact, memberships: p.rows.map((m) => m.membership), odoo_ids: p.old.join(" | ") } }
writeFileSync(`${out}/checks.json`, JSON.stringify(Object.fromEntries(Object.entries(checks).map(([k, m]) => [k, show(m)])), null, 2))
writeFileSync(`${out}/flags.csv`, ["id;name;what", ...flags.map((f) => [f.id, f.name, f.what].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(";"))].join("\n"))
writeFileSync(`${out}/sepa-without-iban.csv`, ["id;name;email", ...people.flatMap((p) => p.rows.filter((m) => m.membership?.payment_method === "sepa").map((m) => [m.membership.member_no, m.r["Full Name"], p.contact.email ?? ""].join(";")))].join("\n"))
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

const fresh = people.filter((p) => !(p.contact.email && existing.has(p.contact.email)))
const made = await insert("contacts", fresh.map((p) => ({ org_id: org.id, ...p.contact, custom: { [FIELD]: p.old.join(" | ") } })))
fresh.forEach((p, i) => (p.contactId = made[i].id))
// People already in roots: add the Odoo IDs, fill empty fields, keep their roots membership (no Odoo ones then).
for (const p of people.filter((p) => p.contact.email && existing.has(p.contact.email))) {
  const c = existing.get(p.contact.email)
  p.contactId = c.id
  const { data: cur } = await db.from("contacts").select("*").eq("id", c.id).single()
  const patch = { custom: { ...cur.custom, [FIELD]: p.old.join(" | ") } }
  for (const [k, v] of Object.entries(p.contact)) if (v != null && cur[k] == null) patch[k] = v
  const { error } = await db.from("contacts").update(patch).eq("id", c.id)
  if (error) throw new Error(`update contact: ${error.message}`)
  if (c.memberships?.some((x) => !x.deleted_at)) p.rows.forEach((m) => (m.membership = null))
}
const withM = people.filter((p) => p.rows.some((m) => m.membership)).flatMap((p, n) => p.rows.filter((m) => m.membership).map((m) => ({ ...m, contactId: p.contactId, n })))
// `number` (internal order, mandate refs; one per person) must be given: without it the DB trigger replaces member_no.
const { data: top } = await db.from("memberships").select("number").eq("org_id", org.id).not("number", "is", null).order("number", { ascending: false }).limit(1)
const first = (top?.[0]?.number ?? 0) + 1
const ms = await insert("memberships", withM.map((m, i) => { const { type, ...rest } = m.membership; return { org_id: org.id, contact_id: m.contactId, type_id: tid(type), number: first + m.n, ...rest } }))
withM.forEach((m, i) => (m.membershipId = ms[i].id))
const dues = withM.filter((m) => m.overdue > 0).map((m) => ({ org_id: org.id, membership_id: m.membershipId, kind: "fee", period_start: "2026-10-01", amount_cents: m.overdue, due_on: "2026-10-15", status: "open", description: "Rückstand aus Odoo (Q4 2026)" }))
if (dues.length) await insert("member_dues", dues, "id", true) // dues emit no events
console.log(JSON.stringify({ contacts_created: made.length, contacts_updated: people.length - fresh.length, memberships: ms.length, dues: dues.length }))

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
  // rows sharing an email
  const byMail = Object.groupBy(list.filter((r) => r.Email), (r) => r.Email.toLowerCase())
  const dup = Object.values(byMail).filter((g) => g.length > 1)
  // one Trial → Full, one group of several people, one of three rows
  for (const g of [dup.find((g) => g.some((r) => r["Membership Type"] === "Full")), dup.find((g) => g.length > 3), dup.find((g) => g.length === 3)]) g?.forEach((r) => picked.add(r))
  for (const r of list) if (picked.size < n) picked.add(r)
  return [...picked]
}
