"use client"

import { useRef, useState } from "react"
import { PlusIcon } from "lucide-react"
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from "@/components/ui/combobox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useT } from "@/i18n/client"

export type Place = { id: string; name: string; address: string | null; capacity: number | null }
type Values = { location_id: string | null; venue_name: string | null; venue_address: string | null; capacity: number | null }

const CREATE = "\u0000create:"

// Wo: one field for the place. Typing searches the saved places; picking one fills address and capacity (a copy, still
// editable per event) and links it; a new name can be added as a place („x“ als Ort anlegen → saved with the address
// and capacity typed here when the event is saved, `location=new`). Plain typing without picking = a one-off name.
export function PlaceFields({ places, ev }: { places: Place[]; ev?: Values }) {
  const t = useT()
  const address = useRef<HTMLInputElement>(null)
  const capacity = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState(ev?.venue_name ?? "")
  const [loc, setLoc] = useState(ev?.location_id ?? "")
  const term = q.trim().slice(0, 200)
  const lower = term.toLowerCase()
  const hits = places.filter((p) => p.name.toLowerCase().includes(lower)).slice(0, 30).map((p) => p.id)
  const exists = places.some((p) => p.name.toLowerCase() === lower)
  const items = term && !exists ? [...hits, CREATE + term] : hits
  const labelOf = (v: string) => (v.startsWith(CREATE) ? v.slice(CREATE.length) : (places.find((p) => p.id === v)?.name ?? v))

  function pick(v: string | null) {
    if (!v) return
    if (v.startsWith(CREATE)) {
      setLoc("new")
      setQ(v.slice(CREATE.length))
      address.current?.focus()
      return
    }
    const p = places.find((x) => x.id === v)
    if (!p) return
    setLoc(p.id)
    setQ(p.name)
    if (address.current) address.current.value = p.address ?? ""
    if (capacity.current && p.capacity) capacity.current.value = String(p.capacity)
  }

  return (
    <>
      <input type="hidden" name="location" value={loc} />
      <input type="hidden" name="venue_name" value={term} />
      <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="ev-venue">{t("eventsPage.venueNameShort")}</Label>
          <Combobox
            autoHighlight
            items={places.map((p) => p.id)}
            filteredItems={items}
            itemToStringLabel={labelOf}
            value={loc === "new" ? CREATE + term : loc || null}
            onValueChange={pick}
            inputValue={q}
            onInputValueChange={(x: string) => {
              setQ(x)
              // Typing away from the picked place unlinks it; a place to be added keeps the new name.
              if (loc && loc !== "new" && x !== labelOf(loc)) setLoc("")
              if (loc === "new" && !x.trim()) setLoc("")
            }}
          >
            <ComboboxInput id="ev-venue" placeholder={places.length ? t("eventsPage.placeSearch") : t("eventsPage.placeType")} maxLength={200} autoComplete="off" showTrigger={places.length > 0} />
            <ComboboxContent>
              <ComboboxEmpty>{t("tags.noMatch")}</ComboboxEmpty>
              <ComboboxList>
                {(v: string) =>
                  v.startsWith(CREATE) ? (
                    <ComboboxItem key={v} value={v} className="text-primary">
                      <PlusIcon /> {t("eventsPage.placeCreate", { name: labelOf(v) })}
                    </ComboboxItem>
                  ) : (
                    <ComboboxItem key={v} value={v}>
                      {labelOf(v)}
                    </ComboboxItem>
                  )
                }
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
          {loc === "new" && <p className="text-xs text-muted-foreground">{t("eventsPage.placeNewHint")}</p>}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="ev-address">{t("eventsPage.venueAddressShort")}</Label>
          <Input ref={address} id="ev-address" name="venue_address" defaultValue={ev?.venue_address ?? ""} maxLength={500} autoComplete="off" />
        </div>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="ev-capacity">{t("eventsPage.capacity")}</Label>
        <Input ref={capacity} id="ev-capacity" name="capacity" type="number" inputMode="numeric" min={1} step={1} defaultValue={ev?.capacity ?? ""} className="max-w-32" />
      </div>
    </>
  )
}
