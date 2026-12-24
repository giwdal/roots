import Link from "next/link"
import { CONTACT_SEARCH } from "@/contacts/search"
import { ContactImportBody } from "./import/body"
import { UrlSheet } from "@/components/url-sheet"
import { notFound, redirect } from "next/navigation"
import { DownloadIcon, PlusIcon, TagIcon, Trash2Icon, UploadIcon, UsersIcon } from "lucide-react"
import { BulkBar } from "@/components/bulk-bar"
import { SubmitButton } from "@/components/submit-button"
import { TagSelect } from "@/components/tag-select"
import { bulkContacts } from "./actions"
import { ActionsMenu, MenuExport, MenuLink, MenuSeparator } from "@/components/actions-menu"
import { FilterMenu } from "@/components/filter-menu"
import { EmptyState, Page, PageHeader } from "@/components/page"
import { DataTable, ListToolbar, Pager, pageRange, PAGE_SIZE, SearchBox } from "@/components/data-table"
import { Notice } from "@/components/notice"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { getT } from "@/i18n/server"
import { requirePerm } from "@/lib/context"
import { pageParam, pageSize, param, withParams } from "@/lib/url"
import { contactName } from "./fields"
import { matchWords } from "@/lib/search-words"

export default async function ContactsPage({ searchParams }: PageProps<"/contacts">) {
  const ctx = await requirePerm("crm.view")
  if (!ctx.modules.has("crm")) notFound()
  const t = await getT()
  const sp = await searchParams
  const canManage = ctx.can("crm.manage")
  const q = param(sp, "q")
    ?.replace(/[%,()*]/g, "")
    .trim()
  const tag = param(sp, "tag")
  const dup = param(sp, "dup") === "1"
  const trash = canManage && param(sp, "trash") === "1"
  const page = pageParam(sp)
  const size = pageSize(sp)
  // Old drawer links (?edit=<id>) → the contact's page.
  const editId = param(sp, "edit")
  if (editId && /^[0-9a-f-]{36}$/.test(editId)) redirect(`/contacts/${editId}`)
  if (param(sp, "new")) redirect("/contacts/new") // old drawer link

  // Possible duplicates (same first + last name): marked in the list, ?dup=1 shows only them.
  // ponytail: first 200 pairs only; page through contact_duplicates() if an org ever has more.
  const pairs = trash ? Promise.resolve({ data: [] }) : ctx.supabase.rpc("contact_duplicates", { p_org: ctx.org.id, p_limit: 200 })
  const dupIds = dup ? new Set(((await pairs).data ?? []).flatMap((p) => [p.a_id, p.b_id])) : null

  // All filtering happens here in the query; the UI only writes the URL.
  let query = ctx.supabase
    .from("contacts")
    .select("id, first_name, last_name, company, email, phone, city, tags, deleted_at", { count: "exact" })
    .eq("org_id", ctx.org.id)
    .range(...pageRange(page, size))
  query = trash
    ? query.not("deleted_at", "is", null).order("deleted_at", { ascending: false })
    : query.is("deleted_at", null).order("last_name", { nullsFirst: false }).order("first_name").order("company")
  if (q) query = matchWords(query, q, CONTACT_SEARCH)
  if (tag) query = query.contains("tags", [tag])
  if (dupIds) query = query.in("id", [...dupIds])
  const [{ data, count }, { data: tagRows }, { data: pairRows }] = await Promise.all([query, ctx.supabase.rpc("contact_tags", { p_org: ctx.org.id }), pairs])
  const dupes = new Set((pairRows ?? []).flatMap((p) => [p.a_id, p.b_id]))
  const rows = data?.slice(0, size) ?? []
  const tags = ((tagRows ?? []) as unknown as string[]).sort((a, b) => a.localeCompare(b, t.locale))
  const empty = !q && !tag && !dup && !trash && page === 1 && !rows.length

  return (
    <Page>
      <PageHeader
        area="contacts"
        title={trash ? `${t("contacts.title")} · ${t("contacts.trash")}` : t("contacts.title")}
        menu={
          <ActionsMenu>
            {canManage && (
              <MenuLink href={withParams(sp, { import: "1" })} icon={<UploadIcon />}>
                {t("contacts.import")}
              </MenuLink>
            )}
            <MenuExport entity="contacts" query={{ q, tag }} />
            {canManage && (
              <>
                <MenuSeparator />
                <MenuLink href={trash ? "/contacts" : "/contacts?trash=1"} icon={trash ? <UsersIcon /> : <Trash2Icon />}>
                  {trash ? t("contacts.all") : t("contacts.trash")}
                </MenuLink>
              </>
            )}
          </ActionsMenu>
        }
        primary={canManage && !trash ? { href: "/contacts/new", label: t("contacts.new") } : undefined}
      />
      <Notice error={param(sp, "error")} ok={param(sp, "ok")} />

      {!empty && (
        <ListToolbar search={<SearchBox q={q} label={t("common.search")} />}>
          {!trash && tags.length > 0 && <FilterMenu param="tag" label={t("contacts.tags")} options={tags.map((tg) => ({ value: tg, label: tg }))} />}
          {!trash && (dup || dupes.size > 0) && <FilterMenu param="dup" label={t("contacts.duplicates.filter")} options={[{ value: "1", label: t("contacts.duplicates.only") }]} />}
        </ListToolbar>
      )}
      {trash && <p className="text-sm text-muted-foreground">{t("contacts.trashHint", { days: 30 })}</p>}

      <DataTable
        rows={rows}
        rowKey={(r) => r.id}
        rowHref={(r) => `/contacts/${r.id}`}
        select={canManage && !trash ? { form: "bulk-contacts", label: t("common.select") } : undefined}
        empty={
          trash ? (
            t("contacts.emptyTrash")
          ) : q || tag || dup ? (
            t("contacts.noMatch")
          ) : (
            <EmptyState
              area="contacts"
              title={t("contacts.empty")}
              text={t("contacts.emptyText")}
              action={
                canManage && (
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button render={<Link href="/contacts/new" />} nativeButton={false} size="sm">
                      <PlusIcon /> {t("contacts.new")}
                    </Button>
                    <Button render={<Link href="/contacts?import=1" scroll={false} />} nativeButton={false} size="sm" variant="outline">
                      <UploadIcon /> {t("contacts.import")}
                    </Button>
                  </div>
                )
              }
            />
          )
        }
        columns={[
          {
            header: t("contacts.name"),
            cell: (r) => (
              <span className="grid">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{contactName(r)}</span>
                  {dupes.has(r.id) && <Badge variant="warning">{t("contacts.merge.duplicate")}</Badge>}
                </span>
                {r.company && contactName(r) !== r.company && <span className="text-xs text-muted-foreground">{r.company}</span>}
              </span>
            ),
          },
          { header: t("contacts.email"), cell: (r) => <span className="break-all">{r.email}</span>, phone: false },
          { header: t("contacts.phone"), cell: (r) => r.phone, className: "whitespace-nowrap", phone: false },
          { header: t("contacts.city"), cell: (r) => r.city, phone: false },
          {
            header: t("contacts.tags"),
            cell: (r) => (
              <span className="flex flex-wrap gap-1">
                {r.tags.map((tg) => (
                  <Badge key={tg} variant="secondary">
                    {tg}
                  </Badge>
                ))}
              </span>
            ),
            phone: false,
          },
          // Phones: one line that fits – email (else phone) and the first tag with "+n".
          { header: t("contacts.email"), cell: (r) => r.email || r.phone, table: false },
          {
            header: t("contacts.tags"),
            cell: (r) =>
              r.tags.length > 0 && (
                <Badge variant="secondary">
                  {r.tags[0]}
                  {r.tags.length > 1 && ` +${r.tags.length - 1}`}
                </Badge>
              ),
            table: false,
          },
        ]}
      />
      <Pager sp={sp} page={page} total={count ?? 0} size={size} perPage={t("common.perPage")} newer={t("common.newer")} older={t("common.older")} />

      {canManage && !trash && (
        <BulkBar form="bulk-contacts" action={bulkContacts}>
          <input type="hidden" name="back" value={`/contacts${withParams(sp, {})}`} />
          <div className="w-56" aria-label={t("contacts.tags")}>
            <TagSelect name="bulk_tag" options={tags} creatable />
          </div>
          <SubmitButton size="sm" variant="outline" name="intent" value="tag-add">
            <TagIcon /> {t("common.addTag")}
          </SubmitButton>
          <SubmitButton size="sm" variant="ghost" name="intent" value="tag-remove">
            {t("common.removeTag")}
          </SubmitButton>
          <Button type="submit" size="sm" variant="outline" formAction="/export/contacts" formMethod="get" name="format" value="xlsx">
            <DownloadIcon /> {t("common.exportSelected")}
          </Button>
          <SubmitButton size="sm" variant="ghost" name="intent" value="trash" data-confirm="common.confirmTrashMany" className="text-destructive hover:text-destructive">
            <Trash2Icon /> {t("common.toTrash")}
          </SubmitButton>
        </BulkBar>
      )}
      {canManage && param(sp, "import") === "1" && (
        <UrlSheet params={["import"]} title={t("contacts.importTitle")} wide>
          <ContactImportBody ctx={ctx} />
        </UrlSheet>
      )}
    </Page>
  )
}

// Reads session/URL at request time; no static shell needed yet (see AGENTS.md › Cache Components).
export const instant = false
