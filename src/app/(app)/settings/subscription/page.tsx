import { LockIcon } from "lucide-react"
import { ModuleList } from "@/components/module-list"
import { Notice } from "@/components/notice"
import { RowGroup } from "@/components/section"
import { SubmitButton } from "@/components/submit-button"
import { Badge } from "@/components/ui/badge"
import { billingReady } from "@/billing/stripe-billing"
import { METERS } from "@/billing/plans"
import { LIVE, meterStatus, orgAccess } from "@/billing/subscriptions"
import type { Meter } from "@/billing/plans"
import { getT } from "@/i18n/server"
import { requirePerm } from "@/lib/context"
import { param } from "@/lib/url"
import { manage, subscribe } from "./actions"

// Organisation › Abo: the org's plans (from Stripe or given by roots), what they include and what's used this period,
// the plans it can add (→ Stripe Checkout) and "Abo verwalten" (Stripe's portal: invoices, payment method, cancel).
export default async function SubscriptionSettings({ searchParams }: PageProps<"/settings/subscription">) {
  const ctx = await requirePerm("org.settings.manage")
  const t = await getT()
  const sp = await searchParams
  const meters = Object.keys(METERS) as Meter[]
  const [{ locked }, { data: subs }, { data: plans }, { data: org }, { data: mods }, ...status] = await Promise.all([
    ctx.viaPlatform ? Promise.resolve({ locked: false }) : orgAccess(ctx.org.id),
    ctx.supabase.from("org_subscriptions").select("id, status, stripe_subscription_id, current_period_end, cancel_at_period_end, plan_id, plans(name, price_cents, interval, currency)").eq("org_id", ctx.org.id).order("created_at", { ascending: false }),
    ctx.supabase.from("plans").select("id, name, description, price_cents, interval, currency, modules, included, plan_group").eq("active", true).order("position").order("price_cents"),
    ctx.supabase.from("orgs").select("stripe_customer_id").eq("id", ctx.org.id).maybeSingle(),
    ctx.supabase.from("org_modules").select("module_key, granted_by").eq("org_id", ctx.org.id).order("module_key"),
    ...meters.map((m) => meterStatus(ctx.org.id, m)),
  ])
  const live = (subs ?? []).filter((s) => (LIVE as readonly string[]).includes(s.status))
  const price = (p: { price_cents: number; interval: string; currency: string }) => (p.price_cents ? `${t.money(p.price_cents, p.currency)} / ${t.dynamic(`billing.interval.${p.interval}`)}` : t("billing.free"))
  const amount = (m: Meter, n: number) => (m === "ai_tokens" ? t("billing.tokens", { n: new Intl.NumberFormat(t.locale, { notation: "compact", maximumFractionDigits: 1 }).format(n) }) : new Intl.NumberFormat(t.locale).format(n))
  const offer = (plans ?? []).filter((p) => !live.some((s) => s.plan_id === p.id))
  // Another plan of a group the org already has is a switch (Stripe's portal), not a second subscription.
  const liveGroups = new Set(live.map((s) => (plans ?? []).find((p) => p.id === s.plan_id)?.plan_group).filter(Boolean))
  const used = meters.map((m, i) => ({ m, ...status[i] })).filter((x) => x.available)

  return (
    <div className="grid gap-6">
      <Notice error={param(sp, "error")} ok={param(sp, "ok")} />
      {locked && (
        <p className="flex items-center gap-2 rounded-lg border bg-muted px-3 py-2 text-sm">
          <LockIcon className="size-4 shrink-0 text-muted-foreground" />
          {t("billing.lockedHint")}
        </p>
      )}

      <RowGroup id="current" title={t("billing.current")}>
        {live.length ? (
          live.map((s) => (
            <div key={s.id} className="flex min-h-12 flex-wrap items-center gap-2 px-4 py-2 text-sm">
              <span className="font-medium">{t.pick(s.plans?.name)}</span>
              {s.plans && <span className="text-muted-foreground">{price(s.plans)}</span>}
              <Badge variant={s.status === "past_due" ? "destructive" : "success"}>{t.dynamic(`billing.status.${s.status}`)}</Badge>
              <span className="ml-auto text-xs text-muted-foreground">
                {!s.stripe_subscription_id
                  ? t("billing.granted")
                  : s.current_period_end && t(s.cancel_at_period_end ? "billing.endsOn" : "billing.renewsOn", { date: t.date(s.current_period_end, { dateStyle: "medium" }) })}
              </span>
            </div>
          ))
        ) : (
          <p className="px-4 py-3 text-sm text-muted-foreground">{t("billing.none")}</p>
        )}
        {org?.stripe_customer_id && (
          <form action={manage} className="px-4 py-2">
            <SubmitButton size="sm" variant="outline">
              {t("billing.manage")}
            </SubmitButton>
          </form>
        )}
      </RowGroup>

      {used.length > 0 && (
        <RowGroup id="usage" title={t("billing.usage")}>
          {used.map((x) => (
            <div key={x.m} className="grid gap-2 px-4 py-3 text-sm">
              <div className="flex justify-between gap-2">
                <span>{t.dynamic(`billing.meters.${x.m}`)}</span>
                <span className="tabular-nums text-muted-foreground">
                  {amount(x.m, x.used)}
                  {x.included > 0 && ` / ${amount(x.m, x.included)}`}
                </span>
              </div>
              {x.included > 0 && (
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className={x.used >= x.included ? "h-full bg-destructive" : "h-full bg-primary"} style={{ width: `${Math.min(100, (x.used / x.included) * 100)}%` }} />
                </div>
              )}
            </div>
          ))}
          <p className="px-4 pb-3 text-xs text-muted-foreground">{t("billing.usageSince", { date: t.date(used[0].since, { dateStyle: "medium" }) })}</p>
        </RowGroup>
      )}


      {offer.length > 0 && (
        <RowGroup id="plans" title={t("billing.plans")}>
          {offer.map((p) => {
            const included = p.included as Record<string, number>
            return (
              <div key={p.id} className="grid gap-2 px-4 py-3 text-sm">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="font-medium">{t.pick(p.name)}</span>
                  <span className="text-muted-foreground">{price(p)}</span>
                </div>
                {t.pick(p.description) && <p className="text-muted-foreground">{t.pick(p.description)}</p>}
                <ul className="list-inside list-disc text-xs text-muted-foreground">
                  {p.modules.map((m) => (
                    <li key={m}>{t.dynamic(`modules.${m}.name`)}</li>
                  ))}
                  {Object.entries(included)
                    .filter(([k, v]) => k in METERS && v > 0)
                    .map(([k, v]) => (
                      <li key={k}>
                        {t.dynamic(`billing.meters.${k}`)}: {amount(k as Meter, v)} {t("billing.perPeriod")}
                      </li>
                    ))}
                </ul>
                {p.plan_group && liveGroups.has(p.plan_group) ? (
                  org?.stripe_customer_id ? (
                    <form action={manage}>
                      <SubmitButton size="sm" variant="outline" className="justify-self-start">
                        {t("billing.switch")}
                      </SubmitButton>
                    </form>
                  ) : null
                ) : (
                  <form action={subscribe}>
                    <input type="hidden" name="plan" value={p.id} />
                    <SubmitButton size="sm" className="justify-self-start" disabled={!billingReady()}>
                      {t("billing.subscribe")}
                    </SubmitButton>
                  </form>
                )}
              </div>
            )
          })}
        </RowGroup>
      )}

      <ModuleList ctx={ctx} locked={locked} fromPlan={new Set((mods ?? []).filter((m) => m.granted_by).map((m) => m.module_key))} />
    </div>
  )
}

export const instant = false
