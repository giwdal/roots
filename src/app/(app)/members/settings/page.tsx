import Link from "next/link"
import { notFound } from "next/navigation"
import { ChevronRightIcon, Trash2Icon } from "lucide-react"
import { ActionsMenu, MenuSubmit } from "@/components/actions-menu"
import { AllOrSome } from "@/components/all-or-some"
import { Choice } from "@/components/choice"
import { MultiSelect, type MultiOption } from "@/components/multi-select"
import { CopyButton } from "@/components/copy-button"
import { Notice } from "@/components/notice"
import { NumberRangeFields } from "@/components/number-range-form"
import { FormCard, Page, PageHeader } from "@/components/page"
import { SaveBar } from "@/components/save-bar"
import { AddLink, RowGroup, Section } from "@/components/section"
import { TypedInput } from "@/components/typed-input"
import { UrlSheet } from "@/components/url-sheet"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { getT } from "@/i18n/server"
import type { T } from "@/i18n/translate"
import { requirePerm } from "@/lib/context"
import { formatMoney } from "@/lib/inputs"
import type { Tables } from "@/lib/supabase/types"
import { param, siteUrl, withParams } from "@/lib/url"
import { INTERVALS, PRORATE_BY, type Interval } from "@/members/dues"
import { DEFAULT_LABEL, LABEL_KEYS, labelText } from "@/members/card-pdf"
import { deleteType, saveSettings, saveType } from "../actions"
import { Field } from "../membership-parts"

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })

// Mitglieder › Einstellungen (the gear): membership types (rows → sheet), SEPA creditor data + member numbers in one
// form with one SaveBar, and the member area's address.
export default async function MembersSettingsPage({ searchParams }: PageProps<"/members/settings">) {
  const ctx = await requirePerm("members.manage")
  if (!ctx.modules.has("members")) notFound()
  const t = await getT()
  const sp = await searchParams
  const now = today()
  const [{ data: settings }, { data: range }, { data: types }, { data: active }, { data: eventTypes }, { data: roles }] = await Promise.all([
    ctx.supabase.from("member_settings").select("*").eq("org_id", ctx.org.id).maybeSingle(),
    ctx.supabase.from("number_ranges").select("format, next_number, yearly_reset").eq("org_id", ctx.org.id).eq("kind", "member").maybeSingle(),
    ctx.supabase.from("membership_types").select("*").eq("org_id", ctx.org.id).order("name"),
    ctx.supabase.from("memberships").select("type_id").eq("org_id", ctx.org.id).is("deleted_at", null).lte("starts_on", now).or(`ends_on.is.null,ends_on.gte.${now}`),
    ctx.supabase.from("event_types").select("id, name, active").eq("org_id", ctx.org.id).order("name"),
    ctx.supabase.from("roles").select("id, name").eq("org_id", ctx.org.id).order("created_at"),
  ])
  const counts = new Map<string, number>()
  for (const m of active ?? []) counts.set(m.type_id, (counts.get(m.type_id) ?? 0) + 1)
  const edit = (types ?? []).find((x) => x.id === param(sp, "edit"))
  const creating = param(sp, "new") === "type"
  const feeText = (x: Tables<"membership_types">) =>
    x.fee_cents === 0 && x.interval === "none" ? t("membership.feeNone") : `${x.fee_is_minimum ? t("membership.feeFrom", { fee: t.money(x.fee_cents) }) : t.money(x.fee_cents)} / ${t(`membership.intervals.${x.interval as Interval}`)}`

  return (
    <Page size="form">
      <PageHeader crumbs={[{ href: "/members", label: t("membership.nav") }, { label: t("common.settings") }]} title={t("common.settings")} />
      <Notice error={param(sp, "error")} ok={param(sp, "ok")} />

      <RowGroup id="types" title={t("membership.types")} description={t("membership.typesHint")}>
        {(types ?? []).map((x) => (
          <Link key={x.id} href={withParams(sp, { edit: x.id, new: undefined })} scroll={false} className="flex min-h-12 items-center gap-3 px-4 py-3 text-sm hover:bg-muted active:bg-muted">
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="truncate font-medium">{x.name}</span>
              <span className="truncate text-xs text-muted-foreground">
                {[
                  feeText(x),
                  x.entry_fee_cents ? t("membership.entryFeeShort", { fee: t.money(x.entry_fee_cents) }) : null,
                  x.notice_months ? t("membership.noticeShortValue", { n: x.notice_months }) : null,
                  x.prorate && t.dynamic(`membership.prorateBy.${x.prorate_by}`),
                  x.visit_limit ? t("membership.visitLimitShort", { n: x.visit_limit }) : null,
                  x.term_months ? t("membership.assign.termShort", { n: x.term_months }) : null,
                  x.additional ? t("membership.assign.additionalShort") : null,
                  x.visit_limit && x.visit_event_types
                    ? t("membership.countRuleShort", { types: t.list(x.visit_event_types.map((id) => eventTypes?.find((e) => e.id === id)?.name ?? "?")) })
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            {!x.active && <Badge variant="secondary">{t("membership.typeInactive")}</Badge>}
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{t("membership.typeCount", { count: counts.get(x.id) ?? 0 })}</span>
            <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        ))}
        {!types?.length && <p className="px-4 py-3 text-sm text-muted-foreground">{t("membership.noTypes")}</p>}
        <div className="px-4 py-2">
          <AddLink href={withParams(sp, { new: "type", edit: undefined })}>{t("membership.newType")}</AddLink>
        </div>
      </RowGroup>

      <form action={saveSettings} className="grid gap-6">
        <FormCard id="sepa" title={t("membership.sepa")} description={t("membership.creditorHint")}>
          <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
            <Field id="s-name" name="creditor_name" label={t("membership.creditorName")} maxLength={70} defaultValue={settings?.creditor_name ?? ctx.org.name} />
            <Field id="s-cid" name="creditor_id" label={t("membership.creditorId")} maxLength={35} defaultValue={settings?.creditor_id ?? ""} placeholder="DE98ZZZ09999999999" className="font-mono tracking-wide" />
          </div>
          <div className="flex flex-wrap gap-4">
            <div className="grid w-full max-w-md content-start gap-2">
              <Label htmlFor="s-iban">IBAN</Label>
              <TypedInput kind="iban" id="s-iban" name="iban" defaultValue={settings?.iban ?? ""} />
            </div>
            <div className="grid content-start gap-2">
              <Label htmlFor="s-bic">{t("membership.bicOptional")}</Label>
              <TypedInput kind="bic" id="s-bic" name="bic" defaultValue={settings?.bic ?? ""} />
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="s-day">{t("membership.dueDay")}</Label>
            <TypedInput kind="number" id="s-day" name="due_day" min={1} max={28} defaultValue={settings?.due_day ?? 15} />
          </div>
        </FormCard>
        <FormCard id="numbers" title={t("membership.numberRange")} description={t("membership.numberRangeHint")}>
          <NumberRangeFields t={t} kind="member" range={range} label={t("membership.numberFormat")} />
        </FormCard>
        <FormCard id="card" title={t("membership.cardLabel")} description={t("membership.cardLabelHint")}>
          <Choice name="card_label" dropdown required options={LABEL_KEYS.map((k) => ({ value: k, label: labelText(k) }))} defaultValue={settings?.card_label ?? DEFAULT_LABEL} label={t("membership.cardLabel")} />
        </FormCard>
        <SaveBar />
      </form>

      <RowGroup id="portal" title={t("portal.title")} description={t("membership.portalHint")}>
        <div className="flex min-h-12 items-center gap-2 px-4 py-2 text-sm">
          <span className="min-w-0 flex-1 truncate font-mono text-xs">{siteUrl(ctx.org.slug, "/portal", ctx.org.site_domain)}</span>
          <CopyButton value={siteUrl(ctx.org.slug, "/portal", ctx.org.site_domain)} label={t("common.copy")} />
        </div>
      </RowGroup>

      {(creating || edit) && (
        <UrlSheet
          params={["new", "edit"]}
          title={edit ? edit.name : t("membership.newType")}
          menu={
            edit && (
              <ActionsMenu>
                <MenuSubmit form="delete-type" icon={<Trash2Icon />} destructive confirm="membership.confirmDeleteType">
                  {t("membership.deleteType")}
                </MenuSubmit>
              </ActionsMenu>
            )
          }
        >
          {edit && (
            <form id="delete-type" action={deleteType} hidden>
              <input type="hidden" name="id" value={edit.id} />
            </form>
          )}
          <TypeForm t={t} type={edit} eventTypes={eventTypes ?? []} roles={(roles ?? []).map((r) => ({ value: r.id, label: t.pick(r.name) }))} />
        </UrlSheet>
      )}
    </Page>
  )
}

function TypeForm({ t, type, eventTypes, roles }: { t: T; type?: Tables<"membership_types">; eventTypes: { id: string; name: string; active: boolean }[]; roles: MultiOption[] }) {
  const counted = type?.visit_event_types ?? []
  // Inactive types only show while this membership type still counts them.
  const offered = eventTypes.filter((e) => e.active || counted.includes(e.id))
  const id = type?.id ?? "new"
  // Full class names (Tailwind only finds literals): hidden while the interval "kein Beitrag" is picked.
  const hideNoFee = "group-has-[input[name=interval][value=none]:checked]/fee:hidden"
  const showNoFee = "hidden group-has-[input[name=interval][value=none]:checked]/fee:block"
  return (
    <form action={saveType} className="grid gap-6">
      {type && <input type="hidden" name="id" value={type.id} />}
      <div className="grid gap-4">
        <Field id={`t-name-${id}`} name="name" label={t("membership.typeName")} required maxLength={100} defaultValue={type?.name ?? ""} placeholder={type ? undefined : t("membership.typePlaceholder")} />
        {type && (
          <div className="grid gap-1">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="hidden" name="active" value="off" />
              <input type="checkbox" className="size-4 accent-primary" name="active" value="on" defaultChecked={type.active} aria-describedby={`t-active-hint-${id}`} />
              {t("membership.typeActive")}
            </label>
            <p id={`t-active-hint-${id}`} className="pl-6 text-xs text-muted-foreground">{t("membership.typeActiveHint")}</p>
          </div>
        )}
        <div className="grid gap-1">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="size-4 accent-primary" name="self_service" value="on" defaultChecked={type?.self_service ?? true} aria-describedby={`t-self-hint-${id}`} />
            {t("membership.assign.selfService")}
          </label>
          <p id={`t-self-hint-${id}`} className="pl-6 text-xs text-muted-foreground">{t("membership.assign.selfServiceHint")}</p>
        </div>
        <div className="grid gap-1">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="size-4 accent-primary" name="once_per_person" value="on" defaultChecked={type?.once_per_person ?? false} aria-describedby={`t-once-hint-${id}`} />
            {t("membership.assign.oncePerPerson")}
          </label>
          <p id={`t-once-hint-${id}`} className="pl-6 text-xs text-muted-foreground">{t("membership.assign.oncePerPersonHint")}</p>
        </div>
      </div>
      <Section title={t("membership.costsSection")}>
        <div className="group/fee grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor={`t-int-${id}`}>{t("membership.interval")}</Label>
            <Choice id={`t-int-${id}`} name="interval" label={t("membership.interval")} required defaultValue={type?.interval ?? "year"} options={INTERVALS.map((i) => ({ value: i, label: t(`membership.intervals.${i}`) }))} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className={`grid content-start gap-2 ${hideNoFee}`}>
              <Label htmlFor={`t-fee-${id}`}>{t("membership.fee")}</Label>
              <TypedInput kind="money" id={`t-fee-${id}`} name="fee" defaultValue={type?.fee_cents ? formatMoney(type.fee_cents) : ""} />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-primary" name="fee_is_minimum" value="on" defaultChecked={type?.fee_is_minimum ?? false} aria-describedby={`t-min-hint-${id}`} />
                {t("membership.feeIsMinimum")}
              </label>
              <p id={`t-min-hint-${id}`} className="text-xs text-muted-foreground">{t("membership.feeIsMinimumHint")}</p>
            </div>
            <div className="grid content-start gap-2">
              <Label htmlFor={`t-entry-${id}`}>{t("membership.entryFee")}</Label>
              <TypedInput kind="money" id={`t-entry-${id}`} name="entry_fee" defaultValue={type?.entry_fee_cents ? formatMoney(type.entry_fee_cents) : ""} />
              <p className={`text-xs text-muted-foreground ${showNoFee}`}>{t("membership.noFeeHint")}</p>
            </div>
          </div>
          <div className={`grid gap-2 ${hideNoFee}`}>
            <Label htmlFor={`t-prorate-${id}`}>{t("membership.prorate")}</Label>
            <Choice id={`t-prorate-${id}`} name="prorate" dropdown label={t("membership.prorate")} required defaultValue={type?.prorate ? type.prorate_by : "none"} options={["none", ...PRORATE_BY].map((x) => ({ value: x, label: t.dynamic(`membership.prorateBy.${x}`) }))} />
            <p className="text-xs text-muted-foreground">{t("membership.prorateHint")}</p>
          </div>
        </div>
      </Section>
      <Section title={t("membership.termSection")}>
        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid content-start gap-2">
              <Label htmlFor={`t-term-${id}`}>{t("membership.assign.term")}</Label>
              <TypedInput kind="number" id={`t-term-${id}`} name="term_months" min={1} max={120} defaultValue={type?.term_months ?? ""} />
              <p className="text-xs text-muted-foreground">{t("membership.assign.termHint")}</p>
            </div>
            <div className="grid content-start gap-2">
              <Label htmlFor={`t-notice-${id}`}>{t("membership.noticeMonths")}</Label>
              <TypedInput kind="number" id={`t-notice-${id}`} name="notice_months" min={0} max={24} defaultValue={type?.notice_months ?? 0} />
            </div>
          </div>
          <div className="grid gap-1">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-primary" name="additional" value="on" defaultChecked={type?.additional ?? false} aria-describedby={`t-add-hint-${id}`} />
              {t("membership.assign.additional")}
            </label>
            <p id={`t-add-hint-${id}`} className="pl-6 text-xs text-muted-foreground">{t("membership.assign.additionalHint")}</p>
          </div>
        </div>
      </Section>
      <Section title={t("membership.visitsSection")}>
        <div className="grid gap-4">
          <div className="grid content-start gap-2 sm:max-w-[calc(50%-0.5rem)]">
            <Label htmlFor={`t-visits-${id}`}>{t("membership.visitLimit")}</Label>
            <TypedInput kind="number" id={`t-visits-${id}`} name="visit_limit" min={1} max={1000} defaultValue={type?.visit_limit ?? ""} placeholder="∞" />
          </div>
          {offered.length > 0 && (
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm font-medium">{t("membership.countRule")}</legend>
              <AllOrSome name="visit_event_types" allLabel={t("membership.countAll")} options={offered.map((e) => ({ value: e.id, label: e.name }))} defaultValue={counted} />
            </fieldset>
          )}
        </div>
      </Section>
      <Section title={t("membership.assign.section")}>
        <div className="grid gap-2">
          <Label htmlFor={`t-roles-${id}`}>{t("membership.assign.roles")}</Label>
          <MultiSelect name="assign_roles" id={`t-roles-${id}`} options={roles} defaultValue={type?.assign_roles ?? []} placeholder={t("membership.assign.rolesPlaceholder")} />
          <p className="text-xs text-muted-foreground">{t("membership.assign.rolesHint")}</p>
        </div>
      </Section>
      <SaveBar label={type ? undefined : t("membership.createType")} always={!type} />
    </form>
  )
}

export const instant = false
