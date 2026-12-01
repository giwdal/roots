import { notFound } from "next/navigation"
import Link from "next/link"
import { PlusIcon, Trash2Icon } from "lucide-react"
import { DataTable } from "@/components/data-table"
import { Choice } from "@/components/choice"
import { Notice } from "@/components/notice"
import { EmptyState, Page, PageHeader } from "@/components/page"
import { SaveBar } from "@/components/save-bar"
import { SubmitButton } from "@/components/submit-button"
import { UrlSheet } from "@/components/url-sheet"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { getT } from "@/i18n/server"
import type { T } from "@/i18n/translate"
import { requirePerm } from "@/lib/context"
import type { Tables } from "@/lib/supabase/types"
import { param } from "@/lib/url"
import { DOT, STATUS_COLORS } from "@/projects/fields"
import { RecordPicker, type PickerOption } from "@/components/record-picker"
import { TypedInput } from "@/components/typed-input"
import { createTypeTemplate, deleteEventType, saveEventType, searchEvents } from "../actions"
import { EVERY, MAX_DATES } from "../series"

const SETTINGS = "/events/settings"

export default async function EventSettingsPage({ searchParams }: PageProps<"/events/settings">) {
  const ctx = await requirePerm("events.manage")
  if (!ctx.modules.has("events")) notFound()
  const t = await getT()
  const sp = await searchParams
  const { data: types } = await ctx.supabase.from("event_types").select("*, events(count)").eq("org_id", ctx.org.id).is("events.deleted_at", null).eq("events.is_template", false).order("name")
  const rows = types ?? []
  const edit = rows.find((x) => x.id === param(sp, "edit"))
  // The template has no embed (one relation between the tables only), so it comes with a second query while editing.
  const { data: tpl } = edit?.template_event_id
    ? await ctx.supabase.from("events").select("id, title, starts_at").eq("id", edit.template_event_id).eq("org_id", ctx.org.id).maybeSingle()
    : { data: null }
  const template = tpl ? { id: tpl.id, label: tpl.title, detail: t.date(tpl.starts_at, { dateStyle: "medium" }) } : null

  return (
    <Page size="list">
      <PageHeader area="events" title={t("eventTypes.title")} description={t("eventTypes.hint")} primary={{ href: `${SETTINGS}?new=type`, label: t("eventTypes.new") }} />
      <Notice error={param(sp, "error")} ok={param(sp, "ok")} />

      {rows.length ? (
        <DataTable
          rows={rows}
          rowKey={(x) => x.id}
          empty={t("eventTypes.empty")}
          rowHref={(x) => `${SETTINGS}?edit=${x.id}`}
          columns={[
            {
              header: t("eventTypes.name"),
              cell: (x) => (
                <span className="flex items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-full border" style={{ background: x.color ? DOT[x.color] : "transparent" }} aria-hidden />
                  <span className="font-medium">{x.name}</span>
                </span>
              ),
            },
            { header: t("eventTypes.events"), cell: (x) => <span className="tabular-nums">{x.events[0]?.count ?? 0}</span> },
            {
              header: t("eventTypes.repeat"),
              cell: (x) =>
                x.repeat_every ? (
                  <span className="text-muted-foreground">{t("eventTypes.repeatCount", { every: t.dynamic(`eventsPage.series.everyOptions.${x.repeat_every}`), count: x.repeat_count ?? 4 })}</span>
                ) : (
                  "–"
                ),
            },
            { header: t("eventTypes.status"), cell: (x) => (x.active ? <Badge>{t("eventTypes.active")}</Badge> : <Badge variant="outline">{t("eventTypes.inactive")}</Badge>) },
          ]}
        />
      ) : (
        <EmptyState
          area="events"
          title={t("eventTypes.empty")}
          action={
            <Button render={<Link href={`${SETTINGS}?new=type`} />} nativeButton={false}>
              <PlusIcon /> {t("eventTypes.new")}
            </Button>
          }
        />
      )}

      {(param(sp, "new") === "type" || edit) && (
        <UrlSheet params={["new", "edit"]} title={edit ? edit.name : t("eventTypes.new")}>
          <TypeForm t={t} type={edit} template={template} />
        </UrlSheet>
      )}
    </Page>
  )
}

function TypeForm({ t, type, template }: { t: T; type?: Tables<"event_types">; template: PickerOption | null }) {
  const id = type?.id ?? "new"
  return (
    <div className="grid gap-6">
      <form action={saveEventType} className="grid gap-4">
        {type && <input type="hidden" name="id" value={type.id} />}
        {type && (
          <label className="flex items-center gap-2 text-sm">
            <input type="hidden" name="active" value="off" />
            <input type="checkbox" className="size-4 accent-primary" name="active" value="on" defaultChecked={type.active} />
            {t("eventTypes.activeLabel")}
          </label>
        )}
        <div className="grid gap-2">
          <Label htmlFor={`et-name-${id}`}>{t("eventTypes.name")}</Label>
          <Input id={`et-name-${id}`} name="name" required maxLength={100} defaultValue={type?.name ?? ""} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`et-color-${id}`}>{t("eventTypes.color")}</Label>
          <Choice id={`et-color-${id}`} name="color" label={t("eventTypes.color")} defaultValue={type?.color} options={STATUS_COLORS.map((c) => ({ value: c, label: t.dynamic(`eventTypes.colors.${c}`) }))} />
        </div>
        <div className="grid gap-2">
          <RecordPicker name="template_event" label={t("eventTypes.template")} search={searchEvents} initial={template} />
          <p className="text-xs text-muted-foreground">{t("eventTypes.templateHint")}</p>
        </div>
        <div className="flex flex-wrap gap-x-8 gap-y-4">
          <div className="grid gap-2">
            <Label htmlFor={`et-every-${id}`}>{t("eventsPage.series.every")}</Label>
            <Choice id={`et-every-${id}`} name="repeat_every" label={t("eventsPage.series.every")} dropdown emptyLabel={t("eventTypes.noRepeat")} defaultValue={type?.repeat_every} options={EVERY.map((e) => ({ value: e, label: t.dynamic(`eventsPage.series.everyOptions.${e}`) }))} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`et-count-${id}`}>{t("eventsPage.series.total")}</Label>
            <TypedInput kind="number" id={`et-count-${id}`} name="repeat_count" min={2} max={MAX_DATES} defaultValue={type?.repeat_count ?? ""} />
          </div>
        </div>
        <SaveBar label={type ? undefined : t("eventTypes.new")} always={!type} />
      </form>
      {type && (
        <div className="grid gap-1 border-t pt-4">
          {template ? (
            <Link href={`/events/${template.id}`} className="text-sm text-[var(--link)] hover:underline">
              {t("eventTypes.editTemplate")}
            </Link>
          ) : (
            <form action={createTypeTemplate}>
              <input type="hidden" name="id" value={type.id} />
              <SubmitButton size="sm" variant="outline">
                <PlusIcon /> {t("eventTypes.createTemplate")}
              </SubmitButton>
            </form>
          )}
          <p className="text-xs text-muted-foreground">{t("eventTypes.createTemplateHint")}</p>
        </div>
      )}
      {type && (
        <form action={deleteEventType} className="border-t pt-4">
          <input type="hidden" name="id" value={type.id} />
          <SubmitButton size="sm" variant="ghost" className="text-destructive" data-confirm="eventTypes.confirmDelete">
            <Trash2Icon /> {t("eventTypes.delete")}
          </SubmitButton>
        </form>
      )}
    </div>
  )
}

export const instant = false
