import Link from "next/link"
import { InfoTip } from "@/components/info-tip"
import { Link2Icon } from "lucide-react"
import { LinkRows } from "@/components/link-rows"
import { Notice } from "@/components/notice"
import { UrlSheet } from "@/components/url-sheet"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { getT } from "@/i18n/server"
import { requirePerm } from "@/lib/context"
import { param } from "@/lib/url"
import { getIntegration, integrations } from "@/integrations/registry"
import { checkStripe, connectIntegration, disconnectIntegration, pairReader, removeReader, saveAffiliate, savePaymentCosts } from "./actions"
import { sumupProvider } from "@/payments/providers/sumup"
import { DEFAULT_COSTS } from "@/payments/fees"
import { sender } from "@/integrations/brevo"
import { TypedInput } from "@/components/typed-input"
import { formatMoney } from "@/lib/inputs"
import { NotificationsSection } from "./targets"
import { SubmitButton } from "@/components/submit-button"
import { SaveBar } from "@/components/save-bar"

export default async function IntegrationsSettings({ searchParams }: PageProps<"/settings/integrations">) {
  const ctx = await requirePerm("org.integrations.manage")
  const t = await getT()
  const sp = await searchParams
  const { data: rows } = await ctx.supabase
    .from("org_integrations")
    .select("provider, status, config, last_error, secret_id")
    .eq("org_id", ctx.org.id)
  const connected = new Map(rows?.map((r) => [r.provider, r]))
  const connecting = getIntegration(param(sp, "connect") ?? "")
  const notificationSheet = !!(param(sp, "edit") || param(sp, "new"))
  const current = connecting && connected.get(connecting.key)

  return (
    <div className="grid gap-8">
      <div className="grid gap-4">
        <Notice
          error={!connecting && !notificationSheet ? param(sp, "error") : undefined}
          ok={!notificationSheet ? param(sp, "ok") : undefined}
        />
        <ul className="grid gap-3 sm:grid-cols-2">
          {integrations.map((i) => {
            const row = connected.get(i.key)
            return (
              <li key={i.key} className="flex flex-col gap-3 rounded-lg border p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{i.name}</p>
                    <p className="text-sm text-muted-foreground">{t.dynamic(`integrations.${i.key}.description`)}</p>
                  </div>
                  {row && (
                    <Badge variant={row.status === "connected" ? "success" : row.status === "pending" ? "warning" : "destructive"}>
                      {t.dynamic(`integrations.status.${row.status}`)}
                    </Badge>
                  )}
                </div>
                {row?.last_error && <p className="text-xs text-destructive">{row.last_error}</p>}
                {i.key === "sumup" && row && (
                  <p className="text-xs text-muted-foreground">
                    {t.dynamic(`integrations.sumup.via.${String((row.config as Record<string, unknown>)?.via ?? "oauth")}`)} ·{" "}
                    {t("integrations.sumup.merchant", {
                      name: String((row.config as Record<string, unknown>)?.merchant_name ?? ""),
                      code: String((row.config as Record<string, unknown>)?.merchant_code ?? ""),
                    })}
                    {!(row.config as Record<string, unknown>)?.can_take_payments && (
                      <span className="block">{t("integrations.sumup.noPayments")}</span>
                    )}
                  </p>
                )}
                {i.key === "stripe" && row && (
                  <p className="text-xs text-muted-foreground">
                    {t.dynamic(`integrations.stripe.via.${String((row.config as Record<string, unknown>)?.via ?? "oauth")}`)}
                    {(row.config as Record<string, unknown>)?.accountId
                      ? ` · ${String((row.config as Record<string, unknown>).accountId)}`
                      : ""}
                    {(row.config as Record<string, unknown>)?.via === "key" &&
                      (row.config as Record<string, unknown>)?.livemode === false &&
                      ` · ${t("integrations.stripe.testMode")}`}
                  </p>
                )}
                {(i.key === "stripe" || i.key === "sumup") && row?.status === "connected" && ctx.modules.has("tickets") && (
                  // Payment costs → buyers: a service fee on every paid order (not a card surcharge, see src/payments/fees.ts).
                  <details className="rounded-lg border p-3 text-sm" open={!!(row.config as Record<string, unknown>)?.pass_fees}>
                    <summary className="cursor-pointer font-medium">{t("integrations.costs.title")}</summary>
                    <form action={savePaymentCosts.bind(null, i.key)} className="mt-3 grid gap-3">
                      <label className="flex items-center gap-2">
                        <input type="checkbox" name="pass_fees" defaultChecked={!!(row.config as Record<string, unknown>)?.pass_fees} className="size-4 accent-primary" />
                        {t("integrations.costs.passOn")}
                      </label>
                      <div className="flex flex-wrap items-end gap-3">
                        <div className="grid gap-1">
                          <Label htmlFor={`fp-${i.key}`}>{t("integrations.costs.percent")}</Label>
                          <Input
                            id={`fp-${i.key}`}
                            name="fee_percent"
                            inputMode="decimal"
                            className="w-24 tabular-nums"
                            defaultValue={String((row.config as Record<string, unknown>)?.fee_percent ?? DEFAULT_COSTS[i.key].percent).replace(".", ",")}
                          />
                        </div>
                        <div className="grid gap-1">
                          <Label htmlFor={`ff-${i.key}`}>{t("integrations.costs.fixed")}</Label>
                          <TypedInput
                            kind="money"
                            id={`ff-${i.key}`}
                            name="fee_fixed"
                            className="w-28"
                            defaultValue={formatMoney(Number((row.config as Record<string, unknown>)?.fee_fixed_cents ?? DEFAULT_COSTS[i.key].fixedCents))}
                          />
                        </div>
                        <SubmitButton size="sm" variant="outline">
                          {t("common.save")}
                        </SubmitButton>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {t.dynamic(`integrations.costs.hint.${i.key}`)} {ctx.modules.has("shop") && <InfoTip>{t("integrations.costs.onlyTickets")}</InfoTip>}
                      </p>
                    </form>
                  </details>
                )}
                {i.key === "sumup" && row?.status === "connected" && <SumUpReaders orgId={ctx.org.id} config={row.config as Record<string, unknown>} />}
                {i.key === "telegram" && row && (
                  <p className="text-xs text-muted-foreground">
                    {t("integrations.telegram.bot", {
                      name: String((row.config as Record<string, unknown>)?.bot_username ?? ""),
                    })}{" "}
                    ·{" "}
                    {t("integrations.telegram.chats", {
                      count: (((row.config as Record<string, unknown>)?.chats as unknown[]) ?? []).length,
                    })}
                  </p>
                )}
                <div className="mt-auto flex flex-wrap gap-2">
                  {/* One outline button per card (no primaries on this page): the next step for its state. Ways to
                      connect (several accounts kinds, an API key) are chosen in the connect sheet. */}
                  {i.connect ? (
                    row?.status === "connected" ? null : row?.status === "pending" ? (
                      <>
                        <Button
                          render={
                            (row.config as Record<string, string>)?.via === "onboarding" ? (
                              <a href={`/api/integrations/${i.key}/connect?mode=new`} />
                            ) : (
                              // OAuth-linked account: activation happens in the org's own Stripe Dashboard.
                              <a href="https://dashboard.stripe.com/account/onboarding" target="_blank" rel="noreferrer" />
                            )
                          }
                          nativeButton={false}
                          size="sm"
                          variant="outline"
                        >
                          {t("integrations.continueSetup")}
                        </Button>
                        {i.key === "stripe" && (
                          <form action={checkStripe}>
                            <SubmitButton variant="outline" size="sm">
                              {t("integrations.checkStatus")}
                            </SubmitButton>
                          </form>
                        )}
                      </>
                    ) : (i.connect.modes ?? []).length > 1 || i.fields ? (
                      <Button render={<Link href={`?connect=${i.key}`} scroll={false} />} nativeButton={false} size="sm" variant="outline">
                        {t("integrations.connect")}
                      </Button>
                    ) : (
                      <Button render={<a href={`/api/integrations/${i.key}/connect?mode=${i.connect.modes?.[0] ?? "default"}`} />} nativeButton={false} size="sm" variant="outline">
                        {t("integrations.connect")}
                      </Button>
                    )
                  ) : (
                    <Button render={<Link href={`?connect=${i.key}`} scroll={false} />} nativeButton={false} size="sm" variant="outline">
                      {row ? t("integrations.edit") : t("integrations.connect")}
                    </Button>
                  )}
                  {row && (
                    <form action={disconnectIntegration.bind(null, i.key)}>
                      <SubmitButton variant="outline" size="sm" data-confirm={i.connect ? "integrations.confirmDisconnectPay" : "integrations.confirmDisconnect"}>
                        {t("integrations.disconnect")}
                      </SubmitButton>
                    </form>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      </div>

      <NotificationsSection sp={sp} />

      {connecting && (connecting.fields || (connecting.connect?.modes ?? []).length > 1) && !(connecting.connect && current) && (
        <UrlSheet
          params={["connect"]}
          title={t("integrations.connectTitle", { name: connecting.name })}
          description={t.dynamic(`integrations.${connecting.key}.description`)}
        >
          {connecting.connect && (
            // Account-linking ways (OAuth, a new account …): one row each; an API key below as the alternative.
            <div className="grid gap-2">
              <LinkRows
                rows={(connecting.connect.modes ?? ["default"]).map((mode) => ({
                  key: mode,
                  icon: Link2Icon,
                  href: `/api/integrations/${connecting.key}/connect?mode=${mode}`,
                  title: t.has(`integrations.${connecting.key}.modes.${mode}`) ? t.dynamic(`integrations.${connecting.key}.modes.${mode}`) : t("integrations.connect"),
                }))}
              />
            </div>
          )}
          {connecting.fields && (
          <form action={connectIntegration.bind(null, connecting.key)} className="grid gap-4">
            {connecting.connect && <h3 className="pt-2 text-sm font-medium">{t.dynamic(`integrations.${connecting.key}.keyButton`)}</h3>}
            <Notice error={param(sp, "error")} />
            {t.has(`integrations.${connecting.key}.setup`) && (
              // One step per line in integrations.<key>.setup: what to do at the provider before pasting anything here.
              <details open={!current} className="rounded-lg border p-3 text-sm">
                <summary className="cursor-pointer font-medium">{t("integrations.setupTitle", { name: connecting.name })}</summary>
                <ol className="mt-2 grid list-decimal gap-1.5 pl-5 text-muted-foreground">
                  {t.dynamic(`integrations.${connecting.key}.setup`).split("\n").map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </details>
            )}
            {connecting.fields.map((f) => {
              const help = `integrations.${connecting.key}.help.${f.key}`
              return (
                <div key={f.key} className="grid gap-2">
                  <Label htmlFor={`f-${f.key}`}>{t.dynamic(`integrations.${connecting.key}.fields.${f.key}`)}</Label>
                  <Input
                    id={`f-${f.key}`}
                    name={f.key}
                    // Not type="password": browsers would offer (and autofill) the login password into API key fields;
                    // secrets are masked with CSS instead.
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    data-1p-ignore
                    data-lpignore="true"
                    className={f.secret ? "[-webkit-text-security:disc]" : undefined}
                    placeholder={f.secret && current?.secret_id ? t("integrations.secretSaved") : f.placeholder}
                    defaultValue={f.secret ? undefined : fieldValue(current?.config as Record<string, unknown> | undefined, f.key)}
                    required={f.secret && !current?.secret_id}
                  />
                  {t.has(help) && <p className="text-xs whitespace-pre-line text-muted-foreground">{t.dynamic(help)}</p>}
                </div>
              )
            })}
            <SaveBar label={t("common.save")} always />
          </form>
          )}
        </UrlSheet>
      )}
    </div>
  )
}

// Stored value of a connect-dialog field; older connections kept the sender as one "Name <address>" (config.from).
function fieldValue(config: Record<string, unknown> | undefined, key: string) {
  if (config?.[key] != null) return String(config[key])
  const old = typeof config?.from === "string" ? sender(config.from) : null
  return key === "from_email" ? (old?.email ?? "") : key === "from_name" ? (old?.name ?? "") : ""
}

// Reads session/URL at request time; no static shell needed yet (see AGENTS.md › Cache Components).
export const instant = false

// Card terminals (SumUp Solo via the Cloud API): pair with the code the reader shows, remove. Used by the door.
async function SumUpReaders({ orgId, config }: { orgId: string; config: Record<string, unknown> }) {
  const t = await getT()
  const readers = await sumupProvider.terminal!.readers(orgId).catch(() => null)
  return (
    <details className="rounded-lg border p-3 text-sm" open={!!readers?.length}>
      <summary className="cursor-pointer font-medium">{t("integrations.sumup.readers.title")}</summary>
      <div className="mt-3 grid gap-3">
        {readers === null ? (
          <p className="text-xs text-destructive">{t("integrations.sumup.readers.failed")}</p>
        ) : (
          readers.length > 0 && (
            <ul className="grid gap-1">
              {readers.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 rounded-md border px-2 py-1">
                  <span>
                    {r.name} <span className="text-xs text-muted-foreground">{[r.model, r.status].filter(Boolean).join(" · ")}</span>
                  </span>
                  <form action={removeReader}>
                    <input type="hidden" name="reader" value={r.id} />
                    <SubmitButton size="sm" variant="ghost" data-confirm="integrations.sumup.readers.confirmRemove">
                      {t("integrations.sumup.readers.remove")}
                    </SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          )
        )}
        <form action={pairReader} className="flex flex-wrap items-end gap-2">
          <div className="grid gap-1">
            <Label htmlFor="reader-code">{t("integrations.sumup.readers.code")}</Label>
            <Input id="reader-code" name="code" required minLength={8} maxLength={9} autoComplete="off" className="w-32 font-mono uppercase" />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="reader-name">{t("integrations.sumup.readers.name")}</Label>
            <Input id="reader-name" name="name" required maxLength={100} placeholder={t("integrations.sumup.readers.namePlaceholder")} className="w-40" />
          </div>
          <SubmitButton size="sm" variant="outline">
            {t("integrations.sumup.readers.pair")}
          </SubmitButton>
        </form>
        <p className="text-xs text-muted-foreground">{t("integrations.sumup.readers.hint")}</p>
        <form action={saveAffiliate} className="grid gap-2 border-t pt-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="grid gap-1">
              <Label htmlFor="aff-app">{t("integrations.sumup.affiliate.appId")}</Label>
              <Input id="aff-app" name="app_id" maxLength={200} autoComplete="off" spellCheck={false} defaultValue={String(config.affiliate_app_id ?? "")} placeholder="app.roots" className="w-40" />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="aff-key">{t("integrations.sumup.affiliate.key")}</Label>
              <Input id="aff-key" name="key" maxLength={100} autoComplete="off" spellCheck={false} defaultValue={String(config.affiliate_key ?? "")} className="w-80 max-w-full font-mono" />
            </div>
            <SubmitButton size="sm" variant="outline">
              {t("common.save")}
            </SubmitButton>
          </div>
          <p className="text-xs text-muted-foreground">{t("integrations.sumup.affiliate.hint")}</p>
        </form>
      </div>
    </details>
  )
}
