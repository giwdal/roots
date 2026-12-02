"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { LockIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/client"
import { appRoute } from "@/lib/url"

/**
 * The org has no plan of the required group (trial over, cancelled): every page but Settings shows this instead, with
 * the way to Settings → Abo. While a trial runs, a slim reminder on top. Data stays; nothing is deleted.
 */
export function PlanLock({ locked, daysLeft, canManage, children }: { locked: boolean; daysLeft: number | null; canManage: boolean; children: React.ReactNode }) {
  const t = useT()
  const path = appRoute(usePathname())
  if (locked && !path.startsWith("/settings"))
    return (
      <div className="grid min-h-[60vh] place-items-center p-6">
        <div className="grid max-w-md justify-items-center gap-3 text-center">
          <LockIcon className="size-10 text-muted-foreground" />
          <h1 className="text-lg font-semibold">{t("billing.lockTitle")}</h1>
          <p className="text-sm text-muted-foreground">{t(canManage ? "billing.lockText" : "billing.lockTextAsk")}</p>
          {canManage && (
            <Button render={<Link href="/settings/subscription" />} nativeButton={false}>
              {t("billing.lockCta")}
            </Button>
          )}
        </div>
      </div>
    )
  return (
    <>
      {daysLeft !== null && daysLeft <= 14 && canManage && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted px-3 py-2 text-sm">
          {t("billing.trialLeft", { count: daysLeft })}
          <Link href="/settings/subscription" className="link ml-auto">
            {t("billing.lockCta")}
          </Link>
        </div>
      )}
      {children}
    </>
  )
}
