import Link from "next/link"
import { notFound } from "next/navigation"
import { ChevronRightIcon } from "lucide-react"
import { Notice } from "@/components/notice"
import { Page, PageHeader } from "@/components/page"
import { RowGroup } from "@/components/section"
import { getT } from "@/i18n/server"
import { requirePerm } from "@/lib/context"
import { param } from "@/lib/url"
import { CampaignForm } from "../campaign-form"

// "+ Neue Kampagne": the campaign editor, nothing stored yet; "Kampagne anlegen" creates it and opens its page, where
// test, planning and sending follow. ?event=<id> (from an event's "Kampagne an Käufer") starts with that event's buyers.
// ?template=<id> copies a template's subject, format and text (they belong to the campaign then); ?template=pick lists
// the templates to choose from ("Mit Vorlage starten").
export default async function NewCampaignPage({ searchParams }: PageProps<"/email/new">) {
  const ctx = await requirePerm("email.manage")
  if (!ctx.modules.has("email")) notFound()
  const t = await getT()
  const sp = await searchParams
  const uuid = (v: string | undefined) => (/^[0-9a-f-]{36}$/.test(v ?? "") ? v! : null)
  const eventId = uuid(param(sp, "event"))
  const templateId = uuid(param(sp, "template"))
  const picking = param(sp, "template") === "pick"
  const tickets = ctx.modules.has("tickets")
  const title = t("email.newCampaign")
  const crumbs = [{ href: "/email", label: t("nav.emails") }, { label: title }]

  if (picking) {
    const { data } = await ctx.supabase.from("email_templates").select("id, name, subject").eq("org_id", ctx.org.id).order("name")
    const keepEvent = eventId ? `&event=${eventId}` : ""
    return (
      <Page size="form">
        <PageHeader crumbs={crumbs} title={title} />
        <RowGroup title={t("email.pickTemplate")} description={t("email.pickTemplateHint")}>
          {data?.length ? (
            data.map((x) => (
              <Link key={x.id} href={`/email/new?template=${x.id}${keepEvent}`} className="flex min-h-12 items-center gap-3 px-4 py-3 text-sm hover:bg-muted">
                <span className="grid min-w-0 flex-1">
                  <span className="truncate font-medium">{x.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{x.subject}</span>
                </span>
                <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            ))
          ) : (
            <p className="px-4 py-3 text-sm text-muted-foreground">{t("email.templates.empty")}</p>
          )}
        </RowGroup>
      </Page>
    )
  }

  const [{ data: tagRows }, { data: ev }, { data: tpl }] = await Promise.all([
    ctx.supabase.rpc("contact_tags", { p_org: ctx.org.id }),
    eventId && tickets ? ctx.supabase.from("events").select("id, title, starts_at").eq("id", eventId).eq("org_id", ctx.org.id).maybeSingle() : Promise.resolve({ data: null }),
    templateId ? ctx.supabase.from("email_templates").select("name, subject, body, format").eq("id", templateId).eq("org_id", ctx.org.id).maybeSingle() : Promise.resolve({ data: null }),
  ])
  return (
    <Page size="record">
      <PageHeader crumbs={crumbs} title={title} />
      <Notice error={param(sp, "error")} />
      <CampaignForm
        t={t}
        c={{
          id: null,
          name: ev ? t("email.buyersName", { event: ev.title }) : (tpl?.name ?? ""),
          subject: tpl?.subject ?? "",
          body: tpl?.body ?? "",
          format: tpl?.format ?? "rich",
          audience: { event: ev?.id ?? null },
          send_at: null,
        }}
        editable
        tags={(tagRows ?? []) as unknown as string[]}
        members={ctx.modules.has("members")}
        event={{ on: tickets, initial: ev ? { id: ev.id, label: ev.title, detail: t.date(ev.starts_at, { dateStyle: "medium" }) } : null }}
        reach={null}
      />
    </Page>
  )
}

export const instant = false
