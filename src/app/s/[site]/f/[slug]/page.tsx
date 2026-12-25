import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { formGate, nextUrl, prefillFor } from "@/forms/links"
import { createAdminClient } from "@/lib/supabase/admin"
import { getPortalContact } from "@/portal/session"
import { payState } from "@/payments/pay-link"
import { confirmOf } from "@/forms/confirm"
import { getT } from "@/i18n/server"
import { param, siteActionPath } from "@/lib/url"
import { cachedForm } from "@/lib/public-cache"
import { getSite } from "../../data"
import type { PublicForm } from "./data"
import { FormRenderer } from "./form-renderer"
import { confirmForm } from "./actions"
import { AutoSubmit } from "./auto-submit"
import { SubmitButton } from "@/components/submit-button"

export async function generateMetadata({ params }: PageProps<"/s/[site]/f/[slug]">): Promise<Metadata> {
  const { site, slug } = await params
  const s = await getSite(site)
  const f = s && ((await cachedForm(s.org.id, slug)) as unknown as PublicForm | null)
  if (!s || !f) return {}
  return { title: f.title, description: f.intro ?? undefined, openGraph: { type: "website", siteName: s.org.name, title: `${f.title} · ${s.org.name}`, description: f.intro ?? undefined } }
}

export default async function PublicFormPage({ params, searchParams }: PageProps<"/s/[site]/f/[slug]">) {
  const { site, slug } = await params
  const sp = await searchParams
  const s = await getSite(site)
  if (!s) notFound()
  const data = await cachedForm(s.org.id, slug)
  if (!data) notFound()
  const form = data as unknown as PublicForm
  const [t, gate] = await Promise.all([getT(), formGate(form.id, param(sp, "l"))])
  // A personal link prefills the person (everything the contact has); signed in to the member area does too. A
  // link-only form without a live link says so.
  const known = gate.link?.contact_id ?? (gate.open ? (await getPortalContact(s.org.id))?.contact.id : null)
  const initial = {
    ...(known ? await prefillFor(s.org.id, known) : {}),
    ...(gate.link ? (Object.fromEntries(Object.entries({ email: gate.link.email, first_name: gate.link.first_name, last_name: gate.link.last_name }).filter(([, v]) => v)) as Record<string, string>) : {}),
  }
  // Done (submitted / paid) or confirmed: on to the form's next step (another form, a page, the member area). Not when
  // the page has something to say (mail failed, pay in cash, payment cancelled).
  const moveOn = param(sp, "confirmed") === "1" || (param(sp, "done") === "1" && !param(sp, "unpaid") && !param(sp, "cash"))
  if (moveOn) {
    const paid = param(sp, "o")
    // Back from the payment provider (it sends everyone here, paid or not): an order that isn't paid goes to its
    // pay page (what happened + pay again) instead of on to the next step.
    const o = paid && /^[0-9a-f-]{36}$/.test(paid) ? await payState(s.org.id, paid) : null
    if (o && !o.paid && o.amount_total > 0) redirect(siteActionPath(site, `/pay/${o.id}`))
    const [{ data: f }, me] = await Promise.all([createAdminClient().from("forms").select("settings").eq("id", form.id).single(), getPortalContact(s.org.id)])
    // With double opt-in, "done" only means the mail went out: the next step comes after confirming.
    const waiting = param(sp, "done") === "1" && !!confirmOf(f?.settings)
    const to = waiting ? null : await nextUrl(s.org.id, site, f?.settings, me && { id: me.contact.id, email: me.contact.email })
    if (to) redirect(to)
  }
  const confirmToken = param(sp, "c")
  const body = () =>
    param(sp, "confirmed") ? (
      <p className="rounded-lg border bg-muted px-4 py-3 whitespace-pre-line">{param(sp, "confirmed") === "1" ? t("forms.confirmedText") : t("forms.confirmInvalid")}</p>
    ) : confirmToken ? (
      <form action={confirmForm} className="grid gap-4 rounded-lg border p-4">
        <input type="hidden" name="$site" value={site} />
        <input type="hidden" name="$slug" value={slug} />
        <input type="hidden" name="token" value={confirmToken} />
        <AutoSubmit />
        <p>{t("forms.confirmPrompt")}</p>
        <SubmitButton className="w-fit">{t("forms.confirmButton")}</SubmitButton>
      </form>
    ) : param(sp, "done") ? (
      <>
        <p className="rounded-lg border bg-muted px-4 py-3 whitespace-pre-line">{form.success_text || t("forms.thanks")}</p>
        {param(sp, "done") === "nomail" && <p className="text-sm text-muted-foreground">{t("forms.confirmFailed")}</p>}
        {Number(param(sp, "cash")) > 0 && <p className="text-sm">{t("forms.cashNote", { amount: t.money(Number(param(sp, "cash"))) })}</p>}
        {param(sp, "unpaid") && <p className="text-sm text-muted-foreground">{t("forms.payCancelled")}</p>}
      </>
    ) : !gate.open ? (
      <p className="rounded-lg border bg-muted px-4 py-3">{t(param(sp, "l") ? "forms.linkInvalid" : "forms.linkOnly")}</p>
    ) : (
      <FormRenderer form={form} site={site} slug={slug} org={s.org.name} link={param(sp, "l")} initial={initial} />
    )

  return (
    <main className="mx-auto grid max-w-xl gap-6 px-4 py-12">
      <header className="grid gap-1">
        <p className="text-sm text-muted-foreground">{s.org.name}</p>
        <h1 className="font-heading text-2xl font-semibold">{form.title}</h1>
      </header>
      {!param(sp, "done") && !confirmToken && !param(sp, "confirmed") && gate.open && form.intro && <p className="whitespace-pre-line text-muted-foreground">{form.intro}</p>}
      {body()}
    </main>
  )
}
