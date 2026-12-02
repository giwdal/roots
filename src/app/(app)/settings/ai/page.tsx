import { Notice } from "@/components/notice"
import { getT } from "@/i18n/server"
import { getContext } from "@/lib/context"
import { param } from "@/lib/url"
import { ConnectAi } from "../connect-ai"
import { Connections } from "../connections"

// Du › KI: connect your own AI app (Claude, ChatGPT, Cursor …) via MCP, and the apps connected so far. Only while the
// org allows it (Organisation › KI); Sprout's keys belong to the org.
export default async function AiSettings({ searchParams }: PageProps<"/settings/ai">) {
  const [ctx, t, sp] = await Promise.all([getContext(), getT(), searchParams])
  const { data: org } = await ctx.supabase.from("orgs").select("allow_ai").eq("id", ctx.org.id).maybeSingle()
  if (org?.allow_ai === false) return <p className="text-sm text-muted-foreground">{t("settings.aiConnectOff")}</p>
  return (
    <div className="grid gap-8">
      <Notice error={param(sp, "error")} ok={param(sp, "ok")} />
      <ConnectAi />
      <Connections ctx={ctx} scope="mine" back="/settings/ai" />
    </div>
  )
}
