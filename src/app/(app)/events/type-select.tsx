"use client"

import { useRouter } from "next/navigation"
import { Choice } from "@/components/choice"
import { Label } from "@/components/ui/label"
import { useT } from "@/i18n/client"

// New event: the type comes first; picking one reloads the page with ?type=<id>, which prefills the form from the
// type's template and repeat rhythm (URL = state, so it survives reload and back). `start` (from a calendar click) stays.
// shortcut: with more than 15 types Choice becomes a search box that fires no change event, so no prefill then; raise the limit when an org gets there.
export function TypeSelect({ types, value, start }: { types: { id: string; name: string }[]; value?: string | null; start?: string }) {
  const t = useT()
  const router = useRouter()
  return (
    <div
      className="grid gap-2"
      onChange={(e) => {
        const el = e.target as unknown as HTMLSelectElement
        if (el.name !== "event_type") return
        const p = new URLSearchParams()
        if (el.value) p.set("type", el.value)
        if (start) p.set("start", start)
        router.replace(`/events/new${p.size ? `?${p}` : ""}`)
      }}
    >
      <Label htmlFor="ev-type">{t("eventsPage.type")}</Label>
      <Choice id="ev-type" name="event_type" label={t("eventsPage.type")} dropdown defaultValue={value} options={types.map((x) => ({ value: x.id, label: x.name }))} />
    </div>
  )
}
