import Link from "next/link"
import { MailIcon, Trash2Icon } from "lucide-react"
import { ActionsMenu, MenuSubmit } from "@/components/actions-menu"
import { Choice } from "@/components/choice"
import { ContactPicker } from "@/components/contact-picker"
import { InfoTip } from "@/components/info-tip"
import { Notice } from "@/components/notice"
import { SaveBar } from "@/components/save-bar"
import { AddLink, Section } from "@/components/section"
import { SubmitButton } from "@/components/submit-button"
import { TypedInput } from "@/components/typed-input"
import { UrlSheet } from "@/components/url-sheet"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RIGHTS } from "@/events/access"
import type { T } from "@/i18n/translate"
import type { getContext } from "@/lib/context"
import { param, withParams, type SearchParams } from "@/lib/url"
import { invitePromoter, removePromoter, resendPromoterLink, updatePromoter } from "./promoter-actions"

type Ctx = Awaited<ReturnType<typeof getContext>>
type Row = { id: string; contact_id: string; guest_list_id: string | null } & Record<`can_${(typeof RIGHTS)[number]}`, boolean>

// Promoter: contacts who may change parts of this event in the member area (Events tab). The list with their rights
// (info icon), "+ Promoter einladen" (?new=promoter: contact, guest list, rights) and editing one (?edit=<access id>).
export async function PromoterSection({ ctx, t, ev, sp, canManage }: { ctx: Ctx; t: T; ev: { id: string; title: string }; sp: SearchParams; canManage: boolean }) {
  const lists = ctx.modules.has("guestlists")
  const [{ data: rows }, { data: guestLists }] = await Promise.all([
    ctx.supabase.from("event_access").select("id, contact_id, guest_list_id, can_details, can_image, can_lineup, can_guests, can_stats, contacts(first_name, last_name, company, email)").eq("org_id", ctx.org.id).eq("event_id", ev.id).order("created_at"),
    lists ? ctx.supabase.from("guest_lists").select("id, name, quota").eq("org_id", ctx.org.id).eq("event_id", ev.id).is("deleted_at", null).order("name") : Promise.resolve({ data: [] }),
  ])
  if (!canManage && !rows?.length) return null
  const nameOf = (r: NonNullable<typeof rows>[number]) => [r.contacts?.first_name, r.contacts?.last_name].filter(Boolean).join(" ") || r.contacts?.company || r.contacts?.email || "–"
  const editing = canManage ? rows?.find((r) => r.id === param(sp, "edit")) : undefined
  const creating = canManage && param(sp, "new") === "promoter"
  const rightsText = (r: Row) => RIGHTS.filter((x) => r[`can_${x}`]).map((x) => t.dynamic(`eventsPage.promoters.rights.${x}`)).join(", ") || "–"

  const fields = (r?: Row) => (
    <>
      <input type="hidden" name="event" value={ev.id} />
      {lists && (
        <div className="grid gap-2">
          <Label htmlFor="pr-list">{t("eventsPage.promoters.list")}</Label>
          <Choice
            id="pr-list"
            name="list"
            dropdown
            label={t("eventsPage.promoters.list")}
            emptyLabel={t("eventsPage.promoters.noList")}
            defaultValue={r ? (r.guest_list_id ?? "") : "new"}
            options={[...(guestLists ?? []).map((l) => ({ value: l.id, label: l.quota ? `${l.name} · ${l.quota}` : l.name })), { value: "new", label: t("eventsPage.promoters.newList") }]}
          />
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
            <Input name="list_name" placeholder={t("eventsPage.promoters.newListName")} maxLength={100} aria-label={t("eventsPage.promoters.newListName")} />
            <TypedInput kind="number" name="quota" min={1} placeholder={t("eventsPage.promoters.quota")} aria-label={t("eventsPage.promoters.quota")} />
          </div>
          <p className="text-xs text-muted-foreground">{t("eventsPage.promoters.newListHint")}</p>
        </div>
      )}
      <fieldset className="grid gap-1">
        <legend className="mb-1 text-sm font-medium">{t("eventsPage.promoters.mayChange")}</legend>
        {RIGHTS.filter((x) => x !== "guests" || lists).map((x) => (
          <label key={x} className="flex min-h-8 w-fit items-center gap-2 text-sm">
            <input type="checkbox" name={`can_${x}`} value="on" defaultChecked={r ? r[`can_${x}`] : x !== "stats"} className="size-4 accent-primary" />
            {t.dynamic(`eventsPage.promoters.rights.${x}`)}
          </label>
        ))}
      </fieldset>
    </>
  )

  return (
    <>
      <Section id="promoters" title={t("eventsPage.promoters.title")}>
        {rows?.length ? (
          <ul className="grid gap-1">
            {rows.map((r) => (
              <li key={r.id} className="flex min-h-9 items-center gap-2 text-sm">
                {canManage ? (
                  <Link href={withParams(sp, { edit: r.id, new: undefined })} className="min-w-0 flex-1 truncate hover:underline">
                    {nameOf(r)}
                  </Link>
                ) : (
                  <span className="min-w-0 flex-1 truncate">{nameOf(r)}</span>
                )}
                <InfoTip label={t("eventsPage.promoters.rightsOf", { name: nameOf(r) })}>{rightsText(r)}</InfoTip>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t("eventsPage.promoters.none")}</p>
        )}
        {canManage && <AddLink href={withParams(sp, { new: "promoter", edit: undefined })}>{t("eventsPage.promoters.invite")}</AddLink>}
      </Section>

      {creating && (
        <UrlSheet params={["new"]} title={t("eventsPage.promoters.invite")} description={t("eventsPage.promoters.inviteHint")}>
          <Notice error={param(sp, "error")} />
          <form action={invitePromoter} className="grid gap-4">
            <ContactPicker name="contact_id" label={t("eventsPage.promoters.contact")} placeholder={t("forms.linkContactPlaceholder")} />
            {fields()}
            <SaveBar label={t("eventsPage.promoters.inviteSend")} always />
          </form>
        </UrlSheet>
      )}

      {editing && (
        <UrlSheet
          params={["edit"]}
          title={nameOf(editing)}
          meta={editing.contacts?.email ?? undefined}
          actions={
            <form action={resendPromoterLink}>
              <input type="hidden" name="event" value={ev.id} />
              <input type="hidden" name="id" value={editing.id} />
              <SubmitButton size="sm" variant="outline" data-confirm="eventsPage.promoters.confirmResend">
                <MailIcon /> {t("eventsPage.promoters.resend")}
              </SubmitButton>
            </form>
          }
          menu={
            <ActionsMenu>
              <MenuSubmit form="remove-promoter" icon={<Trash2Icon />} destructive confirm="eventsPage.promoters.confirmRemove">
                {t("eventsPage.promoters.remove")}
              </MenuSubmit>
            </ActionsMenu>
          }
        >
          <Notice error={param(sp, "error")} />
          <form action={updatePromoter} className="grid gap-4">
            <input type="hidden" name="id" value={editing.id} />
            {fields(editing)}
            <SaveBar />
          </form>
          <form id="remove-promoter" action={removePromoter} hidden>
            <input type="hidden" name="event" value={ev.id} />
            <input type="hidden" name="id" value={editing.id} />
          </form>
        </UrlSheet>
      )}
    </>
  )
}
