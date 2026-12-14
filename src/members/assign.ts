// Door → "Mitgliedschaft setzen": what setting a membership type does for a person today. Pure (dates "YYYY-MM-DD"),
// shared by the door card, the server and the API. Overlap rule as the DB (memberships_no_overlap): two memberships may
// overlap only when exactly one of them is of an additional type.

export type AssignPlan =
  | { kind: "new"; starts_on: string; ends_on: string | null; pauses: { id: string; until: string | null }[] } // pauses: preview only, the DB sets them
  | { kind: "extend"; id: string; ends_on: string }
  | { kind: "done" } // already set or extended at this event
  | { kind: "blocked" }

export type AssignMembership = { id: string; type_id: string; starts_on: string; ends_on: string | null; additional: boolean; paying: boolean; door_event: string | null }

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

export function assignPlan(a: { today: string; eventId: string; type: { id: string; term_months: number | null; additional: boolean; paid?: boolean }; memberships: AssignMembership[] }): AssignPlan {
  const { today, type } = a
  const live = a.memberships.filter((m) => !m.ends_on || m.ends_on >= today) // running or later
  const same = live.find((m) => m.type_id === type.id)
  if (same?.door_event === a.eventId) return { kind: "done" }
  // A type that costs something is never extended at the door (that would be free); the term chains from the end.
  if (same) {
    if (type.paid || !type.term_months || !same.ends_on) return { kind: "blocked" }
    return { kind: "extend", id: same.id, ends_on: same.ends_on >= today ? addDays(addMonths(addDays(same.ends_on, 1), type.term_months), -1) : addMonths(today, type.term_months) }
  }
  if (live.some((m) => m.additional === type.additional)) return { kind: "blocked" }
  const ends_on = type.term_months ? addDays(addMonths(today, type.term_months), -1) : null
  const pauses = type.additional ? live.filter((m) => m.paying && (!ends_on || m.starts_on <= ends_on)).map((m) => ({ id: m.id, until: ends_on })) : []
  return { kind: "new", starts_on: today, ends_on, pauses }
}

/** The membership that counts as "the current one" (spec §6, same order as member_door_rows): running today, additional type (only while running), not paused today, newest start. */
export function pickCurrent<T extends { starts_on: string; ends_on: string | null; paused_from?: string | null; paused_until?: string | null; additional?: boolean }>(ms: T[], today: string): T | null {
  const running = (m: T) => m.starts_on <= today && (!m.ends_on || m.ends_on >= today)
  const paused = (m: T) => !!m.paused_from && m.paused_from <= today && (!m.paused_until || m.paused_until >= today)
  const rank = (m: T) => [running(m) ? 0 : 1, running(m) && m.additional ? 0 : 1, paused(m) ? 1 : 0] // additional first only while it runs
  return (
    [...ms].sort((a, b) => {
      const [x, y] = [rank(a), rank(b)]
      for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]
      return a.starts_on < b.starts_on ? 1 : a.starts_on > b.starts_on ? -1 : 0
    })[0] ?? null
  )
}
