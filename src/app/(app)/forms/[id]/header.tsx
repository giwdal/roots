import { notFound } from "next/navigation"
import Link from "next/link"
import { CircleSlashIcon, LinkIcon, MailIcon, RotateCcwIcon, SendIcon, Trash2Icon } from "lucide-react"
import { ActionsMenu, MenuExport, MenuSeparator, MenuSubmit } from "@/components/actions-menu"
import { CopyButton } from "@/components/copy-button"
import { PageHeader } from "@/components/page"
import { Segments } from "@/components/segments"
import { SubmitButton } from "@/components/submit-button"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { UrlSheet } from "@/components/url-sheet"
import { ContactPicker } from "@/components/contact-picker"
import { accessOf, formLinkUrl } from "@/forms/links"
import { getT } from "@/i18n/server"
import type { requirePerm } from "@/lib/context"
import { siteUrl } from "@/lib/url"
import { createLink, deleteLink, sendLink, setFormStatus, trashForm } from "../actions"
import { FormBadge } from "../badges"

/**
 * Header of a form's two sub-views (Aufbau · Einsendungen as <Segments>): status, purpose and the public link with a
 * copy button; ⋯ = close a live form (asks first), export submissions, trash (asks first). The status changes here:
 * a draft's next step "Veröffentlichen" saves the builder form and publishes it, a closed form's is "Wieder öffnen".
 * Returns the form row for the page.
 */
export async function formHeader(ctx: Awaited<ReturnType<typeof requirePerm>>, id: string, view: "builder" | "submissions", sheet?: string) {
  const t = await getT()
  const canManage = ctx.can("forms.manage")
  const [{ data: form }, { count: fresh }, { data: links }] = await Promise.all([
    ctx.supabase.from("forms").select("*").eq("id", id).eq("org_id", ctx.org.id).is("deleted_at", null).maybeSingle(),
    ctx.supabase.from("form_submissions").select("id", { count: "exact", head: true }).eq("org_id", ctx.org.id).eq("form_id", id).eq("status", "new"),
    // ponytail: newest 50 only; a pager in the sheet if orgs hand out more
    ctx.supabase.from("form_links").select("id, token, email, first_name, last_name, expires_at, used_at, submission_id").eq("org_id", ctx.org.id).eq("form_id", id).order("created_at", { ascending: false }).limit(50),
  ])
  if (!form) notFound()
  const url = siteUrl(ctx.org.slug, `/f/${form.slug}`, ctx.org.site_domain)
  const live = form.status === "published"
  const now = new Date().toISOString()
  const header = (
    <>
      <PageHeader
        crumbs={[{ href: "/forms", label: t("forms.title") }, { label: form.title }]}
        title={form.title}
        badge={<FormBadge t={t} status={form.status} />}
        meta={
          <>
            <span>{t.dynamic(`forms.purposes.${form.purpose}`)}</span>
            {live && accessOf(form.settings) === "link" && (
              <>
                <span aria-hidden className="max-sm:hidden">
                  ·
                </span>
                <span>{t("forms.accessOptions.link")}</span>
              </>
            )}
            {live && accessOf(form.settings) === "public" && (
              <>
                <span aria-hidden className="max-sm:hidden">
                  ·
                </span>
                <a href={url} target="_blank" rel="noreferrer" className="link min-w-0 truncate">
                  {url.replace(/^https?:\/\//, "")}
                </a>
                <CopyButton value={url} label={t("forms.copyLink")} />
              </>
            )}
          </>
        }
        actions={
          canManage && form.status !== "closed" ? (
            <Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/forms/${id}?new=link`} scroll={false} />}>
              <LinkIcon /> {t("forms.personalLink")}
            </Button>
          ) : undefined
        }
        menu={
          <ActionsMenu>
            {canManage && live && (
              <MenuSubmit form="close-form" icon={<CircleSlashIcon />} confirm="forms.confirmClose">
                {t("forms.closeForm")}
              </MenuSubmit>
            )}
            <MenuExport entity="submissions" query={{ form: id }} label={t("forms.exportSubmissions")} />
            {canManage && (
              <>
                <MenuSeparator />
                <MenuSubmit form="trash-form" icon={<Trash2Icon />} destructive confirm="forms.confirmTrash">
                  {t("forms.toTrash")}
                </MenuSubmit>
              </>
            )}
          </ActionsMenu>
        }
        primary={
          canManage && view === "builder" && form.status === "draft" ? (
            <SubmitButton size="sm" form="form-builder" name="publish" value="1">
              <SendIcon /> {t("forms.publish")}
            </SubmitButton>
          ) : canManage && form.status === "closed" ? (
            <SubmitButton size="sm" form="reopen-form">
              <RotateCcwIcon /> {t("forms.reopenForm")}
            </SubmitButton>
          ) : undefined
        }
      />
      {canManage && (
        <>
          <form id="trash-form" action={trashForm} hidden>
            <input type="hidden" name="id" value={form.id} />
          </form>
          <form id={live ? "close-form" : "reopen-form"} action={setFormStatus} hidden>
            <input type="hidden" name="id" value={form.id} />
            <input type="hidden" name="status" value={live ? "closed" : "published"} />
          </form>
        </>
      )}
      {canManage && sheet === "link" && (
        <UrlSheet params={["new"]} title={t("forms.personalLink")} description={t("forms.personalLinkHint")}>
          <form action={createLink} className="grid gap-4">
            <input type="hidden" name="id" value={form.id} />
            <ContactPicker name="contact_id" label={t("forms.linkContact")} placeholder={t("forms.linkContactPlaceholder")} />
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="l-first">{t("forms.linkFirstName")}</Label>
                <Input id="l-first" name="first_name" maxLength={100} autoComplete="off" />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="l-last">{t("forms.linkLastName")}</Label>
                <Input id="l-last" name="last_name" maxLength={100} autoComplete="off" />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="l-email">{t("forms.linkEmail")}</Label>
              <Input id="l-email" name="email" type="email" maxLength={320} autoComplete="off" />
            </div>
            {!live && <p className="text-xs text-muted-foreground">{t("forms.linkDraftHint")}</p>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <SubmitButton>{t("forms.linkCreate")}</SubmitButton>
            </div>
          </form>
          {!!links?.length && (
            <section className="mt-6 grid gap-2 border-t pt-4">
              <h3 className="text-sm font-medium">{t("forms.linksTitle")}</h3>
              <ul className="grid divide-y">
                {links.map((l) => {
                  const name = [l.first_name, l.last_name].filter(Boolean).join(" ") || l.email || t("forms.linkNoName")
                  const state = l.used_at ? t("forms.linkUsed", { date: t.date(l.used_at, { dateStyle: "medium" }) }) : l.expires_at < now ? t("forms.linkExpired") : t("forms.linkOpenUntil", { date: t.date(l.expires_at, { dateStyle: "medium" }) })
                  return (
                    <li key={l.id} className="flex items-center gap-2 py-2 text-sm">
                      <span className="grid min-w-0 flex-1">
                        <span className="truncate font-medium">{name}</span>
                        <span className="truncate text-xs text-muted-foreground">
                          {l.email && name !== l.email ? `${l.email} · ` : ""}
                          {state}
                        </span>
                      </span>
                      {l.submission_id ? (
                        <Link href={`/forms/${id}/submissions`} className="link text-xs">
                          {t("forms.linkSubmission")}
                        </Link>
                      ) : (
                        !l.used_at &&
                        l.expires_at >= now && (
                          <>
                            <CopyButton value={formLinkUrl(ctx.org, form.slug, l.token)} label={t("forms.copyLink")} />
                            {l.email && (
                              <form action={sendLink}>
                                <input type="hidden" name="id" value={l.id} />
                                <input type="hidden" name="form" value={form.id} />
                                <SubmitButton size="icon" variant="ghost" aria-label={t("forms.linkSend")} title={t("forms.linkSend")} data-confirm="forms.confirmLinkSend">
                                  <MailIcon />
                                </SubmitButton>
                              </form>
                            )}
                          </>
                        )
                      )}
                      <form action={deleteLink}>
                        <input type="hidden" name="id" value={l.id} />
                        <input type="hidden" name="form" value={form.id} />
                        <SubmitButton size="icon" variant="ghost" aria-label={t("forms.linkDelete")} data-confirm="forms.confirmLinkDelete">
                          <Trash2Icon />
                        </SubmitButton>
                      </form>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}
        </UrlSheet>
      )}
      <Segments
        label={form.title}
        className="justify-self-start"
        items={[
          { href: `/forms/${id}`, label: t("forms.tabs.builder"), current: view === "builder" },
          { href: `/forms/${id}/submissions`, label: fresh ? t("forms.tabs.submissionsNew", { count: fresh }) : t("forms.tabs.submissions"), current: view === "submissions" },
        ]}
      />
    </>
  )
  return { form, header, fresh: fresh ?? 0 }
}
