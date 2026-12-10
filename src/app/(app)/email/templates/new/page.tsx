import { notFound } from "next/navigation"
import { Notice } from "@/components/notice"
import { Page, PageHeader } from "@/components/page"
import { builtInTemplate } from "@/email/event-mail"
import { sampleContext } from "@/email/samples"
import { getT } from "@/i18n/server"
import { requirePerm } from "@/lib/context"
import { imageUrlOn } from "@/lib/images"
import { param, siteUrl } from "@/lib/url"
import { TemplateEditor } from "../editor"

// "+ Neue Vorlage": nothing stored until "E-Mail-Vorlage anlegen". ?context=shop|form|event|member picks the sample data
// (the shop and forms link here); event and shop mails start from roots' built-in mail ({message} + {button}).
export default async function NewTemplatePage({ searchParams }: PageProps<"/email/templates/new">) {
  const ctx = await requirePerm("email.manage")
  if (!ctx.modules.has("email")) notFound()
  const t = await getT()
  const sp = await searchParams
  const context = sampleContext(param(sp, "context"))
  const { data: org } = await ctx.supabase.from("orgs").select("name, slug, logo_path, site_domain").eq("id", ctx.org.id).single()
  if (!org) notFound()
  const start = context === "event" || context === "shop" ? builtInTemplate(t) : { subject: "", body: "", format: "rich" }
  const title = t("email.templates.new")
  return (
    <Page size="record">
      <PageHeader crumbs={[{ href: "/email/templates", label: t("nav.emailTemplates") }, { label: title }]} title={title} />
      <Notice error={param(sp, "error")} />
      <TemplateEditor
        template={{ id: null, name: "", ...start }}
        context={context}
        view={param(sp, "view") === "preview" ? "preview" : "edit"}
        width={param(sp, "width") === "phone" ? "phone" : "desktop"}
        org={{ name: org.name, logo: imageUrlOn(org.logo_path, org.site_domain) }}
        email={ctx.email}
        link={siteUrl(org.slug, "", org.site_domain)}
        canManage
      />
    </Page>
  )
}

export const instant = false
