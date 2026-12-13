// Billing periods and notice dates for memberships. Pure (dates as "YYYY-MM-DD"), shared by actions and tests.
export type Interval = "month" | "quarter" | "half_year" | "year" | "none"
export const INTERVALS: Interval[] = ["month", "quarter", "half_year", "year", "none"]
const MONTHS: Record<Exclude<Interval, "none">, number> = { month: 1, quarter: 3, half_year: 6, year: 12 }

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10)
const parts = (s: string) => s.split("-").map(Number) as [number, number, number]

/** Calendar-aligned periods (Jan 1 / quarter / half year / month) whose start lies in [from, to]. */
export function periods(interval: Interval, from: string, to: string) {
  if (interval === "none") return []
  const step = MONTHS[interval]
  const [y, m] = parts(from)
  let month = Math.ceil((m - 1) / step) * step // first aligned month index at or after `from`
  if (iso(y, month, 1) < from) month += step
  const out: { start: string; end: string }[] = []
  for (let i = month; ; i += step) {
    const start = iso(y, i, 1)
    if (start > to) return out
    out.push({ start, end: iso(y, i + step, 0) })
  }
}

/** Does a membership (starts_on..ends_on) overlap the period? */
export const coversPeriod = (m: { starts_on: string; ends_on: string | null }, p: { start: string; end: string }) =>
  m.starts_on <= p.end && (!m.ends_on || m.ends_on >= p.start)

// paused_by set = an additional membership paused this one (billed by day, see periodFee)
export type Pause = { paused_from?: string | null; paused_until?: string | null; fee_free_until?: string | null; paused_by?: string | null }

/** Paused on that day (open-ended pause = until resumed). */
export const isPaused = (m: Pause, day: string) => !!m.paused_from && m.paused_from <= day && (!m.paused_until || m.paused_until >= day)

/** May go into a SEPA run collected on that day: not deleted, not ended before it, not paused on it (#38). */
export const collectible = (m: { ends_on: string | null; deleted_at?: string | null } & Pause, day: string) =>
  !m.deleted_at && (!m.ends_on || m.ends_on >= day) && !isPaused(m, day)

/** Billed for the period: overlaps it, isn't paused for all of it and isn't fee-free for all of it. */
export const billable = (m: { starts_on: string; ends_on: string | null } & Pause, p: { start: string; end: string }) =>
  coversPeriod(m, p) &&
  !(m.paused_from && m.paused_from <= p.start && (!m.paused_until || m.paused_until >= p.end)) &&
  !(m.fee_free_until && m.fee_free_until >= p.end)

/** Earliest end when cancelling on `today`: notice months later, then to the end of that billing period. */
export function earliestEnd(today: string, noticeMonths: number, interval: Interval) {
  const [y, m, d] = parts(today)
  const after = iso(y, m - 1 + noticeMonths, d)
  if (interval === "none") return after
  const [ay, am] = parts(after)
  const step = MONTHS[interval]
  return iso(ay, Math.floor((am - 1) / step) * step + step, 0)
}

/** How the joining month counts with pro-rata: whole month, thirds (day 1–10 all, 11–20 two thirds, 21+ one third) or per day. */
export type ProrateBy = "months" | "thirds" | "days"
export const PRORATE_BY: ProrateBy[] = ["months", "thirds", "days"]

/** Share of the joining month still to pay when joining on `day` ("YYYY-MM-DD"). */
export function joiningShare(day: string, by: ProrateBy) {
  const [y, m, d] = parts(day)
  if (by === "months") return 1
  if (by === "thirds") return d <= 10 ? 1 : d <= 20 ? 2 / 3 : 1 / 3
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return (dim - d + 1) / dim
}

/**
 * Fee for one period; with pro-rata, only the months the membership touches and isn't paused count (joining in November
 * = 2/12), the joining month by `by`. Thirds and days are rounded down to whole euros.
 */
export function periodFee(feeCents: number, interval: Interval, p: { start: string; end: string }, m: { starts_on: string; ends_on: string | null } & Pause, prorate: boolean, by: ProrateBy = "months") {
  if (interval === "none") return feeCents
  const pausedBy = !!m.paused_by && !!m.paused_from && m.paused_from <= p.end && (!m.paused_until || m.paused_until >= p.start)
  if (pausedBy) {
    const days = (a: string, b: string) => (a > b ? 0 : Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1)
    const from = m.starts_on > p.start ? m.starts_on : p.start
    const to = m.ends_on && m.ends_on < p.end ? m.ends_on : p.end
    const pFrom = m.paused_from! > from ? m.paused_from! : from
    const pTo = m.paused_until && m.paused_until < to ? m.paused_until : to
    return Math.floor((feeCents * (days(from, to) - days(pFrom, pTo))) / days(p.start, p.end))
  }
  if (!prorate) return feeCents
  const months = periods("month", p.start, p.end)
  const covered = months.reduce((n, x) => n + (!billable(m, x) ? 0 : m.starts_on > x.start ? joiningShare(m.starts_on, by) : 1), 0)
  const amount = (feeCents * covered) / months.length
  return by === "months" ? Math.round(amount) : Math.floor(amount / 100 + 1e-9) * 100
}

/** The billing period that contains `day` (for a first payment at sign-up). */
export function periodOf(interval: Exclude<Interval, "none">, day: string) {
  const [y] = parts(day)
  return periods(interval, `${y - 1}-12-01`, day).at(-1)!
}

/** The billing period before the one that contains `day` (last month, last quarter …). */
export function previousPeriod(interval: Exclude<Interval, "none">, day: string) {
  const [y, m, d] = parts(periodOf(interval, day).start)
  return periodOf(interval, iso(y, m - 1, d - 1))
}

/** Who "Erinnerung an alle Überfälligen" mails, as sendReminders() picks them: overdue, open, not in a SEPA run. */
export function reminderScope(open: { membership_id: string; amount_cents: number; due_on: string; run_id: string | null }[], today: string) {
  const due = open.filter((d) => d.due_on < today && !d.run_id)
  return { people: new Set(due.map((d) => d.membership_id)).size, cents: due.reduce((s, d) => s + d.amount_cents, 0) }
}

/** Last day of the period that starts on `start` (calendar-aligned periods, see periods()). */
export const periodEnd = (start: string, interval: Interval) => (interval === "none" ? start : iso(parts(start)[0], parts(start)[1] - 1 + MONTHS[interval], 0))

/**
 * "Bezahlt bis": the end of the last paid period fee, counting from the first one without gaps (an open or failed
 * period stops it; cancelled ones are skipped). null = nothing paid yet.
 */
export function paidUntil(dues: { kind: string; period_start: string | null; status: string }[], interval: Interval) {
  let until: string | null = null
  for (const d of dues.filter((x) => x.kind === "fee" && x.period_start).sort((a, b) => a.period_start!.localeCompare(b.period_start!))) {
    if (d.status === "cancelled") continue
    if (d.status !== "paid") break
    until = periodEnd(d.period_start!, interval)
  }
  return until
}

/**
 * What a new member pays at sign-up for a type: the (pro-rata) fee of the period they join in, plus the entry fee.
 * Types without an interval have no period fee. Same numbers on the public form and on the server.
 */
export function firstPayment(t: { fee_cents: number; interval: string; prorate: boolean; prorate_by: string; entry_fee_cents: number }, startsOn: string, pause?: Pause) {
  const interval = t.interval as Interval
  const period = interval === "none" || t.fee_cents <= 0 ? null : periodOf(interval, startsOn)
  const fee = period ? periodFee(t.fee_cents, interval, period, { starts_on: startsOn, ends_on: null, ...pause }, t.prorate, t.prorate_by as ProrateBy) : 0
  return { period, fee, entry: t.entry_fee_cents, total: fee + t.entry_fee_cents }
}

/** The dues entries a door activation books (paid): entry fee first, then the first period's fee; none when free. */
export function activationDues(t: Parameters<typeof firstPayment>[0], startsOn: string, pause?: Pause) {
  const p = firstPayment(t, startsOn, pause)
  return [
    ...(p.entry > 0 ? [{ kind: "entry" as const, amount_cents: p.entry, period_start: null }] : []),
    ...(p.period && p.fee > 0 ? [{ kind: "fee" as const, amount_cents: p.fee, period_start: p.period.start }] : []),
  ]
}

/**
 * Reprices open period fees to what generateDues would bill now, so a pause by an additional membership (`paused_by`) is
 * followed both ways. Candidates: open fees not in a SEPA run whose period touches the current pause (paused_by set), or
 * that have a pause-cancelled sibling for the same period (pause shortened or removed). A fee that already matches is left
 * alone (idempotent); else it is cancelled (cancel_reason 'pause') and, if the target is above 0, re-added. A period with
 * only pause-cancelled fees gets the target fee added once the pause no longer covers it. Fees cancelled by hand
 * (cancel_reason null) and paid ones are never touched; paidInPause = a paid fee lies in the current pause (refund by
 * bank). The caller passes the membership's own prorate settings, like generateDues.
 */
export function duesAfterPause(
  dues: { id: string; kind: string; period_start: string | null; status: string; run_id: string | null; amount_cents: number; cancel_reason?: string | null }[],
  m: { starts_on: string; ends_on: string | null; paused_from?: string | null; paused_until?: string | null; fee_free_until?: string | null; paused_by: string | null },
  fee: number,
  interval: Interval,
  prorate = false,
  prorateBy: ProrateBy = "months",
) {
  const out = { cancel: [] as string[], add: [] as { period_start: string; amount_cents: number }[], paidInPause: false }
  if (interval === "none") return out
  const fees = dues.filter((d) => d.kind === "fee" && d.period_start)
  const target = (p: { start: string; end: string }) => (billable(m, p) ? periodFee(fee, interval, p, m, prorate, prorateBy) : 0)
  const seen = new Set<string>()
  for (const d of fees) {
    const p = { start: d.period_start!, end: periodEnd(d.period_start!, interval) }
    const inPause = !!m.paused_by && !!m.paused_from && m.paused_from <= p.end && (!m.paused_until || m.paused_until >= p.start)
    const byPause = fees.some((x) => x.period_start === d.period_start && x.status === "cancelled" && x.cancel_reason === "pause")
    if (d.status === "paid") {
      if (inPause) out.paidInPause = true
      continue
    }
    if (d.status === "cancelled") {
      // only pause-cancelled fees, nothing live and no hand waiver for the period: bill it again if the pause no longer swallows it
      if (d.cancel_reason !== "pause" || seen.has(p.start) || fees.some((x) => x.period_start === d.period_start && (x.status !== "cancelled" || x.cancel_reason !== "pause"))) continue
      seen.add(p.start)
      const t = target(p)
      if (t > 0) out.add.push({ period_start: p.start, amount_cents: t })
      continue
    }
    if (d.status !== "open" || d.run_id) continue
    if (!inPause && !byPause) continue
    const t = target(p)
    if (t === d.amount_cents) continue
    out.cancel.push(d.id)
    if (t > 0) out.add.push({ period_start: p.start, amount_cents: t })
  }
  return out
}
