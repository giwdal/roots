"use server"

import { getT } from "@/i18n/server"
import { dbError } from "@/i18n/translate"
import { requirePerm } from "@/lib/context"
import { back } from "@/lib/back"

const PATH = "/settings/roles"

/**
 * The org's own role: name + permissions. The database allows only permissions the editor has (role_within_rights), never
 * the owner role or the templates; here the same rule filters the form so nothing is silently refused.
 */
export async function saveOrgRole(fd: FormData) {
  const ctx = await requirePerm("org.members.manage")
  const t = await getT()
  const id = String(fd.get("id") ?? "")
  const retry = id ? `${PATH}?edit=${id}` : `${PATH}?new=role`
  const name = String(fd.get("name") ?? "").trim().slice(0, 50)
  if (!name) back(retry, { error: t("roles.nameRequired") })
  const permissions = [...new Set(fd.getAll("permissions").map(String))].filter((p) => /^(\*|[a-z_]+\.(\*|[a-z_.]+))$/.test(p) && ctx.can(p))
  const row = { name: { de: name, en: name }, permissions }
  const { error, count } = id
    ? await ctx.supabase.from("roles").update(row, { count: "exact" }).eq("id", id).eq("org_id", ctx.org.id).eq("is_owner", false)
    : await ctx.supabase.from("roles").insert({ ...row, org_id: ctx.org.id }, { count: "exact" })
  if (error?.code === "23505") back(retry, { error: t("roles.nameTaken") })
  if (error || !count) back(retry, { error: error ? dbError(t, error) : t("errors.not_allowed") })
  back(PATH, { ok: t("roles.saved") })
}

export async function deleteOrgRole(fd: FormData) {
  const ctx = await requirePerm("org.members.manage")
  const t = await getT()
  const id = String(fd.get("id") ?? "")
  const { error, count } = await ctx.supabase.from("roles").delete({ count: "exact" }).eq("id", id).eq("org_id", ctx.org.id).eq("is_owner", false)
  if (error?.code === "23503") back(`${PATH}?edit=${id}`, { error: t("roles.inUse") })
  if (error || !count) back(`${PATH}?edit=${id}`, { error: error ? dbError(t, error) : t("errors.not_allowed") })
  back(PATH, { ok: t("roles.deleted") })
}
