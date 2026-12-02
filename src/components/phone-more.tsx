"use client"

import { useState } from "react"
import { ChevronDownIcon } from "lucide-react"
import { useT } from "@/i18n/client"
import { cn } from "@/lib/utils"

/**
 * Phones: shows `rest` only after "Alle anzeigen" (a record's first few properties stay visible, the long tail folds
 * away); from md everything is always shown and the button is gone.
 */
export function PhoneMore({ count, children, className }: { count: number; children: React.ReactNode; className?: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  if (!count) return null
  return (
    <>
      <div className={cn(!open && "max-md:hidden", className)}>{children}</div>
      {!open && (
        <button type="button" onClick={() => setOpen(true)} className="flex min-h-(--control-sm) items-center gap-1 text-sm text-[var(--link)] sm:col-span-2 md:hidden">
          <ChevronDownIcon className="size-4" /> {t("common.showMore", { count })}
        </button>
      )}
    </>
  )
}
