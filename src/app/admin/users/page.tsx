import { DataTable, Pager, pageRange, PAGE_SIZE, SearchBox } from "@/components/data-table"
import { Notice } from "@/components/notice"
import { UrlSheet } from "@/components/url-sheet"
import { Badge } from "@/components/ui/badge"
import Link from "next/link"
import { Trash2Icon, UsersIcon } from "lucide-react"
import { ActionsMenu, MenuSubmit } from "@/components/actions-menu"
import { Page, PageHeader } from "@/components/page"
import { SaveBar } from "@/components/save-bar"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { getT } from "@/i18n/server"
import type { T } from "@/i18n/translate"
import { requirePlatformAdmin } from "@/lib/context"
import { pageParam, pageSize, param, withParams } from "@/lib/url"
import { deleteUser, removeMembership, setSuperadmin, updateProfile } from "./actions"
import { SubmitButton } from "@/components/submit-button"

export default async function AdminUsers({ searchParams }: PageProps<"/admin/users">) {
  const { supabase } = await requirePlatformAdmin()
  const t = await getT()
  const sp = await searchParams
  const q = param(sp, "q")?.replace(/[%,()*]/g, "").trim()
  const page = pageParam(sp)
  const size = pageSize(sp)
  const editId = param(sp, "edit")

  let query = supabase.rpc("admin_users", undefined, { count: "exact" }).order("created_at", { ascending: false }).range(...pageRange(page, size))
  if (q) query = query.or(`email.ilike.%${q}%,full_name.ilike.%${q}%`)
  const { data, count } = await query
  const rows = data?.slice(0, size) ?? []

  return (
    <Page>
      <PageHeader icon={UsersIcon} title={t("admin.users.title")} />
      <Notice error={!editId ? param(sp, "error") : undefined} ok={!editId ? param(sp, "ok") : undefined} />
      <SearchBox q={q} label={t("common.search")} />
      <DataTable
        rows={rows}
        rowKey={(r) => r.id}
        rowHref={(r) => withParams(sp, { edit: r.id })}
        empty={t("admin.users.empty")}
        columns={[
          {
            header: t("admin.users.email"),
            cell: (r) => (
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium">{r.email}</span>
                {r.is_platform_admin && <Badge variant="info">{t("admin.users.superadmin")}</Badge>}
                {!r.confirmed && <Badge variant="warning">{t("admin.users.unconfirmed")}</Badge>}
              </span>
            ),
          },
          { header: t("admin.users.name"), cell: (r) => r.full_name ?? "–" },
          { header: t("admin.users.orgs"), phone: false, cell: (r) => r.org_count, className: "tabular-nums" },
          { header: t("admin.users.lastSignIn"), cell: (r) => (r.last_sign_in_at ? t.date(r.last_sign_in_at) : t("admin.users.never")) },
          { header: t("common.created"), phone: false, cell: (r) => t.date(r.created_at) },
        ]}
      />
      <Pager sp={sp} page={page} total={count ?? 0} size={size} perPage={t("common.perPage")} newer={t("common.newer")} older={t("common.older")} />

      {editId && <EditUser t={t} userId={editId} error={param(sp, "error")} ok={param(sp, "ok")} />}
    </Page>
  )
}

async function EditUser({ t, userId, error, ok }: { t: T; userId: string; error?: string; ok?: string }) {
  const session = await requirePlatformAdmin()
  const { supabase } = session
  const [{ data: user }, { data: memberships }] = await Promise.all([
    supabase.rpc("admin_users").eq("id", userId).maybeSingle(),
    supabase.from("org_members").select("id, org_id, orgs(name, slug), roles(name)").eq("user_id", userId).order("created_at"),
  ])
  if (!user) return null
  const isMe = user.id === session.userId

  return (
    <UrlSheet
      params={["edit"]}
      title={user.full_name || user.email}
      description={user.email}
      menu={
        !isMe && (
          <ActionsMenu>
            <MenuSubmit form="delete-user" icon={<Trash2Icon />} destructive confirm="admin.users.confirmDelete">
              {t("admin.users.delete")}
            </MenuSubmit>
          </ActionsMenu>
        )
      }
    >
      <Notice error={error} ok={ok} />
      {!isMe && <form id="delete-user" action={deleteUser.bind(null, user.id)} hidden />}

      <section className="grid gap-3">
        <h3 className="font-medium">{t("admin.users.profile")}</h3>
        <form action={updateProfile.bind(null, user.id)} className="grid gap-3">
          <div className="grid gap-2">
            <Label htmlFor="full-name">{t("admin.users.name")}</Label>
            <Input id="full-name" name="full_name" defaultValue={user.full_name ?? ""} maxLength={100} />
          </div>
          <SaveBar />
        </form>
      </section>

      <section className="grid gap-2">
        <h3 className="font-medium">{t("admin.users.access")}</h3>
        <p className="text-sm text-muted-foreground">{t("admin.users.superadminHelp")}</p>
        {!isMe && (
          <form action={setSuperadmin.bind(null, user.id, !user.is_platform_admin)}>
            <SubmitButton variant="outline" data-confirm={user.is_platform_admin ? "admin.users.confirmRevoke" : "admin.users.confirmGrant"}>
              {user.is_platform_admin ? t("admin.users.revoke") : t("admin.users.grant")}
            </SubmitButton>
          </form>
        )}
        {isMe && <Badge variant="info" className="justify-self-start">{t("admin.users.superadmin")}</Badge>}
      </section>

      <section className="grid gap-3">
        <h3 className="font-medium">{t("admin.users.memberships")}</h3>
        {memberships?.length ? (
          <ul className="grid divide-y rounded-lg border">
            {memberships.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <span className="min-w-0">
                  <Link href={`/admin/orgs?edit=${m.org_id}`} className="block truncate link">
                    {m.orgs?.name}
                  </Link>
                  <span className="text-xs text-muted-foreground">{t.pick(m.roles?.name)}</span>
                </span>
                <form action={removeMembership.bind(null, user.id, m.id)}>
                  <SubmitButton variant="ghost" size="sm" data-confirm="members.confirmRemove" className="text-destructive hover:text-destructive">
                    {t("members.remove")}
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t("admin.users.noMemberships")}</p>
        )}
      </section>

    </UrlSheet>
  )
}

// Reads session/URL at request time; no static shell needed yet (see AGENTS.md › Cache Components).
export const instant = false
