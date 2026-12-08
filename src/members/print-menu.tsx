"use client"

import { ChevronDownIcon, PrinterIcon, TagIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

// One "Karte drucken" button: pick the format first. Dymo labels open the label PDF in a new tab (⌘P prints it 1:1),
// the org's standard label on top; "Normaler Drucker" prints the card from this page. Texts come from the server
// (the member area has no client translations).
export function CardPrintMenu({ label, dymo, normal, items }: { label: string; dymo: string; normal: string; items: { href: string; label: string }[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" size="sm" variant="outline" />}>
        <PrinterIcon /> {label} <ChevronDownIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-72" title={label}>
        <DropdownMenuGroup>
          <DropdownMenuLabel>{dymo}</DropdownMenuLabel>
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
