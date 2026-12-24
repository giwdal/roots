import { notFound } from "next/navigation"
import { SubmitButton } from "@/components/submit-button"
import { getT } from "@/i18n/server"
import { getSite } from "../../data"
import { confirmLogin } from "../actions"
import { AutoSubmit } from "./auto-submit"

// Landing page of the login link: signs in by itself on load (a form post, not the GET); the button is the no-JS fallback.
// Link scanners in mail systems open the GET only, and the link works until it expires anyway (see signIn).
export default async function PortalLogin({ params, searchParams }: PageProps<"/s/[site]/portal/login">) {
  const { site } = await params
  const sp = await searchParams
  const token = String(sp.token ?? "")
  const tab = /^[a-z]{1,20}$/.test(String(sp.tab ?? "")) ? String(sp.tab) : ""
  const event = /^[a-z0-9-]{1,120}$/.test(String(sp.e ?? "")) ? String(sp.e) : "" // asked for on that event's page: back there
  const s = await getSite(site)
  if (!s) notFound()
  const t = await getT()
  return (
    <main className="mx-auto grid max-w-md gap-6 px-4 py-16">
      <header className="grid gap-1">
        <p className="text-sm text-muted-foreground">{s.org.name}</p>
        <h1 className="font-heading text-2xl font-semibold">{t("portal.title")}</h1>
      </header>
      <form action={confirmLogin}>
        <input type="hidden" name="site" value={site} />
        <input type="hidden" name="token" value={token} />
        {tab && <input type="hidden" name="tab" value={tab} />}
        {event && <input type="hidden" name="event_slug" value={event} />}
        <AutoSubmit />
        <SubmitButton>{t("portal.signInNow")}</SubmitButton>
      </form>
    </main>
  )
}

export const instant = false
