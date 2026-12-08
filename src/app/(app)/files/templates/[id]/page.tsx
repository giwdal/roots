import Link from "next/link"
import { notFound } from "next/navigation"
import { CopyIcon, PencilIcon, Trash2Icon } from "lucide-react"
import { ActionsMenu, MenuSubmit } from "@/components/actions-menu"
import { SaveBar } from "@/components/save-bar"
import { Notice } from "@/components/notice"
import { Page, PageHeader } from "@/components/page"
import { RichTextEditor } from "@/components/rich-text-editor"
import { SubmitButton } from "@/components/submit-button"
import { UrlSheet } from "@/components/url-sheet"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { docI18n, getT } from "@/i18n/server"
import { localeNames, locales } from "@/i18n/config"
import { Choice } from "@/components/choice"
import { requirePerm } from "@/lib/context"
import { param, withParams } from "@/lib/url"
import { PLACEHOLDERS, readFields } from "@/letters/model"
import { contactVars, letterhead, letterT, loadTemplate } from "@/letters/server"
import { copyTemplate, saveTemplate, trashTemplate } from "../actions"
import { Composer } from "./composer"
import { FieldsEditor } from "./fields-editor"

export default async function TemplatePage({ params, searchParams }: PageProps<"/files/templates/[id]">) {
  const { id } = await params
  const ctx = await requirePerm("org.files.view")
  const t = await getT()
  const sp = await searchParams
  const contactId = param(sp, "contact")
  const rentalId = param(sp, "rental")
  const canPickContact = ctx.can("crm.view")
  const [template, head, { data: contact }] = await Promise.all([
    loadTemplate(ctx, id),
    letterhead(ctx),
    contactId && canPickContact
      ? ctx.supabase.from("contacts").select("id, first_name, last_name, company, email").eq("id", contactId).eq("org_id", ctx.org.id).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  if (!template) notFound()
  // The letter is filled in the template's language, whoever looks at it.
  const filled = contactId && canPickContact ? await contactVars(ctx, letterT(template.locale), contactId, rentalId) : null
  const doc = docI18n(template.locale)
  const own = template.org_id !== null
  const canManage = ctx.can("org.files.manage")
  const editing = own && canManage && param(sp, "edit") === "1"
  const fields = readFields(template.fields)

  return (
    <Page size="record">
      <PageHeader
        crumbs={[{ href: "/files", label: t("files.title") }, { href: "/files/templates", label: t("letters.tabs.templates") }, { label: template.name }]}
        title={template.name}
        badge={<Badge variant={own ? "secondary" : "outline"}>{own ? t("letters.own") : t("letters.default")}</Badge>}
        description={!own ? t("letters.defaultHint") : undefined}
        actions={
          canManage &&
          (own ? (
            <Button render={<Link href={withParams(sp, { edit: "1" })} scroll={false} />} nativeButton={false} size="sm" variant="outline">
              <PencilIcon /> {t("letters.edit")}
            </Button>
          ) : (
            <SubmitButton form="copy-template" size="sm" variant="outline">
              <CopyIcon /> {t("letters.copy")}
            </SubmitButton>
          ))
        }
        menu={
          canManage &&
          own && (
            <ActionsMenu>
              <MenuSubmit form="copy-template" icon={<CopyIcon />}>
                {t("letters.duplicate")}
              </MenuSubmit>
              <MenuSubmit form="trash-template" icon={<Trash2Icon />} destructive>
                {t("letters.toTrash")}
              </MenuSubmit>
            </ActionsMenu>
          )
        }
      />
      {canManage && (
        <>
          <form id="copy-template" action={copyTemplate} hidden>
            <input type="hidden" name="id" value={template.id} />
          </form>
          <form id="trash-template" action={trashTemplate} hidden>
            <input type="hidden" name="id" value={template.id} />
          </form>
        </>
      )}
      <Notice error={!editing ? param(sp, "error") : undefined} ok={!editing ? param(sp, "ok") : undefined} />

      <Composer
        template={{ id: template.id, name: template.name, title: template.title, body: template.body, letterhead: template.letterhead }}
        fields={fields}
        seller={head.seller}
        logoUrl={head.logoUrl}
        signatureUrl={template.sign ? head.signatureUrl : null}
        doc={doc}
        orgName={head.seller.legal_name ?? ctx.org.name}
        initialContact={contact ? { id: contact.id, label: [contact.first_name, contact.last_name].filter(Boolean).join(" ") || contact.company || contact.email || "–", detail: contact.email ?? "" } : null}
        initialFilled={filled}
        canManage={canManage}
        canPickContact={canPickContact}
        rentalId={filled?.rentalId ?? null}
      />

      {editing && (
        <UrlSheet params={["edit"]} title={t("letters.edit")} description={template.name} wide>
          <Notice error={param(sp, "error")} ok={param(sp, "ok")} />
          <form action={saveTemplate} className="grid gap-5">
            <input type="hidden" name="id" value={template.id} />
            <div className="grid gap-2">
              <Label htmlFor="t-name">{t("letters.name")}</Label>
              <Input id="t-name" name="name" required maxLength={120} defaultValue={template.name} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="t-title">{t("letters.heading")}</Label>
              <Input id="t-title" name="title" maxLength={200} defaultValue={template.title} aria-describedby="t-title-help" />
              <p id="t-title-help" className="text-xs text-muted-foreground">
                {t("letters.headingHelp")}
              </p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="t-body">{t("letters.body")}</Label>
              <RichTextEditor id="t-body" name="body" defaultValue={template.body} placeholders={[...PLACEHOLDERS, ...fields.map((f) => f.key)]} />
              <p className="text-xs text-muted-foreground">{t("letters.bodyHelp")}</p>
            </div>
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">{t("letters.fields")}</legend>
              <p className="text-xs text-muted-foreground">{t("letters.fieldsHelp")}</p>
              <FieldsEditor name="fields" defaultValue={fields} />
            </fieldset>
            <div className="grid gap-2">
              <Label htmlFor="t-locale">{t("letters.locale")}</Label>
              <Choice id="t-locale" name="locale" required label={t("letters.locale")} defaultValue={template.locale} options={locales.map((l) => ({ value: l, label: localeNames[l] }))} />
              <p className="text-xs text-muted-foreground">{t("letters.localeHelp")}</p>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox name="sign" defaultChecked={template.sign} className="mt-0.5" />
              <span className="grid gap-0.5">
                {t("letters.sign")}
                <span className="text-xs text-muted-foreground">{t(head.signatureUrl ? "letters.signHelp" : "letters.signMissing")}</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox name="letterhead" defaultChecked={template.letterhead} className="mt-0.5" />
              <span className="grid gap-0.5">
                {t("letters.letterhead")}
                <span className="text-xs text-muted-foreground">{t("letters.letterheadHelp")}</span>
              </span>
            </label>
            <SaveBar />
          </form>
        </UrlSheet>
      )}
    </Page>
  )
}

export const instant = false
