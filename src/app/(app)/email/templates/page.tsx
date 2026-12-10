import Link from "next/link"
import { redirect } from "next/navigation"
import { PlusIcon } from "lucide-react"
import { DataTable, ListToolbar, SearchBox } from "@/components/data-table"
import { Notice } from "@/components/notice"
import { EmptyState, PageHeader } from "@/components/page"
import { Segments } from "@/components/segments"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { Usage } from "@/email/usage"
import { templateUsage } from "@/email/usage-server"
import { getT } from "@/i18n/server"
import type { T } from "@/i18n/translate"
import { requirePerm } from "@/lib/context"
import { param, withParams } from "@/lib/url"

const USES = ["all", "used", "unused"] as const

// E-Mail-Vorlagen: every template with where it is used; ?use=used|unused filters, ?q= searches name and subject.
export default async function TemplatesPage({ searchParams }: PageProps<"/email/templates">) {
  const ctx = await requirePerm("email.view")
  const t = await getT()
  const sp = await searchParams
  // Old links of the templates sheet (?edit=<id> / ?new=1).
  const edit = param(sp, "edit")
  if (edit) redirect(/^[0-9a-f-]{36}$/.test(edit) ? `/email/templates/${edit}` : "/email/templates/new")
  if (param(sp, "new")) redirect("/email/templates/new")
  const canManage = ctx.can("email.manage")
  const q = param(sp, "q")?.replace(/[%,()*]/g, "").trim()
  const use = USES.find((u) => u === param(sp, "use")) ?? "all"
  // shortcut: all of the org's templates in one list (orgs have tens); paginate on the server once orgs have hundreds.
  let query = ctx.supabase.from("email_templates").select("id, name, subject, format, is_default, updated_at").eq("org_id", ctx.org.id).order("name")
  if (q) query = query.or(`name.ilike.%${q}%,subject.ilike.%${q}%`)
  const [{ data }, usage] = await Promise.all([query, templateUsage(ctx.supabase, ctx.org.id)])
  const rows = (data ?? []).map((x) => ({ ...x, usage: usage.get(x.id) ?? [] })).filter((x) => use === "all" || (use === "used") === x.usage.length > 0)
  const any = !!q || use !== "all" || rows.length > 0
  const newHref = "/email/templates/new"

  return (
    <>
      <PageHeader
        area="communication"
        title={t("nav.emailTemplates")}
        settings={{ href: "/email/settings", label: t("email.settings.title") }}
        primary={canManage ? { href: newHref, label: t("email.templates.new") } : undefined}
      />
      <Notice error={param(sp, "error")} ok={param(sp, "ok")} />
      {any && (
        <ListToolbar search={<SearchBox q={q} label={t("common.search")} keep={use !== "all" ? { use } : {}} />}>
          <Segments
            label={t("email.templates.usage")}
            className="md:ml-auto"
            items={USES.map((u) => ({ href: `/email/templates${withParams(sp, { use: u === "all" ? undefined : u })}`, label: t(`email.templates.uses.${u}`), current: u === use }))}
          />
        </ListToolbar>
      )}
      <DataTable
        rows={rows}
        rowKey={(r) => r.id}
        rowHref={(r) => `/email/templates/${r.id}`}
        empty={
          any ? (
            t("email.templates.noMatch")
          ) : (
            <EmptyState
              area="communication"
              title={t("email.templates.empty")}
              text={t("email.templates.emptyText")}
              action={
                canManage && (
                  <Button render={<Link href={newHref} />} nativeButton={false} size="sm">
                    <PlusIcon /> {t("email.templates.new")}
                  </Button>
                )
              }
            />
          )
        }
        columns={[
          {
            header: t("email.name"),
            cell: (r) => (
              <span className="grid">
                <span className="flex items-center gap-2 font-medium">
                  {r.name} {r.is_default && <Badge variant="info">{t("email.templates.default")}</Badge>}
                </span>
                <span className="text-xs text-muted-foreground">{r.subject}</span>
              </span>
            ),
          },
          { header: t("email.format"), cell: (r) => t.dynamic(`email.formats.${r.format}`), phone: false },
          { header: t("email.templates.usage"), cell: (r) => <UsageBadge t={t} usage={r.usage} /> },
          { header: t("email.changed"), cell: (r) => t.date(r.updated_at, { dateStyle: "medium" }), className: "whitespace-nowrap", phone: false },
        ]}
      />
    </>
  )
}

/** Green while an active automation sends it (a change goes out right away), grey when used elsewhere. */
function UsageBadge({ t, usage }: { t: T; usage: Usage[] }) {
  const active = usage.filter((u) => u.kind === "workflow" && u.active).length
  if (active) return <Badge variant="success">{t("email.templates.activeIn", { count: active })}</Badge>
  if (usage.length) return <Badge variant="secondary">{t("email.templates.used", { count: usage.length })}</Badge>
  return <span className="text-xs text-muted-foreground">{t("email.templates.unused")}</span>
}

export const instant = false
