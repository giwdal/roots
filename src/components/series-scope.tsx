"use client"

import { createContext, useContext, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { ContentSheet, ContentSheetTitle } from "@/components/content-sheet"
import { useT } from "@/i18n/client"

type Scope = "one" | "following"
type Ask = () => Promise<Scope | null>

const Ctx = createContext<Ask | null>(null)

/** Inside a record that belongs to a series: `ask()` (null outside one) asks „Nur dieses / Dieses und alle folgenden“. */
export const useSeriesScope = () => useContext(Ctx)

/**
 * Wraps a series record's page: inline fields ask before saving (useSeriesScope), and every form marked
 * `data-series` asks before it is sent, posting the answer as `scope`. Escape / closing = nothing is saved.
 */
export function SeriesScope({ children }: { children: React.ReactNode }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const answer = useRef<(s: Scope | null) => void>(() => {})
  const picked = useRef<Scope | null>(null)
  const ask: Ask = () =>
    new Promise((resolve) => {
      picked.current = null
      answer.current = resolve
      setOpen(true)
    })
  const pick = (s: Scope) => {
    picked.current = s
    setOpen(false)
  }

  return (
    <Ctx.Provider value={ask}>
      <div
        className="contents"
        onSubmitCapture={(e) => {
          const form = e.target as HTMLFormElement
          if (!form.hasAttribute("data-series") || form.dataset.scoped) return
          e.preventDefault()
          e.stopPropagation()
          const submitter = (e.nativeEvent as SubmitEvent).submitter
          ask().then((s) => {
            if (!s) return
            let input = form.querySelector<HTMLInputElement>('input[name="scope"]')
            if (!input) {
              input = document.createElement("input")
              input.type = "hidden"
              input.name = "scope"
              form.append(input)
            }
            input.value = s
            form.dataset.scoped = "1"
            if (submitter?.isConnected) form.requestSubmit(submitter)
            else form.requestSubmit()
            delete form.dataset.scoped
          })
        }}
      >
        {children}
      </div>
      {open && (
        <ContentSheet compact onClose={() => setOpen(false)} onClosed={() => answer.current(picked.current)} header={<ContentSheetTitle className="font-medium">{t("eventsPage.series.scope")}</ContentSheetTitle>}>
          <div className="grid gap-4 p-6">
            <p className="text-muted-foreground">{t("eventsPage.series.scopeText")}</p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => pick("one")}>
                {t("eventsPage.series.onlyThis")}
              </Button>
              <Button onClick={() => pick("following")}>{t("eventsPage.series.following")}</Button>
            </div>
          </div>
        </ContentSheet>
      )}
    </Ctx.Provider>
  )
}
