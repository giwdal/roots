"use client"

import { useEffect, useState } from "react"
import { ChevronDownIcon } from "lucide-react"
import { useT } from "@/i18n/client"
import { cn } from "@/lib/utils"
import type { DoorStats as Stats } from "@/tickets/door"
import { doorStatsAction } from "./actions"

// Door stats bar (every tab): checked in / expected, still to come, still sellable; tap for the rows per ticket type,
// guest list, members. Refreshes every 20 s and on "door:changed" (scanner, sale, list check-ins dispatch it); an
// offline check-in dispatches { offline: true } and is counted on the device until the next refresh.
export const doorChanged = (offline = false) => window.dispatchEvent(new CustomEvent("door:changed", { detail: { offline } }))

export function DoorStats({ eventId, initial }: { eventId: string; initial: Stats | null }) {
  const t = useT()
  const [s, setS] = useState(initial)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const load = () => navigator.onLine && doorStatsAction(eventId).then((x) => x && setS(x)).catch(() => null)
    const changed = (e: Event) => {
      if ((e as CustomEvent<{ offline?: boolean }>).detail?.offline) setS((x) => x && { ...x, checkedIn: x.checkedIn + 1 })
      else load()
    }
    window.addEventListener("door:changed", changed)
    window.addEventListener("online", load)
    const timer = setInterval(load, 20_000)
    return () => {
      window.removeEventListener("door:changed", changed)
      window.removeEventListener("online", load)
      clearInterval(timer)
    }
  }, [eventId])

  if (!s) return null
  const low = s.sellable !== null && s.sellable < 10
  const name = (r: Stats["rows"][number]) => (r.kind === "shop" ? r.name : t.dynamic(`door.stats.${r.kind}`))
  // One line, as on the door screen: "75 eingecheckt · Tickets 40/62 · Gäste 12/24 · Mitglieder 8 · Abendkasse 15 · noch 20 frei".
  const sum = (kind: Stats["rows"][number]["kind"]) => {
    const rows = s.rows.filter((r) => r.kind === kind)
    if (!rows.length) return null
    const inn = rows.reduce((n, r) => n + r.checkedIn, 0)
    const exp = rows.every((r) => r.expected !== null) ? rows.reduce((n, r) => n + (r.expected ?? 0), 0) : null
    return exp === null ? String(inn) : `${inn}/${exp}`
  }
  const parts = [
    { label: t("door.screen.tickets"), value: sum("shop") },
    { label: t("door.screen.guests"), value: sum("guests") },
    { label: t("door.screen.members"), value: sum("members") },
    { label: t("door.screen.door"), value: s.doorIn ? String(s.doorIn) : null },
  ].filter((x) => x.value !== null)

  return (
    <div className="rounded-xl border">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full flex-wrap items-baseline gap-x-5 gap-y-1 px-4 py-3 text-left">
        <span className="text-muted-foreground">
          <span className="text-2xl font-semibold text-foreground tabular-nums">{s.checkedIn}</span> {t("door.screen.drin")}
        </span>
        {parts.map((x) => (
          <span key={x.label} className="text-muted-foreground">
            {x.label} <span className="tabular-nums">{x.value}</span>
          </span>
        ))}
        {s.sellable !== null && (
          <span className={cn("text-muted-foreground", low && "font-medium text-destructive")}>{s.sellable === 0 ? t("door.screen.soldOut") : t("door.screen.left", { count: s.sellable })}</span>
        )}
        <ChevronDownIcon className={cn("ml-auto size-4 shrink-0 self-center text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <table className="w-full border-t text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th className="px-3 py-2 text-left font-normal" />
              <th className="px-3 py-2 text-right font-normal">{t("door.stats.inOfExpected")}</th>
              <th className="px-3 py-2 text-right font-normal">{s.capacity ? t("door.stats.leftOnline") : t("door.stats.left")}</th>
            </tr>
          </thead>
          <tbody>
            {s.rows.map((r) => (
              <tr key={r.key} className="border-t">
                <td className="px-3 py-2">{name(r)}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {r.checkedIn}
                  {r.expected !== null && ` / ${r.expected}`}
                </td>
                <td className={cn("px-3 py-2 text-right tabular-nums", r.left !== null && r.left < 10 && "font-medium text-destructive")}>
                  {r.kind !== "shop" ? "–" : r.left === null ? "∞" : r.left}
                </td>
              </tr>
            ))}
            {s.doorIn > 0 && (
              <tr className="border-t text-muted-foreground">
                <td className="px-3 py-2">{t("door.stats.atDoor")}</td>
                <td className="px-3 py-2 text-right tabular-nums">{s.doorIn}</td>
                <td />
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  )
}
