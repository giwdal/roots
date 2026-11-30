// Event types: the rules the settings page and the API share (pure). A type names events (colour, active) and prefills
// new ones: a template event (copied) and a repeat rhythm. The event stays the source of truth.
import { STATUS_COLORS } from "../../../projects/fields.ts"
import { EVERY, MAX_DATES, type Every } from "./series.ts"

export type TypeInput = { name?: unknown; color?: unknown; active?: unknown; template_event_id?: unknown; repeat_every?: unknown; repeat_count?: unknown }
export type TypeRow = { name: string; color: string | null; active: boolean; template_event_id: string | null; repeat_every: Every | null; repeat_count: number | null }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const empty = (v: unknown) => v === undefined || v === null || v === ""

/** Validates a type from a form or the API. */
export function readEventType(input: TypeInput): { row: TypeRow } | { error: string } {
  const bad = { error: "errors.invalid_input" }
  const name = String(input.name ?? "").trim()
  if (!name || name.length > 100) return bad
  const color = empty(input.color) ? null : String(input.color)
  if (color && !(STATUS_COLORS as readonly string[]).includes(color)) return bad
  const template = empty(input.template_event_id) ? null : String(input.template_event_id)
  if (template && !UUID.test(template)) return bad
  const every = empty(input.repeat_every) ? null : (EVERY.find((e) => e === input.repeat_every) ?? "bad")
  if (every === "bad") return bad
  const count = empty(input.repeat_count) ? null : Number(input.repeat_count)
  if (count !== null && !(Number.isInteger(count) && count >= 2 && count <= MAX_DATES)) return bad
  return {
    row: {
      name,
      color,
      active: input.active === undefined ? true : input.active === true || input.active === "on",
      template_event_id: template,
      repeat_every: every,
      repeat_count: count,
    },
  }
}

/** A template's slug: never the type's name, so a hidden template doesn't take a real event's address. */
export const templateSlug = () => `vorlage-${crypto.randomUUID().slice(0, 8)}`
