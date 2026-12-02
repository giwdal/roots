import Link from "next/link"
import { Choice } from "@/components/choice"
import { DataTable } from "@/components/data-table"
import { Notice } from "@/components/notice"
import { SaveBar } from "@/components/save-bar"
import { SubmitButton } from "@/components/submit-button"
import { TypedInput } from "@/components/typed-input"
import { UrlSheet } from "@/components/url-sheet"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { billingReady } from "@/billing/stripe-billing"
import { getT } from "@/i18n/server"
import { formatMoney } from "@/lib/inputs"
import { requirePlatformAdmin } from "@/lib/context"
import { param } from "@/lib/url"
import { modules } from "@/modules/registry"
import { endGrant, grant, savePlan } from "./actions"

type Plan = { id: string; key: string; name: unknown; description: unknown; active: boolean; interval: string; price_cents: number; currency: string; modules: string[]; included: unknown; overage: unknown; stripe_price_id: string | null; stripe_product_id: string | null }

// What roots sells to orgs: plans (modules they switch on, AI tokens included, overage price), synced to roots' Stripe
// account on save. In a plan's sheet: the orgs that have it, and giving it to an org without payment (pilot customers).
export default async function AdminPlans({ searchParams }: PageProps<"/admin/plans">) {
  const { supabase } = await requirePlatformAdmin()
  const t = await getT()
  const sp = await searchParams
  const [{ data: plans }, { data: subs }, { data: orgs }] = await Promise.all([
    supabase.from("plans").select("*").order("position").order("price_cents"),
    supabase.from("org_subscriptions").select("id, org_id, plan_id, status, stripe_subscription_id, current_period_end, orgs(name)").in("status", ["active", "trialing", "past_due"]),
    supabase.from("orgs").select("id, name").is("deleted_at", null).order("name"),
  ])
  const editing = (plans as Plan[] | null)?.find((p) => p.id === param(sp, "edit"))
  const creating = param(sp, "new") === "plan"
  const count = (id: string) => subs?.filter((s) => s.plan_id === id).length ?? 0
  const price = (p: Plan) => (p.price_cents ? `${t.money(p.price_cents, p.currency)} / ${t.dynamic(`billing.interval.${p.interval}`)}` : t("billing.free"))

  const form = (p?: Plan) => {
    const name = (p?.name ?? {}) as { de?: string; en?: string }
    const desc = (p?.description ?? {}) as { de?: string; en?: string }
    const inc = ((p?.included ?? {}) as { ai_tokens?: number }).ai_tokens ?? 0
    const over = ((p?.overage ?? {}) as { ai_tokens?: { cents_per_unit: number } }).ai_tokens?.cents_per_unit
    return (
      <form action={savePlan} className="grid gap-4">
        {p && <input type="hidden" name="id" value={p.id} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="pl-de">{t("admin.plans.nameDe")}</Label>
            <Input id="pl-de" name="name_de" required maxLength={80} defaultValue={name.de} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="pl-en">{t("admin.plans.nameEn")}</Label>
            <Input id="pl-en" name="name_en" maxLength={80} defaultValue={name.en} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="pl-key">{t("admin.plans.key")}</Label>
            <Input id="pl-key" name="key" required pattern="[a-z0-9_-]{2,40}" defaultValue={p?.key} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="pl-desc">{t("admin.plans.description")}</Label>
            <Input id="pl-desc" name="description_de" maxLength={300} defaultValue={desc.de} />
            <input type="hidden" name="description_en" value={desc.en ?? ""} />
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <div className="grid gap-2">
            <Label htmlFor="pl-price">{t("admin.plans.price")}</Label>
            <TypedInput kind="money" id="pl-price" name="price" defaultValue={p ? formatMoney(p.price_cents) : ""} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="pl-int">{t("admin.plans.interval")}</Label>
            <Choice id="pl-int" name="interval" label={t("admin.plans.interval")} required defaultValue={p?.interval ?? "month"} options={["month", "year"].map((v) => ({ value: v, label: t.dynamic(`billing.interval.${v}`) }))} />
          </div>
        </div>
        <fieldset className="grid gap-1">
          <legend className="mb-1 text-sm font-medium">{t("admin.plans.modules")}</legend>
          <div className="grid gap-1 sm:grid-cols-3">
            {modules.map((m) => (
              <label key={m.key} className="flex min-h-8 items-center gap-2 text-sm">
                <input type="checkbox" name="modules" value={m.key} defaultChecked={p?.modules.includes(m.key)} className="size-4 accent-primary" />
                {t.dynamic(`modules.${m.key}.name`)}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">{t("billing.meters.ai_tokens")}</legend>
          <div className="flex flex-wrap items-end gap-4">
            <div className="grid gap-2">
              <Label htmlFor="pl-ai">{t("admin.plans.aiIncluded")}</Label>
              <TypedInput kind="number" id="pl-ai" name="ai_included_m" min={0} step="0.1" defaultValue={inc ? String(inc / 1_000_000) : ""} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pl-over">{t("admin.plans.aiOverage")}</Label>
              <TypedInput kind="money" id="pl-over" name="ai_overage_per_m" defaultValue={over != null ? formatMoney(Math.round(over * 1_000_000)) : ""} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{t("admin.plans.aiHint")}</p>
        </fieldset>
        <label className="flex min-h-8 w-fit items-center gap-2 text-sm">
          <input type="checkbox" name="active" value="on" defaultChecked={p ? p.active : true} className="size-4 accent-primary" />
          {t("admin.plans.active")}
        </label>
        <SaveBar label={p ? undefined : t("admin.plans.new")} always={!p} />
      </form>
    )
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">{t("admin.plans.title")}</h1>
        <Button size="sm" render={<Link href="/admin/plans?new=plan" />} nativeButton={false}>
          {t("admin.plans.new")}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{t(billingReady() ? "admin.plans.intro" : "admin.plans.introNoStripe")}</p>
      <Notice error={!editing && !creating ? param(sp, "error") : undefined} ok={param(sp, "ok")} />
      <DataTable
        rows={(plans ?? []) as Plan[]}
        rowKey={(p) => p.id}
        rowHref={(p) => `/admin/plans?edit=${p.id}`}
        empty={t("admin.plans.empty")}
        columns={[
          {
            header: t("admin.plans.name"),
            cell: (p) => (
              <span className="flex flex-wrap items-center gap-2 font-medium">
                {t.pick(p.name)}
                {!p.active && <Badge variant="secondary">{t("admin.plans.inactive")}</Badge>}
                {billingReady() && !p.stripe_product_id && <Badge variant="outline">{t("admin.plans.notSynced")}</Badge>}
              </span>
            ),
          },
          { header: t("admin.plans.price"), cell: (p) => price(p) },
          { header: t("admin.plans.orgs"), cell: (p) => String(count(p.id)), className: "text-right tabular-nums" },
        ]}
      />

      {creating && (
        <UrlSheet params={["new"]} title={t("admin.plans.new")}>
          <Notice error={param(sp, "error")} />
          {form()}
        </UrlSheet>
      )}
      {editing && (
        <UrlSheet params={["edit"]} title={t.pick(editing.name)} meta={price(editing)}>
          <Notice error={param(sp, "error")} />
          {form(editing)}
          <section className="grid gap-2 border-t pt-4">
            <h3 className="text-sm font-medium">{t("admin.plans.orgs")}</h3>
            <ul className="grid gap-1 text-sm">
              {(subs ?? [])
                .filter((s) => s.plan_id === editing.id)
                .map((s) => (
                  <li key={s.id} className="flex min-h-8 items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{s.orgs?.name}</span>
                    <span className="text-xs text-muted-foreground">{s.stripe_subscription_id ? t.dynamic(`billing.status.${s.status}`) : t("billing.granted")}</span>
                    {!s.stripe_subscription_id && (
                      <form action={endGrant}>
                        <input type="hidden" name="subscription" value={s.id} />
                        <input type="hidden" name="plan" value={editing.id} />
                        <SubmitButton size="sm" variant="ghost" data-confirm="admin.plans.confirmEnd">
                          {t("admin.plans.end")}
                        </SubmitButton>
                      </form>
                    )}
                  </li>
                ))}
            </ul>
            <form action={grant} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="plan" value={editing.id} />
              <div className="grid min-w-48 flex-1 gap-1">
                <Label htmlFor="pl-org">{t("admin.plans.grantTo")}</Label>
                <NativeSelect id="pl-org" name="org" required className="w-full">
                  <NativeSelectOption value="">–</NativeSelectOption>
                  {(orgs ?? [])
                    .filter((o) => !subs?.some((s) => s.plan_id === editing.id && s.org_id === o.id))
                    .map((o) => (
                      <NativeSelectOption key={o.id} value={o.id}>
                        {o.name}
                      </NativeSelectOption>
                    ))}
                </NativeSelect>
              </div>
              <SubmitButton variant="outline">{t("admin.plans.grant")}</SubmitButton>
            </form>
          </section>
        </UrlSheet>
      )}
    </>
  )
}

export const instant = false
