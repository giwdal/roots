import Link from "next/link"
import { redirect } from "next/navigation"
import { ChevronRightIcon, PlugIcon } from "lucide-react"
import { Notice } from "@/components/notice"
import { Page, PageHeader } from "@/components/page"
import { RowGroup } from "@/components/section"
import { getT } from "@/i18n/server"
import { requirePerm } from "@/lib/context"
import { param } from "@/lib/url"

// E-Mail › Einstellungen (the gear): the email provider. Templates have their own page (/email/templates).
export default async function EmailSettingsPage({ searchParams }: PageProps<"/email/settings">) {
  const ctx = await requirePerm("email.view")
  const t = await getT()
  const sp = await searchParams
  // Old links of the templates sheet that lived here.
  const edit = param(sp, "edit")
  if (edit) redirect(/^[0-9a-f-]{36}$/.test(edit) ? `/email/templates/${edit}` : "/email/templates/new")
  if (param(sp, "new")) redirect("/email/templates/new")
  return (
    <Page size="form">
      <PageHeader crumbs={[{ href: "/email", label: t("nav.emails") }, { label: t("email.settings.title") }]} title={t("email.settings.title")} />
      <Notice error={param(sp, "error")} ok={param(sp, "ok")} />
      {ctx.can("org.integrations.manage") ? (
        <RowGroup id="provider" title={t("email.settings.provider")} description={t("email.settings.providerHint")}>
          <Link href="/settings/integrations" className="flex min-h-12 items-center gap-3 px-4 py-3 text-sm hover:bg-muted">
            <PlugIcon className="size-4 text-muted-foreground" />
            <span className="flex-1">{t("email.settings.providerLink")}</span>
            <ChevronRightIcon className="size-4 text-muted-foreground" />
          </Link>
        </RowGroup>
      ) : (
        <p className="text-sm text-muted-foreground">{t("email.settings.providerHint")}</p>
      )}
    </Page>
  )
}

export const instant = false
