"use server"

import { redirect } from "next/navigation"
import { confirmSubmission, submitPublicForm } from "@/forms/public"
import { getT } from "@/i18n/server"
import { siteActionPath, siteUrl } from "@/lib/url"
import { signInContact } from "@/portal/session"
import { getSite } from "../../data"
import type { PublicForm } from "./data"

type State = { error: string; values: Record<string, string>; attempt: number }

// Public: anyone. The form must be published (public_form), every value is validated against the form's own
// elements, then stored with the service role. Contact forms create/update the contact right away; membership
// applications wait for the board (Forms → submissions), unless the form accepts directly (setting or payment step):
// then the member exists at once and a payment step sends the person to the payment provider.
export async function submitForm(prev: State, fd: FormData): Promise<State> {
  const t = await getT()
  const values = Object.fromEntries([...fd.entries()].filter(([k, v]) => !k.startsWith("$") && typeof v === "string").map(([k, v]) => [k, String(v).slice(0, 2000)]))
  const fail = (error: string, field?: string): State => ({ error: field ? `${field}: ${error}` : error, values, attempt: prev.attempt + 1 })
  if (String(fd.get("$website") ?? "")) return fail(t("errors.invalid_input"))
  const site = String(fd.get("$site") ?? "")
  const slug = String(fd.get("$slug") ?? "")
  const s = await getSite(site)
  const { data } = s ? await s.db.rpc("public_form", { p_org: s.org.id, p_slug: slug }) : { data: null }
  if (!s || !data) return fail(t("forms.closed"))
  const form = data as unknown as PublicForm
  const r = await submitPublicForm(s.org, form, (k) => values[k] ?? "", t, {
    done: siteUrl(site, `/f/${slug}?done=1`, s.org.site_domain),
    unpaid: siteUrl(site, `/f/${slug}?done=1&unpaid=1`, s.org.site_domain),
  }, String(fd.get("$link") ?? ""))
  if ("error" in r) {
    const label = r.field?.startsWith("custom.") ? form.custom_fields.find((d) => `custom.${d.key}` === r.field)?.label : r.field
    return fail(t.has(r.error) ? t.dynamic(r.error) : t("errors.invalid_input"), label)
  }
  if (r.signIn) await signInContact(s.org.id, r.signIn)
  if (r.payUrl) redirect(r.payUrl)
  redirect(`${siteActionPath(site, `/f/${slug}`)}?done=${r.mailFailed ? "nomail" : "1"}${r.cash ? `&cash=${r.cash}` : ""}`)
}

// Public: the confirm button behind the double opt-in mail's link (a button, so mail scanners opening the link don't
// confirm). The token alone decides; it works for 30 days (later clicks sign in again), an unknown one says so.
export async function confirmForm(fd: FormData) {
  const site = String(fd.get("$site") ?? "")
  const slug = String(fd.get("$slug") ?? "")
  const s = await getSite(site)
  if (!s) redirect("/")
  const ok = await confirmSubmission(s.org.id, String(fd.get("token") ?? ""))
  // The link came by mail to this address: the person is signed in to the member area; the page then moves on to the
  // form's next step (settings.next).
  if (ok && ok.contactId) await signInContact(s.org.id, ok.contactId)
  redirect(`${siteActionPath(site, `/f/${slug}`)}?confirmed=${ok ? "1" : "0"}`)
}
