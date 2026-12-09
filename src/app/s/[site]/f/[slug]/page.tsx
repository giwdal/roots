import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { formGate } from "@/forms/links"
import { getT } from "@/i18n/server"
import { param } from "@/lib/url"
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
  // A personal link prefills the person; a link-only form without a live link says so.
  const initial = gate.link ? Object.fromEntries(Object.entries({ email: gate.link.email, first_name: gate.link.first_name, last_name: gate.link.last_name }).filter(([, v]) => v)) as Record<string, string> : {}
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
