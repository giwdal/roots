"use client"

import { useEffect, useRef, useState } from "react"
import { Choice } from "@/components/choice"
import { DateInput } from "@/components/date-input"
import { TypedInput } from "@/components/typed-input"
import { Label } from "@/components/ui/label"
import { useT } from "@/i18n/client"
import { EVERY, MAX_DATES, nextStarts, type Every } from "./series"

/**
 * Repeat: rhythm, how many dates and "bis" (the last date), kept in sync: a count shows its last date, a last date
 * sets the count. The dates start at the form's `anchor` field (the first new date, or the new event's start; read from
 * the form as it changes) and the count includes it. Posts `every` and `countName`; "bis" is only a helper.
 */
export function RepeatFields({ anchor, anchorDefault, countName, min, noneLabel, defaultEvery }: { anchor: string; anchorDefault?: string; countName: string; min: number; noneLabel: string; defaultEvery?: Every | null }) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const [first, setFirst] = useState(anchorDefault ?? "")
  const [every, setEvery] = useState<Every | "">(defaultEvery ?? "")
  const [countText, setCountText] = useState("4") // as typed; the number below is clamped
  const count = Math.max(min, Math.min(MAX_DATES, Math.floor(Number(countText)) || min))
  // Follow the anchor field (DateInput fires an input event on its hidden input) and the rhythm choice.
  useEffect(() => {
    const form = box.current?.closest("form")
    if (!form) return
    const on = (e: Event) => {
      const el = e.target as HTMLInputElement
      if (el.name === anchor) setFirst(el.value)
      if (el.name === "every") setEvery((EVERY as readonly string[]).includes(el.value) ? (el.value as Every) : "")
    }
    form.addEventListener("input", on)
    form.addEventListener("change", on)
    return () => (form.removeEventListener("input", on), form.removeEventListener("change", on))
  }, [anchor])
  const dates = first && every ? [first, ...nextStarts(first, every, MAX_DATES - 1)] : []
  const last = dates[Math.min(count, dates.length) - 1]?.slice(0, 10)
  const fromUntil = (until: string) => {
    if (!until || !dates.length) return
    setCountText(String(Math.max(min, Math.min(MAX_DATES, dates.filter((d) => d.slice(0, 10) <= until).length))))
  }

  return (
    <div ref={box} className="grid gap-4">
      <div className="grid gap-2">
        <Label htmlFor="rp-every">{t("eventsPage.series.every")}</Label>
        <Choice id="rp-every" name="every" label={t("eventsPage.series.every")} dropdown emptyLabel={noneLabel} defaultValue={defaultEvery} options={EVERY.map((e) => ({ value: e, label: t.dynamic(`eventsPage.series.everyOptions.${e}`) }))} />
      </div>
      {every && (
        <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
          <div className="grid gap-2">
            <Label htmlFor="rp-count">{t("eventsPage.series.datesTotal")}</Label>
            <TypedInput kind="number" id="rp-count" name={countName} min={min} max={MAX_DATES} value={countText} onChange={(e) => setCountText(e.target.value)} className="w-24" />
          </div>
          {last && (
            <div className="grid gap-2">
              <Label htmlFor="rp-until">{t("eventsPage.series.until")}</Label>
              {/* Keyed by the computed date: a new count shows its last date; picking a date sets the count. */}
              <DateInput key={last} id="rp-until" type="date" defaultValue={last} onValueChange={fromUntil} />
            </div>
          )}
          <p className="basis-full text-xs text-muted-foreground">{t("eventsPage.series.datesHint", { max: MAX_DATES })}</p>
        </div>
      )}
    </div>
  )
}
