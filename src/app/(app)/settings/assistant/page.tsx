import Link from "next/link"
import { KEY_PROVIDERS, PROVIDERS } from "@/assistant/providers"
import { meterStatus } from "@/billing/subscriptions"
import { ActionSwitch } from "@/components/action-switch"
import { Notice } from "@/components/notice"
import { ProviderLogo } from "@/components/provider-logo"
import { SaveBar } from "@/components/save-bar"
import { RowGroup, SettingRow } from "@/components/section"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { UrlSheet } from "@/components/url-sheet"
import { getT } from "@/i18n/server"
import { requirePerm } from "@/lib/context"
import { param } from "@/lib/url"
import { saveAiKeyAction } from "../ai-actions"
import { AiKeys } from "../ai-keys"
import { setAllowAi } from "../api/actions"
import { Connections } from "../connections"

// Organisation › KI: what Sprout runs on (roots KI with the plan, else the org's own keys), whether the team may connect
// its own AI apps (MCP: Claude, ChatGPT, Cursor …), and the apps connected so far.
export default async function OrgAiSettings({ searchParams }: PageProps<"/settings/assistant">) {
  const ctx = await requirePerm("org.integrations.manage")
  const [t, sp, roots, { data: org }] = await Promise.all([getT(), searchParams, meterStatus(ctx.org.id, "ai_tokens"), ctx.supabase.from("orgs").select("allow_ai").eq("id", ctx.org.id).maybeSingle()])
  const adding = param(sp, "new") === "key"
  return (
    <div className="grid gap-8">
      <Notice error={adding ? undefined : param(sp, "error")} ok={param(sp, "ok")} />
      <RowGroup id="roots-ai" title={t("sprout.rootsTitle")}>
        <p className="px-4 py-3 text-sm">
          {roots.available ? t("sprout.rootsOn") : t("sprout.rootsOff")}{" "}
          <Link href="/settings/subscription" className="link">
            {t("settings.tabs.subscription")}
          </Link>
        </p>
      </RowGroup>
      {!roots.available && <AiKeys ctx={ctx} />}
      <RowGroup id="mcp" title={t("settings.allowAi")}>
        <SettingRow label={t("settings.allowAiLabel")} hint={t("settings.allowAiShort")} info={t("settings.allowAiHint")}>
          <ActionSwitch checked={org?.allow_ai ?? true} label={t("settings.allowAiLabel")} action={setAllowAi} confirmOff="settings.confirmAiOff" />
        </SettingRow>
      </RowGroup>
      <Connections ctx={ctx} scope="org" back="/settings/assistant" />
      {adding && (
        <UrlSheet params={["new"]} title={t("sprout.addKey")} compact>
          <form action={saveAiKeyAction} className="grid gap-4">
            <Notice error={param(sp, "error")} />
            <div className="grid gap-2">
              <Label htmlFor="ai-key">{t("sprout.key")}</Label>
              <Input id="ai-key" name="key" type="password" autoComplete="off" required autoFocus placeholder="sk-ant-… · sk-… · AIza… · xai-…" className="font-mono" />
              <p className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                {KEY_PROVIDERS.map((p) => (
                  <span key={p} className="inline-flex items-center gap-1">
                    <ProviderLogo provider={p} className="size-3.5" /> {PROVIDERS[p].label}
                  </span>
                ))}
              </p>
            </div>
            <SaveBar label={t("sprout.saveKey")} always />
          </form>
        </UrlSheet>
      )}
    </div>
  )
}

export const instant = false
