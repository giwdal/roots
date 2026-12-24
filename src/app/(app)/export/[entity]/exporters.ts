import { contactName, CONTACT_FIELDS } from "@/app/(app)/contacts/fields"
import { CONTACT_SEARCH } from "@/contacts/search"
import { notOver } from "@/rentals/fields"
import type { getT } from "@/i18n/server"
import type { getContext } from "@/lib/context"
import { loadFields } from "@/lib/custom-fields"
import type { Table } from "@/lib/export"
import { MEMBER_FIELDS } from "@/members/fields"
import { bankOf } from "@/members/server"

const BANK_KEYS = ["membership.account_holder", "membership.iban", "membership.bic"]
import { monthOf } from "@/lib/time"
import { minutes } from "@/shifts/time"
import { payrollMonth } from "@/hr/server"
import { matchWords } from "@/lib/search-words"

type Ctx = Awaited<ReturnType<typeof getContext>>
type T = Awaited<ReturnType<typeof getT>>
type Exporter = { perm: string; module: string; name: string; load: (ctx: Ctx, t: T, sp: URLSearchParams) => Promise<Table> }

const MAX = 50_000
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })
const clean = (q: string | null) => q?.replace(/[%,()*]/g, "").trim() || ""
// Pages of 1000 (PostgREST's max per request) until done.
async function all<R>(page: (from: number, to: number) => PromiseLike<{ data: R[] | null }>) {
  const out: R[] = []
  for (let from = 0; from < MAX; from += 1000) {
    const { data } = await page(from, from + 999)
    out.push(...(data ?? []))
    if ((data?.length ?? 0) < 1000) break
  }
  return out
}
// Rows ticked in the list (bulk bar "Exportieren": ?ids=…&ids=…) – then only those, the list's filters don't matter.
const picked = (sp: URLSearchParams) => sp.getAll("ids").filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 1000)
const label = (t: T, key: string) => (t.has(key) ? t.dynamic(key) : key)
const contactCols = CONTACT_FIELDS.map((f) => f.key)
const contactCells = (c: Record<string, unknown> | null) => contactCols.map((k) => (k === "tags" ? ((c?.tags as string[]) ?? []).join(", ") : ((c?.[k] as string) ?? "")))

// Column headers match the import's field labels, so an export can be edited and imported again.
export const EXPORTERS: Record<string, Exporter> = {
  cash_entries: {
    perm: "cashbook.view",
    module: "cashbook",
    name: "kassenbuch",
    async load(ctx, t, sp) {
      // One account and/or one month (as on the page), else everything.
      const account = /^[0-9a-f-]{36}$/.test(sp.get("account") ?? "") ? sp.get("account")! : null
      const month = /^\d{4}-\d{2}$/.test(sp.get("month") ?? "") ? sp.get("month")! : null
      const rows = await all((from, to) => {
        let q = ctx.supabase
          .from("cash_entries")
          .select("number, booked_on, amount_cents, description, category, sphere, counterparty, cash_accounts(name), reversed:reverses_id(number)")
          .eq("org_id", ctx.org.id)
          .order("booked_on")
          .order("number")
          .range(from, to)
        if (account) q = q.eq("account_id", account)
        if (month) {
          const [y, m] = month.split("-").map(Number)
          q = q.gte("booked_on", `${month}-01`).lte("booked_on", new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10))
        }
        return q
      })
      return {
        headers: [t("cashbook.number"), t("cashbook.date"), t("cashbook.account"), t("cashbook.description"), t("cashbook.category"), t("cashbook.sphere"), t("cashbook.counterparty"), t("cashbook.income"), t("cashbook.expenses"), t("cashbook.reverses")],
        rows: rows.map((e) => [
          e.number,
          e.booked_on,
          e.cash_accounts?.name ?? "",
          e.description,
          e.category,
          e.sphere ? t.dynamic(`cashbook.spheres.${e.sphere}`) : "",
          e.counterparty,
          e.amount_cents > 0 ? e.amount_cents / 100 : "",
          e.amount_cents < 0 ? -e.amount_cents / 100 : "",
          (e.reversed as { number: string | null } | null)?.number ?? "",
        ]),
      }
    },
  },
  documents: {
    perm: "invoices.view",
    module: "invoices",
    name: "rechnungen",
    async load(ctx, t, sp) {
      // Same filters as Rechnungen (kind, status incl. overdue, search, contact).
      const kind = ["invoice", "quote", "cancellation"].find((k) => k === sp.get("kind"))
      const status = ["draft", "sent", "paid", "accepted", "declined", "cancelled"].find((s) => s === sp.get("status"))
      const q = clean(sp.get("q"))
      const contact = /^[0-9a-f-]{36}$/.test(sp.get("contact") ?? "") ? sp.get("contact")! : null
      const rows = await all((from, to) => {
        let x = ctx.supabase
          .from("documents")
          .select("kind, status, number, recipient_name, recipient_email, issue_date, due_date, valid_until, paid_at, net_total, tax_total, gross_total")
          .eq("org_id", ctx.org.id)
          .order("created_at", { ascending: false })
          .range(from, to)
        if (kind) x = x.eq("kind", kind)
        if (status) x = x.eq("status", status)
        if (sp.get("status") === "overdue") x = x.eq("kind", "invoice").eq("status", "sent").lt("due_date", today())
        if (q) x = x.or(`number.ilike.%${q}%,recipient_name.ilike.%${q}%`)
        if (contact) x = x.eq("contact_id", contact)
        return x
      })
      return {
        headers: [t("invoices.number"), t("invoices.kind"), t("invoices.status"), t("invoices.recipient"), t("invoices.recipientEmail"), t("invoices.issueDate"), t("invoices.dueColumn"), t("invoices.paidAt"), t("invoices.net"), t("invoices.taxTotal"), t("invoices.gross")],
        rows: rows.map((d) => [
          d.number ?? "",
          t.dynamic(`invoices.kinds.${d.kind}`),
          t.dynamic(`invoices.statuses.${d.kind}.${d.status}`),
          d.recipient_name,
          d.recipient_email,
          d.issue_date,
          d.kind === "quote" ? d.valid_until : d.due_date,
          d.paid_at ? new Date(d.paid_at).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }) : "",
          d.net_total / 100,
          d.tax_total / 100,
          d.gross_total / 100,
        ]),
      }
    },
  },
  payments: {
    perm: "payments.view",
    module: "payments",
    name: "zahlungen",
    async load(ctx, t, sp) {
      // Same filters as Zahlungen (status, source, event, contact's email, search).
      const q = clean(sp.get("q"))
      const uuid = (k: string) => (/^[0-9a-f-]{36}$/.test(sp.get(k) ?? "") ? sp.get(k)! : null)
      const event = uuid("event")
      const contact = uuid("contact")
      const email = contact ? ((await ctx.supabase.from("contacts").select("email").eq("id", contact).eq("org_id", ctx.org.id).maybeSingle()).data?.email ?? "-") : null
      const rows = await all((from, to) => {
        let x = ctx.supabase
          .from("pay_orders")
          .select("created_at, paid_at, customer_name, customer_email, source_module, amount_total, application_fee, status, provider")
          .eq("org_id", ctx.org.id)
          .order("created_at", { ascending: false })
          .range(from, to)
        if (sp.get("status")) x = x.eq("status", sp.get("status")!)
        if (sp.get("source")) x = x.eq("source_module", sp.get("source")!)
        if (event) x = x.eq("source_module", "tickets").eq("source_id", event)
        if (email) x = x.ilike("customer_email", email.replace(/[%_\\]/g, "\\$&"))
        if (q) x = x.or(`customer_email.ilike.%${q}%,customer_name.ilike.%${q}%`)
        return x
      })
      const at = (iso: string | null) => (iso ? new Date(iso).toLocaleString("sv-SE", { timeZone: "Europe/Berlin" }).slice(0, 16) : "")
      return {
        headers: [t("payments.date"), t("payments.paidAt"), t("payments.customer"), t("contacts.email"), t("payments.what"), t("payments.amount"), t("payments.fee"), t("payments.status"), t("payments.provider")],
        rows: rows.map((o) => [
          at(o.created_at),
          at(o.paid_at),
          o.customer_name,
          o.customer_email,
          label(t, `payments.sources.${o.source_module}`),
          o.amount_total / 100,
          o.application_fee / 100,
          label(t, `payments.statuses.${o.status}`),
          o.provider ?? "",
        ]),
      }
    },
  },
  contacts: {
    perm: "crm.view",
    module: "crm",
    name: "contacts",
    async load(ctx, t, sp) {
      const defs = await loadFields(ctx.supabase, ctx.org.id, "contacts")
      const q = clean(sp.get("q"))
      const tag = sp.get("tag")
      const rows = await all((from, to) => {
        let query = ctx.supabase.from("contacts").select("*").eq("org_id", ctx.org.id).is("deleted_at", null).order("last_name").order("first_name").range(from, to)
        if (picked(sp).length) return query.in("id", picked(sp))
        if (q) query = matchWords(query, q, CONTACT_SEARCH)
        if (tag) query = query.contains("tags", [tag])
        return query
      })
      return {
        headers: [...CONTACT_FIELDS.map((f) => label(t, f.label)), ...defs.map((d) => d.label)],
        rows: rows.map((c) => [...contactCells(c), ...defs.map((d) => (c.custom as Record<string, string | number | boolean>)?.[d.key]?.toString() ?? "")]),
      }
    },
  },
  members: {
    perm: "members.view",
    module: "members",
    name: "members",
    async load(ctx, t, sp) {
      const now = today()
      const status = sp.get("status") ?? "active"
      const type = sp.get("type")
      const q = clean(sp.get("q"))
      const rows = await all((from, to) => {
        let query = ctx.supabase
          .from("memberships")
          .select("id, member_no, starts_on, ends_on, mandate_ref, mandate_signed_on, types:membership_types(name), contacts!inner(*)")
          .eq("org_id", ctx.org.id)
          .is("deleted_at", null)
          .order("number")
          .range(from, to)
        if (picked(sp).length) return query.in("id", picked(sp))
        if (status === "active") query = query.or(`ends_on.is.null,ends_on.gte.${now}`)
        if (status === "ended") query = query.lt("ends_on", now)
        if (type) query = query.eq("type_id", type)
        if (q) query = matchWords(query, q, CONTACT_SEARCH, { referencedTable: "contacts" })
        return query
      })
      // Bank details only for members.manage (#37); for everyone else the columns are left out.
      const bank = ctx.can("members.manage") ? await bankOf(ctx.supabase, rows.map((m) => m.id)) : null
      const fields = MEMBER_FIELDS.filter((f) => bank || !BANK_KEYS.includes(f.key))
      const memberCols = fields.map((f) => f.key)
      return {
        headers: [...CONTACT_FIELDS.map((f) => label(t, f.label)), ...fields.map((f) => label(t, f.label))],
        rows: rows.map((m) => [
          ...contactCells(m.contacts as unknown as Record<string, unknown>),
          ...memberCols.map((k) => {
            const b = bank?.get(m.id)
            return ({
              "membership.type": m.types?.name,
              "membership.starts_on": m.starts_on,
              "membership.ends_on": m.ends_on,
              "membership.number": m.member_no,
              "membership.account_holder": b?.account_holder,
              "membership.iban": b?.iban,
              "membership.bic": b?.bic,
              "membership.mandate_ref": m.mandate_ref,
              "membership.mandate_signed_on": m.mandate_signed_on,
            })[k] ?? ""
          }),
        ]),
      }
    },
  },
  dues: {
    perm: "members.view",
    module: "members",
    name: "dues",
    async load(ctx, t, sp) {
      const status = sp.get("status") ?? "open"
      const rows = await all((from, to) => {
        let query = ctx.supabase
          .from("member_dues")
          .select("description, amount_cents, due_on, status, paid_on, memberships(member_no, contacts(first_name, last_name, company, email))")
          .eq("org_id", ctx.org.id)
          .order("due_on", { ascending: false })
          .range(from, to)
        if (picked(sp).length) return query.in("id", picked(sp))
        if (status === "overdue") query = query.eq("status", "open").lt("due_on", new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }))
        else if (status === "failed") query = query.eq("status", "open").not("failed_at", "is", null)
        else if (status !== "all") query = query.eq("status", status)
        return query
      })
      return {
        headers: [t("membership.importNumber"), t("membership.name"), t("membership.levyText"), t("membership.dueOn"), t("membership.amount"), t("membership.status"), t("membership.paidOn")],
        rows: rows.map((d) => [
          d.memberships?.member_no,
          d.memberships?.contacts ? contactName(d.memberships.contacts) : "",
          d.description,
          d.due_on,
          d.amount_cents / 100,
          t.dynamic(`membership.dueStatus.${d.status}`),
          d.paid_on,
        ]),
      }
    },
  },
  submissions: {
    perm: "forms.view",
    module: "forms",
    name: "submissions",
    async load(ctx, t, sp) {
      const form = sp.get("form") ?? ""
      const rows = await all((from, to) =>
        ctx.supabase.from("form_submissions").select("created_at, status, data").eq("org_id", ctx.org.id).eq("form_id", form).order("created_at", { ascending: false }).range(from, to),
      )
      type Data = { contact?: Record<string, unknown>; custom?: Record<string, unknown>; membership?: Record<string, unknown>; consents?: { label: string; accepted: boolean }[] }
      const customKeys = [...new Set(rows.flatMap((r) => Object.keys((r.data as Data).custom ?? {})))]
      const memberKeys = [...new Set(rows.flatMap((r) => Object.keys((r.data as Data).membership ?? {})))]
      const consentLabels = [...new Set(rows.flatMap((r) => ((r.data as Data).consents ?? []).map((c) => c.label)))]
      return {
        headers: [t("forms.received"), t("forms.status"), ...CONTACT_FIELDS.filter((f) => f.key !== "tags").map((f) => label(t, f.label)), ...customKeys, ...memberKeys, ...consentLabels],
        rows: rows.map((r) => {
          const d = r.data as Data
          return [
            r.created_at.slice(0, 16).replace("T", " "),
            t.dynamic(`forms.subStatus.${r.status}`),
            ...contactCols.filter((k) => k !== "tags").map((k) => (d.contact?.[k] as string) ?? ""),
            ...customKeys.map((k) => String(d.custom?.[k] ?? "")),
            ...memberKeys.map((k) => String(d.membership?.[k] ?? "")),
            ...consentLabels.map((l) => (d.consents?.find((c) => c.label === l)?.accepted ? "✓" : "")),
          ]
        }),
      }
    },
  },
  "course-participants": {
    perm: "courses.view",
    module: "courses",
    name: "participants",
    async load(ctx, t, sp) {
      const course = sp.get("course") ?? ""
      const rows = await all((from, to) =>
        ctx.supabase
          .from("course_participants")
          .select("status, note, created_at, contacts(first_name, last_name, company, email, phone, street, postal_code, city, country, birthday, language, tags)")
          .eq("org_id", ctx.org.id)
          .eq("course_id", course)
          .order("created_at")
          .range(from, to),
      )
      return {
        headers: [...CONTACT_FIELDS.map((f) => label(t, f.label)), t("courses.status"), t("courses.note")],
        rows: rows.map((r) => [...contactCells(r.contacts), t.dynamic(`courses.statuses.${r.status}`), r.note ?? ""]),
      }
    },
  },
  employees: {
    perm: "hr.view",
    module: "hr",
    name: "employees",
    async load(ctx, t, sp) {
      // The list's filters: search (name, job title, department, email) and employment type.
      const q = clean(sp.get("q"))
      const type = sp.get("type")
      const rows = await all((from, to) => {
        let query = ctx.supabase
          .from("employees")
          .select("name, email, phone, job_title, department, employment_type, starts_on, ends_on, pay_type, hourly_rate_cents, monthly_salary_cents, weekly_hours, vacation_days, manager:manager_id(name)")
          .eq("org_id", ctx.org.id)
          .is("deleted_at", null)
          .order("name")
          .range(from, to)
        if (q) query = query.or(`name.ilike.%${q}%,job_title.ilike.%${q}%,department.ilike.%${q}%,email.ilike.%${q}%`)
        if (type) query = query.eq("employment_type", type)
        return query
      })
      return {
        headers: [t("hr.name"), t("hr.email"), t("hr.phone"), t("hr.jobTitle"), t("hr.department"), t("hr.manager"), t("hr.employmentType"), t("hr.startsOn"), t("hr.endsOn"), t("hr.payType"), t("hr.hourlyRate"), t("hr.monthlySalary"), t("hr.weeklyHours"), t("hr.vacationDays")],
        rows: rows.map((e) => [
          e.name,
          e.email,
          e.phone,
          e.job_title,
          e.department,
          (e.manager as { name: string } | null)?.name ?? "",
          t.dynamic(`hr.types.${e.employment_type}`),
          e.starts_on,
          e.ends_on,
          t.dynamic(`hr.payTypes.${e.pay_type}`),
          e.hourly_rate_cents != null ? e.hourly_rate_cents / 100 : "",
          e.monthly_salary_cents != null ? e.monthly_salary_cents / 100 : "",
          e.weekly_hours,
          e.vacation_days,
        ]),
      }
    },
  },
  // For the tax advisor / payroll software: approved hours, absences, gross preview (no taxes or contributions).
  payroll: {
    perm: "hr.view",
    module: "hr",
    name: "payroll",
    async load(ctx, t, sp) {
      const month = monthOf(sp.get("month") ?? undefined)
      const rows = await payrollMonth(ctx.supabase, ctx.org.id, month)
      return {
        headers: [t("hr.name"), t("hr.employmentType"), t("time.month"), t("hr.hours"), t("hr.hourlyRate"), t("hr.monthlySalary"), t("hr.grossShort"), t.dynamic("hr.kinds.vacation"), t.dynamic("hr.kinds.sick"), t("hr.otherAbsence"), t("hr.notesShort")],
        rows: rows.map((r) => [
          r.name,
          t.dynamic(`hr.types.${r.employment_type}`),
          month.month,
          Math.round((r.approved_minutes / 60) * 100) / 100,
          r.hourly_rate_cents != null ? r.hourly_rate_cents / 100 : "",
          r.monthly_salary_cents != null ? r.monthly_salary_cents / 100 : "",
          r.gross_cents != null ? r.gross_cents / 100 : "",
          r.vacation_days,
          r.sick_days,
          r.other_absence_days,
          [...r.warnings.map((w) => t.dynamic(`hr.payWarnings.${w}`)), ...(r.unapproved_entries ? [t("time.toApprove", { count: r.unapproved_entries })] : [])].join(", "),
        ]),
      }
    },
  },
  // Payroll: approved time only (entries still open for approval are left out; the hours page says how many).
  hours: {
    perm: "shifts.view",
    module: "shifts",
    name: "hours",
    async load(ctx, t, sp) {
      const rows = await approvedTime(ctx, sp)
      const people = new Map<string, { name: string; role: string; days: Set<string>; net: number; brk: number }>()
      for (const e of rows) {
        const p = people.get(e.staff_id) ?? { name: e.staff?.name ?? "", role: e.staff?.role_label ?? "", days: new Set(), net: 0, brk: 0 }
        const m = minutes(e)
        p.days.add(e.started_at.slice(0, 10))
        p.net += m.net
        p.brk += m.break
        people.set(e.staff_id, p)
      }
      return {
        headers: [t("shifts.name"), t("time.roleLabel"), t("time.month"), t("time.days"), t("time.hours"), t("time.breakMinutes")],
        rows: [...people.values()].sort((a, b) => a.name.localeCompare(b.name)).map((p) => [p.name, p.role, monthOf(sp.get("month") ?? undefined).month, p.days.size, Math.round((p.net / 60) * 100) / 100, p.brk]),
      }
    },
  },
  time: {
    perm: "shifts.view",
    module: "shifts",
    name: "time",
    async load(ctx, t, sp) {
      const rows = await approvedTime(ctx, sp)
      const at = (iso: string) => new Date(iso).toLocaleString("sv-SE", { timeZone: "Europe/Berlin" }).slice(0, 16)
      return {
        headers: [t("shifts.name"), t("time.start"), t("time.end"), t("time.breakMinutes"), t("time.hours"), t("time.what"), t("time.note")],
        rows: rows.map((e) => {
          const m = minutes(e)
          return [e.staff?.name ?? "", at(e.started_at), e.ended_at ? at(e.ended_at) : "", m.break, Math.round((m.net / 60) * 100) / 100, e.shifts?.positions?.name ?? e.shifts?.title ?? "", e.note ?? ""]
        }),
      }
    },
  },
  shop_orders: {
    perm: "shop.view",
    module: "shop",
    name: "bestellungen",
    async load(ctx, t, sp) {
      // Same filters as Shop → Bestellungen (view, payment, search, contact).
      const views: Record<string, string[]> = { open: ["new", "ready"], done: ["shipped", "completed"], cancelled: ["cancelled"] }
      const view = sp.get("view") ?? "open"
      const q = clean(sp.get("q"))
      const contact = /^[0-9a-f-]{36}$/.test(sp.get("contact") ?? "") ? sp.get("contact")! : null
      const rows = await all((from, to) => {
        let x = ctx.supabase
          .from("shop_orders")
          .select("id, number, status, delivery, payment, name, company, phone, street, postal_code, city, country, placed_at, tracking, pay_orders!inner(status, amount_total, customer_email, pay_order_items(description, quantity, metadata))")
          .eq("org_id", ctx.org.id)
          .not("placed_at", "is", null)
          .order("placed_at", { ascending: false })
          .range(from, to)
        if (picked(sp).length) return x.in("id", picked(sp))
        if (views[view]) x = x.in("status", views[view])
        if (q) x = /^\d+$/.test(q) ? x.eq("number", Number(q)) : x.ilike("name", `%${q}%`)
        if (contact) x = x.eq("contact_id", contact)
        if (sp.get("pay") === "open") x = x.in("pay_orders.status", ["open", "failed", "expired"])
        if (sp.get("pay") === "paid") x = x.in("pay_orders.status", ["paid", "partially_refunded"])
        return x
      })
      const at = (iso: string | null) => (iso ? new Date(iso).toLocaleString("sv-SE", { timeZone: "Europe/Berlin" }).slice(0, 16) : "")
      return {
        headers: [t("store.orderNumber"), t("store.date"), t("store.fields.name"), t("store.fields.company"), t("store.fields.email"), t("store.fields.phone"), t("store.items"), t("store.total"), t("store.delivery"), t("store.street"), t("store.postalCode"), t("store.city"), t("store.country"), t("store.tracking"), t("store.paymentMethod"), t("store.payment"), t("store.status")],
        rows: rows.map((o) => [
          o.number,
          at(o.placed_at),
          o.name,
          o.company,
          o.pay_orders.customer_email,
          o.phone,
          o.pay_orders.pay_order_items.filter((i) => !(i.metadata as Record<string, unknown> | null)?.shipping).map((i) => `${i.quantity}× ${i.description}`).join(", "),
          o.pay_orders.amount_total / 100,
          t.dynamic(`store.deliveries.${o.delivery}`),
          o.street,
          o.postal_code,
          o.city,
          o.country,
          o.tracking,
          t.dynamic(`store.payments.${o.payment}`),
          t.dynamic(`store.payStatus.${o.pay_orders.status}`),
          t.dynamic(`store.orderStatus.${o.status}`),
        ]),
      }
    },
  },
  rental_objects: {
    perm: "rentals.view",
    module: "rentals",
    name: "objekte",
    async load(ctx, t, sp) {
      const rows = await all((from, to) => {
        let q = ctx.supabase.from("rental_objects").select("id, name, kind, family, status, capacity, deposit_cents, description, parent_id").eq("org_id", ctx.org.id).is("deleted_at", null).order("name").range(from, to)
        if (picked(sp).length) return q.in("id", picked(sp))
        if (sp.get("family")) q = q.eq("family", sp.get("family")!)
        return q
      })
      const name = (id: string | null) => rows.find((o) => o.id === id)?.name ?? ""
      const kind = (k: string) => (t.has(`rentals.kinds.${k}`) ? t.dynamic(`rentals.kinds.${k}`) : k)
      return {
        headers: [t("rentals.name"), t("rentals.kind"), t("rentals.family"), t("rentals.parent"), t("rentals.status"), t("rentals.capacity"), t("rentals.deposit"), t("rentals.description")],
        rows: rows.map((o) => [o.name, kind(o.kind), t.dynamic(`rentals.families.${o.family}`), name(o.parent_id), t.dynamic(`rentals.statuses.${o.status}`), o.capacity, o.deposit_cents != null ? o.deposit_cents / 100 : "", o.description]),
      }
    },
  },
  rentals: {
    perm: "rentals.view",
    module: "rentals",
    name: "vergaben",
    async load(ctx, t, sp) {
      const now = new Date().toISOString()
      const view = sp.get("view") ?? "current"
      const rows = await all((from, to) => {
        let q = ctx.supabase
          .from("rentals")
          .select("id, status, starts_at, ends_at, price_cents, unit, deposit_cents, notice_at, note, rental_objects!inner(name, kind, family), rental_contacts(role, contacts(first_name, last_name, company, email))")
          .eq("org_id", ctx.org.id)
          .is("deleted_at", null)
          .order("starts_at", { ascending: false })
          .range(from, to)
        if (picked(sp).length) return q.in("id", picked(sp))
        if (sp.get("family")) q = q.eq("rental_objects.family", sp.get("family")!)
        if (view === "current") q = q.eq("status", "confirmed").lte("starts_at", now).or(notOver(now))
        if (view === "upcoming") q = q.eq("status", "confirmed").gt("starts_at", now)
        if (view === "requests") q = q.eq("status", "request")
        if (view === "ended") q = q.lte("ends_at", now)
        return q
      })
      const at = (iso: string | null) => (iso ? new Date(iso).toLocaleString("sv-SE", { timeZone: "Europe/Berlin" }).slice(0, 16) : "")
      const people = (r: (typeof rows)[number], role: string) => r.rental_contacts.filter((p) => p.role === role).map((p) => (p.contacts ? contactName(p.contacts) : "")).join(", ")
      return {
        headers: [t("rentals.object"), t("rentals.kind"), t("rentals.roles.main"), t("rentals.roles.member"), t("rentals.starts"), t("rentals.ends"), t("rentals.price"), t("rentals.unit"), t("rentals.deposit"), t("rentals.requestStatus"), t("rentals.note")],
        rows: rows.map((r) => [
          r.rental_objects.name,
          t.has(`rentals.kinds.${r.rental_objects.kind}`) ? t.dynamic(`rentals.kinds.${r.rental_objects.kind}`) : r.rental_objects.kind,
          people(r, "main"),
          people(r, "member"),
          at(r.starts_at),
          at(r.ends_at),
          r.price_cents != null ? r.price_cents / 100 : "",
          r.unit ? t.dynamic(`rentals.units.${r.unit}`) : "",
          r.deposit_cents != null ? r.deposit_cents / 100 : "",
          t.dynamic(`rentals.statusOptionsAll.${r.status}`),
          r.note,
        ]),
      }
    },
  },
}

async function approvedTime(ctx: Ctx, sp: URLSearchParams) {
  const month = monthOf(sp.get("month") ?? undefined)
  return all((from, to) =>
    ctx.supabase
      .from("time_entries")
      .select("id, staff_id, started_at, ended_at, break_minutes, note, staff(name, role_label), shifts(title, positions(name))")
      .eq("org_id", ctx.org.id)
      .not("approved_at", "is", null)
      .not("ended_at", "is", null)
      .gte("started_at", month.from)
      .lt("started_at", month.to)
      .order("started_at")
      .range(from, to),
  )
}
