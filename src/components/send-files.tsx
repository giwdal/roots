"use client"

import { useState, useTransition } from "react"
import { FileIcon, MailIcon, XIcon } from "lucide-react"
import { toast } from "sonner"
import { sendFilesAction } from "@/app/(app)/files/actions"
import { ContactPicker } from "@/components/contact-picker"
import { ContentSheet, ContentSheetClose, ContentSheetTitle } from "@/components/content-sheet"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { useT } from "@/i18n/client"

type File = { id: string; name: string }

/**
 * "Per E-Mail senden" in a file list's bulk bar: the ticked files (checkboxes of `form`) as attachments. The sheet shows
 * the sender (the org's, fixed), recipients (contacts from the CRM and/or typed addresses), subject and a free text.
 */
export function SendFiles({ form, files, from, orgName }: { form: string; files: File[]; from: string | null; orgName: string }) {
  const t = useT()
  const [picked, setPicked] = useState<File[] | null>(null)
  const [to, setTo] = useState<string[]>([])
  const [typed, setTyped] = useState("")
  const [subject, setSubject] = useState("")
  const [message, setMessage] = useState("")
  const [pickerKey, setPickerKey] = useState(0)
  const [pending, start] = useTransition()

  const open = () => {
    const ids = [...document.querySelectorAll<HTMLInputElement>(`input[form="${form}"][name="ids"]:checked`)].filter((b) => b.offsetParent !== null).map((b) => b.value)
    const list = files.filter((f) => ids.includes(f.id))
    setSubject(list.length === 1 ? list[0].name.replace(/\.[a-z0-9]+$/i, "") : t("files.sendSubject", { org: orgName }))
    setPicked(list)
  }
  const add = (raw: string) => {
    const more = raw.split(/[\s,;]+/).map((e) => e.trim()).filter((e) => e.includes("@"))
    if (more.length) setTo((cur) => [...new Set([...cur, ...more])])
  }
  const send = () => {
    const all = [...to, ...typed.split(/[\s,;]+/).filter((e) => e.includes("@"))]
    if (!all.length) return toast.error(t("files.sendNoRecipient"))
    start(async () => {
      const res = await sendFilesAction({ ids: picked!.map((f) => f.id), to: all, subject, message })
      if ("error" in res) toast.error(res.error)
      else {
        toast.success(res.ok)
        setPicked(null)
      }
    })
  }

  return (
    <>
      <Button type="button" size="sm" variant="ghost" onClick={open} disabled={!from}>
        <MailIcon /> {t("files.send")}
      </Button>
      {picked && (
        <ContentSheet
          label={t("files.send")}
          onClose={() => {}}
          onClosed={() => (setPicked(null), setTo([]), setTyped(""), setMessage(""))}
          header={<ContentSheetTitle className="text-base font-semibold">{t("files.send")}</ContentSheetTitle>}
        >
          <div className="grid gap-4 px-6 py-4">
            <div className="grid gap-1 text-sm">
              <span className="text-muted-foreground">{t("files.sendFrom")}</span>
              <span>{from}</span>
            </div>
            <div className="grid gap-2">
              <ContactPicker
                key={pickerKey}
                name="contact"
                label={t("files.sendTo")}
                placeholder={t("files.sendToPlaceholder")}
                noCreate
                onChange={(c) => {
                  if (c?.detail?.includes("@")) add(c.detail)
                  else if (c) toast.error(t("files.sendNoEmail"))
                  setPickerKey((k) => k + 1)
                }}
              />
              <Input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault()
                    add(typed)
                    setTyped("")
                  }
                }}
                onBlur={() => (add(typed), setTyped(""))}
                type="email"
                inputMode="email"
                placeholder={t("files.sendTyped")}
                aria-label={t("files.sendTyped")}
              />
              {to.length > 0 && (
                <ul className="flex flex-wrap gap-1.5">
                  {to.map((e) => (
                    <li key={e} className="flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-2.5 text-sm">
                      {e}
                      <button type="button" onClick={() => setTo(to.filter((x) => x !== e))} aria-label={t("files.sendRemoveRecipient")} className="rounded-full p-0.5 hover:bg-muted">
                        <XIcon className="size-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="send-subject">{t("files.sendSubjectLabel")}</Label>
              <Input id="send-subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="send-message">{t("files.sendMessage")}</Label>
              <Textarea id="send-message" value={message} onChange={(e) => setMessage(e.target.value)} rows={6} maxLength={10000} />
            </div>
            <div className="grid gap-1.5 text-sm">
              <span className="text-muted-foreground">{t("files.sendAttached", { count: picked.length })}</span>
              <ul className="grid gap-1">
                {picked.map((f) => (
                  <li key={f.id} className="flex min-w-0 items-center gap-2">
                    <FileIcon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{f.name}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <ContentSheetClose render={<Button type="button" variant="outline" />}>{t("common.cancel")}</ContentSheetClose>
              <Button type="button" onClick={send} disabled={pending || !subject.trim()} data-confirm="files.confirmSend">
                <MailIcon /> {pending ? t("files.sending") : t("files.sendNow")}
              </Button>
            </div>
          </div>
        </ContentSheet>
      )}
    </>
  )
}
