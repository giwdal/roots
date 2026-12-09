"use client"

import { ChevronDownIcon, PrinterIcon, TagIcon, ZapIcon } from "lucide-react"
import { useSyncExternalStore } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { appleTouch, printOnDymo } from "@/members/dymo"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

// One "Karte drucken" button: pick the format first. Dymo labels open the label PDF in a new tab (⌘P prints it 1:1),
// the org's standard label on top; "Normaler Drucker" prints the card from this page. Texts come from the server
// (the member area has no client translations). `direct` (App only): prints the standard label at once through
// DYMO Connect's local web service (src/members/dymo.ts), no dialog; the PDFs stay the way when it isn't running.
// Hidden on iPad/iPhone: DYMO Connect has no web service there, so it could never print.
type Direct = { href: string; label: string; busy: string; ok: string; offline: string; printer: string; failed: string }
const subscribe = () => () => {}
export function CardPrintMenu({ label, dymo, normal, items, direct }: { label: string; dymo: string; normal: string; items: { href: string; label: string }[]; direct?: Direct }) {
  const noDymo = useSyncExternalStore(subscribe, () => appleTouch(navigator), () => false)
  function print(d: Direct) {
    const run = printOnDymo(d.href).then((r) => {
      if (!r.ok) throw new Error(r.reason === "failed" ? `${d.failed}${r.detail ? ` (${r.detail})` : ""}` : d[r.reason])
    })
    toast.promise(run, { loading: d.busy, success: d.ok, error: (e: Error) => e.message })
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" size="sm" variant="outline" />}>
        <PrinterIcon /> {label} <ChevronDownIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-72" title={label}>
        <DropdownMenuGroup>
          <DropdownMenuLabel>{dymo}</DropdownMenuLabel>
          {direct && !noDymo && (
            <DropdownMenuItem onClick={() => print(direct)}>
              <ZapIcon /> {direct.label}
            </DropdownMenuItem>
          )}
          {items.map((x) => (
            <DropdownMenuItem key={x.href} render={<a href={x.href} target="_blank" rel="noreferrer" />}>
              <TagIcon /> {x.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => window.print()}>
          <PrinterIcon /> {normal}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
