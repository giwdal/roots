"use client"

import { useMemo, useState, useTransition } from "react"
import { SendIcon } from "lucide-react"
import { toast } from "sonner"
import { Segment, SegmentGroup } from "@/components/choice"
import { EmailBodyField } from "@/components/email-body-field"
import { SaveBar } from "@/components/save-bar"
import { TypedInput } from "@/components/typed-input"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { Format } from "@/email/render"
import { renderSample, SAMPLE_CONTEXTS, SAMPLE_PLACEHOLDERS, samples, type SampleContext } from "@/email/samples"
import { useT } from "@/i18n/client"
import { cn } from "@/lib/utils"
import { saveTemplateAction, testTemplate } from "../actions"

// Preview settings live in the URL (shareable, survive reload) without a server round trip.
const keep = (key: string, value: string | null) => {
  const url = new URL(location.href)
  if (value) url.searchParams.set(key, value)
  else url.searchParams.delete(key)
  history.replaceState(history.state, "", url)
}

/**
 * The template page's body: the form on the left, the live preview on the right (rendered here in the browser with the
 * same pure renderer and sample data the test mail uses), `children` (Verwendet in) below it, on phones in both views. Below lg one column with
 * "Bearbeiten | Vorschau". The preview controls sit outside the <form>, so they never count as unsaved changes.
 */
export function TemplateEditor({
  template,
  context: initialContext,
  view: initialView,
  width: initialWidth,
  org,
  email,
  link,
  canManage,
  children,
}: {
  template: { id: string | null; name: string; subject: string; body: string; format: string }
  context: SampleContext
  view: "edit" | "preview"
  width: "desktop" | "phone"
  org: { name: string; logo?: string | null }
  email: string
  link: string
  canManage: boolean
  children?: React.ReactNode
}) {
  const t = useT()
  const [subject, setSubject] = useState(template.subject)
  const [content, setContent] = useState({ format: template.format, body: template.body })
  const [context, setContext] = useState(initialContext)
  const [view, setView] = useState(initialView)
  const [width, setWidth] = useState(initialWidth)
  const [pending, start] = useTransition()
  const vars = useMemo(() => samples(t, org.name, email, link), [t, org.name, email, link])
  const mail = useMemo(() => renderSample(context, { subject, ...content }, vars[context], org), [context, subject, content, vars, org])
  const id = template.id ?? "new"

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <SegmentGroup label={t("email.preview")} className="lg:hidden">
        {(["edit", "preview"] as const).map((v) => (
          <Segment key={v} name="tpl-view" value={v} label={t(`email.templates.view.${v}`)} checked={view === v} onPick={() => (setView(v), keep("view", v === "edit" ? null : v))} />
        ))}
      </SegmentGroup>

      <form action={saveTemplateAction} className={cn("grid min-w-0 content-start gap-4", view === "preview" && "max-lg:hidden")}>
        {template.id && <input type="hidden" name="id" value={template.id} />}
        <input type="hidden" name="context" value={context} />
        <fieldset disabled={!canManage} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor={`tpl-name-${id}`}>{t("email.name")}</Label>
            <Input id={`tpl-name-${id}`} name="name" required maxLength={200} defaultValue={template.name} placeholder={t("email.templates.namePlaceholder")} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`tpl-subject-${id}`}>{t("email.subject")}</Label>
            <Input id={`tpl-subject-${id}`} name="subject" required maxLength={300} defaultValue={template.subject} onChange={(e) => setSubject(e.target.value)} />
          </div>
          <EmailBodyField
            id={`tpl-body-${id}`}
            format={template.format as Format}
            body={template.body}
            placeholders={[...SAMPLE_PLACEHOLDERS[context]]}
            disabled={!canManage}
            onChange={(format, body) => setContent({ format, body })}
          />
        </fieldset>
        {canManage && <SaveBar label={template.id ? undefined : t("email.templates.create")} always={!template.id} />}
      </form>

      <div className={cn("grid min-w-0 content-start gap-4", view === "edit" && "max-lg:hidden")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentGroup label={t("email.templates.sample")}>
            {SAMPLE_CONTEXTS.map((c) => (
              <Segment key={c} name="tpl-sample" value={c} label={t(`email.samples.${c}`)} checked={context === c} onPick={() => (setContext(c), keep("context", c))} />
            ))}
          </SegmentGroup>
          <SegmentGroup label={t("email.preview")} className="max-md:hidden">
            {(["desktop", "phone"] as const).map((w) => (
              <Segment key={w} name="tpl-width" value={w} label={t(`email.templates.width.${w}`)} checked={width === w} onPick={() => (setWidth(w), keep("width", w === "desktop" ? null : w))} />
            ))}
          </SegmentGroup>
        </div>
        <p className="truncate text-sm">
          <span className="text-muted-foreground">{t("email.subject")}:</span> {mail.subject}
        </p>
        {/* sandbox without permissions: the org's HTML can't run scripts or reach the app */}
        <div className="overflow-x-auto rounded-lg border bg-white">
          <iframe title={t("email.preview")} sandbox="" srcDoc={mail.html} className={cn("mx-auto block h-[70vh] min-h-96 max-w-none max-md:w-full", width === "phone" ? "w-[375px]" : "w-[600px]")} />
        </div>
        {canManage && (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              start(async () => {
                const r = await testTemplate(fd)
                if (r.ok) toast.success(r.message)
                else toast.error(r.message)
              })
            }}
          >
            <input type="hidden" name="subject" value={subject} />
            <input type="hidden" name="body" value={content.body} />
            <input type="hidden" name="format" value={content.format} />
            <input type="hidden" name="context" value={context} />
            <div className="grid min-w-0 flex-1 gap-2">
              <Label htmlFor={`tpl-test-${id}`}>{t("email.templates.testTo")}</Label>
              <TypedInput kind="email" id={`tpl-test-${id}`} name="to" required defaultValue={email} />
            </div>
            <Button type="submit" variant="outline" disabled={pending} data-confirm="email.templates.confirmSend">
              <SendIcon /> {pending ? t("email.templates.testSending") : t("email.templates.testSend")}
            </Button>
          </form>
        )}
      </div>
      {children && <div className="min-w-0 lg:col-start-2">{children}</div>}
    </div>
  )
}
