// Files by email: some of the org's files as attachments to one or more addresses, with a free text. Shared by the
// App (bulk bar "Per E-Mail senden" on file lists) and the key API (POST /files/send). One mail per recipient, so
// nobody sees the other addresses; each is logged in email_log (kind "files").
import type { SupabaseClient } from "@supabase/supabase-js"
import { sendOrgEmail } from "@/lib/org-email"

export const MAX_SEND_BYTES = 20 * 1024 * 1024 // providers cap a mail at ~25-40 MB incl. encoding
const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/

/** Addresses from free input (comma/space/semicolon/newline separated), checked, deduplicated, at most 20; null = invalid. */
export function readRecipients(raw: string[]): string[] | null {
  const list = [...new Set(raw.flatMap((r) => r.split(/[\s,;]+/)).map((e) => e.trim().toLowerCase()).filter(Boolean))]
  if (!list.length || list.length > 20 || list.some((e) => !EMAIL.test(e))) return null
  return list
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export async function sendFiles(
  db: SupabaseClient,
  orgId: string,
  input: { fileIds: string[]; to: string[]; subject: string; message: string },
): Promise<{ sent: number } | { error: "no_files" | "too_large" | "no_provider" | "failed" }> {
  const ids = input.fileIds.filter((id) => /^[0-9a-f-]{36}$/.test(id)).slice(0, 50)
  const { data: files } = ids.length ? await db.from("files").select("id, name, path, size").eq("org_id", orgId).in("id", ids).is("deleted_at", null) : { data: [] }
  if (!files?.length) return { error: "no_files" }
  if (files.reduce((n, f) => n + (f.size ?? 0), 0) > MAX_SEND_BYTES) return { error: "too_large" }
  const attachments: { filename: string; content: Uint8Array }[] = []
  for (const f of files) {
    const { data, error } = await db.storage.from("files").download(f.path)
    if (error || !data) return { error: "failed" }
    attachments.push({ filename: f.name, content: new Uint8Array(await data.arrayBuffer()) })
  }
  const text = input.message.trim()
  const html = text ? text.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("") : ""
  let sent = 0
  for (const to of input.to) {
    const ok = await sendOrgEmail(orgId, { to, subject: input.subject, text, html, attachments }, { kind: "files", entity: "files", entityId: files[0].id }).catch(() => false)
    if (!ok) return sent ? { error: "failed" } : { error: "no_provider" }
    sent++
  }
  return { sent }
}
