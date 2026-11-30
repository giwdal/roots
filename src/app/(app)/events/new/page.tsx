import { notFound } from "next/navigation"
import { NewPage } from "@/components/new-page"
import { getT } from "@/i18n/server"
import { requirePerm } from "@/lib/context"
import { param, type SearchParams } from "@/lib/url"
import { createEvent } from "../actions"
import { EventForm } from "../event-form"

export default async function NewEventPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePerm("events.manage")
  if (!ctx.modules.has("events")) notFound()
  const t = await getT()
  const sp = await searchParams
  // ?type=<id>: the type's template and repeat rhythm prefill the form (the template itself is copied on save).
  const typeId = param(sp, "type")
  const { data: type } = typeId && /^[0-9a-f-]{36}$/.test(typeId)
    ? await ctx.supabase.from("event_types").select("id, template_event_id, repeat_every, repeat_count").eq("id", typeId).eq("org_id", ctx.org.id).maybeSingle()
    : { data: null }
  const { data: template } = type?.template_event_id
    ? await ctx.supabase.from("events").select("*").eq("id", type.template_event_id).eq("org_id", ctx.org.id).is("deleted_at", null).maybeSingle()
    : { data: null }
  return (
    <NewPage list={{ href: "/events", label: t("eventsPage.nav") }} title={t("eventsPage.new")} error={param(sp, "error")}>
      <EventForm t={t} action={createEvent} initialType={type?.id} template={template ?? undefined} repeat={type ? { every: type.repeat_every, count: type.repeat_count } : undefined} start={/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(param(sp, "start") ?? "") ? param(sp, "start") : undefined} />
    </NewPage>
  )
}

export const instant = false
