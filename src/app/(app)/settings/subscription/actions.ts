"use server"

import { redirect } from "next/navigation"
import { billingReady, checkoutUrl, portalUrl } from "@/billing/stripe-billing"
import { getT } from "@/i18n/server"
import { requirePerm } from "@/lib/context"
import { back } from "@/lib/back"
import { APP_URL } from "@/lib/url"

const PATH = "/settings/subscription"
const here = `${APP_URL}${PATH}`

/** Subscribe to a plan: off to Stripe Checkout; the webhook switches it on once paid. */
export async function subscribe(fd: FormData) {
  const ctx = await requirePerm("org.settings.manage")
  const t = await getT()
  if (!billingReady()) back(PATH, { error: t("billing.notReady") })
  let url: string
  try {
    url = await checkoutUrl(ctx.org.id, String(fd.get("plan") ?? ""), ctx.email ?? null, { success: `${here}?ok=${encodeURIComponent(t("billing.thanks"))}`, cancel: here })
  } catch (e) {
    const key = e instanceof Error ? e.message : ""
    back(PATH, { error: t.has(key) ? t.dynamic(key) : t("errors.generic") })
  }
  redirect(url)
}

/** Stripe's customer portal: invoices, payment method, cancel. */
export async function manage() {
  const ctx = await requirePerm("org.settings.manage")
  const t = await getT()
  const url = billingReady() ? await portalUrl(ctx.org.id, here) : null
  if (!url) back(PATH, { error: t("billing.noCustomer") })
  redirect(url)
}
