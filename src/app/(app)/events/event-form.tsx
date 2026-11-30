import { CustomFieldInputs } from "@/components/custom-field-inputs"
import { Choice } from "@/components/choice"
import { FormCard } from "@/components/page"
import { SaveBar } from "@/components/save-bar"
import { TypedInput } from "@/components/typed-input"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { T } from "@/i18n/translate"
import { getContext } from "@/lib/context"
import { loadFields, type CustomValues } from "@/lib/custom-fields"
import type { Tables } from "@/lib/supabase/types"
import { toLocalInput } from "@/lib/time"
import { DateInput } from "@/components/date-input"
import { PlaceFields } from "./place-fields"
import { EVERY, MAX_DATES } from "./series"
import { TypeSelect } from "./type-select"
import { MoreDetails } from "@/components/section"

type Ev = Tables<"events">

// Event form (new event page + the event's edit sheet) and the status badge (list + page).
export function StatusBadge({ t, status }: { t: T; status: string }) {
  const variant = status === "published" ? "success" : status === "cancelled" ? "destructive" : status === "trashed" ? "outline" : "secondary"
  return <Badge variant={variant}>{t.dynamic(`eventsPage.statuses.${status}`)}</Badge>
}

export async function EventForm({
  t,
  action,
  ev,
  disabled,
  initialType,
  start,
  template,
  repeat,
}: {
  t: T
  action: (fd: FormData) => Promise<void>
  ev?: Ev
  disabled?: boolean
  initialType?: string
  start?: string // new event: "YYYY-MM-DDTHH:MM" pre-filled (from a calendar day)
  template?: Ev // new event of a type: the type's template prefills every field but date, time and address (slug)
  repeat?: { every: string | null; count: number | null }
}) {
  // What the fields show: the event itself, or for a new event its type's template.
  const v = ev ?? template
  const ctx = await getContext()
  const mails = ctx.modules.has("email") && ctx.can("email.view")
  const [{ data: locations }, defs, { data: templates }, { data: allTypes }] = await Promise.all([
    ctx.supabase.from("locations").select("id, name, address, capacity").eq("org_id", ctx.org.id).order("name"),
    loadFields(ctx.supabase, ctx.org.id, "events"),
    mails ? ctx.supabase.from("email_templates").select("id, name, is_default").eq("org_id", ctx.org.id).order("name") : Promise.resolve({ data: null }),
    ctx.supabase.from("event_types").select("id, name, active").eq("org_id", ctx.org.id).order("name"),
  ])
  // Inactive types can't be picked for new events; an event keeps the one it has.
  const types = (allTypes ?? []).filter((x) => x.active || x.id === ev?.event_type_id)
  const fallback = templates?.find((x) => x.is_default)
  const more = (
    <>
          <FormCard id="links" title={t("eventsPage.links")} description={t("eventsPage.linksHint")}>
            {[0, 1, 2].map((i) => {
              const l = (v?.links as { label: string; url: string }[] | undefined)?.[i]
              return (
                <div key={i} className="grid max-w-2xl gap-2 sm:grid-cols-[12rem_1fr]">
                  <Input name={`link_label_${i}`} defaultValue={l?.label ?? ""} maxLength={60} placeholder={i === 0 ? "Telegram" : t("eventsPage.linkTitle")} aria-label={t("eventsPage.linkTitle")} />
                  <TypedInput kind="url" name={`link_url_${i}`} defaultValue={l?.url ?? ""} maxLength={500} placeholder="https://…" aria-label={t("eventsPage.linkUrl")} />
                </div>
              )
            })}
          </FormCard>

          <FormCard id="page" title={t("eventsPage.publicPage")}>
            <div className="grid max-w-xl gap-2">
              <Label htmlFor="ev-slug">{t("eventsPage.slug")}</Label>
              <div className="flex items-center gap-1 text-sm text-muted-foreground">
                <span className="shrink-0">/e/</span>
                <Input id="ev-slug" name="slug" defaultValue={ev?.slug} placeholder="sommerfest-2026" pattern="[a-z0-9][a-z0-9\-]{0,78}[a-z0-9]" />
              </div>
            </div>
          </FormCard>
          {mails && !!templates?.length && (
            <FormCard id="emails" title={t("eventsPage.emails")} description={t("eventsPage.emailsHint", { fallback: fallback?.name ?? t("eventsPage.builtInMail") })}>
              <div className="grid gap-2">
                <Label htmlFor="ev-template">{t("eventsPage.emailTemplate")}</Label>
                <Choice id="ev-template" name="email_template" label={t("eventsPage.emailTemplate")} defaultValue={v?.email_template_id} options={templates.map((x) => ({ value: x.id, label: x.name }))} />
              </div>
            </FormCard>
          )}
    </>
  )
  return (
    // New event: another type remounts the form, so its template and rhythm replace the old defaults.
    <form key={ev?.id ?? initialType ?? "new"} action={action} className="grid gap-6">
      {ev && <input type="hidden" name="id" value={ev.id} />}
      <fieldset disabled={disabled} className="grid gap-6">
        <FormCard id="when" title={t("eventsPage.basics")}>
          {/* New events: the type comes first, it prefills the rest. */}
          {!ev && types.length > 0 && <TypeSelect types={types} value={initialType} start={start} />}
          {template && <p className="text-sm text-muted-foreground">{t("eventsPage.fromTemplate")}</p>}
          <div className="grid max-w-xl gap-2">
            <Label htmlFor="ev-title">{t("eventsPage.titleLabel")}</Label>
            <Input id="ev-title" name="title" defaultValue={v?.title} required maxLength={200} className="text-base font-medium" />
          </div>
          {ev && types.length > 0 && (
            <div className="grid gap-2">
              <Label htmlFor="ev-type">{t("eventsPage.type")}</Label>
              <Choice id="ev-type" name="event_type" label={t("eventsPage.type")} dropdown defaultValue={ev.event_type_id} options={types.map((x) => ({ value: x.id, label: x.name }))} />
            </div>
          )}
          <div className="flex flex-wrap gap-x-8 gap-y-4">
            <div className="grid gap-2">
              <Label htmlFor="ev-starts">{t("eventsPage.startsAt")}</Label>
              <DateInput id="ev-starts" name="starts_at" type="datetime-local" defaultValue={ev ? toLocalInput(ev.starts_at) : start} required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="ev-ends">{t("eventsPage.endsAt")}</Label>
              <DateInput id="ev-ends" name="ends_at" type="datetime-local" defaultValue={ev?.ends_at ? toLocalInput(ev.ends_at) : undefined} />
            </div>
          </div>
          {/* New events only: an existing event repeats via ⋯ → Duplizieren / Wiederholen. */}
          {!ev && (
            <div className="flex flex-wrap gap-x-8 gap-y-4">
              <div className="grid gap-2">
                <Label htmlFor="ev-every">{t("eventsPage.series.every")}</Label>
                <Choice id="ev-every" name="every" label={t("eventsPage.series.every")} dropdown emptyLabel={t("eventsPage.series.never")} defaultValue={repeat?.every} options={EVERY.map((e) => ({ value: e, label: t.dynamic(`eventsPage.series.everyOptions.${e}`) }))} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="ev-total">{t("eventsPage.series.total")}</Label>
                <TypedInput kind="number" id="ev-total" name="total" min={2} max={MAX_DATES} defaultValue={repeat?.count ?? 4} />
                <p className="text-xs text-muted-foreground">{t("eventsPage.series.totalHint")}</p>
              </div>
            </div>
          )}
        </FormCard>

        <FormCard id="where" title={t("eventsPage.where")}>
          <PlaceFields places={locations ?? []} ev={v} />
        </FormCard>

        <FormCard id="about" title={t("eventsPage.description")}>
          <Textarea id="ev-description" name="description" defaultValue={v?.description ?? ""} maxLength={20000} rows={6} aria-label={t("eventsPage.description")} className="max-w-2xl" />
          <CustomFieldInputs defs={defs} values={v?.custom as CustomValues | undefined} idPrefix="ev-custom" />
        </FormCard>

        {ev ? (
          more
        ) : (
          // Creating: links, address and mail template are rarely needed at first (progressive disclosure).
          <MoreDetails label={t("common.moreDetails")}>{more}</MoreDetails>
        )}
        {!disabled && <SaveBar label={ev ? undefined : t("eventsPage.create")} always={!ev} />}
      </fieldset>
    </form>
  )
}
