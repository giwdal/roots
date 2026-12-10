// Door → "DJ-Gig": what a gig gives a person, by their membership today. The org marks one membership type as its gig
// type (membership_types.gig_months, e.g. "DJ" for 6 months). Pure (dates "YYYY-MM-DD"), shared by the door and the API.
import { periodOf, type Interval } from "./dues.ts"

export type GigMembership = {
  id: string
  type_id: string
  starts_on: string
  ends_on: string | null
  interval: Interval // the membership's own interval, else its type's
  fee_cents: number // the membership's own fee, else its type's
  fee_free_until: string | null
  gig_event?: string | null // meta.gig_event: the event of its last gig
}

export type GigPlan =
  | { kind: "new"; starts_on: string; ends_on: string } // no membership: the gig type from today
  | { kind: "switch"; end_id: string; end_on: string; starts_on: string; ends_on: string } // free one (Trial) ends, gig type starts
  | { kind: "extend"; id: string; ends_on: string } // gig type runs: longer
  | { kind: "pause"; id: string; fee_free_until: string } // paying member: the next periods cost nothing
  | { kind: "done" } // this event's gig is already booked
  | { kind: "blocked" } // a membership starts later (the box office sorts that out in Mitglieder)

const parts = (s: string) => s.split("-").map(Number) as [number, number, number]
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10)
export const addDays = (day: string, n: number) => {
  const [y, m, d] = parts(day)
  return iso(y, m - 1, d + n)
}
/** Same day n months later, clamped to the month's end (31 Aug + 6 = 28/29 Feb). */
export const addMonths = (day: string, n: number) => {
  const [y, m, d] = parts(day)
  return iso(y, m - 1 + n, Math.min(d, new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate()))
}
const STEP: Record<Exclude<Interval, "none">, number> = { month: 1, quarter: 3, half_year: 6, year: 12 }

/** `running` = the membership that covers today, `upcoming` = one starting later exists. */
export function gigPlan(a: { today: string; eventId: string; gigTypeId: string; months: number; running: GigMembership | null; upcoming: boolean }): GigPlan {
  const { today, months, running: m } = a
  if (m?.gig_event === a.eventId) return { kind: "done" }
  if (!m) return a.upcoming ? { kind: "blocked" } : { kind: "new", starts_on: today, ends_on: addDays(addMonths(today, months), -1) }
  if (m.type_id === a.gigTypeId) return { kind: "extend", id: m.id, ends_on: addMonths(m.ends_on && m.ends_on > today ? m.ends_on : today, months) }
  if (m.interval !== "none" && m.fee_cents > 0) {
    // Paying: the gig's months as whole billing periods (6 months = 2 quarters), after the current period (already
    // billed) or an earlier voucher, whichever ends later.
    const n = Math.max(1, Math.round(months / STEP[m.interval]))
    let until = periodOf(m.interval, today).end
    if (m.fee_free_until && m.fee_free_until > until) until = m.fee_free_until
    for (let i = 0; i < n; i++) until = periodOf(m.interval, addDays(until, 1)).end
    return { kind: "pause", id: m.id, fee_free_until: until }
  }
  if (a.upcoming) return { kind: "blocked" }
  // Free (Trial): it ends yesterday (or today, when it only started today), the gig type follows the day after.
  const endOn = m.starts_on > addDays(today, -1) ? m.starts_on : addDays(today, -1)
  const startsOn = addDays(endOn, 1)
  return { kind: "switch", end_id: m.id, end_on: endOn, starts_on: startsOn, ends_on: addDays(addMonths(startsOn, months), -1) }
}
