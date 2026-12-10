import Link from "next/link"
import { notFound } from "next/navigation"
import { ChevronRightIcon, CopyIcon, StarIcon, StarOffIcon, Trash2Icon } from "lucide-react"
import { ActionsMenu, MenuSubmit } from "@/components/actions-menu"
import { Notice } from "@/components/notice"
import { Page, PageHeader } from "@/components/page"
import { RowGroup } from "@/components/section"
import { Badge } from "@/components/ui/badge"
import { TEMPLATE_COLS } from "@/email/event-mail"
import { sampleContext, type SampleContext } from "@/email/samples"
import type { Usage } from "@/email/usage"
import { templateUsage } from "@/email/usage-server"
import { getT } from "@/i18n/server"
import type { T } from "@/i18n/translate"
import { requirePerm } from "@/lib/context"
import { imageUrlOn } from "@/lib/images"
import { param, siteUrl } from "@/lib/url"
import { defaultTemplate, deleteTemplate, duplicateTemplate } from "../../actions"
import { TemplateEditor } from "../editor"

// The preview starts with the sample of where the template is used first (?context= picks another).
const CONTEXT: Record<Usage["kind"], SampleContext> = { workflow: "member", form: "form", shop: "shop", event: "event", default: "event" }

// One email template: edit with live preview, test mail, and where it is used (Verwendet in).
export default async function TemplatePage({ params, searchParams }: PageProps<"/email/templates/[id]">) {
  const { id } = await params
  const ctx = await requirePerm("email.view")
  const t = await getT()
  const sp = await searchParams
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound()
  const [{ data: x }, usageMap, { data: org }] = await Promise.all([
    ctx.supabase.from("email_templates").select(TEMPLATE_COLS).eq("id", id).eq("org_id", ctx.org.id).maybeSingle(),
    templateUsage(ctx.supabase, ctx.org.id),
    ctx.supabase.from("orgs").select("name, slug, logo_path, site_domain").eq("id", ctx.org.id).single(),
  ])
  if (!x || !org) notFound()
  const usage = usageMap.get(id) ?? []
  const canManage = ctx.can("email.manage")
  const context = param(sp, "context") ? sampleContext(param(sp, "context")) : CONTEXT[usage[0]?.kind ?? "event"]

  return (
    <Page size="record">
      <PageHeader
        crumbs={[{ href: "/email/templates", label: t("nav.emailTemplates") }, { label: x.name }]}
        title={x.name}
        badge={x.is_default && <Badge variant="info">{t("email.templates.default")}</Badge>}
        meta={t("email.lastSaved", { date: t.date(x.updated_at, { dateStyle: "medium", timeStyle: "short" }) })}
        menu={
          canManage && (
            <ActionsMenu>
              <MenuSubmit form="tpl-duplicate" icon={<CopyIcon />}>
                {t("email.templates.duplicate")}
              </MenuSubmit>
              <MenuSubmit form="tpl-default" icon={x.is_default ? <StarOffIcon /> : <StarIcon />}>
                {t(x.is_default ? "email.templates.unsetDefault" : "email.templates.makeDefault")}
              </MenuSubmit>
              <MenuSubmit form="tpl-delete" icon={<Trash2Icon />} destructive confirm="email.templates.confirmDelete" disabled={usage.length > 0}>
                {usage.length ? t("email.templates.deleteBlocked", { count: usage.length }) : t("email.delete")}
              </MenuSubmit>
            </ActionsMenu>
          )
        }
      />
      {canManage && (
        <>
          <form id="tpl-duplicate" action={duplicateTemplate} hidden>
            <input type="hidden" name="id" value={x.id} />
          </form>
          <form id="tpl-default" action={defaultTemplate} hidden>
            <input type="hidden" name="id" value={x.id} />
            <input type="hidden" name="on" value={x.is_default ? "0" : "1"} />
          </form>
          <form id="tpl-delete" action={deleteTemplate} hidden>
            <input type="hidden" name="id" value={x.id} />
          </form>
        </>
      )}
      <Notice error={param(sp, "error")} ok={param(sp, "ok")} />
      <TemplateEditor
        key={x.updated_at}
        template={x}
        context={context}
        view={param(sp, "view") === "preview" ? "preview" : "edit"}
        width={param(sp, "width") === "phone" ? "phone" : "desktop"}
        org={{ name: org.name, logo: imageUrlOn(org.logo_path, org.site_domain) }}
        email={ctx.email}
        link={siteUrl(org.slug, "", org.site_domain)}
        canManage={canManage}
      >
        <UsageList t={t} usage={usage} />
      </TemplateEditor>
    </Page>
  )
}

function UsageList({ t, usage }: { t: T; usage: Usage[] }) {
  if (!usage.length)
    return (
      <RowGroup id="usage" title={t("email.templates.usage")}>
        <p className="px-4 py-3 text-sm text-muted-foreground">{t("email.templates.usageNone")}</p>
      </RowGroup>
    )
  return (
    <RowGroup id="usage" title={t("email.templates.usage")}>
      {usage.map((u, i) => {
        const row: { href?: string; title: string; detail?: string; badge?: React.ReactNode } =
          u.kind === "workflow"
            ? { href: `/automations/${u.id}?node=${u.node}`, title: u.name, detail: t("email.templates.usageKinds.workflow"), badge: <Badge variant={u.active ? "success" : "secondary"}>{t(u.active ? "email.active" : "email.templates.inactive")}</Badge> }
            : u.kind === "form"
              ? { href: `/forms/${u.id}#confirm`, title: u.name, detail: t(`email.templates.usageKinds.${u.field}`) }
              : u.kind === "shop"
                ? { href: "/shop/settings#mails", title: t("email.templates.usageKinds.shop", { kind: t.dynamic(`store.mailKinds.${u.mailKind}`) }) }
                : u.kind === "event"
                  ? { href: `/events/${u.id}`, title: u.name, detail: t("email.templates.usageKinds.event") }
                  : { title: t("email.templates.usageKinds.default") }
        const inner = (
          <>
            <span className="grid min-w-0 flex-1">
              <span className="truncate font-medium">{row.title}</span>
              {row.detail && <span className="truncate text-xs text-muted-foreground">{row.detail}</span>}
            </span>
            {row.badge}
            {row.href && <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />}
          </>
        )
        const cls = "flex min-h-12 items-center gap-3 px-4 py-3 text-sm"
        return row.href ? (
          <Link key={i} href={row.href} className={`${cls} hover:bg-muted`}>
            {inner}
          </Link>
        ) : (
          <div key={i} className={cls}>
            {inner}
          </div>
        )
      })}
    </RowGroup>
  )
}

export const instant = false
