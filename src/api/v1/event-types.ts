import { z } from "zod"
import { readEventType } from "@/app/(app)/events/type-fields"
import { createTypeTemplate } from "@/app/(app)/events/type-server"
import { messages } from "@/i18n/config"
import { createT } from "@/i18n/translate"
import { EVERY, MAX_DATES } from "@/app/(app)/events/series"
import { STATUS_COLORS } from "@/projects/fields"
import { ApiError, dbError, endpoint, notFound, uuid, type Endpoint } from "../core"
import { ts } from "./shared"

const en = createT("en", messages.en)
const Ok = z.object({ ok: z.literal(true) })

const EventType = z.object({
  id: uuid,
  name: z.string(),
  color: z.enum(STATUS_COLORS).nullable().describe("Colour in calendar and lists"),
  active: z.boolean().describe("Inactive types can't be chosen for new events"),
  template_event_id: uuid.nullable().describe("Event copied into every new event of this type: settings, ticket types, guest lists"),
  repeat_every: z.enum(EVERY).nullable().describe("New events of this type repeat: week, 2weeks, month (same weekday in the same week of the month)"),
  repeat_count: z.number().int().nullable().describe("Dates in total when repeating, the new event included (null = 4)"),
  created_at: ts,
  updated_at: ts,
})
const COLS = "id, name, color, active, template_event_id, repeat_every, repeat_count, created_at, updated_at"
const Input = z
  .object({
    name: z.string().trim().min(1).max(100),
    color: z.enum(STATUS_COLORS).nullable(),
    active: z.boolean(),
    template_event_id: uuid.nullable(),
    repeat_every: z.enum(EVERY).nullable(),
    repeat_count: z.number().int().min(2).max(MAX_DATES).nullable(),
  })
  .partial()
  .strict()

// 23503 from the template trigger: the template is not an event of this organisation.
const badTemplate = (error: { code?: string; message: string }) =>
  error.code === "23503" ? new ApiError(422, "invalid_reference", "template_event_id does not belong to this organisation.") : dbError(error)

// Same checks as the App's form.
function read(body: Parameters<typeof readEventType>[0]) {
  const r = readEventType(body)
  if ("error" in r) throw new ApiError(422, "invalid_input", "Invalid input.")
  return r.row
}

export const endpoints: Endpoint[] = [
  endpoint({
    method: "GET",
    path: "/event-types",
    permission: "events.view",
    tag: "Events",
    summary: "List event types",
    description: "The organisation's event types (name, colour, active). Events carry `event_type_id`; membership types can count only certain types as visits (`visit_event_types`).",
    response: z.object({ data: z.array(EventType) }),
    async handler({ db, orgId }) {
      const { data } = await db.from("event_types").select(COLS).eq("org_id", orgId).order("name")
      return { data: data ?? [] }
    },
  }),
  endpoint({
    method: "GET",
    path: "/event-types/{id}",
    permission: "events.view",
    tag: "Events",
    summary: "Get an event type",
    response: EventType,
    async handler({ db, orgId, params }) {
      const { data } = await db.from("event_types").select(COLS).eq("id", params.id).eq("org_id", orgId).maybeSingle()
      if (!data) throw notFound()
      return data
    },
  }),
  endpoint({
    method: "POST",
    path: "/event-types",
    permission: "events.manage",
    tag: "Events",
    summary: "Create an event type",
    description:
      "A type labels events (filter, colour in calendar and lists) and prefills new events: `template_event_id` is copied into every new event of this type (settings, ticket types, guest lists), `repeat_every` + `repeat_count` repeat it. Existing events never change with the type. Which types count towards a membership type's visit limit is set on the membership type (`visit_event_types`).",
    body: Input.required({ name: true }),
    response: EventType,
    status: 201,
    async handler({ db, orgId, body }) {
      const { data, error } = await db.from("event_types").insert({ ...read(body), org_id: orgId }).select(COLS).single()
      if (error) throw badTemplate(error)
      return data
    },
  }),
  endpoint({
    method: "PATCH",
    path: "/event-types/{id}",
    permission: "events.manage",
    tag: "Events",
    summary: "Change an event type",
    description: "Only the given fields change.",
    body: Input,
    response: EventType,
    async handler({ db, orgId, params, body }) {
      const { data: old } = await db.from("event_types").select(COLS).eq("id", params.id).eq("org_id", orgId).maybeSingle()
      if (!old) throw notFound()
      const { data, error } = await db.from("event_types").update(read({ ...old, ...body })).eq("id", params.id).eq("org_id", orgId).select(COLS).single()
      if (error) throw badTemplate(error)
      return data
    },
  }),
  endpoint({
    method: "POST",
    path: "/event-types/{id}/template",
    permission: "events.manage",
    tag: "Events",
    summary: "Create the type's template event",
    description:
      "Creates the type's template event (a draft that never shows in lists, the calendar or GET /events; it can't be published) and links it as `template_event_id`, or returns the existing one. Edit it with the normal event endpoints: ticket types, guest lists, door. New events of this type start as a copy of it.",
    response: z.object({ id: uuid }),
    status: 201,
    async handler({ db, orgId, params }) {
      const r = await createTypeTemplate(db, orgId, params.id)
      if ("error" in r) throw r.db ? dbError(r.db) : notFound()
      return { id: r.id }
    },
  }),
  endpoint({
    method: "DELETE",
    path: "/event-types/{id}",
    permission: "events.manage",
    tag: "Events",
    summary: "Delete an event type",
    description: "Only types no event uses (trashed events included) and no membership type counts (409 `type_in_use` otherwise: set `active` to false instead).",
    response: Ok,
    async handler({ db, orgId, params }) {
      const { error, count } = await db.from("event_types").delete({ count: "exact" }).eq("id", params.id).eq("org_id", orgId)
      if (error?.code === "23503") throw new ApiError(409, "type_in_use", en("eventTypes.inUse"))
      if (error) throw dbError(error)
      if (!count) throw notFound()
      return { ok: true as const }
    },
  }),
]
