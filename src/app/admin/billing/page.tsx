import Link from "next/link"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { monthRange } from "@/billing/pricing"
import { DataTable } from "@/components/data-table"
import { Notice } from "@/components/notice"
import { Stat, Stats } from "@/components/stats"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { getT } from "@/i18n/server"
import { requirePlatformAdmin } from "@/lib/context"
import { param } from "@/lib/url"

const thisMonth = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }).slice(0, 7)
const shift = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number)
  const d = new Date(Date.UTC(y, m - 1 + by, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`
}
const LIVE = ["active", "trialing", "past_due"]

// What roots gets from each org: its plans (Stripe subscriptions or given without payment, with status), team and
// members (what plans can price), its modules (from a plan or switched on by hand), and the month's sales with roots'
// fee (taken by Stripe already, or open). Plans themselves are edited under /admin/plans.
export default async function AdminBilling({ searchParams }: PageProps<"/admin/billing">) {
  const { supabase } = await requirePlatformAdmin()
  const t = await getT()
  const sp = await searchParams
  const now = thisMonth()
  const month = /^\d{4}-\d{2}$/.test(param(sp, "month") ?? "") ? param(sp, "month")! : now
  const { from, to } = monthRange(month)
  const [{ data: usage }, { data: orgs }, { data: subs }, { data: mods }] = await Promise.all([
    supabase.rpc("billing_usage", { p_from: from, p_to: to }),
    supabase.from("orgs").select("id, name").is("deleted_at", null).order("name"),
    supabase.from("org_subscriptions").select("org_id, status, stripe_subscription_id, cancel_at_period_end, plans(name, price_cents, interval, currency)").in("status", [...LIVE, "unpaid", "incomplete"]),
    supabase.from("org_modules").select("org_id, granted_by"),
  ])
  const perMonth = (p: { price_cents: number; interval: string }) => (p.interval === "year" ? Math.round(p.price_cents / 12) : p.price_cents)
  const rows = (orgs ?? []).map((o) => {
    const u = usage?.find((x) => x.org_id === o.id)
    const own = (subs ?? []).filter((s) => s.org_id === o.id)
    const paid = own.filter((s) => s.stripe_subscription_id && LIVE.includes(s.status))
    const m = (mods ?? []).filter((x) => x.org_id === o.id)
    return {
      ...o,
      subs: own,
      abo: paid.reduce((n, s) => n + (s.plans ? perMonth(s.plans) : 0), 0),
      team: u?.users ?? 0,
      members: u?.members ?? 0,
      orders: u?.orders ?? 0,
      sales: Number(u?.sales_cents ?? 0),
      feesCollected: Number(u?.fees_collected_cents ?? 0),
      feesOpen: Number(u?.fees_open_cents ?? 0),
      modules: m.length,
      modulesFromPlan: m.filter((x) => x.granted_by).length,
    }
  })
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f(r), 0)
  const label = (m: string) => t.date(`${m}-15`, { month: "long", year: "numeric" })
  const money = (c: number) => (c ? t.money(c) : "–")

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="sr-only">{t("admin.billing.title")}</h1>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon-sm" aria-label={t("admin.billing.prev")} render={<Link href={`/admin/billing?month=${shift(month, -1)}`} />} nativeButton={false}>
            <ChevronLeftIcon />
          </Button>
          <span className="min-w-36 text-center text-sm font-medium">
            {label(month)}
            {month === now && <span className="text-muted-foreground"> · {t("admin.billing.running")}</span>}
          </span>
          <Button variant="outline" size="icon-sm" aria-label={t("admin.billing.next")} render={<Link href={`/admin/billing?month=${shift(month, 1)}`} />} nativeButton={false}>
            <ChevronRightIcon />
          </Button>
          <Button variant="outline" size="sm" className="ml-2" render={<Link href="/admin/plans" />} nativeButton={false}>
            {t("admin.plans.title")}
          </Button>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">{t("admin.billing.intro")}</p>
      <Notice error={param(sp, "error")} ok={param(sp, "ok")} />

      <Stats>
        <Stat label={t("admin.billing.mrr")} value={t.money(sum((r) => r.abo))} />
        <Stat label={t("admin.billing.feesCollected")} value={t.money(sum((r) => r.feesCollected))} />
        <Stat label={t("admin.billing.feesOpen")} value={t.money(sum((r) => r.feesOpen))} />
        <Stat label={t("admin.billing.salesTotal")} value={t.money(sum((r) => r.sales))} />
      </Stats>

      <DataTable
        rows={rows}
        rowKey={(r) => r.id}
        rowHref={(r) => `/admin/orgs?edit=${r.id}`}
        empty={t("admin.billing.empty")}
        columns={[
          { header: t("admin.billing.org"), cell: (r) => <span className="font-medium">{r.name}</span> },
          {
            header: t("admin.billing.plans"),
            cell: (r) =>
              r.subs.length ? (
                <span className="flex flex-wrap gap-1">
                  {r.subs.map((s, i) => (
                    <Badge key={i} variant={!s.stripe_subscription_id ? "secondary" : s.status === "active" || s.status === "trialing" ? "success" : "destructive"}>
                      {t.pick(s.plans?.name)} · {!s.stripe_subscription_id ? t("billing.granted") : t.dynamic(`billing.status.${s.status}`)}
                      {s.cancel_at_period_end && ` · ${t("admin.billing.ending")}`}
                    </Badge>
                  ))}
                </span>
              ) : (
                <span className="text-muted-foreground">{t("admin.billing.noPlan")}</span>
              ),
          },
          { header: t("admin.billing.abo"), cell: (r) => money(r.abo), className: "tabular-nums text-right" },
          { header: t("admin.billing.teamMembers"), cell: (r) => `${r.team} / ${r.members}`, className: "tabular-nums text-right" },
          { header: t("admin.billing.modules"), phone: false, cell: (r) => (r.modulesFromPlan ? t("admin.billing.modulesFrom", { n: r.modules, plan: r.modulesFromPlan }) : String(r.modules)), className: "tabular-nums text-right" },
          { header: t("admin.billing.sales"), phone: false, cell: (r) => (r.orders ? `${r.orders} · ${t.money(r.sales)}` : "–"), className: "tabular-nums text-right" },
          { header: t("admin.billing.feesCollected"), phone: false, cell: (r) => money(r.feesCollected), className: "tabular-nums text-right" },
          { header: t("admin.billing.feesOpen"), cell: (r) => money(r.feesOpen), className: "tabular-nums text-right" },
        ]}
      />
      <p className="text-xs text-muted-foreground">{t("admin.billing.footnote")}</p>
    </>
  )
}

export const instant = false
