"use client"

import { Segment, SegmentGroup } from "@/components/choice"
import { useState } from "react"
import { RichTextEditor } from "@/components/rich-text-editor"
import { Label } from "@/components/ui/label"
import type { Format } from "@/email/render"
import { useT } from "@/i18n/client"

const textareaClass =
  "rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30"
const toParagraphs = (text: string) =>
  text
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!).replace(/\n/g, "<br>")}</p>`)
    .join("")

/** Email body: the rich text editor, or pasted HTML (with a sandboxed preview unless the page shows its own: `onChange`). */
export function EmailBodyField({ id, format: initialFormat, body: initialBody, placeholders, disabled, onChange }: { id: string; format: Format; body: string; placeholders: string[]; disabled?: boolean; onChange?: (format: Format, body: string) => void }) {
  const t = useT()
  // Two choices: the editor or own HTML. Old plain-text bodies open in the editor as paragraphs.
  const [format, setFormat] = useState<Format>(initialFormat === "html" ? "html" : "rich")
  const [body, setBodyState] = useState(initialFormat === "text" && initialBody.trim() ? toParagraphs(initialBody) : initialBody)
  const setBody = (b: string) => {
    setBodyState(b)
    onChange?.(format, b)
  }
  return (
    <div className="grid gap-2">
      <input type="hidden" name="format" value={format} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={id}>{t("email.body")}</Label>
        <SegmentGroup label={t("email.format")}>
          {(["rich", "html"] as const).map((f) => (
            <Segment key={f} name={`${id}-format`} value={f} label={t(`email.formats.${f}`)} checked={format === f} onPick={() => (setFormat(f), onChange?.(f, body))} disabled={disabled} />
          ))}
        </SegmentGroup>
      </div>
      {format === "rich" ? (
        <RichTextEditor key={`rich-${id}`} id={id} name="body" defaultValue={body} placeholders={placeholders} disabled={disabled} onChange={setBody} />
      ) : (
        <textarea
          id={id}
          name="body"
          rows={16}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          disabled={disabled}
          maxLength={200000}
          spellCheck={false}
          className={`${textareaClass} font-mono text-xs`}
        />
      )}
      <p className="text-xs text-muted-foreground">{t(`email.formatHelp.${format}`, { placeholders: placeholders.map((p) => `{${p}}`).join(", ") })}</p>
      {format === "html" && body.trim() && !onChange && (
        <div className="grid gap-1">
          <span className="text-xs font-medium text-muted-foreground">{t("email.preview")}</span>
          {/* sandbox without permissions: the pasted HTML can't run scripts or reach the app */}
          <iframe title={t("email.preview")} sandbox="" srcDoc={body} className="h-96 w-full rounded-lg border bg-white" />
        </div>
      )}
    </div>
  )
}
