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
import { METERS } from "@/billing/plans"
import { endGrant, grant, savePlan, setRequired } from "./actions"

type Plan = { id: string; key: string; name: unknown; description: unknown; active: boolean; interval: string; price_cents: number; currency: string; modules: string[]; included: unknown; overage: unknown; stripe_price_id: string | null; stripe_product_id: string | null; sales_fee: { percent?: number; fixed_cents?: number } | null; plan_group: string | null; trial_days: number }

// What roots sells to orgs: plans (modules they switch on, AI tokens included, overage price), synced to roots' Stripe
// account on save. In a plan's sheet: the orgs that have it, and giving it to an org without payment (pilot customers).
export default async function AdminPlans({ searchParams }: PageProps<"/admin/plans">) {
  const { supabase } = await requirePlatformAdmin()
  const t = await getT()
  const sp = await searchParams
  const [{ data: plans }, { data: subs }, { data: orgs }, { data: required }] = await Promise.all([
    supabase.from("plans").select("*").order("position").order("price_cents"),
    supabase.from("org_subscriptions").select("id, org_id, plan_id, status, stripe_subscription_id, current_period_end, orgs(name)").in("status", ["active", "trialing", "past_due"]),
    supabase.from("orgs").select("id, name").is("deleted_at", null).order("name"),
    supabase.from("platform_settings").select("value").eq("key", "require_plan").maybeSingle(),
  ])
  const groups = [...new Set(((plans ?? []) as Plan[]).map((p) => p.plan_group).filter((g): g is string => !!g))]
  const editing = (plans as Plan[] | null)?.find((p) => p.id === param(sp, "edit"))
  const creating = param(sp, "new") === "plan"
  const count = (id: string) => subs?.filter((s) => s.plan_id === id).length ?? 0
  const price = (p: Plan) => (p.price_cents ? `${t.money(p.price_cents, p.currency)} / ${t.dynamic(`billing.interval.${p.interval}`)}` : t("billing.free"))

  const form = (p?: Plan) => {
    const name = (p?.name ?? {}) as { de?: string; en?: string }
    const desc = (p?.description ?? {}) as { de?: string; en?: string }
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
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-sm font-medium">{t("admin.plans.components")}</legend>
          {(Object.keys(METERS) as (keyof typeof METERS)[]).map((m) => {
            const per = METERS[m].per
            const inc = ((p?.included ?? {}) as Record<string, number>)[m]
            const over = ((p?.overage ?? {}) as Record<string, { cents_per_unit: number }>)[m]?.cents_per_unit
            return (
              <div key={m} className="grid gap-2 sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)] sm:items-end">
                <span className="text-sm">{t.dynamic(`billing.meters.${m}`)}</span>
                <div className="grid gap-1">
                  <Label htmlFor={`pl-inc-${m}`} className="text-xs text-muted-foreground">{t.dynamic(`admin.plans.included.${m}`)}</Label>
                  <TypedInput kind="number" id={`pl-inc-${m}`} name={`inc_${m}`} min={0} step="any" defaultValue={inc ? String(inc / per) : ""} />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor={`pl-over-${m}`} className="text-xs text-muted-foreground">{t.dynamic(`admin.plans.beyond.${m}`)}</Label>
                  <TypedInput kind="money" id={`pl-over-${m}`} name={`over_${m}`} defaultValue={over != null ? formatMoney(Math.round(over * per)) : ""} />
                </div>
              </div>
            )
          })}
          <p className="text-xs text-muted-foreground">{t("admin.plans.componentsHint")}</p>
        </fieldset>
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">{t("admin.plans.salesFee")}</legend>
          <label className="flex min-h-8 w-fit items-center gap-2 text-sm">
            <input type="checkbox" name="fee_on" value="on" defaultChecked={!!p?.sales_fee} className="size-4 accent-primary" />
            {t("admin.plans.salesFeeOn")}
          </label>
          <div className="flex flex-wrap items-end gap-4">
            <div className="grid gap-1">
              <Label htmlFor="pl-fee-pct" className="text-xs text-muted-foreground">{t("admin.plans.feePercent")}</Label>
              <TypedInput kind="number" id="pl-fee-pct" name="fee_percent" min={0} max={50} step="any" defaultValue={p?.sales_fee?.percent != null ? String(p.sales_fee.percent) : ""} />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="pl-fee-fix" className="text-xs text-muted-foreground">{t("admin.plans.feeFixed")}</Label>
              <TypedInput kind="money" id="pl-fee-fix" name="fee_fixed" defaultValue={p?.sales_fee?.fixed_cents ? formatMoney(p.sales_fee.fixed_cents) : ""} />
            </div>
          </div>
        </fieldset>
        <div className="grid max-w-xs gap-2">
          <Label htmlFor="pl-trial">{t("admin.plans.trialDays")}</Label>
          <TypedInput kind="number" id="pl-trial" name="trial_days" min={0} max={365} defaultValue={p?.trial_days ? String(p.trial_days) : ""} />
          <p className="text-xs text-muted-foreground">{t("admin.plans.trialHint")}</p>
        </div>
        <div className="grid max-w-xs gap-2">
          <Label htmlFor="pl-group">{t("admin.plans.group")}</Label>
          <Input id="pl-group" name="plan_group" pattern="[a-z0-9_-]{2,40}" defaultValue={p?.plan_group ?? ""} placeholder="base" />
          <p className="text-xs text-muted-foreground">{t("admin.plans.groupHint")}</p>
        </div>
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
      <form action={setRequired} className="flex flex-wrap items-end gap-2 rounded-xl border p-3">
        <div className="grid min-w-56 flex-1 gap-1">
          <Label htmlFor="pl-required">{t("admin.plans.required")}</Label>
          <NativeSelect id="pl-required" name="group" defaultValue={typeof required?.value === "string" ? required.value : ""} className="w-full">
            <NativeSelectOption value="">{t("admin.plans.requiredNone")}</NativeSelectOption>
            {groups.map((g) => (
              <NativeSelectOption key={g} value={g}>
                {t("admin.plans.requiredGroup", { group: g })}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <p className="text-xs text-muted-foreground">{t("admin.plans.requiredHint")}</p>
        </div>
        <SubmitButton variant="outline" data-confirm="admin.plans.confirmRequired">
          {t("admin.plans.requiredSave")}
        </SubmitButton>
      </form>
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
              <div className="grid gap-1">
                <Label htmlFor="pl-grant-trial">{t("admin.plans.grantTrial")}</Label>
                <Input id="pl-grant-trial" name="trial_days" type="number" min={0} max={365} placeholder="0" className="w-24" />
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
