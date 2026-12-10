"use server"

import { revalidatePath } from "next/cache"
import { fetchModels } from "@/assistant/keys"
import { detectProvider, keyHint, PROVIDERS, type Provider } from "@/assistant/providers"
import { getT } from "@/i18n/server"
import { dbError } from "@/i18n/translate"
import { requirePerm } from "@/lib/context"
import { back } from "@/lib/back"

const PATH = "/settings/assistant"

/** Add or replace the org's key for a provider: the provider comes from the key, the provider checks it and lists its models. */
export async function saveAiKeyAction(fd: FormData) {
  const ctx = await requirePerm("org.integrations.manage")
  const t = await getT()
  const key = String(fd.get("key") ?? "").trim()
  const provider = detectProvider(key)
  if (!provider) back(`${PATH}?new=key`, { error: t("sprout.keyUnknown") })
  const r = await fetchModels(provider, key)
  if ("error" in r) back(`${PATH}?new=key`, { error: t("sprout.keyRejected", { provider: PROVIDERS[provider].vendor, reason: r.error }) })
  const { error } = await ctx.supabase.rpc("save_org_ai_key", { p_org: ctx.org.id, p_provider: provider, p_key: key, p_hint: keyHint(key), p_models: r.models })
  revalidatePath("/", "layout")
  back(error ? `${PATH}?new=key` : PATH, error ? { error: dbError(t, error) } : { ok: t("sprout.keySaved", { provider: PROVIDERS[provider].label, count: r.models.length }) })
}

export async function deleteAiKeyAction(fd: FormData) {
  const ctx = await requirePerm("org.integrations.manage")
  const t = await getT()
  const provider = String(fd.get("provider")) as Provider
  if (!(provider in PROVIDERS)) back(PATH, {})
  const { error } = await ctx.supabase.rpc("delete_org_ai_key", { p_org: ctx.org.id, p_provider: provider })
  revalidatePath("/", "layout")
  back(PATH, error ? { error: dbError(t, error) } : { ok: t("sprout.keyDeleted") })
}
