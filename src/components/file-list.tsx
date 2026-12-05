import { DownloadIcon, FileIcon, Trash2Icon } from "lucide-react"
import { bulkTrashFiles, trashFile } from "@/app/(app)/files/actions"
import { BulkBar } from "@/components/bulk-bar"
import { SendFiles } from "@/components/send-files"
import { orgSender } from "@/lib/org-email"
import { FileUpload } from "@/components/file-upload"
import { SubmitButton } from "@/components/submit-button"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { getT } from "@/i18n/server"
import type { getContext } from "@/lib/context"
import { fileSize } from "@/lib/files"

/** Files attached to one record, with upload + remove. Drop into any record's drawer or page. */
export async function FileList({ ctx, entity, entityId, back, hideTitle }: { ctx: Awaited<ReturnType<typeof getContext>>; entity: string; entityId: string; back: string; hideTitle?: boolean }) {
  if (!ctx.can("org.files.view")) return null
  const t = await getT()
  const canManage = ctx.can("org.files.manage")
  const { data: files } = await ctx.supabase
    .from("files")
    .select("id, name, size, mime, created_at")
    .eq("org_id", ctx.org.id)
    .eq("entity", entity)
    .eq("entity_id", entityId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
  // Tick files to send them by email or move several to the trash at once.
  const bulk = canManage && (files?.length ?? 0) > 0 ? `files-${entityId}` : null
  const sender = bulk ? await orgSender(ctx.org.id) : null

  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3" aria-labelledby={hideTitle ? undefined : `files-${entityId}`} aria-label={hideTitle ? t("files.title") : undefined}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id={`files-${entityId}`} className={hideTitle ? "sr-only" : "font-medium"}>
          {t("files.title")}
        </h3>
        {canManage && <FileUpload orgId={ctx.org.id} entity={entity} entityId={entityId} />}
      </div>
      {files?.length ? (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-1">
          {files.map((f) => (
            <li key={f.id} className="flex min-w-0 items-center gap-2 rounded-md border px-2 py-1.5 text-sm">
              {bulk && <input type="checkbox" name="ids" value={f.id} form={bulk} aria-label={t("common.select")} className="size-4 shrink-0 accent-primary" />}
              {f.mime?.startsWith("image/") ? (
                <a href={`/files/${f.id}`} target="_blank" rel="noreferrer" className="shrink-0 overflow-hidden rounded border bg-muted">
                  {/* eslint-disable-next-line @next/next/no-img-element -- private file behind a short signed URL */}
                  <img src={`/files/${f.id}`} alt="" loading="lazy" className="size-8 object-cover" />
                </a>
              ) : (
                <FileIcon className="size-4 shrink-0 text-muted-foreground" />
              )}
              <a href={`/files/${f.id}`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:underline">
                {f.name}
              </a>
              <span className="shrink-0 text-xs text-muted-foreground">{fileSize(f.size, t.locale)}</span>
              <Tooltip>
                <TooltipTrigger render={<Button render={<a href={`/files/${f.id}?download=1`} />} nativeButton={false} size="icon-sm" variant="ghost" aria-label={t("files.download")} />}>
                  <DownloadIcon />
                </TooltipTrigger>
                <TooltipContent>{t("files.download")}</TooltipContent>
              </Tooltip>
              {canManage && (
                <form action={trashFile}>
                  <input type="hidden" name="id" value={f.id} />
                  <input type="hidden" name="back" value={back} />
                  <Tooltip>
                    <TooltipTrigger render={<SubmitButton size="icon-sm" variant="ghost" aria-label={t("files.remove")} />}>
                      <Trash2Icon />
                    </TooltipTrigger>
                    <TooltipContent>{t("files.remove")}</TooltipContent>
                  </Tooltip>
                </form>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t("files.none")}</p>
      )}
      {bulk && (
        <BulkBar form={bulk}>
          <input type="hidden" name="back" value={back} />
          <SendFiles form={bulk} files={(files ?? []).map((f) => ({ id: f.id, name: f.name }))} from={sender} orgName={ctx.org.name} />
          <SubmitButton size="sm" variant="ghost" formAction={bulkTrashFiles} data-confirm="common.confirmTrashMany" className="text-destructive hover:text-destructive">
            <Trash2Icon /> {t("common.toTrash")}
          </SubmitButton>
        </BulkBar>
      )}
    </section>
  )
}
