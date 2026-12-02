"use server"

import { PROVIDERS } from "@/assistant/providers"
import { meterStatus } from "@/billing/subscriptions"
import type { UIMessage } from "ai"
import { getContext } from "@/lib/context"
import { newestGemini, type ModelInfo, type Provider } from "./providers"

// Sprout panel data, loaded when the panel opens (not on every page): models of the person's keys, recent chats.
export async function sproutSetup() {
  const ctx = await getContext()
  const [{ data: keys }, { data: chats }, roots] = await Promise.all([
    ctx.supabase.from("org_ai_keys").select("provider, models").eq("org_id", ctx.org.id),
    ctx.supabase.from("assistant_chats").select("id, title, starred, updated_at").eq("org_id", ctx.org.id).eq("user_id", ctx.userId).order("starred", { ascending: false }).order("updated_at", { ascending: false }).limit(30),
    meterStatus(ctx.org.id, "ai_tokens"),
  ])
  // With the plan: roots KI only (roots picks the model). Otherwise the org's own keys (people who manage integrations add them).
  const models = roots.available
    ? [{ provider: "roots" as Provider, id: "default", name: PROVIDERS.roots.label }]
    : (keys ?? []).flatMap((k) => {
        const list = Array.isArray(k.models) ? (k.models as ModelInfo[]) : []
        return (k.provider === "google" ? newestGemini(list) : list).map((m) => ({ provider: k.provider as Provider, id: m.id, name: m.name }))
      })
  return { models, chats: chats ?? [], aiOff: false, canSetUp: ctx.can("org.integrations.manage"), orgId: ctx.org.id, orgName: ctx.org.name, roots: { available: roots.available, allowed: roots.allowed, used: roots.used, included: roots.included } }
}

export async function loadChat(id: string) {
  const ctx = await getContext()
  if (!/^[0-9a-f-]{36}$/.test(id)) return null
  const { data } = await ctx.supabase.from("assistant_chats").select("id, title, starred, model, messages").eq("id", id).eq("user_id", ctx.userId).maybeSingle()
  return data ? { ...data, messages: data.messages as unknown as UIMessage[] } : null
}

export async function starChat(id: string, starred: boolean) {
  const ctx = await getContext()
  await ctx.supabase.from("assistant_chats").update({ starred }).eq("id", id).eq("user_id", ctx.userId)
}

export async function deleteChat(id: string) {
  const ctx = await getContext()
  await ctx.supabase.from("assistant_chats").delete().eq("id", id).eq("user_id", ctx.userId)
}
