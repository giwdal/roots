"use server"

import { redirect } from "next/navigation"
import { getT } from "@/i18n/server"
import { dbError, type T } from "@/i18n/translate"
import { requirePerm } from "@/lib/context"
import { back } from "@/lib/back"
import { createPage, movePage, restoreVersion, savePage, setIcon, setVisibility, type WikiFail } from "@/wiki/server"

const UUID = /^[0-9a-f-]{36}$/
const id = (fd: FormData, key: string) => (UUID.test(String(fd.get(key) ?? "")) ? String(fd.get(key)) : null)
const message = (t: T, f: WikiFail) => (f.db ? dbError(t, f.db) : t.dynamic(f.error))

async function editor() {
  const ctx = await requirePerm("wiki.manage")
  const t = await getT()
  if (!ctx.modules.has("wiki")) back("/wiki", { error: t("errors.not_allowed") })
  return { ctx, t }
}

/** New page (optionally below another) from /wiki/new: created on submit, then straight into the editor. */
export async function newPageAction(fd: FormData) {
  const { ctx, t } = await editor()
  const parent = id(fd, "parent_id")
  const title = String(fd.get("title") ?? "").trim().slice(0, 200) || t("wiki.untitled")
  const r = await createPage(ctx.supabase, ctx.org.id, { title, parentId: parent })
  if ("error" in r) back(parent ? `/wiki/new?parent=${parent}` : "/wiki/new", { error: message(t, r) })
  redirect(`/wiki/${r.id}`)
}

/** "Verschieben nach…": under another page or to the top level ('' = top), at the end of its new siblings. */
export async function moveToAction(fd: FormData) {
  const { ctx, t } = await editor()
  const page = id(fd, "id") ?? ""
  const parent = id(fd, "parent_id")
  const r = await movePage(ctx.supabase, ctx.org.id, page, parent, null)
  back(`/wiki/${page}${"error" in r ? "?edit=move" : ""}`, "error" in r ? { error: message(t, r) } : { ok: t("wiki.moved") })
}

export async function restoreVersionAction(fd: FormData) {
  const { ctx, t } = await editor()
  const page = id(fd, "page_id") ?? ""
  const r = await restoreVersion(ctx.supabase, ctx.org.id, id(fd, "version_id") ?? "")
  // ?r= remounts the editor with the restored text
  back(`/wiki/${page}${"error" in r ? "" : `?r=${Date.now().toString(36)}`}`, "error" in r ? { error: message(t, r) } : { ok: t("wiki.versionRestored") })
}

export async function trashPageAction(fd: FormData) {
  const { ctx, t } = await editor()
  const page = id(fd, "id") ?? ""
  const { error } = await ctx.supabase.rpc("soft_delete", { p_table: "public.wiki_pages", p_id: page })
  if (error) back(`/wiki/${page}`, { error: dbError(t, error) })
  back("/wiki", { ok: t("wiki.trashed") })
}

export async function restorePageAction(fd: FormData) {
  const { ctx, t } = await editor()
  const page = id(fd, "id") ?? ""
  const { error } = await ctx.supabase.rpc("restore_deleted", { p_table: "public.wiki_pages", p_id: page })
  back(error ? "/wiki?trash=1" : `/wiki/${page}`, error ? { error: dbError(t, error) } : { ok: t("wiki.restored") })
}

/** The editor saves while you type (and on ⌘S). */
export async function autosavePage(input: { id: string; title: string; body: string }): Promise<{ error?: string }> {
  const { ctx, t } = await editor()
  if (!UUID.test(input.id)) return { error: t("errors.invalid_input") }
  const r = await savePage(ctx.supabase, ctx.org.id, input.id, { title: String(input.title ?? ""), body: String(input.body ?? "").replace(/\r\n/g, "\n") })
  return "error" in r ? { error: message(t, r) } : {}
}

/** Drag & drop in the page tree. */
export async function movePageAction(input: { id: string; parentId: string | null; beforeId: string | null }): Promise<{ error?: string }> {
  const { ctx, t } = await editor()
  const ok = (v: string | null) => v === null || UUID.test(v)
  if (!UUID.test(input.id) || !ok(input.parentId) || !ok(input.beforeId)) return { error: t("errors.invalid_input") }
  const r = await movePage(ctx.supabase, ctx.org.id, input.id, input.parentId, input.beforeId)
  return "error" in r ? { error: message(t, r) } : {}
}

/** "Teilen": who may read the page ('' = like the parent page). */
export async function setVisibilityAction(fd: FormData) {
  const { ctx, t } = await editor()
  const page = id(fd, "id") ?? ""
  const visibility = String(fd.get("visibility") ?? "") || null
  const roles = fd.getAll("role_ids").map(String).filter((r) => UUID.test(r))
  const r = await setVisibility(ctx.supabase, ctx.org.id, page, visibility, roles)
  back(`/wiki/${page}`, "error" in r ? { error: message(t, r) } : { ok: t("wiki.share.saved") })
}

/** Page icon (emoji) from the picker; null removes it. */
export async function setIconAction(input: { id: string; icon: string | null }): Promise<{ error?: string }> {
  const { ctx, t } = await editor()
  if (!UUID.test(input.id)) return { error: t("errors.invalid_input") }
  const r = await setIcon(ctx.supabase, ctx.org.id, input.id, input.icon)
  return "error" in r ? { error: message(t, r) } : {}
}
