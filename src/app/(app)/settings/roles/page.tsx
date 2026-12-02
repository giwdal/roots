import Link from "next/link"
import { redirect } from "next/navigation"
import { Trash2Icon } from "lucide-react"
import { ActionsMenu, MenuSubmit } from "@/components/actions-menu"
import { DataTable } from "@/components/data-table"
import { SaveBar } from "@/components/save-bar"
import { AddLink } from "@/components/section"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { UrlSheet } from "@/components/url-sheet"
import { getT } from "@/i18n/server"
import { requirePerm } from "@/lib/context"
import { roleSummary } from "@/lib/roles"
import { param, withParams } from "@/lib/url"
import { core, modules } from "@/modules/registry"
import { deleteOrgRole, saveOrgRole } from "./actions"

// The org's roles: owners and team managers add roles and tick permissions (only ones they have themselves; the
// database checks the same). The owner role always has everything and stays as it is.
export default async function RolesSettings({ searchParams }: PageProps<"/settings/roles">) {
  const ctx = await requirePerm("org.members.manage")
  const t = await getT()
  const sp = await searchParams
  if (param(sp, "view")) redirect(`/settings/roles?edit=${param(sp, "view")}`) // old sheet param
  const [{ data: roles }, { data: members }] = await Promise.all([
    ctx.supabase.from("roles").select("id, name, permissions, is_owner").eq("org_id", ctx.org.id).order("is_owner", { ascending: false }).order("created_at"),
    ctx.supabase.from("org_members").select("role_id").eq("org_id", ctx.org.id),
  ])
  const memberCount = (id: string) => members?.filter((m) => m.role_id === id).length ?? 0
  const viewing = roles?.find((r) => r.id === param(sp, "edit"))
  const creating = param(sp, "new") === "role"
  // What this person may hand out: the org's active areas, and only permissions they have.
  const groups = [core, ...modules.filter((m) => ctx.modules.has(m.key))].map((g) => ({ ...g, permissions: g.permissions.filter((p) => ctx.can(p)) })).filter((g) => g.permissions.length)

  const form = (r?: { id: string; name: unknown; permissions: string[] }) => {
    const has = new Set(r?.permissions ?? [])
    const known = new Set(groups.flatMap((g) => g.permissions).concat("*", ...groups.map((g) => `${g.key}.*`)))
    return (
      <form action={saveOrgRole} className="grid gap-4">
        {r && <input type="hidden" name="id" value={r.id} />}
        <div className="grid max-w-sm gap-2">
          <Label htmlFor="role-name">{t("roles.name")}</Label>
          <Input id="role-name" name="name" defaultValue={r ? t.pick(r.name) : ""} required maxLength={50} />
        </div>
        {ctx.can("*") && (
          <label className="flex items-start gap-2 text-sm">
            <Checkbox name="permissions" value="*" defaultChecked={has.has("*")} className="mt-0.5" />
            <span>
              <span className="font-medium">{t("roles.fullAccess")}</span>
              <span className="block text-muted-foreground">{t("roles.fullAccessHelp")}</span>
            </span>
          </label>
        )}
        {groups.map((g) => (
          <fieldset key={g.key} className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">{t.dynamic(`modules.${g.key}.name`)}</legend>
            {g.permissions.map((p) => (
              <label key={p} className="flex items-baseline gap-2 text-sm">
                <Checkbox name="permissions" value={p} defaultChecked={has.has(p) || has.has(`${g.key}.*`)} className="self-center" />
                <span>
                  {t.dynamic(`permissions.${p}`)}
                  <code className="ml-2 font-mono text-xs text-muted-foreground">{p}</code>
                </span>
              </label>
            ))}
          </fieldset>
        ))}
        {/* Permissions of areas that are off (or the editor lacks) stay as they are. */}
        {[...has].filter((p) => !known.has(p)).map((p) => (
          <input key={p} type="hidden" name="permissions" value={p} />
        ))}
        <SaveBar label={r ? undefined : t("roles.new")} always={!r} />
      </form>
    )
  }

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">{t("roles.intro")}</p>
      <DataTable
        rows={roles ?? []}
        rowKey={(r) => r.id}
        rowHref={(r) => withParams(sp, { edit: r.id, new: undefined })}
        empty={t("roles.empty")}
        columns={[
          { header: t("roles.name"), cell: (r) => <span className="font-medium">{t.pick(r.name)}</span> },
          { header: t("roles.permissions"), cell: (r) => roleSummary(t, r) },
          { header: t("roles.members"), cell: (r) => t("roles.people", { count: memberCount(r.id) }), className: "tabular-nums text-right" },
        ]}
      />
      <AddLink href={withParams(sp, { new: "role", edit: undefined })}>{t("roles.new")}</AddLink>

      {creating && (
        <UrlSheet params={["new"]} title={t("roles.new")}>
          {form()}
        </UrlSheet>
      )}
      {viewing && (
        <UrlSheet
          params={["edit"]}
          title={t.pick(viewing.name)}
          description={viewing.is_owner ? t("roles.summaryOwner") : undefined}
          menu={
            !viewing.is_owner && (
              <ActionsMenu>
                <MenuSubmit form="delete-role" icon={<Trash2Icon />} destructive confirm="roles.confirmDelete">
                  {t("roles.delete")}
                </MenuSubmit>
              </ActionsMenu>
            )
          }
        >
          {memberCount(viewing.id) > 0 && (
            <Link href={`/settings/team?role=${viewing.id}`} className="link text-sm">
              {t("roles.whoHasIt", { count: memberCount(viewing.id) })}
            </Link>
          )}
          {viewing.is_owner ? (
            <p className="text-sm text-muted-foreground">{t("roles.ownerFixed")}</p>
          ) : (
            <>
              {form(viewing)}
              <form id="delete-role" action={deleteOrgRole} hidden>
                <input type="hidden" name="id" value={viewing.id} />
              </form>
            </>
          )}
        </UrlSheet>
      )}
    </div>
  )
}

// Reads session/URL at request time; no static shell needed yet (see AGENTS.md › Cache Components).
export const instant = false
