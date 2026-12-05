import { FileTextIcon, SignatureIcon, Trash2Icon } from "lucide-react"
import { SaveBar } from "@/components/save-bar"
import { ActionsMenu, MenuLink } from "@/components/actions-menu"
import { Page, PageHeader } from "@/components/page"
import { DataTable } from "@/components/data-table"
import { Notice } from "@/components/notice"
import { SubmitButton } from "@/components/submit-button"
import { UrlSheet } from "@/components/url-sheet"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { getT } from "@/i18n/server"
import { requirePerm } from "@/lib/context"
import { param, withParams } from "@/lib/url"
import { createTemplate, restoreTemplate, saveSignature } from "./actions"
import { imageUrl } from "@/lib/images"

// Letter templates: roots' defaults (org_id null) + the org's own. Click → fill in (/files/templates/<id>).
export default async function TemplatesPage({ searchParams }: PageProps<"/files/templates">) {
  const ctx = await requirePerm("org.files.view")
  const t = await getT()
  const sp = await searchParams
  const canManage = ctx.can("org.files.manage")
  const creating = canManage && param(sp, "new") === "template"
  const trash = canManage && param(sp, "trash") === "1"
  // From a contact's "Brief erstellen": keep the contact for the template that gets picked.
  const contact = param(sp, "contact")
  const rental = param(sp, "rental")
  const forContact = contact && /^[0-9a-f-]{36}$/.test(contact) ? `?contact=${contact}${rental && /^[0-9a-f-]{36}$/.test(rental) ? `&rental=${rental}` : ""}` : ""
  const editingSignature = canManage && param(sp, "edit") === "signature"
  const { data: org } = editingSignature ? await ctx.supabase.from("orgs").select("signature_path").eq("id", ctx.org.id).single() : { data: null }
  const sigUrl = org?.signature_path ? imageUrl(org.signature_path) : null
  const cols = "id, org_id, name, updated_at"
  const { data } = trash
    ? await ctx.supabase.from("letter_templates").select(cols).eq("org_id", ctx.org.id).not("deleted_at", "is", null).order("deleted_at", { ascending: false })
    : await ctx.supabase.from("letter_templates").select(cols).or(`org_id.is.null,org_id.eq.${ctx.org.id}`).is("deleted_at", null).order("name")
  // Own templates first, then the defaults.
  const rows = [...(data ?? [])].sort((a, b) => Number(a.org_id === null) - Number(b.org_id === null))

  return (
    <Page>
      <PageHeader
        area="files"
        title={trash ? t("letters.trash") : t("letters.title")}
        menu={
          canManage && (
            <ActionsMenu>
              <MenuLink href={withParams(sp, { edit: "signature" })} icon={<SignatureIcon />}>
                {t("letters.signature")}
              </MenuLink>
              <MenuLink href={trash ? "/files/templates" : "/files/templates?trash=1"} icon={trash ? <FileTextIcon /> : <Trash2Icon />}>
                {trash ? t("letters.backToTemplates") : t("letters.trash")}
              </MenuLink>
            </ActionsMenu>
          )
        }
        primary={canManage && !trash ? { href: withParams(sp, { new: "template" }), label: t("letters.new") } : undefined}
      />
      <Notice error={!creating ? param(sp, "error") : undefined} ok={param(sp, "ok")} />
      {trash && <p className="text-sm text-muted-foreground">{t("letters.trashHint", { days: 30 })}</p>}
      <DataTable
        rows={rows}
        rowKey={(r) => r.id}
        rowHref={trash ? undefined : (r) => `/files/templates/${r.id}${forContact}`}
        empty={trash ? t("letters.emptyTrash") : t("letters.empty")}
        columns={[
          { header: t("letters.name"), cell: (r) => <span className="font-medium">{r.name}</span> },
          { header: t("letters.kind"), cell: (r) => <Badge variant={r.org_id ? "secondary" : "outline"}>{r.org_id ? t("letters.own") : t("letters.default")}</Badge> },
          {
            header: trash ? "" : t("letters.updated"),
            className: "whitespace-nowrap",
            cell: (r) =>
              trash ? (
                <form action={restoreTemplate}>
                  <input type="hidden" name="id" value={r.id} />
                  <SubmitButton size="sm" variant="outline">
                    {t("letters.restore")}
                  </SubmitButton>
                </form>
              ) : r.org_id ? (
                t.date(r.updated_at)
              ) : (
                ""
              ),
          },
        ]}
      />

      {creating && (
        <UrlSheet params={["new"]} title={t("letters.new")} compact>
          <Notice error={param(sp, "error")} />
          <form action={createTemplate} className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="t-name">{t("letters.name")}</Label>
              <Input id="t-name" name="name" required maxLength={120} autoFocus />
            </div>
            <SaveBar label={t("letters.create")} always />
          </form>
        </UrlSheet>
      )}
      {editingSignature && (
        <UrlSheet params={["edit"]} title={t("letters.signature")} description={t("letters.signatureHint")}>
          <div className="grid gap-4">
            {sigUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- the stored signature, shown as is
              <img src={sigUrl} alt={t("letters.signature")} className="h-20 max-w-full justify-self-start rounded-md border bg-white object-contain p-2" />
            )}
            <form action={saveSignature} className="grid gap-2">
              <Label htmlFor="sig-file">{sigUrl ? t("letters.signatureReplace") : t("letters.signature")}</Label>
              <Input id="sig-file" type="file" name="file" accept="image/png,image/jpeg,image/webp" required />
              <SubmitButton size="sm" className="justify-self-start">
                {t("common.upload")}
              </SubmitButton>
            </form>
            {sigUrl && (
              <form action={saveSignature}>
                <input type="hidden" name="remove" value="1" />
                <SubmitButton size="sm" variant="ghost" className="text-destructive hover:text-destructive" data-confirm="letters.confirmSignatureRemove">
                  {t("letters.signatureRemove")}
                </SubmitButton>
              </form>
            )}
          </div>
        </UrlSheet>
      )}
    </Page>
  )
}

export const instant = false
