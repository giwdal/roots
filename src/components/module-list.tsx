import Link from "next/link"
import { ChevronRightIcon } from "lucide-react"
import { AreaIcon } from "@/components/area-icon"
import { RowGroup } from "@/components/section"
import { Badge } from "@/components/ui/badge"
import { getT } from "@/i18n/server"
import type { getContext } from "@/lib/context"
import { areaOfModule, NAV, visibleNav } from "@/modules/nav"
import { getModule, modules } from "@/modules/registry"

type Ctx = Awaited<ReturnType<typeof getContext>>

// Every module with its state: on (from a plan or switched on by roots) or off; an active module opens its area.
// Part of Organisation › Abo & Module.
export async function ModuleList({ ctx, fromPlan, locked = false }: { ctx: Ctx; fromPlan: Set<string>; locked?: boolean }) {
  const t = await getT()
  const name = (k: string) => t.dynamic(`modules.${k}.name`)
  const nav = visibleNav((m) => ctx.modules.has(m), ctx.can)
  // The area a module's pages live in (Gästelisten → Events), when this person may open it.
  const areaOf = (key: string) => areaOfModule(key, nav)
  const sorted = [...modules].sort((a, b) => Number(ctx.modules.has(b.key)) - Number(ctx.modules.has(a.key)))

  return (
    <RowGroup id="modules" title={t("billing.modules")} description={t("modules.managedByPlatform")}>
      {sorted.map((m) => {
        const on = ctx.modules.has(m.key)
        const area = on ? areaOf(m.key) : undefined
        const icon = NAV.find((a) => a.key === area?.key)?.icon
        const link = locked ? undefined : area // locked: the area pages only show the lock
        const needs = (m.requires?.modules ?? []).map((k) => name(getModule(k)?.key ?? k))
        const body = (
          <>
            {area && icon ? <AreaIcon area={area.key} icon={icon} className="size-8" /> : <span className="size-8 shrink-0" aria-hidden />}
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="font-medium">{name(m.key)}</span>
              <span className="text-xs text-muted-foreground">{t.dynamic(`modules.${m.key}.description`)}</span>
              {needs.length > 0 && <span className="text-xs text-muted-foreground">{t("modules.needs", { list: t.list(needs) })}</span>}
            </span>
            {on && !locked && <span className="hidden text-xs text-muted-foreground sm:inline">{fromPlan.has(m.key) ? t("billing.fromPlan") : t("billing.granted")}</span>}
            <Badge variant={on && !locked ? "success" : "secondary"}>{on && locked ? t("billing.lockedBadge") : on ? t("modules.on") : t("modules.off")}</Badge>
          </>
        )
        return link ? (
          <Link key={m.key} href={link.children[0].href} className="flex min-h-12 items-center gap-3 px-4 py-3 text-sm hover:bg-muted active:bg-muted">
            {body}
            <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        ) : (
          <div key={m.key} className="flex min-h-12 items-center gap-3 px-4 py-3 text-sm data-[off=true]:opacity-70" data-off={!on}>
            {body}
            <span className="size-4 shrink-0" aria-hidden />
          </div>
        )
      })}
    </RowGroup>
  )
}

