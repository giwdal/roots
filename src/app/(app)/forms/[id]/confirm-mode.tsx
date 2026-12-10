"use client"

import { useState } from "react"
import Link from "next/link"
import { Segment, SegmentGroup } from "@/components/choice"
import { SubmitButton } from "@/components/submit-button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { useT } from "@/i18n/client"
import { saveConfirmAsTemplate } from "../actions"

export type MailTemplate = { id: string; name: string; subject: string; hasLink: boolean }

/** A template picked for a mail: its subject and whether it carries the confirmation link (no iframe, just the facts). */
function Preview({ tpl, needsLink }: { tpl: MailTemplate | undefined; needsLink?: boolean }) {
  const t = useT()
  if (!tpl) return null
  return (
    <div className="grid gap-1 rounded-lg bg-muted p-3 text-sm">
      <span className="font-medium">{tpl.subject}</span>
      {needsLink && <span className={tpl.hasLink ? "text-xs text-muted-foreground" : "text-xs text-destructive"}>{tpl.hasLink ? t("forms.confirmHasLink") : t("forms.confirmNeedsLink")}</span>}
      <Link href={`/email/templates/${tpl.id}`} target="_blank" className="w-fit text-xs text-[var(--link)]">
        {t("forms.openTemplate")}
      </Link>
    </div>
  )
}

/** Confirmation mail: a template or the quick reply (`quick` = subject + editor). */
export function ConfirmMode({ templates, confirmTemplate, mode, canSaveTemplate, disabled, quick }: { templates: MailTemplate[]; confirmTemplate: string | null; mode: "template" | "quick"; canSaveTemplate: boolean; disabled: boolean; quick: React.ReactNode }) {
  const t = useT()
  const [m, setM] = useState(mode)
  const [pick, setPick] = useState(confirmTemplate ?? "")
  const find = (id: string) => templates.find((x) => x.id === id)
  return (
    <>
      <SegmentGroup label={t("forms.confirmSource")}>
        <Segment name="confirm_mode" value="template" label={t("forms.confirmSourceTemplate")} checked={m === "template"} onPick={() => setM("template")} disabled={disabled} />
        <Segment name="confirm_mode" value="quick" label={t("forms.confirmSourceQuick")} checked={m === "quick"} onPick={() => setM("quick")} disabled={disabled} />
      </SegmentGroup>
      {m === "template" ? (
        <div className="grid gap-2">
          <Label htmlFor="s-confirm-template">{t("forms.confirmTemplate")}</Label>
          <NativeSelect id="s-confirm-template" name="confirm_template" value={pick} onChange={(e) => setPick(e.target.value)} disabled={disabled} className="w-full max-w-xs">
            <NativeSelectOption value="">–</NativeSelectOption>
            {templates.map((x) => (
              <NativeSelectOption key={x.id} value={x.id}>
                {x.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Preview tpl={find(pick)} needsLink />
        </div>
      ) : (
        <>
          {quick}
          {canSaveTemplate && (
            <SubmitButton formAction={saveConfirmAsTemplate} formNoValidate variant="link" size="sm" className="w-fit px-0 text-[var(--link)]" disabled={disabled}>
              {t("forms.confirmSaveAsTemplate")}
            </SubmitButton>
          )}
        </>
      )}
    </>
  )
}

/** After submitting: the page text, and the thank-you mail (on/off, the page text or a template). */
export function ReplyMode({ templates, replyTemplate, on, successText, disabled }: { templates: MailTemplate[]; replyTemplate: string | null; on: boolean; successText: string; disabled: boolean }) {
  const t = useT()
  const [send, setSend] = useState(on)
  const [replyMode, setReplyMode] = useState(replyTemplate ? "template" : "default")
  const [replyPick, setReplyPick] = useState(replyTemplate ?? "")
  return (
    <>
      <div className="grid gap-2">
        <Label htmlFor="s-success">{t("forms.successText")}</Label>
        <Textarea id="s-success" name="success_text" rows={3} maxLength={2000} defaultValue={successText} disabled={disabled} />
        <p className="text-xs text-muted-foreground">{t("forms.successTextHint")}</p>
      </div>
      <div className="grid gap-2 border-t pt-4">
        <label className="flex min-h-8 w-fit items-center gap-2 text-sm">
          <input type="checkbox" name="reply_on" value="on" checked={send} onChange={(e) => setSend(e.target.checked)} disabled={disabled} className="size-4 accent-primary" /> {t("forms.replyOn")}
        </label>
        {send && (
          <>
            <SegmentGroup label={t("forms.replyTitle")}>
              <Segment name="reply_mode" value="default" label={t("forms.replyDefault")} checked={replyMode === "default"} onPick={setReplyMode} disabled={disabled} />
              <Segment name="reply_mode" value="template" label={t("forms.replyTemplate")} checked={replyMode === "template"} onPick={setReplyMode} disabled={disabled} />
            </SegmentGroup>
            {replyMode === "template" && (
              <>
                <NativeSelect name="reply_template" aria-label={t("forms.replyTemplate")} value={replyPick} onChange={(e) => setReplyPick(e.target.value)} disabled={disabled} className="w-full max-w-xs">
                  <NativeSelectOption value="">–</NativeSelectOption>
                  {templates.map((x) => (
                    <NativeSelectOption key={x.id} value={x.id}>
                      {x.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                <Preview tpl={templates.find((x) => x.id === replyPick)} />
              </>
            )}
            <p className="text-xs text-muted-foreground">{t("forms.replyHint")}</p>
          </>
        )}
      </div>
    </>
  )
}
