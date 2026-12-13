import { FormCard, RecordLayout } from "@/components/page"
import { Choice } from "@/components/choice"
import { Notice } from "@/components/notice"
import { SaveBar } from "@/components/save-bar"
import { TagSelect } from "@/components/tag-select"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { CONTACT_INPUTS, MEMBERSHIP_INPUTS, type Element, type Purpose } from "@/forms/elements"
import { accessOf, nextOf } from "@/forms/links"
import { CONFIRM_PLACEHOLDERS, confirmOf, sendsThanks } from "@/forms/confirm"
import { RichTextEditor } from "@/components/rich-text-editor"
import { getT } from "@/i18n/server"
import { requirePerm } from "@/lib/context"
import { loadFields } from "@/lib/custom-fields"
import { param, siteUrl } from "@/lib/url"
import { saveForm } from "../actions"
import { ElementRows } from "./element-rows"
import { formHeader } from "./header"
import { ConfirmMode, ReplyMode } from "./confirm-mode"

// Aufbau: the form's elements (inline rows) and its settings in one form with one SaveBar, like Tally's builder.
export default async function FormBuilderPage({ params, searchParams }: PageProps<"/forms/[id]">) {
  const { id } = await params
  const sp = await searchParams
  const ctx = await requirePerm("forms.view")
  const t = await getT()
  const canManage = ctx.can("forms.manage")
  const [{ form, header }, defs, { data: tagRows }, { data: types }, { data: others }, { data: tpls }] = await Promise.all([
    formHeader(ctx, id, "builder", param(sp, "new")),
    loadFields(ctx.supabase, ctx.org.id, "contacts"),
    ctx.supabase.rpc("contact_tags", { p_org: ctx.org.id }),
    ctx.supabase.from("membership_types").select("id, name").eq("org_id", ctx.org.id).eq("active", true).eq("self_service", true).order("name"),
    ctx.supabase.from("forms").select("id, title").eq("org_id", ctx.org.id).neq("id", id).is("deleted_at", null).order("title").limit(50),
    ctx.supabase.from("email_templates").select("id, name, subject, body").eq("org_id", ctx.org.id).order("name"),
  ])
  const purpose = form.purpose as Purpose
  // Choice fields carry their choices, so the builder can limit what this form offers.
  const fields = [
    ...Object.entries(CONTACT_INPUTS).map(([k, v]) => ({ value: k, label: t.dynamic(v.label) })),
    ...defs.map((d) => ({ value: `custom.${d.key}`, label: d.label, ...(d.type === "select" && { choices: d.options.map((o) => ({ value: o, label: o })) }) })),
    ...(purpose === "membership"
      ? Object.entries(MEMBERSHIP_INPUTS).map(([k, v]) => ({ value: k, label: t.dynamic(v.label), ...(k === "membership.type" && { choices: (types ?? []).map((x) => ({ value: x.id, label: x.name })) }) }))
      : []),
  ]
  const settings = form.settings as { tags?: string[]; auto_accept?: boolean; reply_template_id?: string }
  const confirm = confirmOf(form.settings)
  const mailTemplates = (tpls ?? []).map((x) => ({ id: x.id, name: x.name, subject: x.subject, hasLink: /\{confirm_(button|link)\}/.test(x.body) }))
  const next = nextOf(form.settings)
  const nextChoice = !next ? "" : "portal" in next ? "portal" : "form" in next ? `form:${next.form}` : "url"
  const urlPrefix = siteUrl(ctx.org.slug, "/f/", ctx.org.site_domain).replace(/^https?:\/\//, "")

  return (
    <>
      {header}
      <Notice error={param(sp, "error")} ok={param(sp, "ok")} />
      <form id="form-builder" action={saveForm}>
        <input type="hidden" name="id" value={form.id} />
        <RecordLayout
          aside={
            <FormCard id="form-settings" title={t("forms.settings")}>
              <fieldset disabled={!canManage} className="grid gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="s-title">{t("forms.formTitle")}</Label>
                  <Input id="s-title" name="title" required maxLength={200} defaultValue={form.title} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="s-slug">{t("forms.slug")}</Label>
                  <Input id="s-slug" name="slug" required maxLength={80} defaultValue={form.slug} aria-describedby="s-slug-help" />
                  <p id="s-slug-help" className="truncate text-xs text-muted-foreground">
                    {urlPrefix}
                    {form.slug}
                  </p>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="s-access">{t("forms.access")}</Label>
                  <Choice id="s-access" name="access" label={t("forms.access")} required defaultValue={accessOf(form.settings)} options={(["public", "link"] as const).map((a) => ({ value: a, label: t(`forms.accessOptions.${a}`) }))} />
                  <p className="text-xs text-muted-foreground">{t("forms.accessHint")}</p>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="s-intro">{t("forms.intro")}</Label>
                  <Textarea id="s-intro" name="intro" rows={3} maxLength={5000} defaultValue={form.intro ?? ""} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="s-tags">{t("forms.tags")}</Label>
                  <TagSelect id="s-tags" name="tags" options={(tagRows ?? []) as unknown as string[]} defaultValue={settings.tags ?? []} creatable disabled={!canManage} />
                  <p className="text-xs text-muted-foreground">{t("forms.tagsHelp")}</p>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="s-next">{t("forms.next")}</Label>
                  <Choice
                    id="s-next"
                    name="next"
                    label={t("forms.next")}
                    dropdown
                    emptyLabel={t("forms.nextThanks")}
                    defaultValue={nextChoice}
                    options={[
                      { value: "portal", label: t("forms.nextPortal") },
                      ...(others ?? []).map((o) => ({ value: `form:${o.id}`, label: t("forms.nextForm", { form: o.title }) })),
                      { value: "url", label: t("forms.nextUrl") },
                    ]}
                  />
                  <Input name="next_url" type="url" placeholder="https://" maxLength={2000} defaultValue={next && "url" in next ? next.url : ""} aria-label={t("forms.nextUrl")} />
                  <p className="text-xs text-muted-foreground">{t("forms.nextHint")}</p>
                </div>
                {form.purpose === "membership" && (
                  <div className="grid gap-1">
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="auto_accept" value="on" defaultChecked={settings.auto_accept ?? false} className="size-4 accent-primary" />
                      {t("forms.autoAccept")}
                    </label>
                    <p className="text-xs text-muted-foreground">{t("forms.autoAcceptHint")}</p>
                  </div>
                )}
              </fieldset>
            </FormCard>
          }
        >
          <FormCard id="form-elements" title={t("forms.elements")} description={t(purpose === "membership" ? "forms.elementsHintMembership" : "forms.elementsHint")}>
            <ElementRows initial={form.elements as unknown as Element[]} fields={fields} membership={purpose === "membership"} disabled={!canManage} />
          </FormCard>
          <FormCard id="confirm" title={t("forms.confirmTitle")} description={t("forms.confirmHint")}>
            <fieldset disabled={!canManage} className="grid gap-4">
              <label className="flex min-h-8 w-fit items-center gap-2 text-sm">
                <input type="checkbox" name="confirm" value="on" defaultChecked={!!confirm} className="size-4 accent-primary" /> {t("forms.confirmOn")}
              </label>
              <ConfirmMode
                templates={mailTemplates}
                confirmTemplate={confirm && "template_id" in confirm ? confirm.template_id : null}
                mode={confirm && "template_id" in confirm ? "template" : "quick"}
                canSaveTemplate={ctx.can("email.manage")}
                disabled={!canManage}
                quick={
                  <>
                    <div className="grid gap-2">
                      <Label htmlFor="s-confirm-subject">{t("forms.confirmSubjectLabel")}</Label>
                      <Input id="s-confirm-subject" name="confirm_subject" maxLength={200} defaultValue={(confirm && "subject" in confirm && confirm.subject) || t("forms.confirmDefaultSubject")} />
                    </div>
                    <div className="grid gap-2">
                      <Label>{t("forms.confirmBody")}</Label>
                      <RichTextEditor name="confirm_body" defaultValue={(confirm && "body" in confirm && confirm.body) || t("forms.confirmDefaultBody")} placeholders={CONFIRM_PLACEHOLDERS} disabled={!canManage} />
                    </div>
                  </>
                }
              />
            </fieldset>
          </FormCard>
          <FormCard id="thanks" title={t("forms.thanksTitle")}>
            <div className="grid gap-4">
              <ReplyMode templates={mailTemplates} replyTemplate={settings.reply_template_id ?? null} on={sendsThanks(form.settings)} successText={form.success_text ?? ""} disabled={!canManage} />
            </div>
          </FormCard>
        </RecordLayout>
        {canManage && <SaveBar />}
      </form>
    </>
  )
}

export const instant = false
